let shareData;
let shareLoading;
let sharingError = '';
const sharePermissions = [['viewer','Can view'],['editor','Can edit']];
const bundledShareChoices=new Set(['assignment','assessment','class','projectTask']);
const shareDraft={ids:new Set(),email:'',permission:'viewer',search:''};
let sharingTab='received';
const receivedFilters={sender:'',type:'',query:''};
let grantingAccess=false;
function chooseSectionsForSharing(id,kind='record') {
  shareDraft.ids=new Set(id?[kind==='table'?'table:'+id:id]:[]);
  shareDraft.search='';
  if (id) sharingTab='compose';
}
function itemForSharing(key) {
  if (!key.startsWith('table:')) return byId(key);
  const id=key.slice(6);
  const table=(shareData?.tables || customData?.tables || []).find(item=>item.id===id);
  return table && {...table,type:'table'};
}
function shareOptions(items,title) {
  if (!items.length) return '';
  return '<fieldset class="share-options"><legend>'+title+'</legend>'+items.map(item=>{
    const kind=shareBundleTypes.has(item.type)?label[item.type]+' bundle':label[item.type] || 'Table';
    const context=[kind,byId(item.parent)?.title].filter(Boolean).join(' · ');
    const search=escape([item.title,context,title].join(' ').toLocaleLowerCase());
    const key=item.type==='table'?'table:'+item.id:item.id;
    return '<label data-share-choice="'+search+'"><input name="ids" type="checkbox" value="'+key+'"'+
      (shareDraft.ids.has(key)?' checked':'')+'><span><strong>'+escape(item.title)+'</strong>'+
      '<small>'+escape(context)+'</small></span></label>';
  }).join('')+'</fieldset>';
}
function refreshShareChoices(form) {
  if (!form) return;
  const picker=form.elements.recipient;
  form.elements.email.required=!picker || picker.value==='manual';
  const search=shareDraft.search.trim().toLocaleLowerCase();
  for (const group of form.querySelectorAll('.share-options')) {
    let visible=0;
    for (const label of group.querySelectorAll('[data-share-choice]')) {
      label.hidden=!label.dataset.shareChoice.includes(search);
      if (!label.hidden) visible++;
    }
    group.hidden=visible===0;
  }
  form.querySelector('[data-share-no-results]').hidden=Boolean(form.querySelector('.share-options:not([hidden])'));
  const count=shareDraft.ids.size;
  const viewOnly=[...shareDraft.ids].some(key=>!shareEditorKinds.has(itemForSharing(key)?.type));
  const permission=form.elements.permission;
  permission.querySelector('[value="editor"]').disabled=viewOnly;
  if (viewOnly) permission.value=shareDraft.permission='viewer';
  form.querySelector('[data-share-view-only]').hidden=!viewOnly;
  form.querySelector('#share-count').textContent=count+' selected';
  const selected=form.querySelector('.share-selected');
  selected.hidden=count===0;
  selected.innerHTML=[...shareDraft.ids].map(id=>{
    const record=itemForSharing(id);
    if (!record) return '';
    return '<li><button type="button" data-share-remove="'+id+'" aria-label="Remove '+escape(record.title)+' from selection"'+
      (grantingAccess?' disabled':'')+'>'+escape(record.title)+' <span aria-hidden="true">×</span></button></li>';
  }).join('');
  form.querySelector('[data-share-clear]').disabled=count===0 || grantingAccess;
  form.querySelector('[type="submit"]').disabled=count===0 || grantingAccess;
  for (const control of form.querySelectorAll('input,select')) control.disabled=grantingAccess;
}
function sharingView() {
  const tableOptions=(shareData?.tables || customData?.tables || []).map(table=>({...table,type:'table'}));
  for (const key of shareDraft.ids) {
    if ((!key.startsWith('table:') || shareData) && !itemForSharing(key)) shareDraft.ids.delete(key);
  }
  const options=shareGroups.map(([name,kinds])=>shareOptions(
    kinds.includes('table')?tableOptions:records.filter(record=>kinds.includes(record.type) && !bundledShareChoices.has(record.type)),name)).join('');
  const recipients=shareData?.recipients ?? [...new Set((shareData?.outgoing || []).map(item=>item.recipient_email))].sort();
  const manual=Boolean(shareDraft.email && !recipients.includes(shareDraft.email));
  const recipientPicker=recipients.length?select('recipient','Friend’s sign-in email',manual?'manual':shareDraft.email,
    [['','Choose a friend'],...recipients.map(email=>[email,email]),['manual','Enter another email…']],true):'';
  const setup = options ? '<form id="share-form">'
    +'<div class="share-recipient"><div>'+recipientPicker+
      '<label class="typed-recipient"'+(recipientPicker && !manual?' hidden':'')+'>'+(recipientPicker?'Email address':'Friend’s sign-in email')+
      '<input name="email" type="email" required maxlength="254" autocomplete="off" value="'+escape(shareDraft.email)+'"></label></div>'
    +select('permission','Permission for selected items',shareDraft.permission,sharePermissions)+'</div>'
    +'<p class="hint" data-share-view-only hidden>One or more selected items can only be shared for viewing.</p>'
    +'<label class="share-search">Find items<input name="sectionSearch" type="search" value="'+escape(shareDraft.search)+'" placeholder="Search by name or type"></label>'
    +'<div class="share-picker">'+options+'<p class="empty" data-share-no-results hidden>No items match.</p></div>'
    +'<ul class="share-selected" aria-label="Selected items" hidden></ul>'
    +'<p class="hint">Sharing a semester or module includes its coursework, timetable and linked items. Grades stay private. Sharing a project includes its phases, tasks and notes.</p>'
    +'<div class="share-submit"><span id="share-count" role="status"></span><button type="button" class="desk-link" data-share-clear>Clear selection</button><button type="submit" class="primary">Grant access</button></div></form>'
    : '<p class="empty">Add something to your workspace to share it.</p>';
  const outgoing = shareData?.outgoing.map(share=>{
    const table=share.type==='table';
    const permission=shareEditorKinds.has(share.type)?
      '<select data-share-permission="'+share.id+'" aria-label="Permission for '+escape(share.recipient_email)+' on '+escape(share.title)+'">'
      +sharePermissions.map(([value,name])=>'<option value="'+value+'"'+(value===share.permission?' selected':'')+'>'+name+'</option>').join('')+'</select>'
      :'<span class="desk-chip">Can view</span>';
    const scope=share.type==='semester' && share.semester_details===0?' · Module list only. Share again to include module details.':'';
    return '<div class="row share-row"><div class="row-info"><strong>'+escape(share.title)+'</strong><small>'+escape(share.recipient_email)+scope+'</small></div>'+
      permission+discussionButton(share.id)+'<button class="small" data-revoke-share="'+share.id+'" data-share-kind="'+(table?'table':'record')+
      '" aria-label="Revoke access to '+escape(share.title)+' for '+escape(share.recipient_email)+'">Revoke</button></div>';
  }).join('');
  const empty = shareData ? 'Nothing here yet.' : sharingError ? 'Sharing details could not be loaded.' : 'Loading…';
  const tabs=[['received','Shared with me'],['compose','Share items'],['sent','Sent'],['activity','Activity']];
  const tabBar='<div class="project-modes sharing-tabs" role="group" aria-label="Sharing views">'+tabs.map(([key,title])=>
    '<button type="button" class="small" data-sharing-tab="'+key+'" aria-pressed="'+(sharingTab===key)+'">'+title+'</button>').join('')+'</div>';
  return tabBar+(sharingTab==='activity'?activityPanel():'')+'<section class="panel sharing-compose"'+(sharingTab==='compose'?'':' hidden')+
    '><div class="section-head"><h2>'+deskIcon('sharing')+' Share items</h2></div>'+setup+'</section>'+
    '<section class="panel sharing-received"'+(sharingTab==='received'?'':' hidden')+'><h2>Shared with me</h2>'+receivedSharesView(empty)+'</section>'+
    '<section class="panel"'+(sharingTab==='sent'?'':' hidden')+'><h2>Items I’ve shared</h2>'+
    (outgoing || '<p class="empty">'+empty+'</p>')+'</section>'+
    (sharingError?'<button class="secondary" data-retry-sharing>Retry</button>':'');
}
function receivedGroups() {
  const groups=new Map();
  for (const item of shareData?.incoming || []) {
    if (!groups.has(item.share_id)) groups.set(item.share_id,[]);
    groups.get(item.share_id).push(item);
  }
  return [...groups.values()];
}
const senderKey=share=>share.sender_id || 'unknown';
const senderLabel=share=>share.sender_name || (share.sender_id?'Friend · '+share.sender_id.slice(-6):'Unknown sender');
function shareIcon(type) {
  return ({note:'Notes',project:'Projects',semester:'University',module:'University',table:'Tables',
    task:'check',habit:'Habits',revision:'Revision',study:'Calendar',class:'Timetable'})[type] || 'Deadlines';
}
function previewKind(type) {
  return shareBundleTypes.has(type)?'bundle':['note','table'].includes(type)?type:'entry';
}
function permissionBadge(permission) {
  const edit=permission==='editor';
  return '<span class="share-permission" data-editable="'+edit+'">'+
    (edit?deskIcon('pencil')+' Can edit':'View only')+'</span>';
}
function receivedSharesView(empty) {
  const groups=receivedGroups();
  if (!groups.length) return '<p class="empty">'+empty+'</p>';
  const senders=new Map(groups.map(([share])=>[senderKey(share),senderLabel(share)]));
  const types=new Set(groups.map(([share])=>share.type));
  if (!senders.has(receivedFilters.sender)) receivedFilters.sender='';
  if (!types.has(receivedFilters.type)) receivedFilters.type='';
  return '<div class="shared-incoming-filters"><label class="share-query">Search<span class="desk-search">'+deskIcon('search')+
    '<input aria-label="Search shared items" type="search" data-received-filter="query" placeholder="Search shared items" value="'+
    escape(receivedFilters.query)+'"></span></label>'+
    select('sender','From',receivedFilters.sender,[['','All senders'],...[...senders].sort((a,b)=>a[1].localeCompare(b[1]))])
      .replace('<select ','<select data-received-filter="sender" ')+
    select('type','Type',receivedFilters.type,[['','All types'],...[...types].map(type=>[type,label[type] || 'Table'])])
      .replace('<select ','<select data-received-filter="type" ')+'</div>'+
    '<div id="shared-incoming-results">'+receivedShareCards(groups)+'</div>';
}
function receivedShareCards(groups) {
  const search=receivedFilters.query.trim().toLocaleLowerCase();
  const bySender=new Map();
  for (const rows of groups) {
    const [share]=rows;
    const sender=senderKey(share);
    if ((receivedFilters.sender && receivedFilters.sender!==sender) || (receivedFilters.type && receivedFilters.type!==share.type)) continue;
    const text=[share.title,senderLabel(share),label[share.type] || 'Table',...rows.map(row=>row.child_title)].join(' ').toLocaleLowerCase();
    if (!text.includes(search)) continue;
    if (!bySender.has(sender)) bySender.set(sender,{name:senderLabel(share),rows:[]});
    bySender.get(sender).rows.push(rows);
  }
  const card=rows=>{
    const [share]=rows;
    const type=label[share.type] || 'Table';
    const icon=shareIcon(share.type);
    const kind=previewKind(share.type);
    const preview=['bundle','note','table'].includes(kind);
    const controls='<div class="shared-card-actions">'+(preview?
      '<button type="button" class="small" data-open-shared="'+share.share_id+'" data-share-kind="'+kind+
        '" aria-haspopup="dialog" aria-label="Open '+type.toLowerCase()+' '+escape(share.title)+'">Open</button>':'')+
      discussionButton(share.share_id)+'<button type="button" class="desk-link" data-copy-share="'+share.share_id+'" data-copy-kind="'+(share.type==='table'?'table':'record')+
      '" data-copy-review="'+String(['module','semester'].includes(share.type))+
      '" aria-label="Copy '+escape(share.title)+' to my workspace">Copy to my workspace</button></div>';
    return '<article class="shared-card"><div class="shared-card-heading"><span class="card-icon">'+deskIcon(icon)+'</span>'+
      '<div class="shared-caption"><h4>'+escape(share.title)+'</h4><small>'+type+'</small></div>'+permissionBadge(share.permission)+'</div>'+(!preview?'<div class="shared-card-entries">'+rows.filter(row=>row.child_id).map(sharedItem).join('')+'</div>':'')+
      controls+'</article>';
  };
  return [...bySender.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(group=>'<section class="shared-sender">'+
    '<h3>From '+escape(group.name)+'</h3><div class="shared-card-grid">'+group.rows.map(card).join('')+'</div></section>').join('') ||
    '<p class="empty">No shared items match these filters.</p>';
}
function filterReceivedShares(event) {
  const key=event.target.dataset.receivedFilter;
  const results=$('#shared-incoming-results');
  if (!key || !results) return;
  receivedFilters[key]=event.target.value;
  results.innerHTML=receivedShareCards(receivedGroups());
}
document.addEventListener('input',filterReceivedShares);
document.addEventListener('change',filterReceivedShares);
document.addEventListener('click',event=>{
  const tab=event.target.closest('[data-sharing-tab]');
  if (!tab) return;
  sharingTab=tab.dataset.sharingTab;
  if (sharingTab==='activity') void loadActivity();
  render();
  $('[data-sharing-tab="'+sharingTab+'"]')?.focus();
});
let copyingShare=false;
let reviewedShare;
const copyShareDialog=document.getElementById('share-copy-dialog');
const postSharedCopy=body=>api('/copy-shared',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

function showCopyReview(share,review) {
  reviewedShare={...share,review:review.review};
  $('#share-copy-name').textContent=review.title;
  $('#share-copy-error').textContent='';
  $('#share-copy-sections').innerHTML=review.sections.map(({key,title,count,matched,replaceable})=>{
    const required=key==='modules';
    return '<div class="share-copy-section"><label class="share-copy-checkbox"><input type="checkbox" name="include" value="'+key+
      '" checked'+(required?' disabled':'')+'><span><strong>'+escape(title)+'</strong><small>'+count+' '+(count===1?'item':'items')+
      (required?' · Included':'')+(matched?' · '+matched+' matching':'')+'</small></span></label>'+
      (matched && replaceable!==false?'<label class="share-copy-overlap">If items match<select name="overwrite" data-copy-section="'+key+'">'+
        '<option value="keep">Keep mine</option><option value="replace">Use shared version</option></select></label>':'')+'</div>';
  }).join('') || '<p class="hint">Copy this semester and its available module list.</p>';
  copyShareDialog.showModal();
}

async function finishSharedCopy(result,id) {
  if (result.copied || result.replaced) {
    document.dispatchEvent(new Event('semester-desk:changed'));
    await load();
    if (result.kind==='table') await loadCustomData();
  }
  $('[data-copy-share="'+id+'"]')?.focus({preventScroll:true});
  const counts=[result.copied && result.copied+' copied',result.replaced && result.replaced+' updated',
    result.skipped && result.skipped+' kept'].filter(Boolean);
  showSaveToast(counts.length?counts.join(' · ')+'.':'Your workspace is up to date.');
}

async function copyReceivedShare(button) {
  if (copyingShare || workspaceOffline?.limited) return;
  copyingShare=true;
  button.disabled=true;
  try {
    const share={id:button.dataset.copyShare,kind:button.dataset.copyKind};
    if (button.dataset.copyReview==='true') showCopyReview(share,await postSharedCopy({...share,preview:true}));
    else await finishSharedCopy(await postSharedCopy(share),share.id);
  } catch(error) {
    notice.textContent=error.message;
  } finally {
    copyingShare=false;
    button.disabled=false;
  }
}
document.getElementById('share-copy-cancel').onclick=()=>copyShareDialog.close();
copyShareDialog.addEventListener('change',event=>{
  if (event.target.name!=='include') return;
  const choice=event.target.closest('.share-copy-section').querySelector('select');
  if (choice) choice.disabled=!event.target.checked;
});
copyShareDialog.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (copyingShare || !reviewedShare || workspaceOffline?.limited) return;
  const share=reviewedShare;
  const form=event.target, button=event.submitter;
  copyingShare=true;
  button.disabled=true;
  $('#share-copy-error').textContent='';
  try {
    const sections=[...form.querySelectorAll('[name="include"]:checked')].map(input=>input.value);
    const overwrite=[...form.querySelectorAll('[data-copy-section]:enabled')].filter(input=>input.value==='replace')
      .map(input=>input.dataset.copySection);
    const result=await postSharedCopy({...share,sections,overwrite});
    copyShareDialog.close();
    await finishSharedCopy(result,share.id);
  } catch (error) {
    $('#share-copy-error').textContent=error.message;
  } finally {
    copyingShare=false;
    button.disabled=false;
  }
});
function sharedItem(row) {
  const title = row.child_type==='class' ? row.child_format : row.child_title;
  const details=[label[row.child_type],row.date && dayLabel(row.date),weekLabel(row.weekday),
    row.time && (row.time+(row.end_time?'–'+row.end_time:'')+' Berlin time'),row.location,
    row.child_type==='projectTask' && statuses.find(([key])=>key===row.child_format)?.[1]];
  const settings=dataFor({body:row.child_body});
  if (row.child_type==='assessment') details.push(assessmentCaption({body:row.child_body}));
  if (row.child_type==='gradeComponent' && settings.score!=null) details.push(settings.score+'% earned · '+settings.weight+'% module weight');
  if (row.child_type==='module' && row.child_format) details.push(row.child_format);
  if (row.child_type==='task' && row.repeat!=='none') details.push(row.repeat==='daily'?'Daily':'Weekly');
  if (row.child_type==='study' && settings.duration) details.push(planMinutes(settings.duration));
  if (row.child_type==='revision' && settings.confidence) details.push(settings.confidence+' confidence');
  if (row.child_type==='habit' && settings.days) details.push(settings.mode==='daily'?'Daily':
    settings.mode==='flexible'?settings.goal+' days per week':settings.days.map(day=>habitDays[day]).join(', '));
  return '<div class="row"><div class="row-info"><strong>'+escape(title)+'</strong><small>'+details.filter(Boolean).map(escape).join(' · ')+'</small></div>'
    +(row.permission==='editor' && shareEditorKinds.has(row.child_type) && !shareBundleTypes.has(row.child_type)?
      '<button class="small" data-edit-share="'+row.share_id+'" data-shared-item="'+row.child_id+'" aria-label="Edit '+escape(title)+'">Edit</button>':'')
    +'</div>';
}
async function loadSharing() {
  if (shareLoading) return shareLoading;
  shareLoading=(async()=>{
    try {
      const workspace=inboxWorkspace;
      const incoming=await api('/sharing');
      if (!ready || workspace!==inboxWorkspace) return;
      const changed=Boolean(sharingError) || JSON.stringify(incoming)!==JSON.stringify(shareData);
      const previousGrants=shareData?.incoming;
      shareData=incoming;
      sharingError='';
      updateInbox();
      if (changed) refreshReceivedViews(previousGrants);
      if (changed && sharedPreview && $('#shared-preview').open) {
        const previous=sharedPreview;
        const row=incoming.incoming.find(item=>item.share_id===previous.id);
        if (!row) $('#shared-preview').close();
        else void refreshSharedPreview();
      }
      if (view==='Sharing' && changed) {
        render();
        notice.textContent='';
      }
    } catch (error) {
      sharingError=error.message;
      if (view==='Sharing') {
        render();
        notice.textContent=sharingError;
      }
    }
  })();
  try { await shareLoading; }
  finally { shareLoading=null; }
}

async function revokeShare(button) {
  button.disabled=true;
  try {
    const query=new URLSearchParams({id:button.dataset.revokeShare,kind:button.dataset.shareKind});
    await api('/sharing?'+query,{method:'DELETE'});
    if (shareLoading) await shareLoading;
    await loadSharing();
    if (view==='Sharing' && !sharingError) notice.textContent='Access revoked.';
  } catch (error) {
    if (view==='Sharing') notice.textContent=error.message;
    button.disabled=false;
  }
}
document.addEventListener('input',event=>{
  const input=event.target;
  const form=input.closest('#share-form');
  if (!form) return;
  if (input.name==='recipient') {
    const manual=input.value==='manual';
    form.querySelector('.typed-recipient').hidden=!manual;
    shareDraft.email=form.elements.email.value=manual?'':input.value;
    if (manual) form.elements.email.focus();
  }
  if (input.name==='email') shareDraft.email=input.value;
  if (input.name==='permission') shareDraft.permission=input.value;
  if (input.name==='sectionSearch') shareDraft.search=input.value;
  if (input.name==='ids') {
    if (input.checked) shareDraft.ids.add(input.value);
    else shareDraft.ids.delete(input.value);
  }
  refreshShareChoices(form);
});
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-share-clear], [data-share-remove]');
  if (!button) return;
  const id=button.dataset.shareRemove;
  if (id) shareDraft.ids.delete(id);
  else shareDraft.ids.clear();
  const form=button.closest('form');
  for (const input of form.querySelectorAll('[name="ids"]')) input.checked=shareDraft.ids.has(input.value);
  refreshShareChoices(form);
  form.elements.sectionSearch.focus();
});
document.addEventListener('submit',async event=>{
  if (event.target.id!=='share-form') return;
  event.preventDefault();
  if (grantingAccess || !shareDraft.ids.size) return;
  grantingAccess=true;
  const form=event.target;
  refreshShareChoices(form);
  try {
    const {count}=await api('/sharing',{
      method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        ids:[...shareDraft.ids].filter(key=>!key.startsWith('table:')),
        tableIds:[...shareDraft.ids].filter(key=>key.startsWith('table:')).map(key=>key.slice(6)),
        email:form.elements.recipient && form.elements.recipient.value!=='manual'?form.elements.recipient.value:form.elements.email.value,permission:form.elements.permission.value
      })
    });
    chooseSectionsForSharing();
    if (shareLoading) await shareLoading;
    await loadSharing();
    showSaveToast('Access granted to '+count+(count===1?' item.':' items.'));
  } catch (error) {
    if (view==='Sharing') notice.textContent=error.message;
  } finally {
    grantingAccess=false;
    refreshShareChoices($('#share-form'));
  }
});

function openSharedEditor(shareId,itemId) {
  const bundle=$('#shared-preview').open && sharedPreview?.id===shareId && sharedPreview.kind==='bundle'?sharedPreview.data:null;
  const item=bundle?.root.id===itemId?bundle.root:bundle?.items.find(entry=>entry.id===itemId);
  if (item?.type==='module' && bundle.permission==='editor') return edit({...item,share_id:shareId});
  if (item?.type==='note' && bundle.permission==='editor') {
    editSharedNotePreview(item,shareId);
    return;
  }
  const row=item && bundle.permission==='editor'?sharedBundleRow(item,bundle.root,shareId,bundle.permission):
    shareData?.incoming.find(entry=>entry.share_id===shareId && entry.child_id===itemId && entry.permission==='editor');
  if (!row) return;
  edit({
    id:row.child_id,share_id:row.share_id,shared_title:row.title,
    type:row.child_type,title:row.child_title,format:row.child_format,
    assessmentFormat:row.module_format || row.format,
    date:row.date,time:row.time,end_time:row.end_time,weekday:row.weekday,location:row.location,repeat:row.repeat
  });
}
document.addEventListener('change',async event=>{
  const input=event.target;
  const id=input.dataset.sharePermission;
  if (!id) return;
  input.disabled=true;
  try {
    await api('/sharing',{
      method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,change:true,permission:input.value})
    });
    if (shareLoading) await shareLoading;
    await loadSharing();
    if (view==='Sharing' && !sharingError) notice.textContent='Permission updated.';
  } catch (error) {
    if (view==='Sharing') notice.textContent=error.message;
    input.value=shareData?.outgoing.find(share=>share.id===id)?.permission || 'viewer';
  } finally {
    input.disabled=false;
  }
});


let sharedPreview;
function sharedBundleRow(item,root,shareId,permission) {
  return {...item,share_id:shareId,permission,child_id:item.id,child_title:item.title,child_type:item.type,child_format:item.format,
    child_body:item.body,module_format:item.module_format || (root.type==='module' && item.parent===root.id?root.format:null)};
}
function sharedNoteBody(body) {
  return readRich(body).map(item=>richHTML(item)).join('').replaceAll('<input type="checkbox"','<input disabled type="checkbox"') ||
    '<p class="empty">This note is empty.</p>';
}
function sharedBundleMarkup({root,items,permission,details},shareId) {
  const sharedLink=(item,kind)=>{
    const source=shareData?.incoming.find(r=>r.share_id===shareId);
    const target=sharedRecords(kind).find(row=>row.source===item.id && row.grant.sender_id===source?.sender_id);
    if (!target) return '';
    return '<button class="project-resource-card" data-received-'+kind+'="'+target.id+'"><span class="card-icon">'+
      deskIcon(shareIcon(kind))+'</span><span class="project-resource-text"><strong>'+escape(item.title)+'</strong><small>'+
      (target.permission==='editor'?'Can edit':'View only')+'</small></span>'+deskIcon('chevron')+'</button>';
  };
  const entries=list=>list.map(item=>{
    if (item.type!=='note') {
      return sharedItem(sharedBundleRow(item,root,shareId,permission));
    }
    return sharedLink(item,'note') || '<details class="shared-bundle-note"><summary>'+escape(item.title)+'</summary>'+
      '<div class="document-read">'+sharedNoteBody(item.body)+'</div>'+
      (permission==='editor'?'<button class="small" data-edit-share="'+shareId+'" data-shared-item="'+item.id+
        '" aria-label="Edit '+escape(item.title)+'">Edit note</button>':'')+'</details>';
  }).join('');
  const section=(title,body)=>body?'<section class="shared-bundle-section module-dialog-section"><h3>'+title+'</h3>'+body+'</section>':'';
  const projectBody=project=>{
    const tasks=items.filter(item=>item.type==='projectTask' && item.parent===project.id);
    const notes=items.filter(item=>item.type==='note' && item.project_id===project.id);
    const phases=projectPhases(project);
    const phaseIds=new Set(phases.map(phase=>phase.id));
    const loose=tasks.filter(item=>!phaseIds.has(dataFor(item).phase));
    const done=tasks.filter(item=>item.format==='done').length;
    return '<div class="shared-progress"><progress aria-label="Project progress" value="'+done+'" max="'+Math.max(1,tasks.length)+'"></progress>'+
      '<small>'+done+' of '+tasks.length+' tasks done</small></div>'+
      phases.map(phase=>'<div class="shared-bundle-phase"><h4>'+escape(phase.title)+'</h4>'+
        (entries(tasks.filter(item=>dataFor(item).phase===phase.id)) || '<p class="hint">No tasks yet.</p>')+'</div>').join('')+
      section(phases.length?'Tasks outside phases':'Tasks',entries(loose))+
      section('Linked notes',entries(notes));
  };

  if (root.type==='project') return projectBody(root);
  const groups=[
    ['Assignments',['assignment']],['Assessments',['assessment']],['Classes',['class']],
    ['Study plan',['study','revision']]
  ];
  const moduleBody=(module,list)=>{
    const projects=list.filter(item=>item.type==='project');
    const projectIds=new Set(projects.map(item=>item.id));
    const {code,credits,scale}=dataFor(module);
    const context=[module.format,code,credits!=null?credits+(scale==='india'?' credits':' ECTS'):'',
      module.weekday && module.time?'Weekly assignment deadline '+weekLabel(module.weekday)+' · '+module.time+' Berlin time':''
    ].filter(Boolean).map(escape);
    return (context.length?'<p class="hint">'+context.join(' · ')+'</p>':'')+
      groups.map(([title,kinds])=>section(title,entries(list.filter(item=>kinds.includes(item.type))))).join('')+
      section('Linked notes',entries(list.filter(item=>item.type==='note' && !projectIds.has(item.project_id))))+
      section('Linked projects',projects.map(project=>sharedLink(project,'project') || '<div class="shared-bundle-phase"><h4>'+escape(project.title)+'</h4>'+
        projectBody(project)+'</div>').join(''));
  };
  if (root.type==='module') return moduleBody(root,items)+
    (items.length?'':'<p class="empty">This module has no linked items yet.</p>');
  const modules=items.filter(item=>item.type==='module');
  return (details?'':'<p class="hint">This share contains the module list.</p>')+
    (modules.length?modules.map(module=>'<details class="shared-bundle-note"><summary>'+escape(module.title)+'</summary>'+
      moduleBody(module,items.filter(item=>item.parent===module.id))+'</details>').join(''):
      '<p class="empty">This semester has no modules yet.</p>');
}
function sharedTableMarkup(data) {
  const values=new Map(data.cells.map(cell=>[cell.row_id+'/'+cell.column_id,cell.value]));
  const cells=(row,column)=>{
    const value=values.get(row.id+'/'+column.id);
    if (!value && column.kind!=='checkbox') return '—';
    if (column.kind==='url') {
      const url=resourceURL(value);
      if (url) return '<a href="'+escape(url.href)+'" target="_blank" rel="noopener noreferrer">'+escape(url.hostname)+'</a>';
    }
    return escape(customValue(column,value || ''));
  };
  const rows=data.rows.map(row=>[escape(row.title),...data.columns.map(column=>cells(row,column))]);
  return '<p class="hint">Linked records are available only if they’re shared separately.</p>'+
    table(['Name',...data.columns.map(column=>column.title)],rows,data.title);
}
function openSharedPreview(id,kind,moduleId='',childId='') {
  if (!['note','table','bundle','entry'].includes(kind) || workspaceOffline?.limited) return;
  const dialog=$('#shared-preview');
  const title=$('#shared-preview-title');
  const content=$('#shared-preview-content');
  const editButton=$('#shared-preview-edit');
  const current={id,kind,moduleId,childId};
  sharedPreview=current;
  title.textContent={note:'Shared note',table:'Shared table',bundle:'Shared bundle',entry:'Shared item'}[kind];
  content.innerHTML='<p class="hint" role="status">Loading…</p>';
  editButton.hidden=true;
  dialog.showModal();
  return refreshSharedPreview();
}
async function refreshSharedPreview() {
  const current=sharedPreview;
  const dialog=$('#shared-preview');
  if (!current || !dialog.open) return;
  const {id,kind}=current;
  const requestId=current.requestId=Symbol();
  const title=$('#shared-preview-title');
  const content=$('#shared-preview-content');
  const editButton=$('#shared-preview-edit');
  try {
    const share=shareData?.incoming.find(item=>item.share_id===id);
    const data=kind==='entry'?shareData?.incoming.find(r=>r.share_id===id && (!current.childId || r.child_id===current.childId)):await api('/shared-'+kind+'?id='+encodeURIComponent(id));
    if (sharedPreview!==current || current.requestId!==requestId || !dialog.open) return;
    if (!data) throw Error('This item is no longer shared with you.');
    if (current.moduleId) {
      data.root=data.items.find(row=>row.type==='module' && row.id===current.moduleId);
      if (!data.root) throw Error('Module unavailable.');
      data.items=data.items.filter(row=>row.parent===data.root.id || data.items.some(project=>project.type==='project' &&
        project.parent===data.root.id && (row.project_id===project.id || row.parent===project.id)));
    }
    current.permission=data.permission || 'viewer';
    title.textContent=data.root?.title || (kind==='entry'?data.child_title:data.title);
    current.data=data;
    if (kind==='note') {
      content.innerHTML='<div class="document-read">'+sharedNoteBody(data.body)+'</div>';
      editButton.hidden=data.permission!=='editor';
    } else if (kind==='entry') content.innerHTML=sharedItem(data);
    else content.innerHTML=kind==='bundle'?sharedBundleMarkup(data,id):sharedTableMarkup(data);
    if (data.root?.type==='module' && data.permission==='editor')
      content.insertAdjacentHTML('afterbegin','<button class="desk-link" data-edit-share="'+id+'" data-shared-item="'+data.root.id+'">Edit module</button>');
    const type=data.root?.type || (kind==='entry'?data.child_type:share?.type) || kind;
    if (kind==='entry' && !shareEditorKinds.has(type)) current.permission='viewer';
    const sender=share?senderLabel(share):'Shared with me';
    content.insertAdjacentHTML('afterbegin','<div class="shared-byline"><span class="card-icon">'+deskIcon(shareIcon(type))+
      '</span><span class="shared-caption"><strong>Shared by '+escape(sender)+'</strong><small>'+escape(label[type] || 'Table')+
      '</small></span>'+permissionBadge(current.permission)+discussionButton(id)+'</div>');
    workspaceOffline?.updateControls();
  } catch(error) {
    if (sharedPreview===current && current.requestId===requestId && dialog.open) {
      current.data=null;
      editButton.hidden=true;
      content.textContent=error.message;
    }
  }
}
document.getElementById('shared-preview-close').addEventListener('click',()=>$('#shared-preview').close());
document.getElementById('shared-preview').addEventListener('close',()=>{
  sharedPreview=null;
  $('#shared-preview-content').replaceChildren();
  $('#shared-preview-title').textContent='';
});
document.getElementById('shared-preview-edit').addEventListener('click',()=>{
  const note=sharedPreview?.data;
  if (!note || note.permission!=='editor' || workspaceOffline?.limited) return;
  const {id}=sharedPreview;
  editSharedNotePreview(note,id);
});
function editSharedNotePreview(note,shareId) {
  edit({id:note.id,type:'note',title:note.title,body:note.body,share_id:shareId,noteBase:{title:note.title,body:note.body || '[]'}});
}
