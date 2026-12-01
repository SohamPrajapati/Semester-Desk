const offlineRepeats=['none','daily','weekly'];
const offlineKinds=['task','assignment','projectTask','note'];
function offlineTaskFields(task,type) {
  if (!task || typeof task.title!=='string' || !task.title.trim() || task.title.trim().length>180
      || (!(type!=='assignment' && !task.date) && !validDate(task.date))) return null;
  const repeat=type==='task'?task.repeat:'none';
  const time=['task','assignment'].includes(type)?(task.time || null):null;
  const format=type==='projectTask'?task.format:null;
  if ((type==='task' && !task.date && (repeat!=='none' || time)) || !offlineRepeats.includes(repeat) || (time!==null && (typeof time!=='string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))
      || (type==='projectTask' && !['todo','doing','done'].includes(format))) return null;
  return {title:task.title.trim(),date:task.date || null,repeat,time,format};
}
function sameOfflineTask(a,b,type) {
  return a?.type===type && ['title','date','repeat','time','format'].every(key=>a[key]===b[key]);
}
function offlineNoteFields(note) {
  if (!note || typeof note.title!=='string' || !note.title.trim() || note.title.trim().length>180 ||
    typeof note.body!=='string' || note.body.length>80000) return null;
  const parent=note.parent || '', project_id=note.project_id || '';
  if ([parent,project_id].some(id=>id!=='' && (typeof id!=='string' || !idPattern.test(id)))) return null;
  try {if (!Array.isArray(JSON.parse(note.body))) return null;}
  catch {return null;}
  return {title:note.title.trim(),parent,project_id,body:note.body};
}
async function syncOfflineNote(db,owner,change) {
  const next=offlineNoteFields(change.next);
  const base=change.base===null?null:offlineNoteFields(change.base);
  if (!next || (change.base!==null && !base)) return fail('Enter valid note content.');
  const read=()=>db.prepare("SELECT title,COALESCE(parent,'') AS parent,COALESCE(project_id,'') AS project_id,COALESCE(NULLIF(body,''),'[]') AS body FROM records WHERE owner=? AND id=? AND type='note'")
    .bind(owner,change.id).first();
  const same=record=>record && Object.keys(next).every(key=>record[key]===next[key]);
  const current=await read();
  if (same(current)) return json({ok:true});
  const conflict=()=>fail('This note changed online. Compare both versions.',409);
  if (current && !base || !current && base) return conflict();
  for (const [id,type] of [[next.parent,'module'],[next.project_id,'project']]) {
    if (id && !await db.prepare('SELECT 1 FROM records WHERE owner=? AND id=? AND type=?').bind(owner,id,type).first())
      return conflict();
  }
  if (!base) {
    const result=await db.prepare(`INSERT INTO records(owner,id,type,title,parent,project_id,body,repeat)
      SELECT ?,?,'note',?,?,?,?, 'none'
      WHERE (? IS NULL OR EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type='module'))
        AND (? IS NULL OR EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type='project'))
      ON CONFLICT(owner,id) DO NOTHING`)
      .bind(owner,change.id,next.title,next.parent || null,next.project_id || null,next.body,
        next.parent || null,owner,next.parent,next.project_id || null,owner,next.project_id).run();
    return result.meta.changes || same(await read())?json({ok:true}):conflict();
  }
  const result=await putRecord(db,owner,{...next,id:change.id,type:'note',editing:true,noteBase:base});
  return result.ok || same(await read())?json({ok:true}):conflict();
}
async function offlineTasksAPI(request,url,env,identity) {
  const owner=identity.id;
  if (request.method==='GET') {
    const noteId=url.searchParams.get('note');
    const [tasks,checked,context,notes,reminders]=await env.DB.batch([
      env.DB.prepare(`SELECT id,type,title,date,repeat,time,format,parent,body FROM records
        WHERE owner=? AND type IN ('task','assignment','projectTask') ORDER BY rowid`).bind(owner),
      env.DB.prepare(`SELECT c.record_id,c.occurrence,c.minutes FROM completions c JOIN records r
        ON r.owner=c.owner AND r.id=c.record_id WHERE c.owner=? AND r.type IN ('task','assignment','habit')`).bind(owner),
      env.DB.prepare(`SELECT id,type,title,parent,format,date,repeat,time,location,weekday,end_time,project_id,body
        FROM records WHERE owner=? AND type IN
          ('semester','module','class','assessment','gradeComponent','project','study','revision','habit','profile','appearance')
        ORDER BY rowid`).bind(owner),
      env.DB.prepare(`SELECT id,type,title,parent,project_id,body,'none' AS repeat FROM records
        WHERE owner=? AND type='note' ORDER BY id=? DESC,rowid DESC LIMIT 101`).bind(owner,idPattern.test(noteId || '')?noteId:''),
      env.DB.prepare('SELECT minutes FROM reminder_settings WHERE owner=?').bind(owner)
    ]);
    const cached=[];
    const encoder=new TextEncoder();
    let budget=1000000;
    for (const note of notes.results.slice(0,100)) {
      const size=encoder.encode(JSON.stringify(note)).length;
      if (size>budget) break;
      cached.push(note);
      budget-=size;
    }
    const tables=await readCustomData(env.DB,owner);
    return json({
      workspace:owner,expiresAt:identity.expiresAt,snapshotVersion:2,
      tasks:[...tasks.results,...cached],checked:checked.results,context:context.results,
      reminderMinutes:reminders.results[0]?.minutes ?? 1440,partialNotes:cached.length<notes.results.length,
      customData:encoder.encode(JSON.stringify(tables)).length<=500000?tables:null
    });
  }
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const change=await request.json().catch(()=>null);
  if (!change || change.workspace!==owner) return fail('Sign in to the account that saved these edits.',403);
  const type=change.type ?? 'task';
  if (typeof change.id!=='string' || !idPattern.test(change.id) || !offlineKinds.includes(type)) return fail('Invalid item.');
  const db=env.DB;
  const conflict=()=>fail('This item changed online. Review the two versions before syncing.',409);
  if (type==='note') return change.kind==='note'?syncOfflineNote(db,owner,change):fail('Invalid note change.');
  if (change.kind==='task') {
    const next=offlineTaskFields(change.next,type);
    const base=change.base===null?null:offlineTaskFields(change.base,type);
    if (!next || (change.base!==null && !base) || (!base && type!=='task')) return fail('Invalid item fields.');
    const result=base
      ? await db.prepare('UPDATE records SET title=?,date=?,repeat=?,time=?,format=? WHERE owner=? AND id=? AND type=? AND title=? AND date IS ? AND repeat=? AND time IS ? AND format IS ?')
        .bind(next.title,next.date,next.repeat,next.time,next.format,owner,change.id,type,base.title,base.date,base.repeat,base.time,base.format).run()
      : await db.prepare("INSERT INTO records(owner,id,type,title,date,repeat,time) VALUES(?,?,'task',?,?,?,?) ON CONFLICT(owner,id) DO NOTHING")
        .bind(owner,change.id,next.title,next.date,next.repeat,next.time).run();
    if (result.meta.changes) return json({ok:true});
    const current=await db.prepare('SELECT type,title,date,repeat,time,format FROM records WHERE owner=? AND id=?').bind(owner,change.id).first();
    return sameOfflineTask(current,next,type) ? json({ok:true}) : conflict();
  }
  if (change.kind!=='check' || type==='projectTask' || typeof change.done!=='boolean' || (change.date!=='' && !validDate(change.date))) return fail('Invalid completion.');
  const base=offlineTaskFields(change.base,type);
  if (!base || !validOccurrence({...base,type},change.date)) return fail('Invalid occurrence.');
  const guard='EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type=? AND date IS ? AND repeat=?)';
  const args=[owner,change.id,type,base.date,base.repeat];
  if (change.done) {
    const result=await db.prepare(`INSERT INTO completions(owner,record_id,occurrence)
      SELECT ?,?,? WHERE ${guard} ON CONFLICT(owner,record_id,occurrence) DO NOTHING`).bind(owner,change.id,change.date,...args).run();
    if (result.meta.changes) return json({ok:true});
  } else {
    const result=await db.prepare(`DELETE FROM completions WHERE owner=? AND record_id=? AND occurrence=? AND ${guard}`)
      .bind(owner,change.id,change.date,...args).run();
    if (result.meta.changes) return json({ok:true});
  }
  const current=await db.prepare('SELECT type,date,repeat FROM records WHERE owner=? AND id=?').bind(owner,change.id).first();
  if (current?.type!==type || current.date!==base.date || current.repeat!==base.repeat) return conflict();
  const checked=await db.prepare('SELECT 1 FROM completions WHERE owner=? AND record_id=? AND occurrence=?')
    .bind(owner,change.id,change.date).first();
  return Boolean(checked)===change.done ? json({ok:true}) : conflict();
}
