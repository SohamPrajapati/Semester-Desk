const copyRecordFields=['id','parent','type','title','date','time','repeat','format','location','weekday','end_time','project_id','body'];
const copyScopedFields=['parent','project_id'];
const copyScheduleFields={
  assignment:['date','time'],assessment:['date','time'],class:['weekday','time','end_time','format'],
  study:['date','time'],revision:['date'],task:['date','time','repeat']
};
const copyOrder=['semester','module','project','assignment','assessment','class','projectTask','gradeComponent','note','study','revision','task','habit'];
const copyFold=value=>String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();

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
  const linkedRoot=shareBundleRecordKinds.has(root.type);
  const items=linkedRoot?(await db.prepare(`SELECT child.* FROM records root JOIN records child ON child.owner=root.owner
    AND ${bundleMemberSQL('child')} WHERE root.owner=? AND root.id=?`).bind(source,root.id).all()).results:[];
  if (root.type==='semester') {
    // Semester shares expose their module names and formats. Full module shares are separate grants.
    const modules=await db.prepare("SELECT id,parent,type,title,format FROM records WHERE owner=? AND parent=? AND type='module'")
      .bind(source,root.id).all();
    items.push(...modules.results);
  }
  let parent=root;
  const context=[];
  for (const kind of ({module:['semester'],assignment:['module','semester'],assessment:['module','semester'],
    class:['module','semester'],projectTask:['project']}[root.type] || [])) {
    if (!parent?.parent) break;
    parent=await owned(parent.parent,kind,'id,parent,type,title,format');
    if (!parent) break;
    context.push(parent);
  }
  return [...context,root,...items];
}
const shareBundleRecordKinds=new Set(['module','project']);

async function planSharedRecords(source,records,existing) {
  const index=new Map(), ids=new Map(existing.map(record=>[record.id,record]));
  for (const record of existing) {
    const key=copiedRecordKey(record);
    if (!index.has(key)) index.set(key,record);
  }
  const link=new Map(), planned=[], phasesByProject=new Map();
  const ordered=[...records].sort((a,b)=>copyOrder.indexOf(a.type)-copyOrder.indexOf(b.type));
  let skipped=0;
  for (const item of ordered) {
    const candidate=Object.fromEntries(copyRecordFields.map(key=>[key,item[key] ?? null]));
    candidate.id=await copiedId(source,item.id);
    candidate.repeat=item.repeat ?? 'none';
    for (const field of copyScopedFields) candidate[field]=link.get(item[field]) || null;
    if (types[item.type] && !candidate.parent) { skipped++; continue; }
    if (item.type==='projectTask' && phasesByProject.has(item.parent)) {
      const body=validatedPlannerBody('projectTask',candidate.body);
      if (body) candidate.body=JSON.stringify({...body,phase:phasesByProject.get(item.parent).get(body.phase) || null});
    }
    const key=copiedRecordKey(candidate);
    const match=ids.get(candidate.id) || index.get(key);
    if (match) {
      link.set(item.id,match.id);
      if (item.type==='project') {
        const phases=[...(validatedPlannerBody('project',match.body)?.phases || [])];
        const before=phases.length, mapping=new Map();
        for (const phase of validatedPlannerBody('project',item.body)?.phases || []) {
          let target=phases.find(entry=>copyFold(entry.title)===copyFold(phase.title));
          if (!target && phases.length<30) {
            const phaseId=phases.some(entry=>entry.id===phase.id)?await copiedId(source,item.id+'/'+phase.id):phase.id;
            target={id:phaseId,title:phase.title};
            phases.push(target);
          }
          if (target) mapping.set(phase.id,target.id);
        }
        phasesByProject.set(item.id,mapping);
        if (phases.length>before) {
          const body=JSON.stringify({phases});
          if (planned.includes(match)) match.body=body;
          else planned.push({...match,body,baseBody:match.body,mergingPhases:true});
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
    if (body) item.body=JSON.stringify({...body,reference:link.get(body.reference) || null});
  }
  return {planned,skipped};
}
async function copyGrantedRecords(db,receiver,email,id) {
  const grant=await db.prepare(`SELECT root.* FROM section_shares share
    JOIN records root ON root.owner=share.owner AND root.id=share.record_id
    WHERE share.id=? AND share.recipient_email=? AND share.owner<>? AND root.type IN (${shareableRecordSQL})`)
    .bind(id,email,receiver).first();
  if (!grant) return fail('This item is no longer shared with you.',404);
  const [records,existing]=await Promise.all([
    sharedCopyRecords(db,grant.owner,grant),
    db.prepare(`SELECT ${copyRecordFields.join(',')} FROM records WHERE owner=? AND type IN (
      ${copyOrder.map(type=>"'"+type+"'").join(',')}) ORDER BY rowid`).bind(receiver).all()
  ]);
  const {planned,skipped}=await planSharedRecords(grant.owner,records,existing.results);
  if (!planned.length) return json({copied:0,skipped,kind:'record'});
  const data=JSON.stringify(planned);
  if (new TextEncoder().encode(data).length>1800000) return fail('This bundle is too large to copy at once.',413);
  const projections=[...copyRecordFields,'baseBody','mergingPhases'].map(field=>"json_extract(value,'$."+field+"') AS "+field).join(',');
  const similarSchedule=Object.entries(copyScheduleFields).map(([type,fields])=>
    "(candidate.type<>'"+type+"' OR ("+fields.map(key=>'existing.'+key+' IS candidate.'+key).join(' AND ')+'))').join(' AND ');
  // Reject the whole write if a destination record now overlaps the plan.
  const result=await db.prepare(`WITH candidates AS (SELECT ${projections} FROM json_each(?))
    INSERT INTO records (owner,${copyRecordFields.join(',')})
    SELECT ?,${copyRecordFields.join(',')} FROM candidates WHERE EXISTS (
      SELECT 1 FROM section_shares WHERE id=? AND owner=? AND record_id=? AND recipient_email=?
    ) AND NOT EXISTS (
      SELECT 1 FROM records existing JOIN candidates candidate
      WHERE existing.owner=? AND candidate.mergingPhases IS NULL AND (existing.id=candidate.id OR (
        existing.type=candidate.type AND existing.parent IS candidate.parent AND existing.project_id IS candidate.project_id
        AND (candidate.type='class' OR lower(trim(existing.title))=lower(trim(candidate.title))) AND ${similarSchedule}
      ))
    ) AND NOT EXISTS (
      SELECT 1 FROM candidates candidate WHERE candidate.mergingPhases=1 AND NOT EXISTS (
        SELECT 1 FROM records target WHERE target.owner=? AND target.id=candidate.id
          AND target.type='project' AND target.body IS candidate.baseBody AND target.parent IS candidate.parent
      )
    ) ON CONFLICT (owner,id) DO UPDATE SET body=excluded.body`).bind(data,receiver,id,grant.owner,grant.id,email,receiver,receiver).run();
  if (!result.meta.changes) return fail('Your workspace or sharing access changed. Reopen the item and try again.',409);
  return json({copied:result.meta.changes,skipped,kind:'record'});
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
  try {
    return await (body.kind==='table'?copyGrantedTable:copyGrantedRecords)(db,owner,email,body.id);
  } catch (error) {
    if (/foreign key constraint failed|unique constraint failed/i.test(error.message))
      return fail('Your workspace changed. Reopen the shared item and try again.',409);
    throw error;
  }
}
