// Recycle snapshots are written in the same transaction as the original deletion.
// Never retain diary content, account settings, permissions or discussion threads here.
const recycleFields={
  records:'id,parent,type,title,date,time,repeat,format,location,weekday,end_time,project_id,body',
  completions:'record_id,occurrence,minutes',
  note_versions:'note_id,title,body,saved_at',
  custom_tables:'id,title',custom_columns:'table_id,id,title,kind,target_table,is_url',
  custom_rows:'table_id,id,title',custom_views:'table_id,id,title,options',
  custom_cells:'table_id,row_id,column_id,value,linked_table,linked_row,linked_record'
};
function recycleSnapshot(db,owner,id,kind='records',tableId=null) {
  const batch=crypto.randomUUID(),source=kind==='records'?'records':customEntities[kind];
  const actions=[];
  const keep=(entity,where,...args)=>{
    const fields=recycleFields[entity].split(',').map(key=>"'"+key+"',"+key).join(',');
    actions.push(db.prepare(`INSERT INTO recycle_parts(owner,batch_id,entity,payload)
      SELECT owner,?,?,json_object(${fields}) FROM ${entity} WHERE owner=? AND (${where})
      AND EXISTS(SELECT 1 FROM recycle_entries WHERE owner=? AND id=?) ORDER BY rowid`).bind(batch,entity,owner,...args,owner,batch));
  };
  const filter=kind==='records'?" AND type NOT IN ('profile','diary','appearance')":kind==='table'?'':' AND table_id=?';
  actions.push(db.prepare(`INSERT INTO recycle_entries(owner,id,kind,title)
    SELECT owner,?,${kind==='records'?'type':"'"+kind+"'"},title FROM ${source} WHERE owner=? AND id=?${filter}`)
    .bind(batch,owner,id,...(kind==='records'||kind==='table'?[]:[tableId])));
  if (kind==='records') {
    keep('records',`id IN (WITH RECURSIVE tree(id) AS (
      SELECT ? UNION SELECT child.id FROM records child JOIN tree ON child.parent=tree.id
      WHERE child.owner=? AND child.type IN ('module','assignment','assessment','class','projectTask','gradeComponent'))
      SELECT id FROM tree) AND type NOT IN ('diary','profile','appearance')`,id,owner);
    const ids="(SELECT json_extract(payload,'$.id') FROM recycle_parts WHERE owner=? AND batch_id=? AND entity='records')";
    keep('completions','record_id IN '+ids,owner,batch);
    keep('note_versions','note_id IN '+ids,owner,batch);
    keep('custom_cells','linked_record IN '+ids,owner,batch);
  } else if (kind==='table') {
    keep(source,'id=?',id);
    for(const entity of ['custom_columns','custom_rows','custom_views','custom_cells']) keep(entity,'table_id=?',id);
  } else {
    keep(source,'table_id=? AND id=?',tableId,id);
    if (kind==='column') keep('custom_cells','table_id=? AND column_id=?',tableId,id);
    if (kind==='row') keep('custom_cells','(table_id=? AND row_id=?) OR (linked_table=? AND linked_row=?)',tableId,id,tableId,id);
  }
  return actions;
}
const clearExpiredBin=db=>db.prepare('DELETE FROM recycle_entries WHERE removed<=unixepoch()-2592000').run();
async function recycleAPI(request,url,db,owner){
  if (request.method==='GET') {
    const {results}=await db.prepare(`SELECT id,kind,title,removed,removed+2592000 AS expires FROM recycle_entries
      WHERE owner=? AND removed>unixepoch()-2592000 ORDER BY removed DESC,rowid DESC`).bind(owner).all();
    return json({items:results});
  }
  const id=url.searchParams.get('id');
  if (!idPattern.test(id)) return fail('Select a deleted item.');
  const remove=db.prepare('DELETE FROM recycle_entries WHERE owner=? AND id=?').bind(owner,id);
  if (request.method==='DELETE') {await remove.run();return json({ok:true});}
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  const inserts=Object.entries(recycleFields).map(([table,fields])=>{
    const values=fields.split(',').map(key=>"json_extract(payload,'$."+key+"')").join(',');
    // An incoming link may have been reassigned while the record was in the bin.
    const conflict=table==='custom_cells'?' ON CONFLICT(owner,table_id,row_id,column_id) DO NOTHING':'';
    return db.prepare(`INSERT INTO ${table}(owner,${fields}) SELECT owner,${values} FROM recycle_parts
      WHERE owner=? AND batch_id=? AND entity=? AND EXISTS(
        SELECT 1 FROM recycle_entries WHERE owner=? AND id=? AND removed>unixepoch()-2592000)
      ORDER BY rowid${conflict}`).bind(owner,id,table,owner,id);
  });
  try {
    const result=await db.batch([...inserts,remove]);
    return result.slice(0,-1).some(r=>r.meta.changes)?json({ok:true}):fail('This item expired or was already restored.',404);
  } catch {
    return fail('Restore any missing parent or linked item first. Existing records will not be overwritten.',409);
  }
}
async function discussionAPI(request,url,db,owner,email) {
  const id=url.searchParams.get('id');
  if (!idPattern.test(id)) return fail('Choose a share.');
  const scope=`WITH active AS (
    SELECT s.owner,s.recipient_email,r.title FROM section_shares s JOIN records r ON r.owner=s.owner AND r.id=s.record_id WHERE s.id=?
    UNION ALL SELECT s.owner,s.recipient_email,t.title FROM table_shares s JOIN custom_tables t ON t.owner=s.owner AND t.id=s.table_id WHERE s.id=?
  ), allowed AS (SELECT * FROM active WHERE owner=? OR recipient_email=?)`;
  const args=[id,id,owner,email];
  if (request.method==='POST') {
    const input=await request.json().catch(()=>null);
    const message=typeof input?.message==='string'?input.message.trim():'';
    if (!message || message.length>1600) return fail('Enter a comment of up to 1,600 characters.');
    const saved=await db.prepare(scope+` INSERT INTO share_comments(share_id,author,message)
      SELECT ?,?,? FROM allowed`).bind(...args,id,owner,message).run();
    if (!saved.meta.changes) return fail('Access has changed.',403);
  } else if (request.method==='DELETE') {
    const comment=Number(url.searchParams.get('comment'));
    if (!Number.isSafeInteger(comment)) return fail('Choose a comment.');
    await db.prepare(scope+' DELETE FROM share_comments WHERE share_id=? AND id=? AND author=? AND EXISTS(SELECT 1 FROM allowed)')
      .bind(...args,id,comment,owner).run();
  } else if (request.method!=='GET') return fail('Method unavailable.',405);
  const [context,comments]=await db.batch([
    db.prepare(scope+' SELECT title,CASE WHEN owner=? THEN recipient_email END AS recipient FROM allowed').bind(...args,owner),
    db.prepare(scope+` SELECT c.id,c.message,c.posted,c.author=? AS mine,
      CASE WHEN json_valid(p.body) THEN trim(json_extract(p.body,'$.first')||' '||coalesce(json_extract(p.body,'$.last'),'')) END AS name
      FROM share_comments c LEFT JOIN records p ON p.owner=c.author AND p.id=? AND p.type='profile'
      WHERE c.share_id=? AND EXISTS(SELECT 1 FROM allowed) ORDER BY c.id DESC LIMIT 100`).bind(...args,owner,profileRecordId,id)
  ]);
  if (!context.results.length) return fail('This item is no longer shared.',403);
  return json({...context.results[0],comments:comments.results.reverse()});
}
async function studentAPI(request,url,db,owner,email) {
  if (request.method!=='GET' && request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly.',403);
  if (url.pathname.endsWith('/recycle')) return recycleAPI(request,url,db,owner);
  if (url.pathname.endsWith('/comments')) return discussionAPI(request,url,db,owner,email);
  return semesterImportAPI(request,db,owner);
}
async function semesterImportAPI(request,db,owner){
  if (request.method!=='POST') return fail('Method unavailable.',405);
  const input=await request.json().catch(()=>null);
  if (!idPattern.test(input?.term) || !Array.isArray(input?.rows) || !input.rows.length || input.rows.length>250)
    return fail('Choose a semester and up to 250 rows.');
  const {results}=await db.prepare("SELECT id,title,format FROM records WHERE owner=? AND parent=? AND type='module'").bind(owner,input.term).all();
  const courses=new Map(results.map(row=>[row.id,row]));
  const rows=[];
  const clock=t=>typeof t==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  for (const row of input.rows) {
    const course=courses.get(row?.parent);
    if (!course || !['class','assignment','assessment'].includes(row.type)) return fail('Check the selected modules.');
    const weekly=row.type==='class';
    if (weekly && (!['Lecture','Lab','Seminar','Tutorial','Other'].includes(row.format) ||
        typeof row.weekday!=='string' || !/^[0-6]$/.test(row.weekday) || !clock(row.time) || !clock(row.end_time) || row.time>=row.end_time))
      return fail('Check the class days and times.');
    if (!weekly && (!validDate(row.date) || (row.time && !clock(row.time)))) return fail('Check the deadline dates and times.');
    const title=weekly?course.title:row.type==='assessment' && course.format==='MAP'?'Final exam':String(row.title || '').trim();
    if (!title || title.length>180) return fail('Check the item titles.');
    rows.push({id:crypto.randomUUID(),parent:course.id,type:row.type,title,date:weekly?null:row.date,time:row.time || null,
      end_time:weekly?row.end_time:null,weekday:weekly?row.weekday:null,format:weekly?row.format:null,location:String(row.location || '').trim().slice(0,180)});
  }
  // One insert for the reviewed rows. Reject the entire import if a parent has moved.
  const source=JSON.stringify(rows);
  const response=await db.prepare(`WITH incoming AS (
      SELECT value->>'id' AS id,value->>'parent' AS parent,value->>'type' AS type,value->>'title' AS title,
        value->>'date' AS date,value->>'time' AS time,value->>'end_time' AS end_time,value->>'weekday' AS weekday,
        value->>'format' AS format,value->>'location' AS location FROM json_each(?)
    ), eligible AS (
      SELECT i.* FROM incoming i JOIN records course ON course.owner=? AND course.type='module' AND course.parent=? AND course.id=i.parent
    )
    INSERT INTO records(owner,id,parent,type,title,date,time,end_time,weekday,format,location,repeat)
    SELECT ?,MIN(i.id),i.parent,i.type,i.title,i.date,i.time,i.end_time,i.weekday,i.format,i.location,'none'
    FROM eligible i WHERE (SELECT COUNT(*) FROM eligible)=? AND NOT EXISTS(
      SELECT 1 FROM records old WHERE old.owner=? AND old.parent=i.parent AND old.type=i.type
        AND lower(old.title)=lower(i.title) AND old.date IS i.date AND old.time IS i.time
        AND old.weekday IS i.weekday AND old.format IS i.format)
    GROUP BY i.parent,i.type,lower(i.title),i.date,i.time,i.weekday,i.format`).bind(source,owner,input.term,owner,rows.length,owner).run();
  return json({added:response.meta.changes});
}
