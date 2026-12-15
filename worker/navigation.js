const deskViews=new Set(['Today','Calendar','Timetable','Deadlines','Habits','Revision','Analytics','University','Projects','Notes','Diary','Tables','Sharing']);
const dialogStack=[];
let retiringDialog=false;
let freshDeskSession=false;
let lastLibraryView=null;
let pendingDeskLink;
let linkedTableRow;

function deskLinkFor(data) {
  const remote=data.selectDocument || data.jumpProject || data.receivedNote || data.receivedModule || data.receivedProject;
  if (remote?.startsWith('s-')) return {desk:'Sharing',share:remote.slice(2,38),item:remote.slice(39)};
  if (data.jumpModule || data.moduleDetails)
    return {desk:'University',module:data.jumpModule || data.moduleDetails,...(data.moduleItem?{item:data.moduleItem}:{})};
  if (data.jumpProject) return {desk:'Projects',project:data.jumpProject};
  if (data.openProjectNote || data.selectDocument)
    return {desk:data.selectDocument && view==='Diary'?'Diary':'Notes',document:data.openProjectNote || data.selectDocument};
  if (data.openProjectTable || data.tablePick || data.customJump)
    return {desk:'Tables',table:data.openProjectTable || data.tablePick || data.customJump,...(data.customJump?{row:data.id}:{})};
  if (data.openDate) return {desk:'Calendar',date:data.openDate};
  if (data.allTasks==='open') return {desk:'Today',tasks:'all'};
  if (data.openShared) return {desk:'Sharing',share:data.openShared,kind:data.shareKind};
  if (deskViews.has(data.view)) return {desk:data.view,...(data.academicFilter?{academic:data.academicFilter}:{})};
}

function middleClickDestination(event) {
  if (event.button!==1) return;
  const control=event.target.closest('button:not(:disabled)');
  if (!control) return;
  const destination=deskLinkFor(control.dataset);
  if (!destination) return;
  event.preventDefault();
  if (event.type==='auxclick') {
    const url=new URL(location.href);
    url.hash=new URLSearchParams(destination).toString();
    window.open(url.href,'_blank','noopener');
  }
}
document.addEventListener('mousedown',middleClickDestination);
document.addEventListener('auxclick',middleClickDestination);

function readDeskLink(hash) {
  const params=new URLSearchParams(hash.slice(1));
  const desk=params.get('desk');
  if (!deskViews.has(desk)) return;
  const id=key=>{
    const value=params.get(key) || '';
    return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)?value:'';
  };
  const date=params.get('date') || '';
  const calendarDate=/^\d{4}-\d{2}-\d{2}$/.test(date)?utc(date):null;
  return {desk,module:id('module'),item:id('item'),project:id('project'),document:id('document'),table:id('table'),row:id('row'),
    date:calendarDate && Number.isFinite(calendarDate.getTime()) && calendarDate.toISOString().slice(0,10)===date?date:'',
    tasks:params.get('tasks')==='all',academic:params.get('academic'),share:id('share'),kind:params.get('kind')};
}
function applyDeskLink(link) {
  if (!link || (workspaceOffline?.limited && !workspaceOffline.offlineViews.has(link.desk))) return;
  view=link.desk;
  showAllTasks=view==='Today' && link.tasks;
  if (view==='Projects' && byId(link.project)?.type==='project') {
    filters.activeProject=link.project;
    projectDetail=true;
  }
  if ((view==='Notes' && byId(link.document)?.type==='note') || (view==='Diary' && link.document)) {
    rememberLibraryDocument(link.document);
  }
  if (view==='Calendar' && link.date) {
    selected=link.date;
    month=selected.slice(0,7);
    filters.calendarLayout='week';
  }
  if (view==='Tables' && link.table) {
    selectCustomTable(link.table);
    linkedTableRow=link.row;
  }
  if (view==='Deadlines') focusAcademicDeadlines(link.academic);
  const module=byId(link.module);
  if (view==='University' && module?.type==='module') {
    filters.universitySemester=module.parent;
    return ()=>{
      const item=byId(link.item);
      moduleDetails(module.id,item?.parent===module.id?item.id:'');
    };
  }
  if (view==='Sharing' && link.share) return async ()=>{
    await loadSharing();
    if (view==='Sharing' && !document.querySelector('dialog[open]')) {
      const item=['note','project','table','module'].map(type=>sharedLookup(type,shareKey(link.share,link.item))).find(Boolean);
      if (item) openReceived(item); else openGrant(link.share,link.kind);
    }
  };
}

function focusCalendarToday() {
  selected=today;
  month=today.slice(0,7);
}
function rememberLibraryDocument(id) {
  activeDocumentId=id;
  documentDetail=true;
  writeTableDisplay('document/'+view,id);
}
function restoreLibraryDocument() {
  if (view!=='Notes' && view!=='Diary') return;
  const saved=readTableDisplay('document/'+view);
  if (typeof saved==='string') {
    activeDocumentId=saved;
    documentDetail=true;
  }
}
function resumeLibrary() {
  lastLibraryView=readTableDisplay('library-view');
  if (freshDeskSession && librarySections.includes(lastLibraryView)) view=lastLibraryView;
  if (!activeDocumentId) restoreLibraryDocument();
}

function currentDeskScreen() {
  return {
    view,showAllTasks,selected,month,calendarLayout:filters.calendarLayout,
    project:filters.activeProject,projectDetail,projectLayout:filters.projectLayout,
    document:activeDocumentId,documentDetail,
    semester:filters.universitySemester,timetableSemester:filters.semester,timetableLayout:filters.timetableLayout,deadlineSemester:filters.deadlineSemester
  };
}
function restoreDeskScreen(screen) {
  if (!deskViews.has(screen?.view)) return;
  if (view==='Diary' && screen.view!=='Diary') {
    clearDiaryKey();
    diaryLoaded=false;
  }
  view=screen.view;
  if (screen.view==='Analytics') {
    const remembered=readTableDisplay('analytics-semester');
    if (remembered==='all' || semesterChoices().some(({term})=>term.id===remembered)) filters.universitySemester=remembered;
  }
  showAllTasks=Boolean(screen.showAllTasks);
  selected=screen.selected || today;
  month=screen.month || selected.slice(0,7);
  filters.calendarLayout=screen.calendarLayout || 'month';
  filters.activeProject=screen.project || '';
  filters.projectLayout=screen.projectLayout || 'phases';
  projectDetail=Boolean(screen.projectDetail);
  activeDocumentId=screen.document || '';
  documentDetail=Boolean(screen.documentDetail);
  filters.universitySemester=screen.semester || '';
  filters.semester=screen.timetableSemester ?? null;
  filters.deadlineSemester=screen.deadlineSemester ?? null;
  if (screen.timetableLayout) filters.timetableLayout=screen.timetableLayout;
  openModuleId='';
}
function refreshDeskHistory() {
  if (ready) {
    const section=librarySections.includes(view)?view:null;
    if (section!==lastLibraryView) {
      lastLibraryView=section;
      writeTableDisplay('library-view',section);
    }
  }
  const state=history.state?.semesterDesk;
  if (!state) return;
  history.replaceState({semesterDesk:{...state,screen:currentDeskScreen()}},'');

}
function loadDeskDestination() {
  if (view==='Tables' || (view==='Projects' && projectDetail)) loadCustomData();
  if (workspaceOffline?.limited) return;
  if (view==='Diary') loadDiary();
  if (view==='Sharing') {loadSharing();if (sharingTab==='activity') void loadActivity();}
}
function changeDeskScreen(update) {
  const before=currentDeskScreen();
  const state=history.state?.semesterDesk;
  update();
  if (before.view==='Diary' && view!=='Diary') {
    if (diaryHasDrafts()) {
      restoreDeskScreen(before);
      void finishDiaryEdits(true).then(saved=>{
        if (saved && view==='Diary') changeDeskScreen(update);
      });
      return;
    }
    clearDiaryKey();
    diaryLoaded=false;
  }
  const next=currentDeskScreen();
  if (JSON.stringify(before)!==JSON.stringify(next)) {
    const entry={semesterDesk:{screen:next,previous:before}};
    if (state?.dialog) history.replaceState(entry,'');
    else history.pushState(entry,'');
  }
  render();
  if (before.view!==next.view) {
    window.scrollTo(0,0);
    loadDeskDestination();
  } else if (view==='Projects' && projectDetail && !before.projectDetail) loadDeskDestination();
}
function returnDeskScreen(matches,fallback) {
  const previous=history.state?.semesterDesk?.previous;
  if (previous && matches(previous)) history.back();
  else changeDeskScreen(fallback);
}
function topDeskDialog() {
  return dialogStack.findLast(dialog=>dialog.open);
}
function closeTopDeskDialog(top=topDeskDialog()) {
  if (!top) return false;
  if (typeof top.requestClose==='function') top.requestClose();
  else if (top.dispatchEvent(new Event('cancel',{cancelable:true}))) top.close();
  return true;
}
function trackDeskDialogs() {
  for (let index=dialogStack.length-1;index>=0;index--) {
    if (!dialogStack[index].open) dialogStack.splice(index,1);
  }
  const state=history.state?.semesterDesk;
  if (!state) return;
  if (dialogStack.length && !state.dialog && !retiringDialog) {
    history.pushState({semesterDesk:{...state,dialog:true}},'');
  } else if (!dialogStack.length && state.dialog && !retiringDialog) {
    retiringDialog=true;
    history.back();
  }
}
function outsideDialog(event,dialog) {
  if (!dialog || event.target!==dialog) return false;
  const box=dialog.getBoundingClientRect();
  return event.clientX<box.left || event.clientX>=box.right || event.clientY<box.top || event.clientY>=box.bottom;
}
function initializeLightDismiss() {
  let backdrop;
  document.addEventListener('pointerdown',event=>{
    if (event.button!==0 || !event.isPrimary) {backdrop=null;return;}
    const dialog=topDeskDialog();
    backdrop=outsideDialog(event,dialog)?dialog:null;
  },true);
  document.addEventListener('pointercancel',()=>{backdrop=null;},true);
  document.addEventListener('click',event=>{
    const dialog=topDeskDialog();
    if (backdrop===dialog && outsideDialog(event,dialog)) {
      backdrop=null;
      event.preventDefault();
      event.stopPropagation();
      closeTopDeskDialog(dialog);
      return;
    }
    backdrop=null;
    for (const popup of document.querySelectorAll('details.table-menu[open],.calendar-utils details[open]')) {
      if (!popup.contains(event.target)) popup.open=false;
    }
  },true);
}
function initializeDeskHistory() {
  pendingDeskLink=readDeskLink(location.hash);
  if (pendingDeskLink) history.replaceState(null,'',location.pathname+location.search);
  const state=history.state?.semesterDesk;
  freshDeskSession=!state?.screen;
  if (state && (!workspaceOffline?.limited || state.screen?.view==='Diary' ||
    workspaceOffline.offlineViews.has(state.screen?.view))) restoreDeskScreen(state.screen);
  if (view==='Calendar') focusCalendarToday();
  history.replaceState({semesterDesk:{screen:currentDeskScreen(),previous:state?.previous || null}},'');
  const watcher=new MutationObserver(changes=>{
    for (const {target} of changes) {
      if (target.open && !dialogStack.includes(target)) dialogStack.push(target);
    }
    trackDeskDialogs();
  });
  document.querySelectorAll('dialog').forEach(dialog=>watcher.observe(dialog,{attributes:true,attributeFilter:['open']}));
  initializeLightDismiss();
  window.addEventListener('popstate',async event=>{
    const incoming=event.state?.semesterDesk;
    if (!incoming) return;
    if (retiringDialog) {
      retiringDialog=false;
      trackDeskDialogs();
      refreshDeskHistory();
      return;
    }
    if (!incoming.dialog && closeTopDeskDialog()) {
      queueMicrotask(trackDeskDialogs);
      return;
    }
    if (view==='Diary' && incoming.screen.view!=='Diary' && diaryHasDrafts()) {
      const current=currentDeskScreen();
      if (!await finishDiaryEdits(true)) {
        history.pushState({semesterDesk:{screen:current,previous:incoming.screen}},'');
        return;
      }
    }
    if (incoming.dialog) history.replaceState({semesterDesk:{...incoming,dialog:false}},'');
    restoreDeskScreen(incoming.screen);
    render();
    loadDeskDestination();
  });
}
