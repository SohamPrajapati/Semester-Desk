workspaceOffline=(()=>{
  const layout=$('.layout');
  const fromCache=layout.hasAttribute('data-cached-shell');
  const workspace=layout.dataset.workspace || (fromCache && offlineDevice.read()?.workspace);
  const legacyViews=new Set(['Today','Calendar','Deadlines','Projects','Notes']);
  const offlineViews=new Set([...legacyViews,'University','Analytics','Timetable','Habits','Revision','Tables']);
  const noteFields=[['title','Title'],['body','Note content'],['parent','Module'],['project_id','Project']];
  const fields=[['title','Name'],['date','Due date'],['time','Time'],['repeat','Repeat'],['format','Status']];
  const indicator=$('#sync-indicator');
  const dialog=$('#sync-dialog');
  let limited=fromCache || navigator.onLine===false;
  let syncing, refreshRequested=false, locked=false, failed=false, mismatch=false, reloadAfterSync=false;

  function state() {
    const data=offlineDevice.read();
    return data && data.workspace===workspace ? data : null;
  }
  function available() {
    const data=state();
    return !locked && data && data.expiresAt*1000>Date.now();
  }
  function projection(data) {
    const cached=state();
    const base=data ? {tasks:data.records,checked:data.completions,queue:cached?.queue || []} : cached;
    const {tasks,checked}=offlineDevice.applyChanges(base);
    return {
      workspace:data?.workspace || cached?.workspace,
      records:[...tasks.values(),...(data?[]:cached.context || [])],
      completions:[...checked.values()],
      canManageSite:data?.canManageSite,listLayouts:data?.listLayouts,
      accountEmail:data?.accountEmail,reminderMinutes:data?.reminderMinutes ?? cached?.reminderMinutes ?? 0
    };
  }
  async function readWorkspace(fetchWorkspace) {
    if (limited && navigator.onLine===false) {
      if (available()) return projection();
      throw Error('Connect to load your workspace.');
    }
    try {
      const data=await fetchWorkspace();
      if (workspace && data.workspace && data.workspace!==workspace)
        throw Object.assign(Error('Your account changed. Reopen Semester Desk.'),{status:403});
      limited=navigator.onLine===false;
      locked=false;
      return state()?.queue.length ? projection(data) : data;
    } catch (error) {
      if ([401,403].includes(error.status)) {
        locked=true;
        limited=true;
      } else if (error.status===undefined) limited=true;
      if (limited && available()) return projection();
      throw error;
    }
  }
  function changeFor(path,options) {
    if (options.method!=='PUT' || !['/record','/project-status','/completion'].includes(path)) return null;
    const payload=JSON.parse(options.body);
    const original=byId(payload.id);
    const type=original?.type || payload.type;
    if (type==='note' && path==='/record') {
      const next=noteRecordFields(payload);
      if (!next.title || next.body.length>80000) throw Error('Enter a title and shorten this note if needed.');
      return {kind:'note',id:payload.id,type,next,base:original?payload.noteBase || noteRecordFields(original):null};
    }
    if (!offlineDevice.types.has(type) || (path!=='/record' && !original) || (!original && type!=='task')) return null;
    const base=original ? offlineDevice.taskFields(original) : null;
    if (path==='/completion') return {kind:'check',id:payload.id,type,base,date:payload.date,done:payload.done};
    const next=path==='/project-status' ? {...base,format:payload.status} : offlineDevice.taskFields(payload,type);
    if (!next.title) throw Error('Enter a name for this item.');
    return {kind:'task',id:payload.id,type,base,next};
  }
  function queueWrite(path,options,disconnected=false) {
    if (disconnected) limited=true;
    if (!options.method || options.method==='GET') return false;
    if (!limited && !state()?.queue.length) return false;
    const change=changeFor(path,options);
    if (!change) {
      if (limited) throw Error('This change requires a connection.');
      return false;
    }
    const data=state();
    if (!limited && !data?.queue.some(entry=>entry.id===change.id)) return false;
    if (!available()) throw Error('Connect and sign in to save this change.');
    if (path==='/record' && ['assignment','projectTask'].includes(change.type)) {
      const previous=dataFor(byId(change.id));
      const next=dataFor(JSON.parse(options.body));
      if (['estimate','phase'].some(field=>(previous[field] ?? null)!==(next[field] ?? null))) {
        throw Error(limited?'Reconnect to save phase or estimate changes.':'Sync the pending edits to this task before changing its phase or estimate.');
      }
    }
    try {
      offlineDevice.write({...data,queue:[...data.queue,{...change,changeId:crypto.randomUUID()}]});
    } catch {
      throw Error('This browser could not save the change on this device.');
    }
    updateIndicator();
    if (!limited) synchronize();
    return true;
  }
  function syncStatus() {
    const data=state();
    const pending=data?.queue.length || 0;
    if (mismatch) return ['error','Edits from another account','Sign in to the account that made these edits to sync them.'];
    if (locked) return ['error','Sign in to sync','Your pending edits are kept on this device. Sign in online to sync them.'];
    if (data?.conflict) return ['error','Review an edit','An item was changed on another device. Choose which version to keep.'];
    if (limited) {
      const saved=available() && data.snapshotVersion===2;
      const message=saved?'You can browse this device’s saved workspace. Tasks, assignments, project tasks and notes can still be edited.':
        available()?'Tasks and notes are saved. Reconnect once to save the rest of your planner.':'Open Semester Desk online to save a copy of your workspace.';
      return ['offline','Offline',message+(pending?' '+pending+(pending===1?' edit will':' edits will')+' sync when you reconnect.':'')];
    }
    if (syncing) return ['syncing','Syncing','Checking for updates…'];
    if (failed && !data) return ['pending','Offline access pending','Semester Desk will retry preparing this browser for offline use.'];
    if (failed || pending) return ['pending','Waiting to sync','Your edits are saved on this device. Semester Desk will retry automatically.'];
    return ['saved','Synced','Your workspace is up to date.'];
  }
  function updateIndicator() {
    const [mode,label,description]=syncStatus();
    indicator.dataset.sync=mode;
    indicator.setAttribute('aria-label','Cloud sync: '+label);
    indicator.title=label;
    const icon=deskIcon('cloud-'+mode);
    const markup=icon+'<span class="sync-label">'+escape(label)+'</span>';
    if (indicator.innerHTML!==markup) indicator.innerHTML=markup;
    updateInbox();
    const announcement=$('#sync-announcement');
    if (announcement.textContent!==label) announcement.textContent=label;
    if (dialog.open) renderStatus(label,description);
  }
  function fieldText(field,value) {
    if (field==='body') return readRich(value).map(node=>richText(node)).join(' ').trim().slice(0,240) || 'Empty note';
    if (['parent','project_id'].includes(field)) return byId(value)?.title || (value?'Linked item':'None');
    if (!value) return '—';
    if (field==='format') return statuses.find(([key])=>key===value)?.[1] || value;
    if (field==='repeat') return {none:'Does not repeat',daily:'Daily',weekly:'Weekly'}[value] || value;
    return value;
  }
  function renderStatus(label,description) {
    $('#sync-title').textContent=label;
    $('#sync-description').textContent=description;
    const data=state();
    const conflict=data?.queue.find(item=>item.changeId===data.conflict && data.workspace===workspace);
    const current=data?.tasks.find(item=>item.id===conflict?.id);
    const review=$('#sync-review');
    review.hidden=!conflict;
    $('#sync-item-label').textContent=current?.title || conflict?.next?.title || '';
    if (!conflict) {$('#sync-comparison').replaceChildren();return;}
    $('#sync-keep-local').hidden=!offlineDevice.rebase(conflict,current,true);
    $('#sync-save-copy').hidden=Boolean(current) || !['task','note'].includes(conflict.kind) || !['task','note',undefined].includes(conflict.type);
    if (!current || conflict.kind==='check') {
      $('#sync-comparison').textContent=!current?'This item was deleted online.':'The task schedule changed online. Review the updated date before checking it off.';
      return;
    }
    const changed=(conflict.kind==='note'?noteFields:fields).filter(([field])=>(conflict.base?.[field] ?? null)!==(conflict.next[field] ?? null) && (current[field] ?? null)!==(conflict.next[field] ?? null));
    $('#sync-comparison').innerHTML='<dl class="sync-diff">'+changed.map(([field,name])=>
      '<div><dt>'+name+'</dt><dd><span>Online</span>'+escape(fieldText(field,current[field]))+'</dd>'+
      '<dd><span>Your edit</span>'+escape(fieldText(field,conflict.next[field]))+'</dd></div>'
    ).join('')+'</dl>';
  }
  function resolve(choice) {
    const data=state();
    const change=data?.queue.find(item=>item.changeId===data.conflict);
    if (!change) return;
    const current=data.tasks.find(item=>item.id===change.id);
    let queue=data.queue.filter(item=>item.id!==change.id);
    if (choice==='local') {
      const rebased=offlineDevice.rebase(change,current,true);
      if (!rebased) return;
      queue=data.queue.map(item=>item.changeId===change.changeId?rebased:item);
    } else if (choice==='copy') {
      if (current || !['task','note'].includes(change.kind) || !['task','note',undefined].includes(change.type)) return;
      const final=offlineDevice.applyChanges(data).tasks.get(change.id);
      queue.unshift({kind:change.kind,type:change.type || 'task',id:crypto.randomUUID(),base:null,
        next:offlineDevice.taskFields(final),changeId:crypto.randomUUID()});
    }
    try {
      offlineDevice.write({...data,queue,conflict:null});
    } catch {
      $('#sync-description').textContent='This browser could not save your decision. Try again.';
      return;
    }
    dialog.close();
    reloadAfterSync=true;
    if (limited) load();
    synchronize();
  }
  function lockControl(control) {
    if (control.matches('a')) {
      control.dataset.syncDisabled='';
      control.setAttribute('aria-disabled','true');
      control.tabIndex=-1;
    } else if (!control.disabled) {
      control.dataset.syncDisabled='';
      control.disabled=true;
    }
  }
  function updateControls() {
    document.body.dataset.offline=String(limited);
    if (!limited) {
      for (const control of document.querySelectorAll('[data-sync-disabled]')) {
        delete control.dataset.syncDisabled;
        if (control.matches('a')) {
          control.removeAttribute('aria-disabled');
          control.removeAttribute('tabindex');
        } else control.disabled=false;
      }
    } else {
      for (const control of document.querySelectorAll('[data-view], [data-new], [data-edit], [data-check]')) {
        const data=control.dataset;
        const item=byId(data.edit || data.check);
        if ((data.view && !offlineViews.has(data.view)) || (data.new && !['task','note'].includes(data.new))
          || ((data.edit || data.check) && !offlineDevice.types.has(item?.type))) lockControl(control);
      }
      const onlineOnly=[
        '[data-ideas]','[data-weekly]','[data-layout-today]','[data-degree-target]','[data-goal-save]','[data-plan-course]',
        ...(view==='Notes'?[]:['#add']),'#add-module','#edit-desk-profile','#open-appearance','#theme-shortcut','#delete-record','#delete-dialog [type="submit"]',
        '[data-student=import]','[data-student=trash]','[data-comments]','[data-workspace-tools]','[data-calendar-service]','[data-push-action]','[data-share-record]','[data-share-table]',
        '[data-note-history]','[data-restore-version]','[data-open-shared]','[data-copy-share]','#shared-preview-edit','#share-copy-dialog button[type="submit"]','[data-add-grade]',
        '[data-habit-minutes]','[data-manage-habit]','[data-add-phase-field]','[data-module-settings]','[data-rename-module]','.settings-links a','.signout button',
        '#workspace-tools :is(button,input,select):not(#workspace-tools-close)', '#workspace-tools [type="file"]',
        '#appearance-dialog button:not([type="button"])','#custom-editor button:not(#custom-cancel)',
        '[data-delete-document]','[data-lock-diary]','[data-encrypt-diary]','#custom-delete-dialog button[type=submit]','[data-edit-share]','#habit-actions-edit','#habit-actions-delete',
        '[data-custom-new]','[data-custom-edit]','[data-custom-delete-table]','[data-inline-column]','[data-table-create]','#table-edit-column',
        '#table-create-dialog button:not(#table-create-cancel)'
      ];
      for (const control of document.querySelectorAll(onlineOnly.join(','))) lockControl(control);
      if (editor.open) {
        const canEdit=offlineDevice.types.has(formRecord?.type) && (formRecord.editing || ['task','note'].includes(formRecord.type)) && !formRecord.share_id;
        const selector=canEdit?'#editor [name="estimate"], #editor [name="phase"]':'#editor [type="submit"], #editor form button:not(#cancel)';
        for (const control of document.querySelectorAll(selector)) lockControl(control);
        $('#sync-form-note').hidden=canEdit && ['task','note'].includes(formRecord.type);
        $('#sync-form-note').textContent=canEdit
          ? 'Phase and estimate changes require a connection.' : 'Reconnect to save this form.';
      }
    }
    if (!limited) $('#sync-form-note').hidden=true;
    updateIndicator();
  }
  function synchronize() {
    if (!navigator.onLine || !workspace) return;
    if (syncing) {refreshRequested=true;return;}
    syncing=offlineDevice.sync(workspace)
      .then(async result=>{
        failed=result.failed;
        mismatch=result.mismatch===true;
        locked=result.blocked;
        if (locked) {
          limited=true;
          if (ready) clearWorkspaceForSignIn();
        } else if (!failed && (limited || result.applied || reloadAfterSync)) {
          reloadAfterSync=false;
          await load();
        }
      })
      .catch(()=>{failed=true;})
      .finally(()=>{
        syncing=null;
        updateControls();
        if (refreshRequested) {
          refreshRequested=false;
          synchronize();
        }
      });
    updateIndicator();
  }
  function start() {
    indicator.hidden=false;
    indicator.addEventListener('click',()=>{
      dialog.showModal();
      updateIndicator();
    });
    dialog.addEventListener('click',event=>{
      const choice=event.target.closest('button')?.dataset.syncChoice;
      if (choice) resolve(choice);
    });
    document.addEventListener('click',event=>{
      if (event.target.closest('a[data-sync-disabled]')) event.preventDefault();
    });
    window.addEventListener('offline',()=>{
      limited=true;
      updateControls();
      load();
    });
    window.addEventListener('online',synchronize);
    window.addEventListener('pageshow',synchronize);
    window.addEventListener('storage',event=>{
      if (event.key!==offlineDevice.key) return;
      if (!state()) {
        if (limited) clearWorkspaceForSignIn();
      } else if (limited) load();
      else if (state().queue.length && !state().conflict) synchronize();
      else {
        try {
          const old=JSON.parse(event.oldValue);
          if (state().queue.length<old?.queue?.length && !editor.open) load();
        } catch {}
      }
      updateIndicator();
    });
    document.addEventListener('visibilitychange',()=>{
      if (document.visibilityState==='visible') synchronize();
    });
    document.addEventListener('semester-desk:changed',synchronize);
    setInterval(()=>{
      if (limited || failed || state()?.queue.length) synchronize();
    },30000);
    if ('serviceWorker' in navigator && !fromCache) navigator.serviceWorker.register('/offline-worker.js').catch(()=>{});
    synchronize();
  }
  return {
    hasSnapshot(view){return legacyViews.has(view) || (available() && state().snapshotVersion===2);},
    get savedTables(){return available()?state().customData || null:null;},
    get partialNotes(){return Boolean(available() && state().partialNotes);},
    hasPending(id){return Boolean(state()?.queue?.some(entry=>entry.id===id));},get limited(){return limited;},get locked(){return locked;},get pendingCount(){return state()?.queue?.length || 0;},offlineViews,readWorkspace,queueWrite,updateControls,start};
})();
