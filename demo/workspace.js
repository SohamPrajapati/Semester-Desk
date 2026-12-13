function readDemoWorkspace() {
  try {
    const saved=localStorage.getItem(demoStateKey);
    if (saved) return JSON.parse(saved);
  } catch {}
  return sampleWorkspace(dateKey());
}

const demoData=readDemoWorkspace();
const demoInbox=sampleShares();
let demoSignups=[{id:demoId(95),email:'maya.chen@example.com',signedInAt:Math.floor(Date.now()/1000)-3600}];
let demoResetting=false;
const demoStorageButton=$('#sync-indicator');
function showDemoStorage(saved) {
  const title=saved?'Saved in this browser':'Stored in this tab only';
  demoStorageButton.hidden=false;
  demoStorageButton.title=title;
  demoStorageButton.dataset.sync=saved?'saved':'error';
  demoStorageButton.setAttribute('aria-label','Demo storage: '+title);
  demoStorageButton.innerHTML=deskIcon(saved?'cloud-saved':'cloud-error');
}
demoStorageButton.addEventListener('click',()=>{
  $('#sync-title').textContent=demoStorageButton.title;
  $('#sync-description').textContent=demoStorageButton.dataset.sync==='saved'?
    'Demo edits stay in this browser. Sign in to your live workspace to sync across devices.':
    'Browser storage is unavailable. Demo edits will be lost when you reload or close this tab.';
  $('#sync-dialog').showModal();
});

function saveDemoWorkspace() {
  if (demoResetting) return;
  try {
    localStorage.setItem(demoStateKey,JSON.stringify(demoData));
    showDemoStorage(true);
  } catch {
    showDemoStorage(false);
    $('.demo-banner span').textContent='Sample data. Edits stay in this tab until it closes or reloads.';
  }
}

function updateDemoItem(items,item) {
  const index=items.findIndex(saved=>saved.id===item.id);
  if (index===-1) items.push(item);
  else items[index]=item;
}

function writeDemoRecord(input) {
  if (input.mode==='rename') {
    demoData.records.find(record=>record.id===input.id).title=input.title.trim();
    return;
  }
  const fields=['id','type','title','parent','date','time','repeat','format','location','weekday','end_time','project_id','body'];
  const record=Object.fromEntries(fields.map(key=>[key,input[key] ?? null]));
  const parent=demoData.records.find(item=>item.id===record.parent);
  record.title=record.title?.trim();
  if (record.type==='class') record.title=parent.title;
  if (record.type==='assessment' && parent.format!=='MCA') record.title=parent.format==='MAP'?'Final exam':'Assessment';
  const previous=demoData.records.find(row=>row.id===record.id);
  if (previous?.type==='note' && (record.title!==previous.title || record.body!==previous.body)) {
    if (input.noteBase && (input.noteBase.title!==previous.title || input.noteBase.body!==(previous.body || '[]'))) throw Error('This note has changed.');
    const versions=(demoData.versions??={})[record.id]??=[];
    versions.unshift({title:previous.title,body:previous.body || '[]',saved_at:Math.floor(Date.now()/1000)});
    versions.length=Math.min(versions.length,30);
  }
  updateDemoItem(demoData.records,record);
}

function deleteDemoRecord(id) {
  if (demoData.versions) delete demoData.versions[id];
  const removed=new Set([id]);
  const children=new Set(['module','class','assignment','assessment','gradeComponent','projectTask']);
  function collect(parent) {
    for (const record of demoData.records) {
      if (record.parent!==parent || !children.has(record.type) || removed.has(record.id)) continue;
      removed.add(record.id);
      collect(record.id);
    }
  }
  collect(id);
  demoData.records=demoData.records.filter(record=>!removed.has(record.id)).map(record=>({
    ...record,parent:removed.has(record.parent)?null:record.parent,
    project_id:removed.has(record.project_id)?null:record.project_id
  }));
  demoData.completions=demoData.completions.filter(item=>!removed.has(item.record_id));
  const clearedColumns=new Set(demoData.table.columns.filter(column=>['module','project'].includes(column.kind)).map(column=>column.id));
  demoData.table.cells=demoData.table.cells.filter(cell=>!clearedColumns.has(cell.column_id) || !removed.has(cell.value));
}

const demoTableGroups={table:'tables',column:'columns',row:'rows',view:'views'};

function writeDemoCell(table,row,column,value) {
  table.cells=table.cells.filter(item=>item.row_id!==row.id || item.column_id!==column);
  if (value) table.cells.push({table_id:row.table_id,row_id:row.id,column_id:column,value});
}

function writeDemoTable(input) {
  const table=demoData.table;
  const {entity,id,table_id,column,value,options,values}=input;
  if (entity==='cell') {
    const row=table.rows.find(item=>item.id===id);
    if (column==='title') {
      if (!value.trim()) throw Error('Enter a row name.');
      row.title=value.trim();
    } else writeDemoCell(table,row,column,value);
    return;
  }
  const items=table[demoTableGroups[entity]];
  const before=items.find(item=>item.id===id);
  const item={...before,id,title:input.title.trim()};
  if (entity!=='table') item.table_id=table_id;
  if (entity==='column') Object.assign(item,{kind:input.kind || before?.kind,target_table:input.target_table || before?.target_table});
  if (entity==='view') item.options=options;
  updateDemoItem(items,item);
  if (entity==='row') {
    for (const field of table.columns.filter(field=>field.table_id===table_id)) {
      writeDemoCell(table,item,field.id,values?.[field.id]);
    }
  }
}

function deleteDemoTableItem(entity,id) {
  const table=demoData.table;
  const group=demoTableGroups[entity];
  const removedRows=new Set(table.rows.filter(row=>entity==='table'?row.table_id===id:entity==='row' && row.id===id).map(row=>row.id));
  const relations=new Set(table.columns.filter(column=>column.kind==='table').map(column=>column.id));
  table[group]=table[group].filter(item=>item.id!==id);
  if (entity==='table') {
    table.columns=table.columns.filter(column=>column.table_id!==id);
    table.rows=table.rows.filter(row=>row.table_id!==id);
    table.views=table.views.filter(view=>view.table_id!==id);
  }
  table.cells=table.cells.filter(cell=>!(entity==='table' && cell.table_id===id) &&
    !(entity==='column' && cell.column_id===id) && !removedRows.has(cell.row_id) &&
    !(relations.has(cell.column_id) && removedRows.has(cell.value)));
}

function updateDemoLayout({key,id,pin,target,side}) {
  const source=key.startsWith('table:')?demoData.table.rows.filter(row=>row.table_id===key.slice(6)):
    demoData.records.filter(record=>record.type===key);
  const previous=demoData.listLayouts[key] || {pinned:[],order:[]};
  const order=orderListByLayout(source,previous).map(item=>item.id);
  const pinned=new Set(previous.pinned.filter(item=>order.includes(item)));
  if (typeof pin==='boolean') {
    if (pin) pinned.add(id);
    else pinned.delete(id);
  } else {
    order.splice(order.indexOf(id),1);
    order.splice(order.indexOf(target)+Number(side==='after'),0,id);
  }
  const layout={order,pinned:[...pinned]};
  demoData.listLayouts[key]=layout;
  return {layout};
}

function writeDemoCompletion(input,minutesOnly) {
  const previous=demoData.completions.find(item=>item.record_id===input.id && item.occurrence===input.date);
  const minutes=minutesOnly?Math.min(1440,(previous?.minutes || 0)+10):null;
  demoData.completions=demoData.completions.filter(item=>item!==previous);
  if (minutesOnly || input.done) demoData.completions.push({record_id:input.id,occurrence:input.date,minutes});
  return {ok:true,minutes};
}

function readDemoRoute(path,id) {
  switch (path) {
    case '/':
      return {
        workspace:demoWorkspace,records:demoData.records.filter(record=>record.type!=='diary'),
        completions:demoData.completions,listLayouts:demoData.listLayouts,
        reminderMinutes:demoData.reminderMinutes,canManageSite:true
      };
    case '/account-signups':
      return {signups:demoSignups};
    case '/diary':
      return {entries:demoData.records.filter(record=>record.type==='diary'),encryption:null};
    case '/custom-data':
      return demoData.table;
    case '/note-versions':return {versions:demoData.versions?.[id] || []};
    case '/share-activity':return {events:demoData.events || [{actor:'Alex Rivera',title:'Check keyboard navigation',context:'Accessibility Review',changed_at:Math.floor(Date.now()/1000)-7200,kind:'projectTask'}]};
    case '/sharing':
      return {recipients:['alex.rivera@example.com','maya.chen@example.com'],incoming:demoInbox.incoming,outgoing:[],tables:demoData.table.tables};
    case '/shared-note':
    case '/shared-bundle':
      return demoInbox.previews[id];
  }
}

function updateDemoRoute(method,path,query,input) {
  if (method==='DELETE') {
    const id=query.get('id');
    if (path==='/record') deleteDemoRecord(id);
    else if (path==='/custom-data') deleteDemoTableItem(query.get('entity'),id);
    else return;
    return {ok:true};
  }
  if (method!=='PUT') return;
  switch (path) {
    case '/shared-item': {
      const note=demoInbox.previews[input.share_id];
      if (note?.permission!=='editor') throw Error('This item is view only.');
      const item=note.root?(note.root.id===input.id?note.root:note.items.find(row=>row.id===input.id)):note;
      if (!item || item.id!==input.id) throw Error('Item unavailable.');
      const events=demoData.events??=readDemoRoute('/share-activity').events;
      events.unshift({kind:input.type,title:input.title || item.title,actor:'You',context:note.root?.title || input.title,changed_at:Math.floor(Date.now()/1000)});
      events.length=Math.min(events.length,100);
      if (note.root) {
        if (input.statusOnly) item.format=input.format;
        else Object.assign(item,{title:input.title,body:input.body,format:input.format,date:input.date});
        if (item.type==='projectTask') Object.assign(demoInbox.incoming.find(row=>row.share_id===input.share_id),
          {child_title:item.title,child_format:item.format,date:item.date});
        demoData.sharedProject=note;
        demoInbox.incoming.find(row=>row.share_id===input.share_id).title=note.root.title;
        break;
      }
      if (input.noteBase.title!==note.title || input.noteBase.body!==note.body) throw Error('This note changed.');
      note.title=input.title.trim();
      note.body=input.body;
      demoData.sharedNote=note;
      demoInbox.incoming.find(item=>item.share_id===input.share_id).title=note.title;
      break;
    }
    case '/account-signups':
      demoSignups=demoSignups.filter(item=>!input.ids.includes(item.id));
      break;
    case '/record':
      writeDemoRecord(input);
      break;
    case '/project-status':
      demoData.records.find(item=>item.id===input.id).format=input.status;
      break;
    case '/completion':
    case '/habit-minutes':
      return writeDemoCompletion(input,path==='/habit-minutes');
    case '/custom-data':
      writeDemoTable(input);
      break;
    case '/list-layout':
      return updateDemoLayout(input);
    case '/reminders':
      demoData.reminderMinutes=input.minutes;
      return {minutes:input.minutes};
    default:
      return;
  }
  return {ok:true};
}

requestWorkspace=async (path,options)=>{
  const url=new URL(path || '/',location.origin);
  const method=options.method || 'GET';
  try {
    const result=method==='GET'?readDemoRoute(url.pathname,url.searchParams.get('id')):
      updateDemoRoute(method,url.pathname,url.searchParams,options.body?JSON.parse(options.body):null);
    if (!result) return Response.json({error:'This action needs a connected workspace.'},{status:404});
    if (method!=='GET') saveDemoWorkspace();
    return Response.json(result);
  } catch (error) {
    return Response.json({error:error.message},{status:400});
  }
};

saveDemoWorkspace();
$('#reset-demo').addEventListener('click',()=>{
  if (!confirm('Restore the sample workspace and clear your demo edits?')) return;
  demoResetting=true;
  for (const id of documentDrafts.keys()) discardDocumentDraft(id);
  try {
    const prefix='semester-desk-table-display-v1:'+encodeURIComponent(demoWorkspace)+'/';
    const keys=Object.keys(localStorage).filter(key=>key.startsWith(prefix));
    for (const key of [demoStateKey,'semester-desk-seen-shares:'+demoWorkspace,...keys]) localStorage.removeItem(key);
  } catch {}
  history.replaceState(null,'',location.pathname);
  location.reload();
});
