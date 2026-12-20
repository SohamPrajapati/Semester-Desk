const statuses = [['todo','To do'],['doing','In progress'],['done','Done']];
const projectItem = record => record.type==='projectTask';
const projects = () => records.filter(record=>record.type==='project');
const optionsFor = (items,none) => [['',none],...items.map(item=>[item.id,item.title])];
let noteQuery = '';
let activeDocumentId='';
let documentDetail=false;
let projectDetail=false;
let diaryPromptIndex=0;
const diaryPrompts=['What gave you energy today?','What would you like to do differently tomorrow?','What is one thing you understand better now?'];
let diaryEntries = [];
let diaryLoaded = false;
let diaryRequest;

const projectPhases = project => dataFor(project).phases || [];
const projectViews = [['phases','Phases'],['board','Board'],['table','Table'],['timeline','Timeline']];
const projectDisclosures = new Map();
function projectDisclosure(key,open=false) {
  return ' data-project-disclosure="'+key+'"'+((projectDisclosures.get(key) ?? open)?' open':'');
}
document.addEventListener('toggle',event=>{
  const disclosure=event.target;
  if(disclosure.isConnected && disclosure.dataset.projectDisclosure)
    projectDisclosures.set(disclosure.dataset.projectDisclosure,disclosure.open);
},true);

function projectStats(project) {
  const tasks=project.grant?sharedProjectTasks(project):records.filter(record=>projectItem(record) && record.parent===project.id);
  const done=tasks.filter(task=>task.format==='done').length;
  const next=tasks.filter(task=>task.format!=='done' && task.date).map(task=>task.date).sort()[0];
  return {total:tasks.length,done,next,inProgress:tasks.some(task=>task.format==='doing')};
}
function projectOverview(list) {
  const summaries=list.map(project=>({project,...projectStats(project)}));
  const scope=filters.projectScope;
  const shown=summaries.filter(({project})=>scope==='all' || !project.grant && Boolean(project.parent)===(scope==='module'));
  const metrics=deskMetrics([
    ['Projects',list.length],['Open tasks',summaries.reduce((sum,p)=>sum+p.total-p.done,0)],
    ['Tasks done',summaries.reduce((sum,p)=>sum+p.done,0)]
  ]);
  return metrics+'<section class="panel project-overview"><div class="section-head"><h2>'+deskIcon('Projects')+' Your projects</h2>'+
    '<div class="project-modes project-scope" role="group" aria-label="Project type">'+
    [['all','All projects'],['personal','Personal'],['module','Module-linked']].map(([key,title])=>
      '<button type="button" class="small" data-project-scope="'+key+'" aria-pressed="'+String(scope===key)+'">'+title+'</button>'
    ).join('')+'</div></div>'+
    (shown.length?'<div class="project-library">'+shown.map(({project,total,done,next,inProgress})=>
      '<button type="button" class="project-tile" data-jump-project="'+project.id+'" aria-label="Open '+escape(project.title)+'">'+
      '<span class="project-tile-top"><span class="card-icon">'+deskIcon('Projects')+'</span>'+
      '<span class="project-tile-status" data-status="'+(total>0 && done===total?'done':inProgress?'doing':'todo')+'">'+
      (total>0 && done===total?'Done':inProgress?'In progress':'To do')+'</span></span>'+
      '<strong>'+escape(project.title)+(project.grant?sharedSignature(project):'')+'</strong><small>'+escape(project.grant?'Shared project':byId(project.parent)?.title || 'Personal project')+'</small>'+
      '<span class="project-tile-progress"><progress aria-label="Tasks complete" value="'+done+'" max="'+Math.max(1,total)+'"></progress>'+
      '<small>'+done+' of '+total+' done</small></span>'+
      '<span class="project-tile-footer"><span>'+deskIcon('Calendar')+(next?'Next due '+escape(shortDay(next)):'No open deadlines')+
      '</span>'+deskIcon('chevron')+'</span></button>'
    ).join('')+'</div>':'<p class="empty">No projects in this view.</p>')+'</section>';
}
function todayProject() {
  const candidates=projects().map(project=>({project,...projectStats(project)}))
    .filter(item=>item.total>item.done)
    .sort((a,b)=>Number(b.inProgress)-Number(a.inProgress)||(a.next || '9999').localeCompare(b.next || '9999'));
  const current=candidates[0];
  if (!current) return '';
  const {project,total,done,next}=current;
  return '<section class="panel today-project"><div class="section-head"><h2>'+deskIcon('Projects')+' Current project</h2>'+
    '<button type="button" class="desk-link" data-jump-project="'+project.id+'">Open project</button></div>'+
    '<div class="current-project-summary"><h3>'+escape(project.title)+'</h3>'+
    '<p class="hint">'+done+' of '+total+' tasks done'+(next?' · Next due '+escape(shortDay(next)):'')+'</p>'+
    '<progress aria-label="Project progress" value="'+done+'" max="'+total+'"></progress></div></section>';
}
function projectView() {
  const list = [...projects(),...sharedRecords('project')];
  const loose=sharedRecords('projectTask').filter(task=>task.direct);
  const individual=loose.length?'<section class="panel"><h2>Project tasks</h2>'+loose.map(receivedRow).join('')+'</section>':'';
  if (!list.length) return individual || '<section class="panel"><p class="empty">Create a project to start planning.</p></section>';
  const project=list.find(item=>item.id===filters.activeProject);
  if (projectDetail && project?.grant) return receivedProject(project,list);
  if (!projectDetail || project?.type!=='project') return projectOverview(list)+individual;
  const tasks = records.filter(record=>projectItem(record) && record.parent===project.id)
    .sort((a,b)=>(a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
  return projectContent(project,tasks,list);
}
function projectContent(project,tasks,list,shared=null) {
  const phases=projectPhases(project);
  const done=tasks.filter(task=>task.format==='done').length;
  const heading = '<section class="panel project-summary"><button type="button" class="desk-link detail-back" data-project-list>Back to projects</button><div class="project-toolbar">'+
    select('activeProject','Project',shared?.id || project.id,list.map(item=>[item.id,item.title+(item.grant?' · From '+senderLabel(item.grant):'')]))+(shared?sharedSignature(shared,true):'')+
    '<div class="module-actions"><button class="primary" data-new="projectTask" data-parent="'+project.id+'">+ Add task</button>'+
    '<button class="small" data-share-record="'+project.id+'">Share</button></div></div>'+
    '<div class="section-head"><div><h2>'+escape(project.title)+'</h2><p class="hint">'+done+' of '+tasks.length+' tasks done'+
    (!shared && project.parent?' · '+escape(byId(project.parent)?.title || ''):'')+'</p></div>'+
    '<div class="project-progress"><progress aria-label="Project progress" value="'+done+'" max="'+Math.max(1,tasks.length)+'"></progress>'+
    editButton(project)+'</div></div>'+
    '<div class="project-modes" role="group" aria-label="Project views">'+projectViews.map(([key,name])=>
      '<button type="button" class="small" data-project-mode="'+key+'" aria-pressed="'+String(filters.projectLayout===key)+'">'+name+'</button>'
    ).join('')+'</div></section>';
  const phaseName=task=>phases.find(phase=>phase.id===dataFor(task).phase)?.title;
  let content;
  if (filters.projectLayout==='phases') content=projectPhaseView(project,phases,tasks);
  else if (filters.projectLayout==='board') content=projectBoard(tasks,phaseName);
  else if (filters.projectLayout==='timeline') content='<section class="panel">'+projectTimeline(tasks)+'</section>';
  else content=projectTaskTable(project,tasks,phaseName,done);
  return heading+content+(shared?'':projectResources(project));
}
function projectTaskButton(task) {
  return '<button type="button" class="desk-link project-task-name" data-edit="'+task.id+'" aria-label="Edit '+escape(task.title)+'">'+escape(task.title)+'</button>';
}
function projectTaskTable(project,tasks,phaseName,done) {
  const rows=tasks.map(task=>[
    projectTaskButton(task),'<span class="project-table-phase">'+escape(phaseName(task) || 'Unassigned')+'</span>',
    task.date?'<time datetime="'+escape(task.date)+'">'+escape(shortDay(task.date))+'</time>':'<span class="hint">—</span>',
    '<div class="project-table-status" data-status="'+escape(task.format)+'">'+statusControl(task)+'</div>'
  ]);
  return '<section class="panel project-table"><div class="section-head"><div><h2>'+deskIcon('Tables')+' Project tasks</h2>'+
    '<p class="hint">'+done+' of '+tasks.length+' done</p></div><button type="button" class="small" data-new="projectTask" data-parent="'+
    project.id+'">Add task</button></div>'+
    (rows.length?table(['Task','Phase','Due date','Status'],rows,'Project tasks'):'<p class="empty">Add a task to start planning.</p>')+'</section>';
}
function projectResources(project) {
  const notes=arrangedList(records.filter(record=>record.type==='note' && record.project_id===project.id),'note');
  const tableData=customData || workspaceOffline?.savedTables;
  const relationColumns=new Set(tableData?.columns.filter(column=>column.kind==='project')
    .map(column=>column.table_id+'/'+column.id));
  const linkedRows=new Map();
  for (const cell of tableData?.cells || []) {
    if (cell.value!==project.id || !relationColumns.has(cell.table_id+'/'+cell.column_id)) continue;
    if (!linkedRows.has(cell.table_id)) linkedRows.set(cell.table_id,new Set());
    linkedRows.get(cell.table_id).add(cell.row_id);
  }
  const tables=(tableData?.tables || []).filter(item=>linkedRows.has(item.id));
  const card=(icon,title,detail,action,id)=>'<button type="button" class="project-resource-card" '+action+'="'+id+'">'+
    '<span class="card-icon">'+deskIcon(icon)+'</span><span class="project-resource-text"><strong>'+escape(title)+'</strong>'+
    '<small>'+escape(detail)+'</small></span>'+deskIcon('chevron')+'</button>';
  const noteCards=notes.map(note=>{
    const text=readRich(note.body).map(node=>richText(node)).join(' ').replace(/\s+/g,' ').trim();
    return card('Notes',note.title,text.length>110?text.slice(0,110)+'…':text || 'Open note','data-open-project-note',note.id);
  }).join('');
  const tableCards=tables.map(item=>{
    const count=linkedRows.get(item.id).size;
    return card('Tables',item.title,count+' linked '+(count===1?'row':'rows'),'data-open-project-table',item.id);
  }).join('');
  const tableEmpty=customError?'<p class="hint">Tables could not be loaded. <button type="button" class="desk-link" data-custom-retry>Retry</button></p>':
    !tableData?'<p class="hint">'+(workspaceOffline?.limited?'Reconnect to find linked tables.':'Loading linked tables…')+'</p>':
      '<p class="hint">Link a row to this project using a Project column in Library.</p>';
  return '<div class="project-resources">'+
    '<section class="panel project-resource-panel"><div class="section-head"><h2>'+deskIcon('Notes')+' Linked notes</h2>'+
    '<button type="button" class="small" data-new="note" data-project="'+project.id+'">Add note</button></div>'+
    (noteCards || '<p class="hint">Project notes will appear here.</p>')+'</section>'+
    '<section class="panel project-resource-panel"><div class="section-head"><h2>'+deskIcon('Tables')+' Linked tables</h2>'+
    '<button type="button" class="desk-link" data-view="Tables">Open Library</button></div>'+
    (tableCards || tableEmpty)+'</section></div>';
}
function projectPhaseView(project,phases,tasks) {
  const group=(title,id,items)=>{
    const complete=items.filter(item=>item.format==='done').length;
    const status=!items.length?'empty':complete===items.length?'done':complete || items.some(item=>item.format==='doing')?'doing':'todo';
    const next=items.find(item=>item.format!=='done' && item.date)?.date;
    const icon=status==='done'?'check':id?'phases':'Projects';
    return '<details class="phase-group" data-phase-status="'+status+'"'+projectDisclosure(project.id+'-'+(id || 'unassigned'),true)+
      '><summary><span class="phase-icon" aria-hidden="true">'+deskIcon(icon)+'</span><span class="phase-summary"><strong>'+escape(title)+'</strong>'+
      '<small>'+(items.length?complete+' of '+items.length+' done':'No tasks yet')+
      (next?' <span class="phase-next">Next due '+escape(shortDay(next))+'</span>':'')+'</small></span>'+
      '<span class="phase-progress">'+(items.length?'<progress aria-label="'+escape(title)+' progress" value="'+complete+
      '" max="'+items.length+'"></progress>':'')+'</span><span class="phase-expand" aria-hidden="true">'+deskIcon('chevron')+'</span></summary>'+
      '<div class="phase-content">'+
      items.map(item=>'<div class="row phase-task"><input type="checkbox" class="check" data-planned="true" data-check="'+item.id+
        '" data-date="'+(item.date || '')+'" aria-label="Complete '+escape(item.title)+'"'+(item.format==='done'?' checked':'')+
        '><div class="row-info">'+projectTaskButton(item)+(item.date?'<small>'+escape(dayLabel(item.date))+'</small>':'')+
        '</div>'+(item.format==='doing'?'<span class="desk-chip">In progress</span>':'')+'</div>').join('')+
      '<button type="button" class="desk-link phase-task-add" data-new="projectTask" data-parent="'+project.id+'" data-phase="'+id+
      '">'+deskIcon('add')+' Add task</button></div></details>';
  };
  const names=new Set(phases.map(phase=>phase.id));
  const unassigned=tasks.filter(task=>!names.has(dataFor(task).phase));
  return '<section class="panel project-phases"><div class="section-head"><h2>'+deskIcon('phases')+' Phases</h2>'+
    '<button type="button" class="small" data-edit="'+project.id+'">'+(phases.length?'Manage phases':'+ Add phase')+'</button></div>'+
    phases.map(phase=>group(phase.title,phase.id,tasks.filter(task=>dataFor(task).phase===phase.id))).join('')+
    (unassigned.length || !phases.length?group('Unassigned','',unassigned):'')+'</section>';
}
function projectTimeline(items) {
  const dated=items.filter(item=>item.date);
  if(!dated.length) return '<p class="empty">No dated items yet.</p>';
  return dated.map((item,i)=> (i===0 || dated[i-1].date!==item.date?'<h3 class="timeline-date">'+escape(dayLabel(item.date))+'</h3>':'')+
    '<div class="row"><div class="row-info"><strong>'+escape(item.title)+'</strong><small>'+
    escape(label[item.type]+' · '+(statuses.find(([key])=>key===item.format)?.[1] || 'To do'))+
    '</small></div>'+editButton(item)+'</div>').join('');
}
function projectBoard(items,phaseName) {
  return '<div class="project-board">'+statuses.map(([key,name])=>{
    const tasks=items.filter(item=>item.format===key);
    return '<section class="board-column" data-status="'+key+'"><h2><span class="board-status-dot"></span>'+name+
      ' <span class="desk-chip">'+tasks.length+'</span></h2>'+
      (tasks.length?tasks.map(item=>
        '<button type="button" class="board-card" data-edit="'+item.id+'" aria-label="Edit '+escape(item.title)+'">'+
        '<span class="board-card-title"><strong>'+escape(item.title)+'</strong>'+deskIcon('pencil')+'</span>'+
        '<span class="hint">'+escape([phaseName(item),item.date && dayLabel(item.date)].filter(Boolean).join(' · ') || 'No due date')+'</span></button>'
      ).join(''):'<p class="empty">No tasks</p>')+'</section>';
  }).join('')+'</div>';
}
function statusControl(item) {
  return '<select data-project-status="'+item.id+'" aria-label="Status for '+escape(item.title)+'">'
    +statuses.map(([key,name])=>'<option value="'+key+'"'+(key===item.format?' selected':'')+'>'+name+'</option>').join('')+'</select>';
}
function filteredNotes() {
  const query=noteQuery.trim().toLowerCase();
  return arrangedList(records.filter(record=>record.type==='note'
    && (!filters.noteModule || record.parent===filters.noteModule)
    && (!filters.noteProject || record.project_id===filters.noteProject)
    && (!query || [record.title,...readRich(record.body).map(node=>richText(node))].join(' ').toLowerCase().includes(query))).concat(filters.noteModule || filters.noteProject?[]:sharedRecords('note').filter(item=>
      !query || [item.title,senderLabel(item.grant)].join(' ').toLowerCase().includes(query))),'note');
}
function selectedDocument(entries) {
  return entries.find(entry=>entry.id===activeDocumentId) || entries[0];
}
function documentContext(record,dateFormatter=shortDay) {
  return [record.date && dateFormatter(record.date),byId(record.parent)?.title,byId(record.project_id)?.title]
    .filter(Boolean).map(escape).join(' · ');
}
function documentPicker(entries){
  const active=selectedDocument(entries)?.id;
  const key=view==='Diary'?'diary':'note';
  const pinned=new Set(listLayouts[key]?.pinned);
  const online=!workspaceOffline?.limited;
  const movable=online && key==='note' && entries.length>1;
  return entries.length?entries.map(record=>{
    const context=record.grant?'':documentContext(record);
    const isPinned=pinned.has(record.id);
    const diaryState=key==='diary'?'<span class="diary-entry-open" title="'+(record.locked?'Locked entry':'Unlocked entry')+'" aria-label="Diary entry '+(record.locked?'locked':'unlocked')+'">'+deskIcon(record.locked?'Diary':'DiaryOpen')+'</span>':'';
    return '<div class="document-list-item'+(record.grant?' received-document':'')+'" data-order-item="'+record.id+'" data-order-group="'+(isPinned?'pinned':'normal')+'">'+
      (movable?listMoveHandle(record):'')+
      '<button type="button" class="document-pick" data-select-document="'+record.id+
      '" aria-pressed="'+String(record.id===active)+'"><strong>'+diaryState+escape(record.title)+(record.grant?sharedSignature(record):'')+'</strong>'+
      (context?'<small>'+context+'</small>':'')+'</button>'+
      (online?'<button type="button" class="document-pin" data-list-pin aria-pressed="'+isPinned+'" aria-label="Pin '+escape(record.title)+
        '" title="'+(isPinned?'Unpin':'Pin to top')+'">'+deskIcon('pin')+'</button>':
        isPinned?'<span class="document-pin" title="Pinned">'+deskIcon('pin')+'</span>':'')+'</div>';
  }).join(''):'<p class="empty">No entries match.</p>';
}
const documentDrafts=new Map();
const documentWrites=new Map();
const documentErrors=new Map();
const documentTimers=new Map();
const documentBodyStates=new WeakMap();
function documentRecord(id,type) {
  if (type==='note' && id?.startsWith('s-')) {
    const item=sharedLookup('note',id);
    return item && sharedNoteRecord(item);
  }
  return type==='diary'?diaryEntries.find(entry=>entry.id===id):byId(id);
}
function noteRecordFields(record) {
  return {title:record.title,parent:record.parent || '',project_id:record.project_id || '',body:record.body || '[]'};
}
function documentFields(record) {
  return record.type==='diary'?{title:record.title,date:record.date,body:record.body || '[]',cipher:record.cipher || ''}:noteRecordFields(record);
}
function noteLinkSelect(name,title,value,items,blank,groupFor) {
  const groups=new Map();
  const option=(id,label)=>'<option value="'+escape(id)+'"'+(id===value?' selected':'')+'>'+escape(label)+'</option>';
  for (const item of items) {
    const group=groupFor(item);
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group).push(option(item.id,item.title));
  }
  return '<label>'+title+'<select name="'+name+'">'+option('',blank)+Array.from(groups,([group,list])=>
    '<optgroup label="'+escape(group)+'">'+list.join('')+'</optgroup>').join('')+'</select></label>';
}
const noteModuleSelect=(name,value,blank)=>noteLinkSelect(name,'Module',value,modules(),blank,
  module=>byId(module.parent)?.title || 'Modules');
const noteProjectSelect=(name,value,blank)=>noteLinkSelect(name,'Project',value,projects(),blank,
  project=>project.parent?'Module projects':'Personal projects');
function documentEditor(record,diary=false,shared=false) {
  if (record?.grant && !shared) return sharedNoteReader(record);
  if (!record) return '<p class="empty">'+(diary?'Write your first diary entry.':'Select or add a note.')+'</p>';
  if (diary && record.locked) return '<div class="diary-entry-unlock"><button type="button" class="desk-link document-back" data-document-list>Back to entries</button><div class="diary-lock-heading">'+deskIcon('Diary')+'<div><h2>Locked entry</h2><p>'+escape(record.date)+'</p></div></div><p class="hint">This entry title and text are encrypted. Enter its passphrase or saved recovery code. You can change the passphrase after unlocking.</p><form id="diary-unlock-form" data-entry="'+record.id+'">'+diaryPasswordField('Passphrase or recovery code','phrase','autocomplete="current-password"')+'<p class="hint" role="status" data-diary-unlock-status></p><p class="error" role="alert" data-diary-unlock-error></p><div class="module-actions"><button type="submit" class="primary">Unlock entry</button><button type="button" class="desk-link" data-delete-document="'+record.id+'">Delete entry</button></div></form></div>';
  const id=record.id;
  const draft=documentDrafts.get(id);
  const fields=draft?.value || documentFields(record);
  const error=documentErrors.get(id);
  const kind=diary?'entry':'note';
  const diarySecurity=diary&&!shared?(!record.protected
    ?'<button type="button" class="small diary-editor-lock" data-protect-diary-entry="'+id+'" aria-label="Lock this entry">'+deskIcon('Diary')+' Lock entry</button>'
    :(diaryKey?'<button type="button" class="small diary-editor-lock" data-lock-diary="all" aria-label="Lock open diary entries">'+deskIcon('Diary')+' Lock entries</button>':'')+
      (diaryKey?'<button type="button" class="small diary-editor-lock" data-remove-diary-lock="'+id+'" aria-label="Remove lock from this entry" title="Save this entry without encryption">'+deskIcon('DiaryOpen')+' Remove lock</button>':'')+
      (diaryKey && diaryEncryption && !hasDiaryRecovery()?'<button type="button" class="small diary-editor-lock" data-add-diary-recovery aria-label="Set up diary recovery">'+deskIcon('Diary')+' Recovery</button>':'')):
    '';
  return '<form class="note-editor" data-document-form="'+id+'" data-kind="'+record.type+'">'+
    '<div class="note-editor-head"><button type="button" class="desk-link document-back" data-document-list>Back to '+(diary?'entries':'notes')+'</button>'+
      '<label class="note-title"><span class="screen-reader">'+(diary?'Entry':'Note')+' title</span><input name="title" value="'+escape(fields.title)+'" maxlength="180" required></label>'+
      '<div class="note-head-actions">'+(!shared && !diary?'<button type="button" class="small note-share" data-share-record="'+id+'" aria-label="Share note" title="Share note">'+deskIcon('sharing')+'<span>Share</span></button>':'')+diarySecurity+
      '<button type="submit" class="primary note-save"'+(!draft || documentWrites.has(id) || error?.conflict?' disabled':'')+'>Save<span class="screen-reader"> '+kind+'</span></button></div></div>'+
    (shared?sharedSignature(record,true)+'<input type="hidden" name="parent"><input type="hidden" name="project_id">':diary?'<label class="diary-date">Entry date<input name="date" type="date" required value="'+escape(fields.date)+'"></label>':
      '<div class="note-links" role="group" aria-label="Note organization">'+
      noteModuleSelect('parent',fields.parent,'+ Module')+noteProjectSelect('project_id',fields.project_id,'+ Project')+'</div>')+
    editorMarkup(fields.body,diary?'diary-body':'note-body')+
    '<div class="note-footer"><span role="status" data-document-status></span>'+
      '<div class="note-footer-actions"><button type="button" class="desk-link" data-document-reload="'+id+'"'+
      (error?.conflict?'':' hidden')+'>Load latest</button>'+
      (shared?'':(diary?'':'<button type="button" class="desk-link" data-note-history="'+id+'">'+deskIcon('clock')+' History</button>')+
      '<button type="button" class="desk-link" data-delete-document="'+id+'">Delete '+kind+'</button>')+'</div></div></form>';
}
function editorForm(id) {
  return id ? $('[data-document-form="'+id+'"]') : $('[data-document-form]');
}
function statusForDocument(id) {
  const draft=documentDrafts.get(id);
  if (documentWrites.has(id)) return 'Saving…';
  if (draft && !draft.value.title) return 'Enter a title to save.';
  if (draft?.type==='diary' && !draft.value.date) return 'Enter a valid date to save.';
  const error=documentErrors.get(id);
  if (error) return error.message;
  if (draft) return 'Changes pending';
  return workspaceOffline?.hasPending(id)?'Saved on this device':'Saved';
}
function updateDocumentStatus(form) {
  if (!form) return;
  const id=form.dataset.documentForm;
  const draft=documentDrafts.get(id);
  const error=documentErrors.get(id);
  const button=form.querySelector('.note-save');
  const valid=Boolean(draft?.value.title) && form.checkValidity();
  button.disabled=!draft || !valid || documentWrites.has(id) || Boolean(error?.conflict);
  button.dataset.disabledReason=error?.conflict?'Load the latest version first.':documentWrites.has(id)?'Saving…':
    draft && !valid?'Complete the required fields.':'No unsaved changes.';
  const status=form.querySelector('[data-document-status]');
  const message=statusForDocument(id);
  if (status.textContent!==message) status.textContent=message;
  form.querySelector('[data-document-reload]').hidden=!error?.conflict;
}
function documentBodySignature(field) {
  return field.innerHTML+'|'+Array.from(field.querySelectorAll('input[type=checkbox]'),input=>input.checked?'1':'0').join('');
}
function initializeDocumentEditor() {
  const form=editorForm();
  if (!form) return;
  const field=form.querySelector('.rich-body');
  documentBodyStates.set(field,{signature:documentBodySignature(field),
    body:documentDrafts.get(form.dataset.documentForm)?.value.body || documentFields(documentRecord(form.dataset.documentForm,form.dataset.kind)).body});
  updateDocumentStatus(form);
}
function scheduleDocumentSave(id) {
  clearTimeout(documentTimers.get(id));
  documentTimers.delete(id);
  if (documentDrafts.has(id) && !documentErrors.get(id)?.conflict) {
    documentTimers.set(id,setTimeout(()=>saveDocument(id),750));
  }
}
function captureDocumentDraft(form=editorForm(),edited=true) {
  if (!form) return;
  const {documentForm:id,kind:type}=form.dataset;
  const record=documentRecord(id,type);
  if (!record) return;
  const existing=documentDrafts.get(id);
  const base=existing?.base || documentFields(record);
  const field=form.querySelector('.rich-body');
  const signature=documentBodySignature(field);
  const bodyState=documentBodyStates.get(field);
  const body=bodyState?.signature===signature?bodyState.body:JSON.stringify(Array.from(field.childNodes,node=>richNode(node)));
  const value={title:form.elements.title.value.trim(),body};
  if (type==='diary') {
    value.date=form.elements.date.value;
    value.cipher=base.cipher;
  } else {
    value.parent=form.elements.parent.value;
    value.project_id=form.elements.project_id.value;
  }
  if (!sameDocumentFields(base,value) || documentWrites.has(id)) {
    documentDrafts.set(id,{type,base,value});
    if (edited && !documentErrors.get(id)?.conflict) documentErrors.delete(id);
  } else {
    documentDrafts.delete(id);
    documentErrors.delete(id);
  }
  updateDocumentStatus(form);
  if (edited) scheduleDocumentSave(id);
}
function sameDocumentFields(a,b) {
  return Object.keys(a).every(key=>key==='cipher' || a[key]===b[key]);
}
function refreshDocumentList(type) {
  const list=type==='diary'?$('#diary-results'):$('#note-results');
  if (!list || list.contains(document.activeElement)) return;
  list.innerHTML=documentPicker(type==='diary'?arrangedList(diaryEntries.filter(entry=>!entry.unreadable),'diary'):filteredNotes());
}
function saveDocument(id) {
  clearTimeout(documentTimers.get(id));
  documentTimers.delete(id);
  if (documentWrites.has(id)) return documentWrites.get(id);
  const draft=documentDrafts.get(id);
  if (!draft || !draft.value.title || documentErrors.get(id)?.conflict) return;
  const {type,base,value}=draft;
  const record=documentRecord(id,type);
  if (!record || (type==='diary' && !value.date)) return;
  const payload={...record,...value,editing:true};
  const operation=(async()=>{
    try {
      if (type==='diary') {
        payload.diaryBase=base;
        const saved=await saveDiaryForm(payload);
        value.cipher=saved.cipher || '';
      } else {
        if (record.grant) {
          if (record.permission!=='editor' || workspaceOffline?.limited) throw Error('Reconnect and check editing access.');
          await api('/shared-item',{method:'PUT',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({id:record.source,type:'note',share_id:record.share_id,title:value.title,body:value.body,noteBase:base})});
          const saved=sharedValue(record);
          if (saved) Object.assign(saved,{title:value.title,body:value.body});
          for (const row of shareData?.incoming || []) if (row.share_id===record.share_id) {
            if (record.direct) row.title=value.title;
            if (row.child_id===record.source) row.child_title=value.title;
          }
        } else await api('/record',{method:'PUT',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...payload,noteBase:base})});
      }
      const current=documentRecord(id,type);
      if (current) Object.assign(current,value);
      const latest=documentDrafts.get(id);
      if (latest && !sameDocumentFields(value,latest.value)) {
        if (type==='diary') latest.value.cipher=value.cipher;
        documentDrafts.set(id,{type,base:value,value:latest.value});
      } else {
        documentDrafts.delete(id);
      }
      documentErrors.delete(id);
      refreshDocumentList(type);
      return true;
    } catch(error) {
      if (!documentDrafts.has(id)) return;
      const disconnected=type==='diary' && Boolean(workspaceOffline?.limited);
      documentErrors.set(id,{conflict:error.status===409,disconnected,message:
        disconnected?'Reconnect to save. Keep this tab open.':
          error.status===401?'Sign in to save. Keep this tab open.':error.message});
    } finally {
      documentWrites.delete(id);
      updateDocumentStatus(editorForm(id));
      if (documentDrafts.has(id) && !documentErrors.has(id)) scheduleDocumentSave(id);
    }
  })();
  documentWrites.set(id,operation);
  updateDocumentStatus(editorForm(id));
  return operation;
}
function discardDocumentDraft(id) {
  clearTimeout(documentTimers.get(id));
  documentTimers.delete(id);
  documentDrafts.delete(id);
  documentErrors.delete(id);
}
function flushDocumentDrafts() {
  captureDocumentDraft(undefined,false);
  for (const id of documentTimers.keys()) saveDocument(id);
}
function diaryHasDrafts() {
  captureDocumentDraft(undefined,false);
  return [...documentDrafts.values()].some(draft=>draft.type==='diary');
}
async function finishDiaryEdits(discardOnFailure=false) {
  captureDocumentDraft(undefined,false);
  const ids=[...documentDrafts].filter(([,draft])=>draft.type==='diary').map(([id])=>id);
  await Promise.all(ids.map(async id=>{
    await saveDocument(id);
    if (documentDrafts.has(id) && !documentErrors.has(id)) await saveDocument(id);
  }));
  const unsaved=ids.filter(id=>documentDrafts.has(id));
  if (!unsaved.length) return true;
  if (!discardOnFailure || !confirm('Some diary changes could not be saved. Discard those changes?')) return false;
  unsaved.forEach(discardDocumentDraft);
  return true;
}
function documentInput(event) {
  const form=event.target.closest('[data-document-form]');
  if (form && !event.isComposing) captureDocumentDraft(form);
}
document.addEventListener('input',documentInput);
document.addEventListener('compositionend',documentInput);
document.addEventListener('change',event=>{
  if (event.target.matches('select,input[type=date],input[type=checkbox]')) documentInput(event);
});
document.addEventListener('visibilitychange',()=>{
  if (document.visibilityState==='hidden') flushDocumentDrafts();
});
window.addEventListener('online',()=>{
  for (const [id,draft] of documentDrafts) if (draft.type==='diary') scheduleDocumentSave(id);
});
window.addEventListener('beforeunload',event=>{
  flushDocumentDrafts();
  if (documentDrafts.size || documentWrites.size) {event.preventDefault();event.returnValue='';}
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if (!form.matches('[data-document-form]')) return;
  event.preventDefault();
  captureDocumentDraft(form,false);
  const id=form.dataset.documentForm;
  const message=documentDrafts.get(id)?.type==='diary'?'Diary entry saved.':'Note saved.';
  if (await saveDocument(id) && !documentDrafts.has(id)) {
    showSaveToast(message,id);
  }
});
function notesView() {
  const notes=filteredNotes();
  return '<div class="document-workspace" data-document-detail="'+String(documentDetail && Boolean(notes.length))+'">'+
    '<section class="panel" data-document-list-pane><div class="section-head"><h2>Notes</h2>'+
    '<span id="note-count" class="hint">'+notes.length+' '+(notes.length===1?'note':'notes')+'</span></div>'+
    (workspaceOffline?.limited?'<p class="hint">'+(workspaceOffline.partialNotes
      ?'Showing the notes saved on this device. Reconnect for the full list.':'Notes saved on this device')+'</p>':'')+
    '<label class="desk-search">'+deskIcon('search')+'<span class="screen-reader">Search notes</span><input id="note-query" type="search" placeholder="Search notes" value="'+escape(noteQuery)+'"></label>'+
    '<div class="note-filters" role="group" aria-label="Note filters">'+
    noteModuleSelect('noteModule',filters.noteModule,'All modules')+noteProjectSelect('noteProject',filters.noteProject,'All projects')+
    '</div><div id="note-results" data-order-scope="note">'+documentPicker(notes)+'</div></section>'+
    '<section class="panel document-reader" id="note-preview" data-document-reader>'+documentEditor(selectedDocument(notes))+'</section></div>';
}
function diaryView() {
  if (!diaryLoaded) return '<section class="panel"><p class="pending">Loading diary…</p></section>';
  const entries=arrangedList(diaryEntries.filter(entry=>!entry.unreadable),'diary');
  const activeEntry=selectedDocument(entries);
  const prompt='<div class="diary-prompt"><h3>Reflection prompt</h3><p>'+diaryPrompts[diaryPromptIndex]+'</p>'+
    '<button type="button" class="desk-link" data-diary-prompt>Another prompt</button></div>';
  return '<div class="document-workspace" data-document-detail="'+String(documentDetail && Boolean(entries.length))+'">'+
    '<section class="panel" data-document-list-pane>'+prompt+'<div class="diary-list-head"><h2>Entries</h2>'+diaryProtectionPanel()+'</div>'+
    (entries.length!==diaryEntries.length?'<p class="error">An entry could not be unlocked. Its saved copy is intact.</p>':'')+
    '<div id="diary-results" data-order-scope="diary">'+documentPicker(entries)+'</div></section><section class="panel document-reader" data-document-reader>'+
    documentEditor(activeEntry,true)+'</section></div>';
}
async function loadDiary() {
  if (diaryRequest) return diaryRequest;
  diaryRequest = (async()=>{
    try {
      const data=await api('/diary');
      if (view!=='Diary') return;
      const key=diaryKey;
      const settings=data.encryption;
      if (!Array.isArray(data?.entries)) throw Error('Diary returned an unexpected data format. Reload and try again.');
      const entries=settings && key ? await Promise.all(data.entries.map(entry=>String(entry.body||'').startsWith('v1.')?decryptDiaryEntry(key,entry):entry)) :
        data.entries.map(entry=>String(entry.body||'').startsWith('v1.')?{...entry,publicTitle:entry.title,title:'Locked entry',body:null,cipher:entry.body,protected:true,locked:true}:entry);
      if (view!=='Diary' || (settings && diaryKey!==key)) return;
      diaryEncryption=settings;
      plainDiaryVersion=data.version;
      diaryEntries=entries;
      diaryLoaded=true;
      notice.textContent='';
      render();
    } catch {
      // Keep the existing loading state on a failed request; the next normal reload retries it.
    }
  })();
  try { await diaryRequest; }
  finally { diaryRequest=null; }
}
async function setProjectStatus(id,status) {
  await api('/project-status',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,status})});
  const item = byId(id);
  if (item) item.format=status;
}
