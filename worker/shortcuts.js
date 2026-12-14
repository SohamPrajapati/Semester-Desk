const deskKeys=(()=>{
  const dialog=$('#shortcuts'),list=$('#key-results'),editPanel=$('#key-edit'),status=$('#key-message');
  const query=$('#key-query'),group=$('#key-group'),letters=$('#key-letters'),hints=$('#key-hints');
  const mac=/Mac|iPhone|iPad/.test(navigator.platform);
  const primary=mac?'⌘':'Ctrl';
  const empty=()=>({letters:true,bindings:{},revision:null});
  let prefs=empty(),version=0,saving=false,editing=null,candidate='',prefix='',timeout;
  const keysFor=item=>prefs.bindings[item.id] ?? item.keys;
  const human=keys=>keys.replace(/^Mod/,primary).replace(' ',' then ');
  const keyCaps=keys=>keys?keys.split(' ').map(part=>part.split('+').map(k=>
    '<kbd>'+escape(k==='Mod'?primary:k)+'</kbd>').join('<span class="key-join">+</span>')).join('<span class="key-join">then</span>'):
    '<span class="key-join">Off</span>';
  const standard=[
    ['Tab','Move to the next control'],['Shift+Tab','Move to the previous control'],
    ['Enter','Open a focused button or search result'],['Space','Toggle a focused checkbox'],
    ['Esc','Leave the writing area, close a dialog or cancel a sequence'],['↑ / ↓','Navigate search results or reorder using a focused grip'],
    ['Enter','Continue a checklist while writing'],['Shift+Enter','Insert a line break']
  ];
  for (const [id,label] of new Map(shortcutCatalog.map(item=>[item.group,item.section])))
    group.add(new Option(label,id));
  group.add(new Option('Built-in controls','standard'));
  function updateHints(){
    for(const [id,selector] of Object.entries({search:'#open-search',quick:'#quick-add',guide:'#open-shortcuts',appearance:'#open-appearance',settings:'[data-open-settings]',inbox:'#inbox-trigger'})){
      const item=shortcutCatalog.find(action=>action.id===id);
      const keys=keysFor(item),enabled=keys && (prefs.letters || !shortcutUsesText(keys));
      for(const button of document.querySelectorAll(selector)){
        button.title=item.label+(enabled?' ('+human(keys)+')':'');
        if (enabled && !keys.includes(' ')) button.setAttribute('aria-keyshortcuts',keys.replace('Mod',mac?'Meta':'Control'));
        else button.removeAttribute('aria-keyshortcuts');
      }
    }
  }
  function initialize(data,loadVersion){
    if (saving || version!==loadVersion) return;
    const source=data===undefined?readTableDisplay('shortcuts'):data;
    const next=validShortcutPreferences(source)?source:empty();
    if (data!==undefined) writeTableDisplay('shortcuts',next);
    if (dialog.open && editing && next.revision!==prefs.revision) {
      prefs=next;
      updateHints();
      showIndex('Shortcuts changed on another device. Review your updated list.');
      return;
    }
    prefs=next;
    updateHints();
    if (dialog.open && !editing) drawList();
  }
  function drawList(){
    const search=query.value.trim().toLowerCase().replace(/command|cmd|ctrl|⌘/g,'mod');
    const matches=(...parts)=>parts.join(' ').toLowerCase().includes(search);
    let html='',last='';
    letters.checked=prefs.letters;
    for(const item of shortcutCatalog){
      const keys=keysFor(item);
      if ((group.value && group.value!==item.group) || !matches(item.label,item.section,item.hint,keys,keys.replace(' ',' then '))) continue;
      if (last!==item.section) {last=item.section;html+='<h3>'+escape(last)+'</h3>';}
      const muted=keys && !prefs.letters && shortcutUsesText(keys);
      html+='<button type="button" class="key-row" data-key-edit="'+item.id+'" aria-label="'+
        escape('Edit '+item.label+', '+(keys?human(keys):'off')+(muted?', paused':''))+'"><span>'+escape(item.label)+
        (item.hint?'<small>'+escape(item.hint)+'</small>':'')+'</span><span class="key-caps">'+(muted?'<small>Paused</small>':'')+
        keyCaps(keys)+'</span>'+deskIcon('pencil')+'</button>';
    }
    const builtIn=standard.filter(([keys,label])=>matches(label,keys,'Built-in controls'));
    if ((!group.value || group.value==='standard') && builtIn.length)
      html+='<h3>Built-in controls · fixed</h3>'+builtIn.map(([keys,label])=>'<div class="key-row"><span>'+label+
        '</span><span class="key-caps">'+keyCaps(keys.replace('↑ / ↓','↑/↓'))+'</span></div>').join('');
    list.innerHTML=html || '<p class="empty">No shortcuts found. Try another action or category.</p>';
    $('#keys-tip').textContent=workspaceOffline?.limited?'Reconnect to change shortcuts. Saved keys still work offline.':
      'Press keys marked “then” in order. Plain keys pause while you type.';
    for(const control of dialog.querySelectorAll('[data-key-edit],#key-reset,#key-letters'))
      control.disabled=saving || Boolean(workspaceOffline?.limited);
  }
  function openGuide(){
    clearPrefix();
    query.value=group.value='';
    showIndex();
    list.scrollTop=0;
    dialog.showModal();
    if (matchMedia('(pointer:fine)').matches) query.focus();
  }
  function showIndex(message=''){
    const previous=editing;
    editing=null;
    editPanel.hidden=true;
    editPanel.replaceChildren();
    $('#keys-index').hidden=false;
    $('#keys-title').textContent='Keyboard shortcuts';
    status.textContent=message;
    drawList();
    if(previous) (list.querySelector('[data-key-edit="'+previous.id+'"]') || (previous.reset?$('#key-reset'):query)).focus({preventScroll:true});
  }
  async function save(next,message){
    if (saving) return;
    saving=true;
    status.textContent='Saving…';
    const currentScope=tableDisplayScope;
    const previous=editing;
    const locked=Array.from(dialog.querySelectorAll('button:enabled,input:enabled,select:enabled'));
    locked.forEach(el=>el.disabled=true);
    try {
      const result=await api('/shortcuts',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...next,revision:prefs.revision})});
      if (currentScope!==tableDisplayScope) return;
      prefs=result.shortcuts;
      version++;
      writeTableDisplay('shortcuts',prefs);
      updateHints();
      saving=false;
      if (dialog.open && previous===editing) showIndex(message);
    } catch(error) {
      letters.checked=prefs.letters;
      status.textContent=error.message;
    } finally {
      saving=false;
      locked.forEach(el=>el.disabled=false);
      if (dialog.open && !previous) letters.focus();
    }
  }
  function updateCandidate(keys){
    candidate=keys;
    const error=shortcutProblem(editing.id,keys,prefs.bindings);
    $('#key-record').innerHTML=keyCaps(keys);
    $('#key-apply').disabled=Boolean(error) || keys===keysFor(editing);
    status.textContent=error || (keys && !prefs.letters && shortcutUsesText(keys)?'Paused until you allow plain keys.':'');
    $('#key-clear').disabled=!keys;
    $('#key-default').disabled=keys===editing.keys;
  }
  const keyOptions='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
  function startEdit(item){
    editing=item;
    status.textContent='';
    $('#keys-index').hidden=true;
    $('#keys-title').textContent=item.reset?'Restore defaults?':item.label;
    editPanel.hidden=false;
    if(item.reset){
      editPanel.innerHTML='<p>Restore the original keys for every action and enable plain keys again?</p>'+
        '<div class="dialog-actions"><button class="small" id="key-cancel">Cancel</button><button class="primary" id="key-apply">Restore defaults</button></div>';
      $('#key-cancel').focus();
      return;
    }
    const modOptions=[['','Plain key'],['Shift','Shift'],['Mod',primary],['Mod+Shift',primary+' + Shift'],['Alt',mac?'Option':'Alt'],['Alt+Shift',mac?'Option + Shift':'Alt + Shift'],['pair','Two keys']]
      .filter(([mode])=>item.group!=='editor' || /^(Mod|Alt)/.test(mode));
    const choices=[...keyOptions,',','/','?','Enter'].map(key=>[key,key]);
    editPanel.innerHTML='<p class="hint">Select the key area and press your shortcut, or use the menus. For two keys, press them in order.</p>'+
      '<button class="key-caps" type="button" id="key-record" aria-label="Record shortcut"></button>'+
      '<div class="key-selectors">'+select('keyMode','Combination','',modOptions)+select('keyFirst','Key','',choices)+
      select('keySecond','Then','',choices.slice(0,36))+'</div>'+
      '<div class="key-choices"><button class="desk-link" id="key-clear">Unassign</button><button class="desk-link" id="key-default">Default · '+escape(human(item.keys))+'</button></div>'+
      '<div class="dialog-actions"><button class="small" id="key-cancel">Cancel</button><button class="primary" id="key-apply">Save shortcut</button></div>';
    setControls(keysFor(item));
    $('#key-record').focus();
  }
  const control=name=>editPanel.querySelector('[name='+name+']');
  function setControls(keys){
    const [first,second]=keys.split(' ');
    const parts=first.split('+');
    control('keyFirst').value=parts.pop();
    control('keyMode').value=second?'pair':parts.join('+') || (editing.group==='editor'?'Mod':'');
    control('keySecond').value=second || 'A';
    control('keySecond').parentNode.hidden=!second;
    updateCandidate(keys);
  }
  function editWithMenus(){
    const mode=control('keyMode').value,first=control('keyFirst').value;
    control('keySecond').parentNode.hidden=mode!=='pair';
    updateCandidate(!first?'':mode==='pair'?first+' '+control('keySecond').value:mode?mode+'+'+first:first);
  }
  let firstPress='';
  editPanel.addEventListener('focusin',()=>{firstPress='';});
  editPanel.addEventListener('change',editWithMenus);
  $('#open-shortcuts').addEventListener('click',openGuide);
  query.addEventListener('input',()=>{list.scrollTop=0;drawList();});
  group.addEventListener('change',()=>{list.scrollTop=0;drawList();});
  letters.addEventListener('change',()=>save({...prefs,letters:letters.checked},letters.checked?'Plain keys enabled.':'Plain keys paused.'));
  dialog.addEventListener('cancel',e=>{
    if (saving || editing) {e.preventDefault();if (!saving) showIndex();}
  });
  dialog.addEventListener('close',()=>{editing=null;});
  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button || saving) return;
    if (button.dataset.keyEdit) return startEdit(shortcutCatalog.find(item=>item.id===button.dataset.keyEdit));
    switch(button.id){
      case 'keys-close':dialog.close();break;
      case 'key-cancel':showIndex();break;
      case 'key-reset':startEdit({reset:true});break;
      case 'key-record':firstPress='';break;
      case 'key-clear':setControls('');break;
      case 'key-default':setControls(editing.keys);break;
      case 'key-apply':{
        if (editing.reset) return save(empty(),'Default shortcuts restored.');
        if (shortcutProblem(editing.id,candidate,prefs.bindings)) return;
        const bindings={...prefs.bindings,[editing.id]:candidate};
        if (candidate===editing.keys) delete bindings[editing.id];
        return save({...prefs,bindings},editing.label+(candidate?' · '+human(candidate):' · Unassigned'));
      }
    }
  });
  function keystroke(e){
    if (e.getModifierState?.('AltGraph') || ((e.ctrlKey || e.metaKey) && e.altKey) || (e.ctrlKey && e.metaKey)) return '';
    if (!e.metaKey && !e.ctrlKey && !e.altKey && ['?',',','/'].includes(e.key)) return e.key;
    let key=e.key.length===1?e.key.toUpperCase():e.key;
    if (e.shiftKey && /^Digit[0-9]$/.test(e.code)) key=e.code.slice(-1);
    if (e.altKey && !/^[A-Z0-9]$/.test(key) && /^Key[A-Z]$/.test(e.code)) key=e.code.slice(-1);
    if (!/^[A-Z0-9]$/.test(key) && !(key==='Enter' && (e.ctrlKey || e.metaKey || e.altKey))) return '';
    return (e.metaKey || e.ctrlKey?'Mod+':e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+key;
  }
  function clearPrefix(){
    clearTimeout(timeout);
    prefix='';
    hints.hidden=true;
    hints.replaceChildren();
  }
  function startPrefix(first,options){
    clearPrefix();
    prefix=first;
    hints.innerHTML='<div class="key-hint-head"><strong>'+keyCaps(first)+' then…</strong><small>Esc to cancel</small></div><div class="key-hint-grid">'+
      options.map(item=>'<span>'+keyCaps(keysFor(item).slice(-1))+escape(item.label)+'</span>').join('')+'</div>';
    (topDeskDialog() || document.body).append(hints);
    hints.hidden=false;
    timeout=setTimeout(clearPrefix,3200);
  }
  function activate(selector){
    const button=$(selector);
    if (!button || button.closest('[hidden]')) return false;
    if (button.disabled || button.getAttribute('aria-disabled')==='true'){
      showSaveToast(button.dataset.disabledReason || 'This action is unavailable right now.');
      return true;
    }
    button.click();
    return true;
  }
  const commands={
    guide:'#open-shortcuts',appearance:'#open-appearance',settings:'#profile-avatar',search:'#open-search',quick:'#quick-add',
    sync:'#sync-indicator',inbox:'#inbox-trigger',theme:'#theme-shortcut',timer:'#focus-shortcut',
    trash:'[data-student=trash]',import:'#semester-import',projectTask:'.project-summary [data-new=projectTask]',
    simulate:'#module-details[open] [data-simulate]',assessment:'#module-details[open] [data-new=assessment]',
    previous:'[data-month="-1"],[data-habit-shift="-1"]',next:'[data-month="1"],[data-habit-shift="1"]',
    current:'[data-calendar-today],[data-habit-shift="0"]',month:'[data-calendar-mode=month]',
    week:'[data-calendar-mode=week],[data-timetable-mode=grid]',agenda:'[data-calendar-mode=agenda],[data-timetable-mode=agenda]',
    upcoming:'[data-deadline-mode=upcoming]',deadlineTable:'[data-deadline-mode=table]',
    filters:'[data-deadline=all],[data-toggle-table-filters]',columns:'[data-deadline=columns],[data-table-column-visibility]',
    row:'[data-custom-new=row]',column:'[data-custom-new=column]',savedView:'[data-custom-new=view]',
    history:'#note-preview [data-note-history]',pin:'.document-list-item [data-select-document][aria-pressed=true] + [data-list-pin]',
    comments:'#content .origin-detail [data-comments]'
  };
  function run(item,target){
    const id=item.id;
    if (item.group==='editor'){
      if (id==='submit' || id==='save' && editor.open) return activate('#editor[open] form .dialog-actions .primary');
      if (id==='save'){
        const form=target.closest('[data-document-form]');
        const saveButton=form.querySelector('.note-save');
        if (saveButton.disabled) showSaveToast(saveButton.dataset.disabledReason || 'No unsaved changes.');
        else saveButton.click();
        return true;
      }
      saveRichSelection(activeRichEditor());
      const block={heading:'h2',subheading:'h3',normal:'p'}[id];
      if (block) applyRichCommand('formatBlock',block);
      else applyRichCommand(id);
      return true;
    }
    if (item.group==='go'){
      const dest=id==='tasks'?'Today':id;
      if (workspaceOffline?.limited && !workspaceOffline.offlineViews.has(dest)){
        showSaveToast('Reconnect to open this section.');return true;
      }
      navigateWorkspace(dest,undefined,id==='tasks');
      return true;
    }
    if (item.group==='new'){
      if ($('#module-details').open) return activate('#module-details [data-new="'+id+'"]');
      if (id==='diary' || id==='table') return view===(id==='diary'?'Diary':'Tables') && activate('#add');
      if (id==='projectTask' || id==='assessment') return activate(commands[id]);
      if (['assignment','class'].includes(id) && !modules().length || id==='module' && !semesters().length) return false;
      if (workspaceOffline?.limited && !['task','note'].includes(id)){
        showSaveToast('Reconnect to create this item.');return true;
      }
      if (id==='module' && view==='University') return activate('#add-module');
      if (id==='note' && view==='Projects' && projectDetail && activate('#content [data-new=note]')) return true;
      edit({type:id});
      return true;
    }
    if (id==='write'){
      const field=activeRichEditor();
      if (!field) return false;
      if (!field.getClientRects().length){
        const selected=$('[data-select-document][aria-pressed=true]');
        if (!selected) return false;
        selected.click();
      }
      activeRichEditor()?.focus();
      return true;
    }
    if (['previous','next'].includes(id) && ['Diary','Notes'].includes(view)){
      const current=$('[data-select-document][aria-pressed=true]')?.closest('.document-list-item');
      const other=id==='previous'?current?.previousElementSibling:current?.nextElementSibling;
      const button=other?.querySelector('[data-select-document]');
      if (!button) {showSaveToast(id==='previous'?'No earlier item in this list.':'No more items in this list.');return true;}
      button.click();
      const active=$('[data-select-document][aria-pressed=true]');
      active?.scrollIntoView({block:'nearest'});
      if (active?.getClientRects().length===0) document.activeElement?.blur();
      return true;
    }
    if (id==='find'){
      const field=Array.from(document.querySelectorAll('#content input[type=search]')).find(el=>el.getClientRects().length && !el.disabled);
      if (!field) return false;
      field.focus();field.select();return true;
    }
    if (id==='create') return activate('#add') || activate('#content [data-new=class]') || activate('#quick-add');
    if (id==='check' && ['Calendar','Timetable'].includes(view)){showSchedule();return true;}
    if (['phases','board','tableView','timeline'].includes(id)) return activate('[data-project-mode="'+(id==='tableView'?'table':id)+'"]');
    if (['received','compose','sent','activity'].includes(id)) return activate('[data-sharing-tab="'+id+'"]');
    if (id==='comments' && topDeskDialog()) return activate('#'+topDeskDialog().id+' .origin-detail [data-comments],#shared-preview[open] [data-comments]');
    return commands[id] && activate(commands[id]);
  }
  function allowed(item,target,typing,modal){
    const {id}=item;
    if (item.group==='editor'){
      if (id==='submit') return modal===editor;
      if (id==='save') return Boolean(target.closest('[data-document-form],#editor.document-dialog[open]'));
      return Boolean(target.closest('.rich-body[contenteditable=true]')) && (!modal || modal===editor);
    }
    if (modal){
      if (typing) return false;
      if (modal.id==='desk-settings') return id==='guide';
      if (modal.id==='module-details') return ['simulate','assessment','assignment','class','project','note','comments'].includes(id);
      return modal.id==='shared-preview' && id==='comments';
    }
    if (typing) return id==='search' && !shortcutUsesText(keysFor(item));
    if (id==='simulate' || id==='assessment') return false;
    if (id==='diary') return view==='Diary';
    if (id==='table') return view==='Tables';
    if (id==='projectTask' || ['phases','board','timeline','tableView'].includes(id)) return view==='Projects' && projectDetail;
    if (['row','column','savedView'].includes(id)) return view==='Tables';
    if (['filters','columns'].includes(id)) return ['Tables','Deadlines'].includes(view);
    if (['received','compose','sent','activity'].includes(id)) return view==='Sharing';
    if (['previous','next'].includes(id) && ['Notes','Diary'].includes(view)) return true;
    if (['previous','next','current'].includes(id)) return ['Calendar','Habits'].includes(view);
    if (['agenda','check','week'].includes(id)) return ['Calendar','Timetable'].includes(view);
    if (['upcoming','deadlineTable'].includes(id)) return view==='Deadlines';
    if (id==='month') return view==='Calendar';
    if (id==='history') return view==='Notes';
    if (id==='write') return ['Notes','Diary'].includes(view) && Boolean(document.querySelector('[data-document-reader] [data-document-form] .rich-body[contenteditable=true]'));
    if (id==='pin') return ['Notes','Diary'].includes(view);
    if (id==='import') return view==='University';
    if (id==='timer') return !$('#focus-shortcut').hidden;
    if (id==='comments') return Boolean($(commands.comments));
    return true;
  }
  function handle(event){
    const target=event.target;
    if (!ready || event.isComposing || event.keyCode===229 || event.defaultPrevented || !target.closest) return;
    if (['Alt','Control','Meta','Shift','AltGraph'].includes(event.key)) return;
    const key=keystroke(event);
    if (dialog.open){
      if (target.id==='key-record' && !saving && editing && !['Escape','Tab',' '].includes(event.key) && (key || event.key!=='Enter')){
        event.preventDefault();
        if (event.repeat) return;
        if (!key) {status.textContent='Choose a letter, number or supported combination.';return;}
        const pair=firstPress && /^[A-Z0-9]$/.test(key);
        setControls(pair?firstPress+' '+key:key);
        firstPress=pair?'':/^[A-Z0-9]$/.test(key)?key:'';
      }
      return;
    }
    if (!key) {
      if (event.key==='Escape' && !document.querySelector('dialog[open]') && target.closest('[data-document-form]')){
        event.preventDefault();
        target.blur();
        window.getSelection()?.removeAllRanges();
        const active=$('[data-select-document][aria-pressed=true]');
        if (active?.getClientRects().length) active.focus({preventScroll:true});
      }
      if (prefix && event.key==='Escape') event.preventDefault();
      clearPrefix();return;
    }
    const typing=target.isContentEditable || target.closest('input,textarea,select,[role=textbox],[contenteditable=true]');
    const modal=topDeskDialog() || $('dialog[open]');
    const plain=shortcutUsesText(key);
    if (plain && (!prefs.letters || typing || document.querySelector('details.table-menu[open]') ||
      (!window.getSelection()?.isCollapsed && !prefix))) {clearPrefix();return;}
    const combo=prefix && plain?prefix+' '+key:key;
    if (event.repeat) {
      if (prefix || shortcutCatalog.some(item=>keysFor(item)===combo && allowed(item,target,typing,modal))) event.preventDefault();
      return;
    }
    clearPrefix();
    const available=shortcutCatalog.filter(item=>allowed(item,target,typing,modal));
    const action=available.find(item=>keysFor(item)===combo);
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      if (!run(action,target)) showSaveToast(action.hint || 'Open the relevant item first.');
      return;
    }
    const choices=available.filter(item=>keysFor(item).startsWith(combo+' '));
    if (choices.length) {event.preventDefault();startPrefix(combo,choices);}
  }
  document.addEventListener('keydown',handle,true);
  document.addEventListener('pointerdown',clearPrefix,true);
  document.addEventListener('focusin',clearPrefix);
  document.addEventListener('close',clearPrefix,true);
  window.addEventListener('blur',clearPrefix);
  function actions(){
    return shortcutCatalog.filter(item=>!['editor'].includes(item.group) && !['search','find','create','pin'].includes(item.id)
      && allowed(item,document.body,false,null)).map(item=>({
        title:(item.group==='new'?'New ':item.group==='go'?'Go to ':'')+item.label,
        description:[item.section,keysFor(item),item.hint].filter(Boolean).join(' · '),
        run:()=>{if(!run(item,document.body)) showSaveToast(item.hint || 'Open the relevant item first.');}
      }));
  }
  return {initialize,actions,get version(){return version;}};
})();
