const diaryTextEncoder=new TextEncoder();
const diaryTextDecoder=new TextDecoder('utf-8',{fatal:true});
let diaryKey=null;
let diaryEncryption=null;
let plainDiaryVersion=null;
let diarySetup=false;
const diaryRecoveryContext='semester-desk-diary-recovery';

function diaryEncode(bytes) {
  let binary='';
  for (let offset=0;offset<bytes.length;offset+=8192) {
    binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  }
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
function diaryDecode(value) {
  const base=value.replaceAll('-','+').replaceAll('_','/');
  return Uint8Array.from(atob(base+'='.repeat((4-base.length%4)%4)),c=>c.charCodeAt(0));
}
async function deriveDiaryKey(passphrase,salt) {
  const material=await crypto.subtle.importKey('raw',diaryTextEncoder.encode(passphrase),'PBKDF2',false,['deriveKey']);
  return await crypto.subtle.deriveKey({
    name:'PBKDF2',hash:'SHA-256',salt:diaryDecode(salt),iterations:600000
  },material,{name:'AES-GCM',length:256},true,['encrypt','decrypt']);
}
function diaryVerifierParts(value) {
  const match=typeof value==='string'&&value.match(/^v2\.(v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,})\.(v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,})$/);
  return match?{primary:match[1],wrapped:match[2]}:{primary:value,wrapped:null};
}
function diaryPhraseCandidates(value) {
  const raw=String(value||''),trimmed=raw.trim(),candidates=[raw];
  if (trimmed!==raw) candidates.push(trimmed);
  // Recovery codes are shown in four readable groups. Accept that spacing when
  // a user types or pastes the displayed code; ordinary passphrases stay exact.
  if (/^[A-Za-z0-9_-]{4}(?: [A-Za-z0-9_-]{4}){3}$/.test(trimmed)) {
    const compact=trimmed.replaceAll(' ','');
    if (!candidates.includes(compact)) candidates.push(compact);
  }
  return candidates;
}
function newDiaryRecoveryCode() {
  return diaryEncode(crypto.getRandomValues(new Uint8Array(12)));
}
function presentDiaryRecoveryCode(code) {
  return code.match(/.{1,4}/g)?.join(' ')||code;
}
function diaryPasswordField(label,name,attributes='') {
  return '<label>'+label+'<span class="diary-password-field"><input name="'+name+'" type="password" required maxlength="256" '+attributes+'><button type="button" class="diary-password-toggle" data-diary-password-toggle data-label="'+label.toLowerCase()+'" aria-label="Show '+label.toLowerCase()+'" title="Show '+label.toLowerCase()+'">'+deskIcon('eye')+'</button></span></label>';
}
function hasDiaryRecovery(settings=diaryEncryption) {return Boolean(settings?.verifier?.startsWith('v2.'));}
async function wrapDiaryKeyForRecovery(key,recoveryCode,salt,primaryVerifier) {
  const recoveryKey=await deriveDiaryKey(recoveryCode,salt);
  const raw=await crypto.subtle.exportKey('raw',key);
  const wrapped=await encryptDiaryText(recoveryKey,diaryEncode(new Uint8Array(raw)),diaryRecoveryContext);
  return 'v2.'+primaryVerifier+'.'+wrapped;
}
async function encryptDiaryText(key,text,context) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:diaryTextEncoder.encode(context)},key,diaryTextEncoder.encode(text));
  return 'v1.'+diaryEncode(iv)+'.'+diaryEncode(new Uint8Array(payload));
}
async function decryptDiaryText(key,packet,context) {
  const [version,nonce,data]=packet.split('.');
  if (version!=='v1' || !nonce || !data) throw Error('Unsupported encrypted entry.');
  const payload=await crypto.subtle.decrypt({name:'AES-GCM',iv:diaryDecode(nonce),additionalData:diaryTextEncoder.encode(context)},key,diaryDecode(data));
  return diaryTextDecoder.decode(payload);
}
const diaryContext=entry=>'semester-desk-diary:'+entry.id+':'+entry.date;
const diaryVerifier='semester-desk-diary-check';
const encryptDiaryEntry=(key,entry)=>encryptDiaryText(key,JSON.stringify({title:entry.title,body:entry.body || '[]'}),diaryContext(entry));
async function decryptDiaryEntry(key,entry) {
  try {
    const plain=JSON.parse(await decryptDiaryText(key,entry.body,diaryContext(entry)));
    return {...entry,title:plain.title,body:plain.body,cipher:entry.body,publicTitle:entry.title,protected:true,locked:false};
  } catch {
    return {...entry,title:'Entry could not be unlocked',body:null,unreadable:true};
  }
}
function clearDiaryKey() {
  diaryKey=null;
  diaryEntries=diaryEntries.map(entry=>entry.protected || entry.cipher || String(entry.body||'').startsWith('v1.')
    ? {...entry,title:'Locked entry',publicTitle:entry.publicTitle || entry.title,body:null,locked:true,protected:true,cipher:entry.cipher || entry.body}
    : entry);
  for (const [id,draft] of documentDrafts) if (draft.type==='diary') discardDocumentDraft(id);
  if (formRecord?.type==='diary') {
    formRecord=null;
    richSelection=null;
    $('#fields').replaceChildren();
    $('#delete-description').textContent='';
  }
}
function diaryProtectionPanel() {
  if (!diaryLoaded) return '';
  const protectedCount=diaryEntries.filter(entry=>entry.protected || entry.locked || String(entry.body||'').startsWith('v1.')).length;
  return '<div class="diary-security-actions"><span class="desk-chip">'+(protectedCount?protectedCount+' protected '+(protectedCount===1?'entry':'entries'):'Entries stay unlocked')+'</span>'+
    (diaryKey?'<button type="button" class="diary-security" data-lock-diary="all" aria-label="Lock open diary entries">'+deskIcon('Diary')+'<span>Lock open entries</span></button>':'')+
    (diaryKey && diaryEncryption?'<button type="button" class="desk-link" data-change-diary-passphrase>Passphrase &amp; recovery</button>':'')+'</div>';
}
async function saveDiaryForm(payload) {
  if (!payload.protected && !payload.locked) return await api('/record',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if (!diaryKey) throw Error('Unlock your diary before saving.');
  if (!payload.title.trim() || payload.title.trim().length>180) throw Error('Enter a valid title.');
  if (payload.body.length>80000) throw Error('This entry is too long. Split it into smaller entries.');
  const {salt}=diaryEncryption;
  const cipher=await encryptDiaryEntry(diaryKey,{...payload,title:payload.title.trim()});
  await api('/encrypted-diary',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    id:payload.id,title:payload.title.trim(),date:payload.date,editing:payload.editing,salt,cipher,
    previousBody:payload.diaryBase?.cipher || payload.diaryBase?.body || null
  })});
  return {cipher};
}
async function lockDiary() {
  if (!await finishDiaryEdits(true) || view!=='Diary') return;
  clearDiaryKey();
  render();
}
function showDiaryLockDialog(id) {
  const entry=diaryEntries.find(row=>row.id===id);
  if (!entry || entry.locked || entry.protected || String(entry.body||'').startsWith('v1.')) return;
  const dialog=$('#diary-lock-dialog'),form=$('#diary-lock-form'),existing=Boolean(diaryEncryption);
  form.dataset.entry=id;
  form.innerHTML='<div class="diary-lock-dialog-head">'+deskIcon('Diary')+'<div><h2 id="diary-lock-title">'+(existing?'Lock this entry':'Set up a lock for this entry')+'</h2><p>'+
    (existing?'Enter your passphrase. Other entries stay unlocked.':'Create a passphrase for locked entries. Other entries stay unlocked.')+'</p><small>The entry title and text are encrypted; its date remains visible.</small></div></div>'+
    diaryPasswordField(existing?'Passphrase or recovery code':'Passphrase','phrase',existing?'autocomplete="current-password"':'minlength="8" autocomplete="new-password"')+
    (existing?'<p class="hint diary-password-guidance">Changing the passphrase requires an unlock. If you forget it, use the saved recovery code.</p>':'<p class="hint diary-password-guidance">Use at least 8 characters. A memorable phrase is easier to recall than a PIN.</p>'+diaryPasswordField('Repeat passphrase','confirm','minlength="8" autocomplete="new-password"')+'<label class="diary-confirm"><input name="understand" type="checkbox" required> I saved this passphrase somewhere safe.</label>')+
    '<p class="error" role="alert" data-diary-lock-error></p><div class="dialog-actions"><button type="button" class="secondary" data-cancel-diary-lock>Cancel</button><button type="submit" class="primary">Lock this entry</button></div>';
  if (dialog.open) dialog.close();
  dialog.showModal();
  form.elements.phrase.focus();
}
async function verifyDiaryPhrase(phrase,settings) {
  const parts=diaryVerifierParts(settings.verifier);
  for (const candidate of diaryPhraseCandidates(phrase)) {
    const key=await deriveDiaryKey(candidate,settings.salt);
    try {
      if (await decryptDiaryText(key,parts.primary,diaryVerifier)===diaryVerifier) return key;
    } catch {}
    if (parts.wrapped) {
      try {
        const raw=await decryptDiaryText(key,parts.wrapped,diaryRecoveryContext);
        const recovered=await crypto.subtle.importKey('raw',diaryDecode(raw),{name:'AES-GCM'},true,['encrypt','decrypt']);
        if (await decryptDiaryText(recovered,parts.primary,diaryVerifier)===diaryVerifier) return recovered;
      } catch {}
    }
  }
  throw Error('Incorrect passphrase or recovery code.');
}
async function decryptDiaryEntryWithPhrase(phrase,settings,entry) {
  const raw={...entry,body:entry.cipher || entry.body,title:entry.publicTitle || entry.title};
  const tryKey=async key=>{
    try {
      const plain=JSON.parse(await decryptDiaryText(key,raw.body,diaryContext(raw)));
      if (!plain || typeof plain.title!=='string' || typeof plain.body!=='string') return null;
      return {...raw,title:plain.title,body:plain.body,cipher:raw.body,publicTitle:raw.title,protected:true,locked:false};
    } catch {return null;}
  };
  const parts=diaryVerifierParts(settings.verifier);
  let phraseMatched=false;
  // The entry's AES-GCM tag is the final authority. This also opens older entries
  // if their saved verifier was damaged while the encrypted content is intact.
  for (const candidate of diaryPhraseCandidates(phrase)) {
    const key=await deriveDiaryKey(candidate,settings.salt);
    try {phraseMatched=await decryptDiaryText(key,parts.primary,diaryVerifier)===diaryVerifier || phraseMatched;} catch {}
    const direct=await tryKey(key);
    if (direct) return {key,entry:direct};
    if (parts.wrapped) {
      try {
        const encoded=await decryptDiaryText(key,parts.wrapped,diaryRecoveryContext);
        const recovered=await crypto.subtle.importKey('raw',diaryDecode(encoded),{name:'AES-GCM'},true,['encrypt','decrypt']);
        phraseMatched=true;
        const entryWithRecovery=await tryKey(recovered);
        if (entryWithRecovery) return {key:recovered,entry:entryWithRecovery};
      } catch {}
    }
  }
  if (phraseMatched) throw Error('The passphrase was accepted, but this entry could not be decrypted. Its saved copy is unchanged.');
  throw Error('Incorrect passphrase or recovery code.');
}
async function protectDiaryEntry(form) {
  const id=form.dataset.entry,entry=diaryEntries.find(row=>row.id===id);
  if (!entry || form.dataset.busy==='true') return;
  form.dataset.busy='true';
  const submit=form.querySelector('[type=submit]');submit.disabled=true;
  try {
    if (!await finishDiaryEdits() || view!=='Diary') return;
  const data=new FormData(form),phrase=String(data.get('phrase')||'');
    const create=!diaryEncryption;
    if (create && (phrase.length<8 || phrase!==data.get('confirm') || !data.has('understand'))) throw Error('Use at least 8 characters, repeat the same passphrase, and confirm you saved it.');
    let settings=diaryEncryption,key,recoveryCode;
    if (create) {
      const salt=diaryEncode(crypto.getRandomValues(new Uint8Array(16)));
      key=await deriveDiaryKey(phrase,salt);
      const primaryVerifier=await encryptDiaryText(key,diaryVerifier,diaryVerifier);
      recoveryCode=newDiaryRecoveryCode();
      const verifier=await wrapDiaryKeyForRecovery(key,recoveryCode,salt,primaryVerifier);
      settings={salt,verifier};
    } else key=await verifyDiaryPhrase(phrase,settings);
    const cipher=await encryptDiaryEntry(key,{...entry,title:entry.title.trim()});
    await api('/diary-lock-entry',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      id:entry.id,title:entry.title.trim(),date:entry.date,cipher,previousBody:entry.body,salt:settings.salt,...(create?{verifier:settings.verifier}:{})
    })});
    diaryEncryption=settings;
    diaryEntries=diaryEntries.map(row=>row.id===id?{...row,cipher,publicTitle:'Encrypted diary entry',protected:true,locked:false}:row);
    diaryKey=key;
    $('#diary-lock-dialog').close();
    render();
    showSaveToast('Entry locked.');
    if (recoveryCode) showDiaryRecoveryCode(recoveryCode);
  } catch(error) {
    const message=form.querySelector('[data-diary-lock-error]');
    if (message) message.textContent=error.name==='OperationError'?'Incorrect passphrase or recovery code.':error.message;
  } finally {form.dataset.busy='false';submit.disabled=false;}
}
async function unlockDiaryEntry(form) {
  const id=form.dataset.entry,entry=diaryEntries.find(row=>row.id===id),phrase=String(new FormData(form).get('phrase')||'');
  const message=form.querySelector('[data-diary-unlock-error]');
  const status=form.querySelector('[data-diary-unlock-status]');
  if (!entry || !diaryEncryption) {message.textContent='Diary security details are unavailable. Reload the diary and try again.';return;}
  if (form.dataset.busy==='true') return;
  form.dataset.busy='true';
  const submit=form.querySelector('[type=submit]');submit.disabled=true;
  const originalLabel=submit.textContent;
  submit.textContent='Unlocking…';
  message.textContent='';
  status.textContent='Checking passphrase…';
  try {
    const result=await decryptDiaryEntryWithPhrase(phrase,diaryEncryption,entry);
    diaryKey=result.key;
    diaryEntries=diaryEntries.map(row=>row.id===id?result.entry:row);
    rememberLibraryDocument(id);
    render();
  } catch(error) {
    status.textContent='';
    const wrongPhrase=error.message==='Incorrect passphrase or recovery code.';
    if (wrongPhrase) {
      message.textContent='';
      const dialog=$('#diary-unlock-feedback');
      if (!dialog.open) dialog.showModal();
    } else message.textContent=error.message || 'This entry could not be opened. Its saved copy is unchanged.';
  } finally {
    form.dataset.busy='false';
    if (submit.isConnected) {submit.disabled=false;submit.textContent=originalLabel;}
  }
}
async function removeDiaryEntryLock(id) {
  const entry=diaryEntries.find(row=>row.id===id);
  if (!entry?.protected || entry.locked || !diaryKey || !entry.cipher) return;
  if (!confirm('Remove the lock from this entry? Its title and text will be stored as a normal diary entry.')) return;
  if (!await finishDiaryEdits() || view!=='Diary') return;
  try {
    await api('/diary-unlock-entry',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      id:entry.id,title:entry.title,date:entry.date,body:entry.body,cipher:entry.cipher,salt:diaryEncryption.salt
    })});
    diaryEntries=diaryEntries.map(row=>row.id===id?{...row,protected:false,locked:false,cipher:'',publicTitle:'',body:entry.body,title:entry.title}:row);
    render();
    showSaveToast('Entry lock removed.');
  } catch(error) {
    notice.textContent=error.message;
  }
}
function showDiaryRecoveryCode(code,savedMessage='Diary recovery code saved.') {
  const dialog=$('#diary-recovery-dialog');
  dialog.dataset.savedMessage=savedMessage;
  $('#diary-recovery-code').textContent=presentDiaryRecoveryCode(code);
  $('#diary-recovery-status').textContent='';
  const checkbox=dialog.querySelector('[name=saved]');
  checkbox.checked=false;
  dialog.querySelector('[type=submit]').disabled=true;
  dialog.showModal();
}
const diaryRecoveryDialog=document.getElementById('diary-recovery-dialog');
diaryRecoveryDialog.addEventListener('cancel',event=>event.preventDefault());
diaryRecoveryDialog.addEventListener('click',event=>{if(event.target===diaryRecoveryDialog)event.preventDefault();});
window.addEventListener('beforeunload',event=>{if(diaryRecoveryDialog.open){event.preventDefault();event.returnValue='';}});
diaryRecoveryDialog.querySelector('[name=saved]').addEventListener('change',event=>{
  diaryRecoveryDialog.querySelector('[type=submit]').disabled=!event.target.checked;
});
diaryRecoveryDialog.addEventListener('click',async event=>{
  if(!event.target.closest('[data-copy-diary-recovery]'))return;
  const button=event.target.closest('[data-copy-diary-recovery]');
  try {await navigator.clipboard.writeText($('#diary-recovery-code').textContent);$('#diary-recovery-status').textContent='Recovery code copied.';button.textContent='Copied';}
  catch {$('#diary-recovery-status').textContent='Copy is unavailable here. Select and copy the code above.';}
});
diaryRecoveryDialog.addEventListener('submit',event=>{
  if(event.target.id!=='diary-recovery-form')return;
  event.preventDefault();
  $('#diary-recovery-dialog').close();
  showSaveToast(diaryRecoveryDialog.dataset.savedMessage||'Diary recovery code saved.');
});
async function setDiaryRecovery() {
  if(!diaryEncryption || !diaryKey || hasDiaryRecovery())return;
  if(!await finishDiaryEdits() || view!=='Diary')return;
  const code=newDiaryRecoveryCode();
  const verifier=await wrapDiaryKeyForRecovery(diaryKey,code,diaryEncryption.salt,diaryVerifierParts(diaryEncryption.verifier).primary);
  await api('/diary-recovery',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    salt:diaryEncryption.salt,currentVerifier:diaryEncryption.verifier,verifier
  })});
  diaryEncryption={...diaryEncryption,verifier};
  render();
  showDiaryRecoveryCode(code);
}
async function showDiaryPassphraseDialog() {
  if (!diaryKey || !diaryEncryption) return;
  if (!await finishDiaryEdits(true) || view!=='Diary') return;
  const dialog=$('#diary-passphrase-dialog'),form=$('#diary-passphrase-form');
  form.innerHTML='<div class="diary-lock-dialog-head">'+deskIcon('Diary')+'<div><h2 id="diary-passphrase-title">Change diary passphrase</h2><p>All locked entries will be updated and a new recovery code will be created.</p><small>The old recovery code will stop working. Save the new 16-character code before closing.</small></div></div>'+
    diaryPasswordField('New passphrase','newPhrase','minlength="8" autocomplete="new-password"')+
    '<p class="hint diary-password-guidance">Use at least 8 characters. A memorable short phrase is easier to recall than a PIN.</p>'+
    diaryPasswordField('Repeat new passphrase','confirm','minlength="8" autocomplete="new-password"')+
    '<p id="diary-passphrase-error" class="error" role="alert"></p><div class="dialog-actions"><button type="button" class="secondary" data-cancel-diary-passphrase>Cancel</button><button type="submit" class="primary">Change and create recovery code</button></div>';
  form.dataset.busy='false';
  if (!dialog.open) dialog.showModal();
  form.elements.newPhrase.focus();
}
async function changeDiaryPassphrase(form) {
  if (form.dataset.busy==='true') return;
  if (!diaryKey || !diaryEncryption) {$('#diary-passphrase-error').textContent='Unlock an entry before changing the diary passphrase.';return;}
  const data=new FormData(form),phrase=String(data.get('newPhrase')||''),confirmation=String(data.get('confirm')||'');
  const error=$('#diary-passphrase-error'),submit=form.querySelector('[type=submit]');
  if (phrase.length<8 || phrase!==confirmation) {error.textContent=phrase.length<8?'Use at least 8 characters.':'The passphrases do not match.';return;}
  form.dataset.busy='true';submit.disabled=true;error.textContent='';
  const previousLabel=submit.textContent;submit.textContent='Updating locks…';
  try {
    const oldKey=diaryKey,oldSettings=diaryEncryption;
    const protectedEntries=diaryEntries.filter(entry=>entry.protected || entry.cipher || String(entry.body||'').startsWith('v1.'));
    const plainEntries=await Promise.all(protectedEntries.map(async entry=>{
      const plain=await decryptDiaryEntry(oldKey,{...entry,title:entry.publicTitle||entry.title,body:entry.cipher||entry.body});
      if (plain.unreadable) throw Error('A protected entry could not be read. No locks were changed.');
      return plain;
    }));
    const salt=diaryEncode(crypto.getRandomValues(new Uint8Array(16)));
    const key=await deriveDiaryKey(phrase,salt);
    const primaryVerifier=await encryptDiaryText(key,diaryVerifier,diaryVerifier);
    const recoveryCode=newDiaryRecoveryCode();
    const verifier=await wrapDiaryKeyForRecovery(key,recoveryCode,salt,primaryVerifier);
    const updated=await Promise.all(plainEntries.map(async entry=>({
      id:entry.id,date:entry.date,previousCipher:entry.cipher,cipher:await encryptDiaryEntry(key,entry),entry
    })));
    await api('/diary-passphrase',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      oldSalt:oldSettings.salt,oldVerifier:oldSettings.verifier,salt,verifier,
      entries:updated.map(({id,date,previousCipher,cipher})=>({id,date,previousCipher,cipher}))
    })});
    const byId=new Map(updated.map(item=>[item.id,{...item.entry,cipher:item.cipher,protected:true,locked:false}]));
    diaryEncryption={salt,verifier};
    diaryKey=key;
    diaryEntries=diaryEntries.map(entry=>byId.get(entry.id)||entry);
    $('#diary-passphrase-dialog').close();
    render();
    showDiaryRecoveryCode(recoveryCode,'Passphrase changed. New recovery code saved.');
  } catch(caught) {error.textContent=caught.message||'The passphrase could not be changed. Your entries are unchanged.';}
  finally {form.dataset.busy='false';submit.disabled=false;submit.textContent=previousLabel;}
}
document.addEventListener('click',event=>{
  if (event.target.closest('[data-cancel-diary-passphrase]')) {$('#diary-passphrase-dialog').close();return;}
  const toggle=event.target.closest('[data-diary-password-toggle]');
  if (toggle) {
    const input=toggle.parentElement.querySelector('input');
    if (!input) return;
    const showing=input.type==='password';
    input.type=showing?'text':'password';
    const label=showing?'Hide '+(toggle.dataset.label||'passphrase'):'Show '+(toggle.dataset.label||'passphrase');
    toggle.setAttribute('aria-label',label);toggle.title=label;toggle.innerHTML=deskIcon(showing?'eye-off':'eye');
    return;
  }
  if(event.target.closest('[data-change-diary-passphrase]')) {void showDiaryPassphraseDialog();return;}
  if(!event.target.closest('[data-add-diary-recovery]'))return;
  setDiaryRecovery().catch(error=>{notice.textContent=error.message;});
});
document.addEventListener('submit',event=>{
  if (event.target.id==='diary-lock-form') {event.preventDefault();void protectDiaryEntry(event.target);}
  if (event.target.id==='diary-unlock-form') {event.preventDefault();void unlockDiaryEntry(event.target);}
  if (event.target.id==='diary-passphrase-form') {event.preventDefault();void changeDiaryPassphrase(event.target);}
});
const diaryUnlockFeedback=document.getElementById('diary-unlock-feedback');
diaryUnlockFeedback.addEventListener('click',event=>{
  if (event.target===diaryUnlockFeedback || event.target.closest('[data-close-diary-unlock-feedback],[data-use-diary-recovery]')) {
    const useRecovery=Boolean(event.target.closest('[data-use-diary-recovery]'));
    diaryUnlockFeedback.close();
    if (useRecovery) {
      const status=document.querySelector('[data-diary-unlock-status]');
      if (status) status.textContent='Enter the recovery code you saved when you first locked an entry.';
    }
  }
});
diaryUnlockFeedback.addEventListener('close',()=>{
  const phrase=document.querySelector('#diary-unlock-form input[name="phrase"]');
  if (phrase?.isConnected) {phrase.focus();phrase.select();}
});
document.addEventListener('click',event=>{
  if (event.target.closest('[data-cancel-diary-lock]')) $('#diary-lock-dialog').close();
  const button=event.target.closest('[data-protect-diary-entry]');
  if (button) showDiaryLockDialog(button.dataset.protectDiaryEntry);
  const remove=event.target.closest('[data-remove-diary-lock]');
  if (remove) void removeDiaryEntryLock(remove.dataset.removeDiaryLock);
});
