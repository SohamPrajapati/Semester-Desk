const copyRecordFields=['id','parent','type','title','date','time','repeat','format','location','weekday','end_time','project_id','body'];
const copyScopedFields=['parent','project_id'];
const copyScheduleFields={
  assignment:['date','time'],assessment:['date','time'],class:['weekday','time','end_time','format'],
  study:['date','time'],revision:['date'],task:['date','time','repeat']
};
const copyOrder=['semester','module','project','assignment','assessment','class','projectTask','note','study','revision','task','habit'];
const copyFold=value=>String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();

function stripSharedGrades(record) {
  if (record.type==='study') return {...record,body:JSON.stringify({duration:validatedPlannerBody('study',record.body)?.duration})};
  if (!['module','assessment'].includes(record.type)) return record;
  const body=validatedPlannerBody(record.type,record.body);
  if (record.type==='module') {
    const {credits=null,code,scale='btu'}=body || {};
    return {...record,body:JSON.stringify({credits,code,scale,grade:null,include:!['Lab','Seminar'].includes(record.format)})};
  }
  const {estimate=null,result}=body || {};
  const weight=result?.kind==='weighted'?result.weight:null;
  return {...record,body:JSON.stringify({estimate,result:weight==null?null:{kind:'weighted',score:null,weight}})};
}

function preserveLocalResults(candidate,local) {
  if (!['module','assessment'].includes(candidate.type)) return candidate;
  const body=validatedPlannerBody(local.type,local.body);
  if (!body) return candidate;
  const incoming=JSON.parse(candidate.body);
  if (candidate.type==='module') {
    if (body.outcome) incoming.outcome=body.outcome;
    if (body.grade!=null || body.failed) Object.assign(incoming,{scale:body.scale,grade:body.grade,failed:body.failed});
    incoming.include=['Lab','Seminar'].includes(candidate.format)?false:body.include;
  } else if (body.result && (body.result.kind==='map' || body.result.score!=null)) {
    incoming.result=body.result;
  }
  return {...candidate,body:JSON.stringify(incoming)};
}

function copiedRecordKey(record) {
  return JSON.stringify([record.type,record.type==='class'?'':copyFold(record.title),
    ...[...copyScopedFields,...(copyScheduleFields[record.type] || [])].map(key=>record[key] ?? null)]);
}
async function copiedId(owner,id) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('semester-desk-copy:'+owner+'/'+id));
  const hex=[...new Uint8Array(hash).slice(0,16)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20,32);
}

async function sharedCopyRecords(db,source,root) {
  const owned=(id,type,fields)=>db.prepare('SELECT '+fields+' FROM records WHERE owner=? AND id=? AND type=?')
    .bind(source,id,type).first();
  const details=root.type!=='semester' || Boolean(root.semester_details);
  const fields=details?'child.*':'child.id,child.parent,child.type,child.title,child.format';
  const items=shareBundleTypes.has(root.type)?(await db.prepare(`SELECT ${fields}
    FROM records root JOIN records child ON child.owner=root.owner AND ${bundleMemberSQL('child',details?'1':'0')}
    WHERE root.owner=? AND root.id=? ORDER BY child.rowid`).bind(source,root.id).all()).results:[];
  let parent=root;
  const context=[];
  for (const kind of ({module:['semester'],assignment:['module','semester'],assessment:['module','semester'],
    class:['module','semester'],projectTask:['project']}[root.type] || [])) {
    if (!parent?.parent) break;
    parent=await owned(parent.parent,kind,'id,parent,type,title,format');
    if (!parent) break;
    context.push(parent);
  }
  return [...context,root,...items].map(stripSharedGrades);
}

function uniqueCopyIndex(items,keyFor) {
  const index=new Map();
  for (const item of items) {
    const key=keyFor(item);
    if (key) index.set(key,index.has(key)?null:item);
  }
  return index;
}
const copyDeadlineKey=record=>['assignment','assessment'].includes(record.type)?
  JSON.stringify([record.type,record.parent,copyFold(record.title)]):'';
const copyModuleKey=record=>{
  if (record.type!=='module') return '';
  const code=validatedPlannerBody('module',record.body)?.code;
  return code?JSON.stringify([record.parent,copyFold(code)]):'';
};
const copyClassKey=record=>record.type==='class'?
  JSON.stringify([record.parent,record.weekday,record.time,record.format]):'';

async function planSharedRecords(source,records,existing,academic,sections,overwrite,details) {
  const index=new Map(), ids=new Map(existing.map(record=>[record.id,record]));
  for (const record of existing) {
    const key=copiedRecordKey(record);
    if (!index.has(key)) index.set(key,record);
  }
  const link=new Map(), planned=[], phasesByProject=new Map(), targets=new Set();
  const summary=academicCopySections.map(([key,title,types])=>({
    key,title,count:records.filter(record=>types.includes(record.type)).length,matched:0,replaceable:details
  })).filter(item=>item.count);
  const matchers=academic?[copyModuleKey,copyDeadlineKey,copyClassKey].map(keyFor=>({
    keyFor,shared:uniqueCopyIndex(records,keyFor),local:uniqueCopyIndex(existing,keyFor)
  })):[];
  const gradedModules=new Set(existing.filter(record=>{
    if (record.type!=='assessment') return false;
    const result=validatedPlannerBody('assessment',record.body)?.result;
    return result?.score!=null || result?.grade!=null || result?.failed;
  }).map(record=>record.parent));
  const ordered=[...records].sort((a,b)=>copyOrder.indexOf(a.type)-copyOrder.indexOf(b.type));
  let skipped=0, replaced=0;
  for (const item of ordered) {
    const section=academicCopySection(item.type);
    const included=!academic || !section || section==='modules' || sections.includes(section);
    const candidate=Object.fromEntries(copyRecordFields.map(key=>[key,item[key] ?? null]));
    candidate.id=await copiedId(source,item.id);
    candidate.repeat=item.repeat ?? 'none';
    for (const field of copyScopedFields) candidate[field]=link.get(item[field]) || null;
    if (types[item.type] && !candidate.parent) {
      if (included) skipped++;
      continue;
    }
    if (item.type==='projectTask' && phasesByProject.has(item.parent)) {
      const body=validatedPlannerBody('projectTask',candidate.body);
      if (body) candidate.body=JSON.stringify({...body,phase:phasesByProject.get(item.parent).get(body.phase) || null});
    }
    const key=copiedRecordKey(candidate);
    const match=ids.get(candidate.id) || index.get(key) || matchers.map(({keyFor,shared,local})=>
      shared.get(keyFor(item))===item && local.get(keyFor(candidate))).find(Boolean);
    if (!included) {
      if (match) link.set(item.id,match.id);
      continue;
    }
    if (match) {
      link.set(item.id,match.id);
      const local=ids.has(match.id);
      const replace=academic && details && overwrite.includes(section) && local && !targets.has(match.id) &&
        (candidate.type!=='module' || !copyModuleKey(candidate) || !copyModuleKey(match) || copyModuleKey(candidate)===copyModuleKey(match));
      if (academic && section && local) summary.find(item=>item.key===section).matched++;
      if (item.type==='project') {
        const phases=[...(validatedPlannerBody('project',match.body)?.phases || [])];
        const before=phases.length, mapping=new Map();
        for (const phase of validatedPlannerBody('project',item.body)?.phases || []) {
          let target=phases.find(entry=>copyFold(entry.title)===copyFold(phase.title));
          if (!target && phases.length<30 && (!academic || replace)) {
            const phaseId=phases.some(entry=>entry.id===phase.id)?await copiedId(source,item.id+'/'+phase.id):phase.id;
            target={id:phaseId,title:phase.title};
            phases.push(target);
          }
          if (target) mapping.set(phase.id,target.id);
        }
        phasesByProject.set(item.id,mapping);
        if (phases.length>before) {
          const body=JSON.stringify({phases});
          if (academic) candidate.body=body;
          else if (planned.includes(match)) match.body=body;
          else planned.push({...match,body,baseRecord:match});
        }
        if (academic) candidate.body=JSON.stringify({phases});
      }
      if (replace) {
        for (const field of copyScopedFields) {
          if (item[field] && !candidate[field]) candidate[field]=match[field];
        }
        const next=preserveLocalResults({...candidate,id:match.id},match);
        if (candidate.type==='module' && (gradedModules.has(match.id) ||
            validatedPlannerBody('module',match.body)?.outcome || validatedPlannerBody('module',match.body)?.grade!=null)) next.format=match.format;
        if (copyRecordFields.some(field=>next[field]!==match[field])) {
          planned.push({...next,baseRecord:match});
          targets.add(match.id);
          replaced++;
          continue;
        }
      }
      skipped++;
      continue;
    }
    link.set(item.id,candidate.id);
    index.set(key,candidate);
    planned.push(candidate);
  }
  for (const item of planned) {
    if (!['study','revision'].includes(item.type)) continue;
    const body=validatedPlannerBody(item.type,item.body);
    if (body && item.type==='study') delete body.actual;
    if (body) item.body=JSON.stringify({...body,reference:link.get(body.reference) || null});
  }
  return {planned,skipped,replaced,summary};
}
async function copyGrantedRecords(db,receiver,email,{id,preview,review,sections,overwrite}) {
  const grant=await db.prepare(`SELECT root.*,share.semester_details FROM section_shares share
    JOIN records root ON root.owner=share.owner AND root.id=share.record_id
    WHERE share.id=? AND share.recipient_email=? AND share.owner<>? AND root.type IN (${shareableRecordSQL})`)
    .bind(id,email,receiver).first();
  if (!grant) return fail('This item is no longer shared with you.',404);
  const [records,existing]=await Promise.all([
    sharedCopyRecords(db,grant.owner,grant),
    db.prepare(`SELECT ${copyRecordFields.join(',')} FROM records WHERE owner=? AND type IN (
      ${copyOrder.map(type=>"'"+type+"'").join(',')}) ORDER BY rowid`).bind(receiver).all()
  ]);
  const academic=['module','semester'].includes(grant.type);
  if (!academic && (preview || review)) return fail('This item has no academic copy options.');
  const sourceReview=academic && (preview || review)
    ? await copiedId('review',JSON.stringify([receiver,id,grant.semester_details,records,existing.results])):null;
  if (review && sourceReview!==review) return fail('The share or your workspace changed. Close this review and open Copy again.',409);
  const sectionKeys=academicCopySections.map(([key])=>key);
  const details=grant.type!=='semester' || Boolean(grant.semester_details);
  const {planned,skipped,replaced,summary}=await planSharedRecords(grant.owner,records,existing.results,
    academic,sections ?? sectionKeys,overwrite ?? [],details);
  if (preview) return json({title:grant.title,review:sourceReview,sections:summary,kind:'record'});
  if (!planned.length) return json({copied:0,skipped,kind:'record'});
  const data=JSON.stringify(planned);
  if (new TextEncoder().encode(data).length>1800000) return fail('This bundle is too large to copy at once.',413);
  const projections=[...copyRecordFields,'baseRecord'].map(field=>"json_extract(value,'$."+field+"') AS "+field).join(',');
  const similarSchedule=Object.entries(copyScheduleFields).map(([type,fields])=>
    "(candidate.type<>'"+type+"' OR ("+fields.map(key=>'existing.'+key+' IS candidate.'+key).join(' AND ')+'))').join(' AND ');
  // Reject the whole write if a destination record now overlaps the plan.
  const result=await db.prepare(`WITH candidates AS (SELECT ${projections} FROM json_each(?))
    INSERT INTO records (owner,${copyRecordFields.join(',')})
    SELECT ?,${copyRecordFields.join(',')} FROM candidates WHERE EXISTS (
      SELECT 1 FROM section_shares WHERE id=? AND owner=? AND record_id=? AND recipient_email=? AND semester_details=?
    ) AND NOT EXISTS (
      SELECT 1 FROM records existing JOIN candidates candidate
      WHERE existing.owner=? AND candidate.baseRecord IS NULL AND (existing.id=candidate.id OR (
        existing.type=candidate.type AND existing.parent IS candidate.parent AND existing.project_id IS candidate.project_id
        AND (candidate.type='class' OR lower(trim(existing.title))=lower(trim(candidate.title))) AND ${similarSchedule}
      ))
    ) AND NOT EXISTS (
      SELECT 1 FROM candidates candidate WHERE candidate.baseRecord IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM records target WHERE target.owner=? AND target.id=candidate.id
          AND ${copyRecordFields.map(field=>"target."+field+" IS json_extract(candidate.baseRecord,'$."+field+"')").join(' AND ')}
      )
    ) ON CONFLICT (owner,id) DO UPDATE SET
      ${copyRecordFields.filter(field=>!['id','type'].includes(field)).map(field=>field+'=excluded.'+field).join(',')}
    `).bind(data,receiver,id,grant.owner,grant.id,email,grant.semester_details,receiver,receiver).run();
  if (!result.meta.changes) return fail('Your workspace or sharing access changed. Reopen the item and try again.',409);
  return json({copied:result.meta.changes-replaced,replaced,skipped,kind:'record'});
}
async function copyGrantedTable(db,receiver,email,id) {
  const grant=await db.prepare('SELECT owner,table_id FROM table_shares WHERE id=? AND recipient_email=? AND owner<>?')
    .bind(id,email,receiver).first();
  if (!grant) return fail('This table is no longer shared with you.',404);
  const [source,order,existing]=await Promise.all([
    readCustomData(db,grant.owner,grant.table_id),
    db.prepare('SELECT layout FROM workspace_list_layouts WHERE owner=? AND list_key=?')
      .bind(grant.owner,'table:'+grant.table_id).first(),
    db.prepare('SELECT id,title FROM custom_tables WHERE owner=?').bind(receiver).all()
  ]);
  const table=source.tables[0];
  if (!table) return fail('This table is no longer shared with you.',404);
  const copy=await copiedId(grant.owner,table.id);
  if (existing.results.some(item=>item.id===copy || copyFold(item.title)===copyFold(table.title))) return json({copied:0,skipped:1,kind:'table'});
  const columns=source.columns.map(({id,title,kind})=>({id,title,kind:['module','project','table','url'].includes(kind)?'text':kind,is_url:Number(kind==='url')}));
  const relationColumns=new Set(source.columns.filter(column=>['module','project','table'].includes(column.kind)).map(column=>column.id));
  const rows=orderListByLayout(source.rows,parseListLayout(order?.layout));
  const cells=source.cells.filter(cell=>!relationColumns.has(cell.column_id));
  const groups=[
    ['custom_columns',['id','title','kind','is_url'],columns],
    ['custom_rows',['id','title'],rows],
    ['custom_cells',['row_id','column_id','value'],cells]
  ];
  if (groups.some(group=>new TextEncoder().encode(JSON.stringify(group[2])).length>1800000)) return fail('This table is too large to copy at once.',413);
  const guard='EXISTS (SELECT 1 FROM table_shares WHERE id=? AND owner=? AND table_id=? AND recipient_email=?)';
  const scope=[id,grant.owner,grant.table_id,email];
  const result=await db.batch([
    db.prepare(`INSERT INTO custom_tables(owner,id,title) SELECT ?,?,? WHERE ${guard}
      AND NOT EXISTS(SELECT 1 FROM custom_tables WHERE owner=? AND lower(trim(title))=lower(trim(?))) ON CONFLICT DO NOTHING`)
      .bind(receiver,copy,table.title,...scope,receiver,table.title),
    ...groups.map(([target,fields,items])=>db.prepare(`INSERT INTO ${target}(owner,table_id,${fields.join(',')})
      SELECT ?,?,${fields.map(key=>"json_extract(value,'$."+key+"')").join(',')} FROM json_each(?)
      WHERE ${guard} AND EXISTS(SELECT 1 FROM custom_tables WHERE owner=? AND id=?) ON CONFLICT DO NOTHING`)
      .bind(receiver,copy,JSON.stringify(items),...scope,receiver,copy))
  ]);
  return json({copied:Number(Boolean(result[0].meta.changes)),skipped:Number(!result[0].meta.changes),kind:'table'});
}

async function copySharedAPI(request,url,db,owner,email) {
  if (request.method!=='POST') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open the workspace directly and try again.',403);
  const body=await request.json().catch(()=>null);
  if (!email || typeof body?.id!=='string' || !idPattern.test(body.id) || !['record','table'].includes(body.kind))
    return fail('Choose an item to copy.');
  const keys=academicCopySections.map(([key])=>key);
  if ((body.review!==undefined && (typeof body.review!=='string' || !idPattern.test(body.review))) ||
      [body.sections,body.overwrite].some(items=>items!==undefined && (!Array.isArray(items) || items.some(key=>!keys.includes(key)))) ||
      ((body.sections!==undefined || body.overwrite!==undefined) && !body.review))
    return fail('Review the sections before copying.');
  try {
    return await (body.kind==='table'?copyGrantedTable(db,owner,email,body.id):copyGrantedRecords(db,owner,email,body));
  } catch (error) {
    if (/foreign key constraint failed|unique constraint failed/i.test(error.message))
      return fail('Your workspace changed. Reopen the shared item and try again.',409);
    throw error;
  }
}
