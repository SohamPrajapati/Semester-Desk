function validListKey(key) {
  return typeof key==='string' && (key==='note' || key==='diary' || (key.startsWith('table:') && idPattern.test(key.slice(6))));
}
const validLayoutId=id=>typeof id==='string' && (idPattern.test(id) || (id.startsWith('s-') && [38,75].includes(id.length) &&
  idPattern.test(id.slice(2,38)) && (id.length===38 || (id[38]==='-' && idPattern.test(id.slice(39))))));
function parseListLayout(raw) {
  try {
    const {pinned,order}=JSON.parse(raw);
    if ([pinned,order].every(ids=>Array.isArray(ids) && ids.every(validLayoutId) &&
      ids.length===new Set(ids).size)) return {pinned,order};
  } catch {}
  return null;
}
async function listLayoutAPI(request,url,db,owner,email) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open the workspace directly and try again.',403);
  const input=await request.json().catch(()=>null);
  const {key,id,target,side,pin}=input || {};
  if (!validListKey(key) || !validLayoutId(id)) return fail('Choose an item to move or pin.');
  const pinnedChange=typeof pin==='boolean' && (key==='note' || key==='diary');
  const move=(key==='note' || key.startsWith('table:')) && validLayoutId(target) &&
    id!==target && ['before','after'].includes(side);
  if (pinnedChange===move) return fail('Choose an item to move or pin.');
  const itemQuery=key.startsWith('table:')?
    db.prepare('SELECT id FROM custom_rows WHERE owner=? AND table_id=? ORDER BY rowid').bind(owner,key.slice(6)):
    db.prepare('SELECT id FROM records WHERE owner=? AND type=? ORDER BY '+(key==='diary'?'date DESC,rowid DESC':'rowid')).bind(owner,key);
  const query=db.prepare('SELECT layout FROM workspace_list_layouts WHERE owner=? AND list_key=?').bind(owner,key);
  for (let attempt=0;attempt<3;attempt++) {
    const [items,previous]=await db.batch([itemQuery,query]);
    const ids=new Set(items.results.map(item=>item.id));
    if (key==='note' && email) {
      const received=await db.prepare(`SELECT DISTINCT 's-'||scope.share_id||
        CASE WHEN scope.item=grant_row.record_id THEN '' ELSE '-'||scope.item END AS id
        FROM shared_record_scope scope JOIN section_shares grant_row ON grant_row.id=scope.share_id
        WHERE scope.kind='note' AND scope.recipient_email=? AND scope.owner<>?`).bind(email,owner).all();
      for (const row of received.results) ids.add(row.id);
    }
    if (!ids.has(id) || (move && !ids.has(target))) return fail('This item is unavailable.',404);
    const raw=previous.results[0]?.layout ?? null;
    const saved=parseListLayout(raw) || {pinned:[],order:[]};
    const pinned=new Set(saved.pinned.filter(savedId=>ids.has(savedId)));
    const order=saved.order.filter(savedId=>ids.has(savedId));
    if (pinnedChange) {
      if (pin) pinned.add(id);
      else pinned.delete(id);
    } else {
      if (pinned.has(id)!==pinned.has(target)) return fail('Move notes within their pinned or unpinned group.');
      for (const savedId of order) ids.delete(savedId);
      for (const remaining of ids) order.push(remaining);
      order.splice(order.indexOf(id),1);
      const index=order.indexOf(target);
      order.splice(index+Number(side==='after'),0,id);
    }
    const layout={pinned:[...pinned],order};
    const result=await db.prepare(`INSERT INTO workspace_list_layouts(owner,list_key,layout) VALUES (?,?,?)
      ON CONFLICT(owner,list_key) DO UPDATE SET layout=excluded.layout WHERE workspace_list_layouts.layout=?`)
      .bind(owner,key,JSON.stringify(layout),raw).run();
    if (result.meta.changes) return json({layout});
  }
  return fail('This list changed on another device. Reload the workspace and try again.',409);
}

function readShortcutLayout(raw) {
  try {
    const data=JSON.parse(raw);
    if (validShortcutPreferences(data) && idPattern.test(data.revision)) return data;
  } catch {}
  return null;
}
async function saveShortcutLayout(request,url,db,owner){
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly.',403);
  const input=await request.json().catch(()=>null);
  if (!validShortcutPreferences(input) || (input.revision!==null && !idPattern.test(input.revision)))
    return fail('Choose valid shortcuts without conflicts.');
  const shortcuts={revision:crypto.randomUUID(),letters:input.letters,bindings:input.bindings};
  const value=JSON.stringify(shortcuts);
  const write=input.revision
    ?db.prepare("UPDATE workspace_list_layouts SET layout=? WHERE owner=? AND list_key='shortcuts' AND json_extract(layout,'$.revision')=?")
      .bind(value,owner,input.revision)
    :db.prepare("INSERT OR IGNORE INTO workspace_list_layouts(owner,list_key,layout) VALUES (?,'shortcuts',?)").bind(owner,value);
  if (!(await write.run()).meta.changes) return fail('Your shortcuts changed on another device. Reload before editing.',409);
  return json({shortcuts});
}
