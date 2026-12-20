// Received records stay out of the owner's record set, backups and offline queue.
const receivedCache=new Map(),receivedRequests=new Map(),receivedErrors=new Map();
const shareKey=(shareId,child='')=>'s-'+shareId+(child?'-'+child:'');
function sharedRecords(type) {
  if (!shareData || workspaceOffline?.limited) return [];
  const found=new Map();
  for (const row of shareData.incoming) {
    const direct=row.type===type;
    if (!direct && (row.child_type!==type || !shareBundleTypes.has(row.type))) continue;
    const source=direct?row.root_id || row.share_id:row.child_id;
    const key=row.sender_id+'/'+source;
    const previous=found.get(key);
    if (previous && (previous.permission==='editor' || row.permission!=='editor')) continue;
    const permission=row.permission==='editor' && shareEditorKinds.has(type)?'editor':'viewer';
    const id=shareKey(row.share_id,direct?'':source);
    const result={id,source,type,share_id:row.share_id,grant:row,permission,direct,
      title:direct?row.title:row.child_title,format:direct?row.format:row.child_format,
      parent:direct?null:row.child_parent,project_id:direct?null:row.child_project};
    if (!shareBundleTypes.has(type) && type!=='note') Object.assign(result,{
      date:row.date,time:row.time,weekday:row.weekday,end_time:row.end_time,location:row.location,
      repeat:row.repeat,body:row.child_body,format:row.child_format || result.format,assessmentFormat:row.module_format
    });
    found.set(key,result);
  }
  return [...found.values()];
}
const sharedLookup=(type,id)=>id?.startsWith('s-')?sharedRecords(type).find(row=>row.id===id):null;
function sharedSignature(item,full=false) {
  const role=item.permission==='editor'?'Can edit':'View only';
  const sender='Shared by '+senderLabel(item.grant);
  if (!full) return '<span class="shared-mark" data-role="'+item.permission+'" title="'+escape(sender+' · '+role)+'" role="img" aria-label="'+
    escape(sender+' · '+role)+'">'+deskIcon('sharing')+deskIcon(item.permission==='editor'?'pencil':'eye')+'</span>';
  return '<span class="origin-label origin-detail">'+deskIcon('sharing')+'<span>'+escape(sender)+'</span><span class="origin-role">'+role+'</span>'+
    discussionButton(item.share_id)+'</span>';
}
function sharedValue(item) {
  const data=receivedCache.get(item.share_id);
  if (!data) return;
  return item.direct?data.root || data:data.items?.find(child=>child.id===item.source);
}
function sharedPending(item) {
  const error=receivedErrors.get(item.share_id);
  if (!error) void fetchReceived(item);
  return error?'<p role="alert">'+escape(error)+' <button class="small" data-retry-received="'+item.share_id+'">Retry</button></p>':
    '<p role="status" class="pending">Opening '+escape(item.title)+'…</p>';
}
async function fetchReceived(item) {
  const id=item.share_id;
  if (receivedRequests.has(id)) return receivedRequests.get(id);
  const scope=inboxWorkspace;
  const kind=previewKind(item.grant.type);
  const promise=(async()=>{
    try {
      const result=await api('/shared-'+kind+'?id='+encodeURIComponent(id));
      if (inboxWorkspace!==scope || !shareData?.incoming.some(row=>row.share_id===id)) return;
      receivedErrors.delete(id);
      receivedCache.set(id,result);
      if (!sharedValue(item)) receivedErrors.set(id,'This item is no longer available.');
    } catch(error) {
      if (inboxWorkspace!==scope) return;
      receivedErrors.set(id,error.message);
    } finally {
      if (inboxWorkspace===scope) receivedRequests.delete(id);
    }
    if (scope!==inboxWorkspace) return;
    if (view==='Notes' && $('#note-preview [data-received-pending="'+id+'"]')) {
      $('#note-preview').innerHTML=documentEditor(selectedDocument(filteredNotes()));
      initializeDocumentEditor();
      workspaceOffline?.updateControls();
    }
    if (
        (view==='Projects' && projectDetail && filters.activeProject.startsWith('s-'+id)) ||
        (view==='Tables' && currentTable===item.id)) render();
  })();
  receivedRequests.set(id,promise);
  return promise;
}
function sharedNoteRecord(item) {
  const value=sharedValue(item);
  return value?{...item,title:value.title,body:value.body,parent:null,project_id:null,source:value.id}:null;
}
function sharedNoteReader(item) {
  const record=sharedNoteRecord(item);
  const back='<button type="button" class="desk-link document-back" data-document-list>Back to notes</button>';
  const context=sharedSignature(item,true);
  if (!record) return back+context+'<div data-received-pending="'+item.share_id+'">'+sharedPending(item)+'</div>';
  if (item.permission==='editor' && (receivedCache.get(item.share_id)?.permission==='editor'))
    return documentEditor(record,false,true);
  return back+'<h2 class="shared-read-title">'+escape(record.title)+'</h2>'+context+'<div class="document-read">'+sharedNoteBody(record.body)+'</div>';
}
function sharedProjectTasks(item) {
  const data=receivedCache.get(item.share_id);
  return data?data.items.filter(row=>row.type==='projectTask' && row.parent===item.source):
    shareData.incoming.filter(row=>row.share_id===item.share_id && row.child_type==='projectTask' &&
      (!row.child_parent || row.child_parent===item.source)).map(row=>({format:row.child_format,date:row.date}));
}
function receivedProject(item,list) {
  const remote=sharedValue(item);
  const back='<button type="button" class="desk-link detail-back" data-project-list>Back to projects</button>';
  if (!remote) return '<section class="panel project-summary">'+back+sharedPending(item)+'</section>';
  const data=receivedCache.get(item.share_id);
  const canEdit=item.permission==='editor' && data.permission==='editor';
  const tasks=sharedProjectTasks(item).sort((a,b)=>(a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
  const html=projectContent(remote,tasks,list,item);
  const template=document.createElement('template');
  template.innerHTML=html;
  const fragment=template.content;
  for (const control of fragment.querySelectorAll('[data-new],[data-share-record]')) control.remove();
  for (const button of fragment.querySelectorAll('[data-edit]')) {
    if (canEdit) {
      button.dataset.receivedEdit=item.id;
      button.dataset.remoteItem=button.dataset.edit;
      delete button.dataset.edit;
    } else if (button.matches('.board-card,.project-task-name')) {
      const span=document.createElement('div');
      span.className=button.className+' read-card';
      span.innerHTML=button.innerHTML;
      span.querySelector('svg')?.remove();
      button.replaceWith(span);
    } else button.remove();
  }
  for (const input of fragment.querySelectorAll('[data-check],[data-project-status]')) {
    const taskId=input.dataset.check || input.dataset.projectStatus;
    delete input.dataset.check;delete input.dataset.projectStatus;
    if (canEdit) {
      input.dataset.receivedStatus=item.id;
      input.dataset.remoteItem=taskId;
    } else if (input.tagName==='SELECT') input.replaceWith(document.createTextNode(input.selectedOptions[0].textContent));
    else input.disabled=true;
  }
  const notes=sharedRecords('note').filter(row=>data.items.some(note=>note.type==='note' && note.project_id===remote.id && note.id===row.source && row.grant.sender_id===item.grant.sender_id));
  return template.innerHTML+(notes.length?'<section class="panel project-resource-panel"><h2>'+deskIcon('Notes')+' Linked notes</h2>'+
    notes.map(note=>'<button class="project-resource-card" data-received-note="'+note.id+'">'+deskIcon('Notes')+escape(note.title)+'</button>').join('')+'</section>':'');
}
function tableChoices() {
  return [...customData.tables.map(item=>[item.id,item.title]),...sharedRecords('table').map(item=>
    [item.id,item.title+' · From '+senderLabel(item.grant)])];
}
function receivedTable(item) {
  const table=sharedValue(item);
  return '<section class="panel table-main"><div class="table-title-row"><h2>'+deskIcon('Tables')+
    '<span>'+escape(item.title)+'</span></h2>'+sharedSignature(item,true)+'</div>'+
    '<div class="table-select-row">'+select('customTable','Table',item.id,tableChoices())+'</div>'+
    (table?sharedTableMarkup(table):sharedPending(item))+'</section>';
}
function openReceived(item) {
  if (!item) return;
  if (!['note','project','table'].includes(item.type)) {
    if (item.type==='module' && !item.direct) return openReceivedModule(item);
    return openSharedPreview(item.share_id,previewKind(item.grant.type));
  }
  flushDocumentDrafts();
  if (![...documentDrafts.keys()].some(id=>id.startsWith('s-'+item.share_id))) receivedCache.delete(item.share_id);
  receivedErrors.delete(item.share_id);
  changeDeskScreen(()=>{
    if (item.type==='note') {
      view='Notes';noteQuery='';filters.noteModule=filters.noteProject='';rememberLibraryDocument(item.id);
    } else if (item.type==='project') {
      view='Projects';filters.activeProject=item.id;projectDetail=true;
    } else {view='Tables';selectCustomTable(item.id);}
  });
}
function openGrant(id,kind){
  const row=shareData?.incoming.find(r=>r.share_id===id);
  const target=row && sharedRecords(row.type).find(r=>r.share_id===id && r.direct);
  if (target && ['note','table','project'].includes(row.type)) return openReceived(target);
  return openSharedPreview(id,kind);
}
async function openReceivedModule(item) {
  openSharedPreview(item.share_id,'bundle',item.source);
}
function refreshReceivedViews(previousGrants) {
  if ($('#workspace-search').open) {searchEntries=searchIndex();filterWorkspaceSearch();}
  if (sharingTab==='activity' && view==='Sharing') void loadActivity();
  for (const id of receivedCache.keys()) {
    const row=shareData?.incoming.find(item=>item.share_id===id);
    const previous=previousGrants?.find(grant=>grant.share_id===id);
    const changed=row?.revision!==previous?.revision;
    const editing=[...documentDrafts.keys()].some(key=>key.startsWith('s-'+id)) ||
      (editorForm()?.dataset.documentForm.startsWith('s-'+id) && editorForm().contains(document.activeElement));
    if (!row || (receivedCache.get(id).permission || 'viewer')!==row.permission || (changed && !editing)) receivedCache.delete(id);
  }
  for (const id of documentDrafts.keys()) {
    if (id.startsWith('s-') && sharedLookup('note',id)?.permission!=='editor') {
      discardDocumentDraft(id);
      showSaveToast('Editing access ended. Unsent changes could not be saved.');
    }
  }
  if (editor.open && formRecord?.share_id && !shareData?.incoming.some(r=>r.share_id===formRecord.share_id && r.permission==='editor')) editor.close();
  if (view==='Notes') {
    const list=$('#note-results');
    if (!list) return;
    const notes=filteredNotes();
    list.innerHTML=documentPicker(notes);
    $('#note-count').textContent=notes.length+' '+(notes.length===1?'note':'notes');
    const current=selectedDocument(notes);
    const previous=editorForm()?.dataset.documentForm;
    if (!previous || previous!==current?.id || (current?.grant && (!sharedValue(current) || current.permission!=='editor'))) {
      captureDocumentDraft(undefined,false);
      $('#note-preview').innerHTML=documentEditor(current);
      initializeDocumentEditor();
      workspaceOffline?.updateControls();
    }
  } else if (['University','Tables','Projects','Today','Timetable','Deadlines','Revision','Calendar','Habits'].includes(view)) {
    if (!$('#content').contains(document.activeElement) || !document.activeElement.matches('input,textarea,[contenteditable=true]')) render();
  }
}
document.addEventListener('click',event=>{
  const data=event.target.closest('button')?.dataset || {};
  if (data.retryReceived) {receivedErrors.delete(data.retryReceived);render();}
  if (data.receivedNote && $('#shared-preview').open) $('#shared-preview').close();
  if (data.receivedNote) openReceived(sharedLookup('note',data.receivedNote));
  if (data.receivedProject) {
    if ($('#shared-preview').open) $('#shared-preview').close();
    openReceived(sharedLookup('project',data.receivedProject));
  }
  if (data.receivedModule) openReceived(sharedLookup('module',data.receivedModule));
  if (data.receivedEdit) {
    const item=sharedLookup('project',data.receivedEdit);
    const source=item && sharedValue(item);
    const task=source && (source.id===data.remoteItem?source:sharedProjectTasks(item).find(t=>t.id===data.remoteItem));
    if (task && item.permission==='editor') edit({...task,share_id:item.share_id,sharedProject:source});
  }
});
document.addEventListener('change',async event=>{
  const control=event.target;
  const item=sharedLookup('project',control.dataset.receivedStatus);
  if (!item || item.permission!=='editor') return;
  const task=sharedProjectTasks(item).find(t=>t.id===control.dataset.remoteItem);
  if (!task) return;
  control.disabled=true;
  try {
    const format=control.tagName==='SELECT'?control.value:control.checked?'done':'todo';
    await api('/shared-item',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:task.id,type:'projectTask',statusOnly:true,format,share_id:item.share_id})});
    task.format=format;
    if (view==='Projects' && filters.activeProject===item.id) render();
    showSaveToast('Task updated.');
    void loadSharing();
  } catch(error) {notice.textContent=error.message;render();}
});
function receivedAction(record) {
  return record.permission==='editor'?' data-edit-share="'+record.share_id+'" data-shared-item="'+record.source+'"':
    ' data-received-info="'+record.id+'" data-received-type="'+record.type+'"';
}
function receivedRow(record) {
  const subtitle=[record.direct?'':record.grant.title,label[record.type],record.date && dayLabel(record.date),
    record.time,record.location,record.type==='revision' && dataFor(record).confidence].filter(Boolean).join(' · ');
  return '<div class="row received-row"><div class="row-info"><strong>'+escape(record.title)+sharedSignature(record)+'</strong><small>'+
    escape(subtitle)+'</small>'+'</div>'+editButton(record)+'</div>';
}
document.addEventListener('click',event=>{
  const data=event.target.closest('button')?.dataset;
  if (!data?.receivedInfo) return;
  const item=sharedLookup(data.receivedType,data.receivedInfo);
  if (!item) return;
  openSharedPreview(item.share_id,'entry','',item.source);
});
function receivedTerm(share,term) {
  return !term || share.grant.type!=='semester' || share.grant.title===byId(term)?.title;
}
function receivedSemesterCards() {
  const semesters=sharedRecords('semester');
  return semesters.map(item=>'<section class="panel semester-summary academic-summary received-term">'+
    '<div class="semester-overview-head"><div class="semester-heading"><span class="card-icon">'+deskIcon('University')+
    '</span><div><h2>'+escape(item.title)+'</h2>'+sharedSignature(item)+'</div></div>'+
    '<button class="small" data-open-shared="'+item.share_id+'" data-share-kind="bundle">Open semester</button></div></section>').join('');
}
function receivedModuleCard(item) {
  const children=shareData.incoming.filter(row=>row.share_id===item.share_id && row.child_parent===item.source);
  const count=type=>children.filter(row=>row.child_type===type).length;
  return '<section class="panel module-card" data-module-format="'+escape(item.format)+'">'+
    '<div class="module-card-top"><span class="card-icon">'+deskIcon('University')+'</span>'+
    '<div class="module-card-tags"><span class="desk-chip">'+escape(item.format || 'Module')+'</span></div></div>'+
    '<h2>'+escape(item.title)+sharedSignature(item)+'</h2>'+
    '<div class="module-card-info">'+deskIcon('Calendar')+count('assessment')+' assessments · '+count('assignment')+' assignments</div>'+
    '<div class="module-card-footer"><button class="desk-link" data-received-module="'+item.id+'">Open module'+deskIcon('chevron')+'</button></div></section>';
}
const calendarItems=date=>itemsOn(date,[...(Array.isArray(records)?records:[]),...['task','assignment','assessment','projectTask','study'].flatMap(sharedRecords)]);
