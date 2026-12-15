const historyStamp=seconds=>new Date(seconds*1000).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'medium'});
let activityRows=null,activityError='';
function activityPanel(){
  const body=activityError?'<p role="alert">'+escape(activityError)+'</p>':!activityRows?'<p role="status">Loading changes…</p>':
    activityRows.map(row=>'<li class="activity-event"><span class="card-icon">'+deskIcon(shareIcon(row.kind))+'</span>'+
      '<div><strong>'+escape(row.actor)+'</strong> edited <strong>'+escape(row.title)+'</strong><small>'+
      escape([label[row.kind] || 'Table',row.context!==row.title && row.context,historyStamp(row.changed_at)].filter(Boolean).join(' · '))+
      '</small></div></li>').join('');
  return '<section class="panel" id="share-activity"><div class="section-head"><h2>'+deskIcon('clock')+
    ' Recent edits</h2><button class="desk-link" data-refresh-activity>Refresh</button></div>'+
    (activityRows?.length && !activityError?'<ol class="activity-list">'+body+'</ol>':body || '<p class="empty">Edits to items you share or receive will appear here.</p>')+'</section>';
}
async function loadActivity(){
  const scope=inboxWorkspace;
  activityError='';
  try {
    const data=await api('/share-activity');
    if (scope===inboxWorkspace) activityRows=data.events;
  } catch(error) {if (scope===inboxWorkspace) activityError=error.message;}
  if (view==='Sharing' && sharingTab==='activity' && $('#share-activity')) $('#share-activity').outerHTML=activityPanel();
}
let noteHistory;
async function openNoteHistory(id) {
  const note=byId(id);
  if (!note || note.type!=='note' || workspaceOffline?.limited) return;
  const dialog=$('#version-dialog'),content=$('#version-content');
  const current=noteHistory={id};
  content.innerHTML='<p class="pending" role="status">Loading versions…</p>';
  dialog.showModal();
  try {
    captureDocumentDraft(undefined,false);
    await saveDocument(id);
    if (documentDrafts.has(id) || workspaceOffline?.hasPending(id)) throw Error('Finish saving this note before opening history.');
    current.base=noteRecordFields(note);
    const {versions}=await api('/note-versions?id='+encodeURIComponent(id));
    if (noteHistory!==current || !dialog.open) return;
    current.versions=versions;
    if (!versions.length) {
      content.innerHTML='<p class="empty">No earlier versions yet. The last 30 saved changes to the title or text will appear here.</p>';
      return;
    }
    content.innerHTML='<p class="hint">Up to 30 previous versions. Restoring keeps the current version in history and preserves your links.</p>'+
      select('noteVersion','Before the change on','0',versions.map((row,i)=>[String(i),historyStamp(row.saved_at)+' · '+row.title]))+
      '<div id="version-text" class="document-read"></div><p role="alert" class="error" id="version-error"></p>'+
      '<div class="dialog-actions"><button type="button" class="primary" data-restore-version>Restore this version</button></div>';
    previewVersion(0);
  } catch(error) {if (noteHistory===current) content.textContent=error.message;}
}
function previewVersion(index) {
  const row=noteHistory.versions[index];
  noteHistory.selected=row;
  $('#version-text').innerHTML='<h3>'+escape(row.title)+'</h3>'+sharedNoteBody(row.body);
  $('#version-error').textContent='';
}
async function restoreNoteVersion(button) {
  const state=noteHistory;
  if (!state?.selected || workspaceOffline?.limited || button.disabled) return;
  const {base,id,selected:{title,body}}=state;
  button.disabled=true;
  try {
    if (documentDrafts.has(id) || documentWrites.has(id)) throw Error('Save any pending changes and reopen history.');
    // Use the server's note comparison, bypassing the offline queue for a deliberate restore.
    const response=await requestWorkspace('/record',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...base,type:'note',id,title,body,editing:true,noteBase:base})});
    if (!response.ok) throw Error(response.status===409?'This note changed. Reload the latest version before restoring.':'Could not restore this version. Please try again.');
    if (noteHistory===state) $('#version-dialog').close();
    if (!documentDrafts.has(id) && byId(id)) {
      editorForm(id)?.remove();
      Object.assign(byId(id),{title,body});
      if (view==='Notes') {noteQuery='';render();}
    }
    await load();
    document.dispatchEvent(new Event('semester-desk:changed'));
    showSaveToast('Version restored.');
  } catch(error) {
    if (state===noteHistory) $('#version-error').textContent=error.message;
    button.disabled=false;
  }
}
let searchResults=[],highlightedResult=0;
function searchIndex() {
  const types=[...shareRecordKinds,'table'];
  const rows=records.filter(row=>types.includes(row.type));
  const tables=customData?.tables || shareData?.tables || [];
  const all=[...rows,...tables.map(row=>({...row,type:'table'})),...types.flatMap(sharedRecords)];
  return all.map(row=>{
    const description=[label[row.type] || 'Table',row.grant?'Shared by '+senderLabel(row.grant):byId(row.parent)?.title,
      row.date && shortDay(row.date),row.format,row.location].filter(Boolean).join(' · ');
    const body=row.type==='note' && !row.grant?readRich(row.body).map(node=>richText(node)).join(' '):'';
    const extra=row.type==='module'?dataFor(row).code:'';
    return {row,description,index:[row.title,description,extra,body].join(' ').toLowerCase()};
  });
}
let searchEntries=[];
const recentKey=row=>row.type+'/'+row.id;
function recentMatches(){
  const stored=readTableDisplay('recent-search');
  const current=new Map(searchEntries.filter(({row})=>row.type!=='action').map(item=>[recentKey(item.row),item]));
  return Array.isArray(stored)?stored.map(key=>current.get(key)).filter(Boolean).slice(0,8):[];
}
document.querySelector('#clear-searches').addEventListener('click',()=>{
  writeTableDisplay('recent-search',null);
  filterWorkspaceSearch();
  $('#workspace-query').focus();
});
function filterWorkspaceSearch(){
  const query=$('#workspace-query').value.trim().toLowerCase();
  const phrase=query.replace(/^>/,'').trim(),tokens=phrase.split(/\s+/);
  const recent=query?[]:recentMatches();
  $('#search-group').hidden=!recent.length;
  const items=recent.length?recent:searchEntries.filter((item,index)=>{
    const action=item.row.type==='action';
    if (!query) return !action || index<4;
    return (!query.startsWith('>') || action) && tokens.every(word=>item.index.includes(word));
  });
  const rank=item=>item.row.title.toLowerCase().startsWith(phrase)?0:item.row.title.toLowerCase().includes(phrase)?1:2;
  if (query) items.sort((a,b)=>rank(a)-rank(b));
  searchResults=items.slice(0,60);
  $('#workspace-results').innerHTML=searchResults.map(({row,description},index)=>
    '<button type="button" class="workspace-result" id="match-'+index+'" data-workspace-result="'+index+'" role="option" aria-selected="false">'+
    '<span class="card-icon">'+deskIcon(row.type==='action'?'keyboard':shareIcon(row.type))+'</span><span><strong>'+escape(row.title)+'</strong><small>'+
    escape(description)+'</small></span>'+deskIcon('chevron')+'</button>').join('') || '<p class="empty">No results. Try a shorter search.</p>';
  $('#search-summary').textContent=recent.length?'On this device · Type > for actions':items.length>60?'Showing the first 60 matches. Type more to narrow the results.':'Private diary entries stay out of search.';
  highlightMatch(0);
}
function highlightMatch(index){
  const field=$('#workspace-query');
  field.removeAttribute('aria-activedescendant');
  if (!searchResults.length) return;
  $('#workspace-results [aria-selected=true]')?.setAttribute('aria-selected','false');
  highlightedResult=(index+searchResults.length)%searchResults.length;
  const selected=$('#match-'+highlightedResult);
  selected.setAttribute('aria-selected','true');
  field.setAttribute('aria-activedescendant',selected.id);
  selected.scrollIntoView({block:'nearest'});
}
function openWorkspaceSearch(){
  if (!ready || document.querySelector('dialog[open]')) return;
  const actions=deskKeys.actions();
  if (!workspaceOffline?.limited) actions.unshift({title:'Feedback & ideas',description:'Community board',run:()=>showIdeas().catch(studentProblem)},
    {title:'Customize Today',description:'Layout · reorder and hide boards',run:customizeToday});
  const analytics=actions.find(a=>a.title==='Go to Study analytics');
  if (analytics) analytics.description='University · semester progress and study time';
  searchEntries=[...actions.map(({title,description,run})=>({row:{type:'action',title,run},description,index:(title+' '+description).toLowerCase()})),...searchIndex()];
  $('#workspace-query').value='';
  $('#workspace-search').showModal();
  filterWorkspaceSearch();
  $('#workspace-query').focus();
}
function chooseMatch(index) {
  const item=searchResults[index]?.row;
  if (!item) return;
  $('#workspace-search').close();
  if (item.type==='action') return item.run();
  // Store only opaque item references in this account's browser scope. Re-resolve permissions on every search.
  const key=recentKey(item);
  writeTableDisplay('recent-search',[key,...recentMatches().map(({row})=>recentKey(row)).filter(id=>id!==key)].slice(0,8));
  if (item.grant) {
    if (['note','project','table','semester','module'].includes(item.type)) openReceived(item);
    else if (item.permission==='editor') openSharedEditor(item.share_id,item.source);
    else openSharedPreview(item.share_id,'entry','',item.source);
    return;
  }
  const id=item.id;
  changeDeskScreen(()=>{
    showAllTasks=false;projectDetail=false;
    if (item.type==='note') {
      view='Notes';noteQuery='';filters.noteModule=filters.noteProject='';rememberLibraryDocument(id);
    } else if (item.type==='table') {view='Tables';selectCustomTable(id);}
    else if (['project','projectTask'].includes(item.type)) {
      view='Projects';filters.activeProject=item.type==='project'?id:item.parent;projectDetail=true;
    } else if (['semester','module','assignment','assessment','class'].includes(item.type)) {
      view='University';
      filters.universitySemester=item.type==='semester'?id:item.type==='module'?item.parent:byId(item.parent)?.parent;
    } else if (item.type==='task') {view='Today';showAllTasks=true;}
    else if (item.type==='habit') view='Habits';
    else if (item.type==='revision') view='Revision';
    else {view='Calendar';selected=item.date;month=item.date.slice(0,7);}
  });
  if (view==='Diary') return;
  if (view==='University' && item.type!=='semester') moduleDetails(item.type==='module'?id:item.parent,id);
  else if (['task','habit','revision','study','projectTask'].includes(item.type) && !workspaceOffline?.limited) edit(item);
}
document.addEventListener('keydown',event=>{
  if (event.target.id!=='workspace-query' || event.isComposing) return;
  if (event.key==='Enter') {event.preventDefault();chooseMatch(highlightedResult);}
  if (['ArrowDown','ArrowUp'].includes(event.key)) {
    event.preventDefault();highlightMatch(highlightedResult+(event.key==='ArrowDown'?1:-1));
  }
});
document.addEventListener('input',event=>{if(event.target.id==='workspace-query') filterWorkspaceSearch();});
document.addEventListener('change',event=>{if(event.target.name==='noteVersion') previewVersion(event.target.value);});
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button) return;
  const data=button.dataset;
  if (data.noteHistory) openNoteHistory(data.noteHistory);
  if ('restoreVersion' in data) restoreNoteVersion(button);
  if ('refreshActivity' in data) loadActivity();
  if (button.id==='open-search') openWorkspaceSearch();
  if ('workspaceResult' in data) chooseMatch(Number(data.workspaceResult));
});
document.getElementById('version-dialog').addEventListener('close',()=>{
  noteHistory=null;
  document.getElementById('version-content').replaceChildren();
});
document.getElementById('workspace-search').addEventListener('close',()=>{
  searchEntries=[];searchResults=[];
  document.getElementById('workspace-results').replaceChildren();
});
