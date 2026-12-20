async function openWorkspaceTools(mode) {
  $('#workspace-tools-close').textContent=$('#desk-settings').open?'Back to settings':'Close';
  const dialog=$('#workspace-tools');
  const body=$('#workspace-tools-body');
  const result=$('#workspace-tools-status');
  result.textContent='';
  dialog.dataset.mode=mode;
  $('#workspace-tools-title').textContent=mode==='backup'?'Workspace backup':'Calendar and notifications';
  dialog.showModal();
  if (mode==='backup') {
    body.innerHTML='<p>Download your workspace data, or restore missing items from a backup of this workspace. Keep the file private. Encrypted diary entries still need their passphrase.</p>'
      +'<a class="download-backup" href="/api/workspace-backup">Download backup</a>'
      +'<form id="workspace-restore"><label>Backup file<input type="file" name="backup" accept=".json,application/json" required></label>'
      +'<label class="export-options"><input type="checkbox" name="sharing"> Restore previously shared sections</label>'
      +'<p class="hint">Restore leaves existing items in place. Only select sharing if you want missing permissions from this file restored.</p>'
      +'<div><button class="primary">Restore missing items</button></div></form>';
    return;
  }
  body.innerHTML='<p>Loading settings…</p>';
  try {
    const settings=await api('/calendar-services');
    if (!dialog.open || dialog.dataset.mode!==mode) return;
    const registration=await navigator.serviceWorker?.getRegistration();
    const subscription=await registration?.pushManager?.getSubscription();
    reminderTypes=settings.reminderTypes ?? 15;
    body.innerHTML='<div class="project-modes tools-tabs" role="group" aria-label="Calendar settings views">'+
      '<button type="button" class="small" data-tools-tab="subscription" aria-pressed="true">Calendar</button>'+
      '<button type="button" class="small" data-tools-tab="reminders" aria-pressed="false">Reminders</button></div>'+
      '<div data-tools-panel="subscription"><section class="tools-section"><div class="tools-heading">'+deskIcon('Calendar')+
      '<div><h3>Private calendar subscription</h3><p>Subscribe in your calendar app. Keep the link private.</p></div></div>'+
      '<div class="module-actions"><button class="primary" data-calendar-service="create-calendar">'+(settings.calendarActive?'Replace link':'Create subscription link')+'</button>'+
      (settings.calendarActive?'<button class="secondary" data-calendar-service="revoke-calendar">Revoke link</button>':'')+'</div><div id="calendar-link"></div></section></div>'+
      '<div data-tools-panel="reminders" hidden><section class="tools-section"><div class="tools-heading">'+deskIcon('bell')+
      '<div><h3>Browser notifications</h3><p>Enable alerts outside Semester Desk on this device. Upcoming reminders also appear in the bell while you are signed in.</p></div>'+
      '<span class="desk-chip">'+(subscription?'Enabled':'Off on this device')+'</span></div>'+
      (settings.pushKey && 'PushManager' in window?'<div class="module-actions">'+
        (subscription?'<button class="secondary" data-push-action="test-push">Send test</button><button class="secondary" data-push-action="remove-push">Turn off on this device</button>'+
          '<button class="desk-link" data-push-action="add-push" data-key="'+escape(settings.pushKey)+'">Refresh registration</button>':
          '<button class="primary" data-push-action="add-push" data-key="'+escape(settings.pushKey)+'">Enable on this device</button>')+'</div>':
        '<p class="hint">Push is unavailable here. On iPhone or iPad, open Semester Desk from your Home Screen.</p>')+'</section>'+
      '<form class="tools-section" id="reminder-categories"><h3>What to remind me about</h3>'+
      '<p>These settings apply on all devices.</p>'+
      '<div class="reminder-categories">'+reminderCategories.map(([kind,bit,title,description])=>
        '<label><span><strong>'+title+'</strong><small>'+description+'</small></span>'+
        '<input type="checkbox" name="type" value="'+bit+'"'+((reminderTypes&bit)?' checked':'')+'></label>').join('')+'</div>'+
      '<button type="submit" class="secondary">Save preferences</button></form>'+reminderPanel()+'</div>';
    body.querySelector('[data-tools-tab=reminders]').click();
  } catch (error) { body.textContent=error.message; }
}
async function calendarAction(button) {
  const action=button.dataset.calendarService;
  if (['create-calendar','revoke-calendar'].includes(action) && (action==='revoke-calendar' || button.textContent==='Replace link')
    && !confirm('The existing calendar link will stop working. Continue?')) return;
  button.disabled=true;
  const status=$('#workspace-tools-status');
  try {
    const data=await api('/calendar-services',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});
    if (data.url) {
      const parent=$('#calendar-link');
      parent.innerHTML='<label>Private subscription URL<input type="url" readonly value="'+escape(data.url)+'"></label>';
      button.textContent='Replace link';
      if (!document.querySelector('[data-calendar-service="revoke-calendar"]')) {
        button.insertAdjacentHTML('afterend','<button class="secondary" data-calendar-service="revoke-calendar">Revoke link</button>');
      }
      parent.querySelector('input').select();
      status.textContent='Copy this URL now to subscribe. You can replace or revoke it anytime.';
    } else {
      $('#calendar-link').replaceChildren();
      button.remove();
      document.querySelector('[data-calendar-service="create-calendar"]').textContent='Create subscription link';
      status.textContent='Calendar link revoked.';
    }
  } catch (error) { status.textContent=error.message; }
  finally { button.disabled=false; }
}
async function pushAction(button) {
  const action=button.dataset.pushAction;
  const status=$('#workspace-tools-status');
  button.disabled=true;
  try {
    if (action==='add-push' && await Notification.requestPermission()!=='granted') throw Error('Allow notifications in your browser to continue.');
    await navigator.serviceWorker.register('/offline-worker.js');
    const registration=await navigator.serviceWorker.ready;
    let sub=await registration.pushManager.getSubscription();
    if (!sub && action==='add-push') {
      const key=Uint8Array.from(atob(button.dataset.key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
      sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    }
    if (!sub) throw Error('Enable notifications on this device first.');
    const details=sub.toJSON();
    await api('/calendar-services',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      action,endpoint:sub.endpoint,p256dh:details.keys?.p256dh,auth:details.keys?.auth
    })});
    if (action==='test-push') status.textContent='Test notification requested.';
    else {
      if (action==='remove-push') await sub.unsubscribe();
      $('#workspace-tools').close();
      await openWorkspaceTools('calendar');
      status.textContent=action==='add-push'?'Notifications enabled on this device.':'Notifications turned off on this device.';
    }
  } catch (error) { status.textContent=error.message; }
  finally { button.disabled=false; }
}
document.addEventListener('submit',async event=>{
  const form=event.target;
  if (form.id!=='reminder-categories') return;
  event.preventDefault();
  const enabled=new FormData(form).getAll('type').reduce((mask,bit)=>mask|Number(bit),0);
  const button=event.submitter;
  const status=$('#workspace-tools-status');
  button.disabled=true;
  try {
    const data=await api('/calendar-services',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'reminder-types',enabled})});
    reminderTypes=data.reminderTypes;
    refreshReminders();
    showSaveToast('Reminder preferences saved.');
  } catch (error) {status.textContent=error.message;}
  finally {button.disabled=false;}
});
document.addEventListener('submit',async event=>{
  if(event.target.id!=='workspace-restore') return;
  event.preventDefault();
  const input=event.target.elements.backup.files[0], button=event.submitter, result=$('#workspace-tools-status');
  if (!input || input.size>12000000) {result.textContent='Choose a backup file up to 12 MB.';return;}
  button.disabled=true;
  try {
    const backup=JSON.parse(await input.text());
    const restored=await api('/restore-workspace',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({backup,restoreSharing:event.target.elements.sharing.checked})});
    result.textContent='Restore finished. '+restored.restored+' missing items added.';
    await load();
    showSaveToast('Backup restored.');
  } catch (error) {result.textContent=error.message;}
  finally {button.disabled=false;}
});

document.querySelector('#workspace-tools').addEventListener('click',event=>{
  const tab=event.target.closest('[data-tools-tab]');
  if (!tab) return;
  const chosen=tab.dataset.toolsTab;
  for (const button of $('#workspace-tools').querySelectorAll('[data-tools-tab]'))
    button.setAttribute('aria-pressed',String(button===tab));
  for (const panel of $('#workspace-tools').querySelectorAll('[data-tools-panel]'))
    panel.hidden=panel.dataset.toolsPanel!==chosen;
});
