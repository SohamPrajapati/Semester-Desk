// Community discussions are deliberately separate from personal records and sharing grants.
async function feedbackAPI(request,url,db,owner,admin) {
  const id=Number(url.searchParams.get('id') || 0);
  const before=Number(url.searchParams.get('before') || Number.MAX_SAFE_INTEGER);
  if (![id,before].every(n=>Number.isSafeInteger(n) && n>=0)) return fail('Invalid discussion.');
  const fields='id,parent,author,message,posted,closed,owner=? AS mine';
  if (request.method==='GET') {
    const topic=id?await db.prepare('SELECT '+fields+' FROM feedback_posts WHERE id=? AND parent IS NULL').bind(owner,id).first():null;
    if (id && !topic) return fail('This idea is no longer available.',404);
    const filters={open:' AND p.closed=0',resolved:' AND p.closed=1',mine:' AND p.owner=?'};
    const filter=id?'':url.searchParams.get('filter');
    const clause=Object.hasOwn(filters,filter)?filters[filter]:'';
    const {results}=await db.prepare('SELECT '+fields+', (SELECT count(*) FROM feedback_posts r WHERE r.parent=p.id) AS replies FROM feedback_posts p WHERE parent IS ? AND id<?'+clause+' ORDER BY id DESC LIMIT 21')
      .bind(owner,id || null,before,...(filter==='mine'?[owner]:[])).all();
    return json({admin,topic,posts:results.slice(0,20),more:results.length>20});
  }
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly.',403);
  if (request.method==='DELETE') {
    const result=await db.prepare('DELETE FROM feedback_posts WHERE id=? AND (owner=? OR ?=1)').bind(id,owner,Number(admin)).run();
    return result.meta.changes?json({ok:true}):fail('You cannot remove this post.',403);
  }
  const input=await request.json().catch(()=>null);
  if (request.method==='PUT' && admin && typeof input?.closed==='boolean') {
    const result=await db.prepare('UPDATE feedback_posts SET closed=? WHERE id=? AND parent IS NULL').bind(Number(input.closed),id).run();
    return result.meta.changes?json({ok:true}):fail('This idea is no longer available.',404);
  }
  if (request.method!=='POST') return fail('Action unavailable.',403);
  const message=typeof input?.message==='string'?input.message.trim():'';
  if (!message || message.length>1200) return fail('Write between 1 and 1,200 characters.');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('semester-desk/ideas/'+owner));
  const author=admin?'Site admin':'Member '+Array.from(new Uint8Array(hash).slice(0,3),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
  const result=await db.prepare('INSERT INTO feedback_posts (parent,owner,author,message) SELECT ?,?,?,? WHERE (?=0 OR EXISTS (SELECT 1 FROM feedback_posts WHERE id=? AND parent IS NULL AND closed=0)) AND (SELECT COUNT(*) FROM feedback_posts WHERE owner=? AND posted>unixepoch()-60)<8')
    .bind(id || null,owner,author,message,id,id,owner).run();
  return result.meta.changes?json({ok:true}):fail('This discussion is closed or unavailable, or you posted too quickly. Refresh and try again.',409);
}
