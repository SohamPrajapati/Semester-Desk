const inboxSeen=new Set();
let inboxWorkspace='';
let syncNotice=null;
let siteAdmin=false;
let dashboardReminder=null;
let dashboardReminderLoad;
let accountSignups=[];
let accountSignupLoad;
const visibleSignups=new Set();
let savingReceipts=false;
async function saveRegistrationReceipts() {
  if (!siteAdmin || savingReceipts || workspaceOffline?.limited || $('#inbox-dialog').open) return;
  const ids=accountSignups.filter(item=>inboxSeen.has('signup:'+item.id)).map(item=>item.id);
  if (!ids.length) return;
  savingReceipts=true;
  try {
    await api('/account-signups',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
    accountSignups=accountSignups.filter(item=>!ids.includes(item.id));
  } catch {
    // The local read marker survives a disconnect. The next refresh retries.
  } finally { savingReceipts=false; }
}
$('#inbox-dialog').addEventListener('close',()=>{
  visibleSignups.clear();
  void saveRegistrationReceipts();
});

function initializeInbox(workspace='') {
  if (inboxWorkspace===workspace) return;
  receivedCache.clear(); receivedErrors.clear(); receivedRequests.clear();
  activityRows=null;shareData=undefined;
  inboxWorkspace=workspace;
  inboxSeen.clear();
  dashboardReminder=null;
  accountSignups=[];
  visibleSignups.clear();
  syncNotice=readTableDisplay('inbox-sync');
  if (!workspace) return;
  const seen=readTableDisplay('inbox-seen');
  if (Array.isArray(seen)) {
    for (const id of seen) inboxSeen.add(id);
    return;
  }
  try {
    const shares=JSON.parse(localStorage.getItem('semester-desk-seen-shares:'+workspace) || '[]');
    for (const id of shares) inboxSeen.add('share:'+id);
  } catch {}
}
function inboxItems() {
  if (!ready) return [];
  const items=[];
  if (siteAdmin && dashboardReminder?.issue && dashboardReminder.incidentAt) {
    items.push({id:'supabase:'+dashboardReminder.incidentAt,kind:'supabase'});
  }
  if (siteAdmin) {
    for (const signup of accountSignups) {
      if (inboxSeen.has('signup:'+signup.id) && !visibleSignups.has(signup.id)) continue;
      if ($('#inbox-dialog').open) visibleSignups.add(signup.id);
      const time=new Date(signup.signedInAt*1000);
      items.push({id:'signup:'+signup.id,kind:'signup',icon:'account',title:'New account',
        detail:signup.email+' · '+shortDay(dateKey(time))+' at '+berlinClock.format(time)+' Berlin time'});
    }
  }
  const sync=$('#sync-indicator');
  const mode=sync.dataset.sync;
  const pending=mode==='pending' || (mode==='offline' && workspaceOffline?.pendingCount>0);
  const issue=mode==='error'?sync.title:pending?'pending':'';
  if (issue) {
    if (syncNotice?.issue!==issue) {
      syncNotice={issue,id:'sync:'+crypto.randomUUID()};
      writeTableDisplay('inbox-sync',syncNotice);
    }
    items.push({id:syncNotice.id,kind:'sync',icon:'cloud-pending',title:sync.title,detail:'Open cloud sync for details'});
  } else if (syncNotice && (mode==='saved' || mode==='offline')) {
    syncNotice=null;
    writeTableDisplay('inbox-sync',null);
  }
  for (const record of dueReminders()) {
    const date=record.occurrence||record.date;
    items.push({id:'reminder:'+record.id+':'+date,kind:'deadline',target:record.id,icon:record.type==='assessment'?'University':'Deadlines',
      title:(record.type==='assessment'?'Upcoming assessment':record.type==='projectTask'?'Project task due':'Deadline approaching')+' · '+record.title,
      detail:[byId(record.parent)?.title,shortDay(date),record.time].filter(Boolean).join(' · ')});
  }
  for (const record of records) {
    if (pastAssessmentState(record)!=='grade-needed') continue;
    const context=[byId(record.parent)?.title,shortDay(record.date)].filter(Boolean).join(' · ');
    items.push({id:'grade:'+record.id+':'+record.date,kind:'grade',target:record.id,icon:'University',
      title:'Add grade for '+record.title,detail:context});
  }
  const shares=new Map((shareData?.incoming || []).map(item=>[item.share_id,item]));
  for (const item of shares.values()) {
    items.push({id:'share:'+item.share_id,kind:'sharing',target:item.share_id,icon:'sharing',title:item.title,
      detail:item.permission==='editor'?'Can edit · '+senderLabel(item):'Can view · '+senderLabel(item)});
  }
  return items;
}
function supabaseReminderCard(offline) {
  const paused=dashboardReminder.issue==='paused';
  const title=paused?'Supabase project is paused':'Supabase sign-in needs attention';
  const detail=paused?'Resume the project to restore Google and email sign-in.':'Google or email sign-in may be unavailable. Check your project in Supabase.';
  return '<section class="inbox-maintenance"><div><span class="desk-chip">High priority</span>'+
    '<h3>'+title+'</h3><p>'+detail+'</p></div>'+
    (offline?'<p class="hint">Reconnect to open the dashboard.</p>':
      '<div class="inbox-maintenance-actions"><a class="small" href="'+escape(dashboardReminder.dashboard)+
      '" target="_blank" rel="noopener noreferrer">Open dashboard</a></div>')+'</section>';
}
function updateSupabaseCheckTime() {
  const status=$('#inbox-supabase-status');
  status.hidden=!siteAdmin || !dashboardReminder;
  if (status.hidden) return;
  const stamp=dashboardReminder.checkedAt;
  if (!stamp) {
    status.textContent='Supabase Auth · First check pending';
    return;
  }
  const checkedAt=new Date(stamp*1000);
  const minutes=Math.floor(Math.max(0,Date.now()-checkedAt.getTime())/60000);
  const hours=Math.floor(minutes/60),days=Math.floor(hours/24);
  const age=days?days+(days===1?' day ago':' days ago'):hours?hours+(hours===1?' hour ago':' hours ago'):
    minutes?minutes+' min ago':'just now';
  const tooltip=checkedAt.toLocaleString('en-GB',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'})+' Berlin time';
  const untilNext=Math.min(15,Math.ceil((checkedAt.getTime()+15*60000-Date.now())/60000));
  const next=untilNext>0?' · Next check in about '+untilNext+' min':' · Next check pending';
  const text='Supabase Auth · Last checked <time datetime="'+checkedAt.toISOString()+'" title="'+escape(tooltip)+'">'+age+'</time>'+next;
  if (status.innerHTML!==text) status.innerHTML=text;
}
function updateInbox() {
  const trigger=$('#inbox-trigger');
  if (!trigger) return;
  const dialog=$('#inbox-dialog');
  const items=inboxItems();
  const unread=items.filter(item=>!inboxSeen.has(item.id));
  if (dialog.open && unread.length) {
    for (const item of unread) inboxSeen.add(item.id);
    writeTableDisplay('inbox-seen',[...inboxSeen]);
  }
  const count=dialog.open?0:unread.length;
  const paused=items.some(item=>item.kind==='supabase') && dashboardReminder.issue==='paused';
  const badge=$('#inbox-count');
  badge.hidden=!count && !paused;
  badge.textContent=count?count>99?'99+':String(count):'!';
  trigger.dataset.unread=String(Boolean(count));
  trigger.dataset.priority=String(paused);
  trigger.setAttribute('aria-label','Notifications'+(paused?', Supabase project paused':'')+(count?', '+count+' unread':''));
  trigger.disabled=!ready;
  if (!dialog.open) return;
  const offline=Boolean(workspaceOffline?.limited);
  const content=items.map(({kind,target,icon,title,detail})=>kind==='supabase'?supabaseReminderCard(offline):
    kind==='signup'?(document.body.hasAttribute('data-demo')?'<div class="inbox-row inbox-signup">':'<a class="inbox-row inbox-signup" href="/access#accounts">')+deskIcon(icon)+'<span><strong>'+escape(title)+'</strong><small>'+
      escape(detail)+'</small></span>'+(document.body.hasAttribute('data-demo')?'</div>':'</a>'):
    '<button type="button" class="inbox-row" data-inbox-action="'+kind+'"'+(target?' data-inbox-target="'+escape(target)+'"':'')+
    (offline && kind!=='sync'?' disabled data-disabled-reason="Reconnect to open this item."':'')+'>'+deskIcon(icon)+
    '<span><strong>'+escape(title)+'</strong><small>'+escape(detail)+'</small></span>'+deskIcon('chevron')+'</button>').join('') ||
    '<p class="empty">'+(offline?'Reconnect to check for new notifications.':'You’re all caught up.')+'</p>';
  const body=$('#inbox-items');
  if (body.innerHTML!==content) body.innerHTML=content;
  updateSupabaseCheckTime();
  $('#inbox-dialog [data-inbox-settings]').disabled=offline;
}
function refreshDashboardReminder() {
  if (!siteAdmin || dashboardReminderLoad || workspaceOffline?.limited) return;
  const workspace=inboxWorkspace;
  const request=api('/supabase-reminder').then(data=>{
    if (siteAdmin && inboxWorkspace===workspace) {
      dashboardReminder=data;
      updateInbox();
    }
  }).catch(()=>{}).finally(()=>{
    if (dashboardReminderLoad===request) dashboardReminderLoad=undefined;
  });
  dashboardReminderLoad=request;
}
function refreshInbox() {
  if (ready && !workspaceOffline?.limited && !document.hidden) {
    loadSharing();
    refreshDashboardReminder();
    if (siteAdmin && !accountSignupLoad) {
      const workspace=inboxWorkspace;
      accountSignupLoad=api('/account-signups').then(({signups})=>{
        if (siteAdmin && inboxWorkspace===workspace) {
          accountSignups=signups;
          updateInbox();
          void saveRegistrationReceipts();
        }
      }).catch(()=>{}).finally(()=>{accountSignupLoad=undefined;});
    }
  }
  updateInbox();
}
$('#inbox-trigger').addEventListener('click',()=>{
  $('#inbox-dialog').showModal();
  refreshInbox();
});
$('#inbox-dialog').addEventListener('click',event=>{
  const button=event.target.closest('button');
  const action=button?.dataset.inboxAction;
  if (!action && !button?.hasAttribute('data-inbox-settings')) return;
  $('#inbox-dialog').close();
  if (action==='sync') $('#sync-indicator').click();
  if (action==='grade') openAssessmentGrade(button.dataset.inboxTarget);
  if (action==='deadline') { const row=byId(button.dataset.inboxTarget); if(row){changeDeskScreen(()=>{view='Calendar';selected=row.occurrence||row.date;month=selected.slice(0,7)});render();} }
  if (action==='sharing') {
    const share=shareData?.incoming?.find(item=>item.share_id===button.dataset.inboxTarget);
    changeDeskScreen(()=>{sharingTab='received';view='Sharing';});
    if (share) openGrant(share.share_id,previewKind(share.type));
  }
  if (!action) openWorkspaceTools('calendar');
});
window.addEventListener('online',refreshInbox);
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) refreshInbox();
});
setInterval(refreshInbox,60000);
