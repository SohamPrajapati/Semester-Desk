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
  return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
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
    return {...entry,title:plain.title,body:plain.body,cipher:entry.body};
  } catch {
    return {...entry,title:'Entry could not be unlocked',body:null,unreadable:true};
  }
}
function clearDiaryKey() {
  diaryKey=null;
  diarySetup=false;
  diaryEntries=[];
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
  if (diaryEncryption && diaryKey) {
    return '<div class="diary-security-actions">'+(hasDiaryRecovery()?'<span class="desk-chip diary-recovery-ready">Recovery code set</span>':'<button type="button" class="desk-link" data-add-diary-recovery>Set up recovery</button>')+
      '<button type="button" class="diary-security" data-lock-diary aria-label="Lock diary" title="Diary unlocked">'+deskIcon('Diary')+'<span>Lock diary</span></button></div>';
  }
  if (!diaryEncryption && !diarySetup) {
    return '<button type="button" class="diary-security" data-encrypt-diary aria-label="Protect diary with a passphrase">'+deskIcon('Diary')+'<span>Protect diary</span></button>';
  }
  const enable=!diaryEncryption;
  return '<form id="diary-protection-form" class="diary-protection"><h2>'+(enable?'Set up diary lock':'Unlock diary')+'</h2>'
    +(enable?'<p>Encrypts titles and text, including existing entries. Entry dates remain visible. You will create a separate recovery code next.</p>':'<p>Enter your passphrase or recovery code to read or edit entries on this device.</p>')
    +'<label>'+(enable?'Passphrase':'Passphrase or recovery code')+'<input type="password" name="phrase" required maxlength="256" '+(enable?'minlength="12" autocomplete="new-password"':'autocomplete="current-password"')+'></label>'
    +(enable?'<label>Repeat passphrase<input type="password" name="confirm" required minlength="12" maxlength="256" autocomplete="new-password"></label>'
      +'<label class="diary-confirm"><input type="checkbox" name="understand" required> I saved my passphrase and want to encrypt my existing entries.</label>':'')
    +'<div class="module-actions"><button class="primary">'+(enable?'Protect diary':'Unlock diary')+'</button></div><p id="diary-protection-error" role="alert" class="error"></p></form>';
}
async function saveDiaryForm(payload) {
  if (!diaryEncryption) return await api('/record',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if (!diaryKey) throw Error('Unlock your diary before saving.');
  if (!payload.title.trim() || payload.title.trim().length>180) throw Error('Enter a valid title.');
  if (payload.body.length>80000) throw Error('This entry is too long. Split it into smaller entries.');
  const {salt}=diaryEncryption;
  const cipher=await encryptDiaryEntry(diaryKey,{...payload,title:payload.title.trim()});
  await api('/encrypted-diary',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    id:payload.id,date:payload.date,editing:payload.editing,salt,cipher,previousCipher:payload.diaryBase?.cipher
  })});
  return {cipher};
}
async function openDiaryProtection() {
  if (!await finishDiaryEdits() || view!=='Diary' || diaryEncryption) return;
  // Load the saved snapshot before offering to encrypt it.
  await loadDiary();
  if (view!=='Diary' || diaryEncryption) return;
  diarySetup=true;
  render();
  $('#diary-protection-form input')?.focus();
}
async function lockDiary() {
  if (!await finishDiaryEdits(true) || view!=='Diary') return;
  clearDiaryKey();
  render();
  $('#diary-protection-form input')?.focus();
}
function showDiaryRecoveryCode(code) {
  const dialog=$('#diary-recovery-dialog');
  $('#diary-recovery-code').textContent=code;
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
  showSaveToast('Diary recovery code saved.');
});
async function setDiaryRecovery() {
  if(!diaryEncryption || !diaryKey || hasDiaryRecovery())return;
  if(!await finishDiaryEdits() || view!=='Diary')return;
  const code=diaryEncode(crypto.getRandomValues(new Uint8Array(24)));
  const verifier=await wrapDiaryKeyForRecovery(diaryKey,code,diaryEncryption.salt,diaryVerifierParts(diaryEncryption.verifier).primary);
  await api('/diary-recovery',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    salt:diaryEncryption.salt,currentVerifier:diaryEncryption.verifier,verifier
  })});
  diaryEncryption={...diaryEncryption,verifier};
  render();
  showDiaryRecoveryCode(code);
}
document.addEventListener('click',event=>{
  if(!event.target.closest('[data-add-diary-recovery]'))return;
  setDiaryRecovery().catch(error=>{notice.textContent=error.message;});
});
document.addEventListener('submit',async event=>{
  if (event.target.id!=='diary-protection-form') return;
  event.preventDefault();
  const form=event.target;
  const button=event.submitter;
  if (button.disabled) return;
  const enable=!diaryEncryption;
  const data=new FormData(form);
  const phrase=data.get('phrase');
  if (enable && (phrase.length<12 || phrase!==data.get('confirm') || !data.has('understand'))) {
    $('#diary-protection-error').textContent='Use at least 12 characters and enter the same passphrase twice.';
    return;
  }
  button.disabled=true;
  form.reset();
  $('#diary-protection-error').textContent='';
  const settings=diaryEncryption;
  try {
    const salt=settings?.salt || diaryEncode(crypto.getRandomValues(new Uint8Array(16)));
    const key=await deriveDiaryKey(phrase,salt);
    if (view!=='Diary' || !form.isConnected) return;
    if (enable) {
      const version=plainDiaryVersion;
      const primaryVerifier=await encryptDiaryText(key,diaryVerifier,diaryVerifier);
      const recoveryCode=diaryEncode(crypto.getRandomValues(new Uint8Array(24)));
      const verifier=await wrapDiaryKeyForRecovery(key,recoveryCode,salt,primaryVerifier);
      const entries=await Promise.all(diaryEntries.map(async entry=>({id:entry.id,cipher:await encryptDiaryEntry(key,entry)})));
      if (view!=='Diary' || !form.isConnected || !diarySetup) return;
      await api('/diary-encryption',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({salt,verifier,version,entries})});
      if (view!=='Diary') return;
      diaryKey=key;
      diaryEncryption={salt,verifier};
      diarySetup=false;
      await loadDiary();
      showDiaryRecoveryCode(recoveryCode);
      return;
    } else {
      const parts=diaryVerifierParts(settings.verifier);
      try {
        if (await decryptDiaryText(key,parts.primary,diaryVerifier)!==diaryVerifier) throw Error('Incorrect passphrase or recovery code.');
      } catch(primaryError) {
        if (!parts.wrapped) throw Error('Incorrect passphrase or recovery code.');
        try {
          const recoveryKey=key;
          const raw=await decryptDiaryText(recoveryKey,parts.wrapped,diaryRecoveryContext);
          const recovered=await crypto.subtle.importKey('raw',diaryDecode(raw),{name:'AES-GCM'},true,['encrypt','decrypt']);
          if (await decryptDiaryText(recovered,parts.primary,diaryVerifier)!==diaryVerifier) throw Error('Incorrect passphrase or recovery code.');
          diaryKey=recovered;
        } catch {throw Error('Incorrect passphrase or recovery code.');}
      }
    }
    if (view!=='Diary') return;
    if (form.isConnected && !diaryKey) diaryKey=key;
    diarySetup=false;
    await loadDiary();
  } catch (error) {
    const message=$('#diary-protection-error');
    if (message) message.textContent=error.name==='OperationError'?'Incorrect passphrase or recovery code.':error.message;
  } finally {
    button.disabled=false;
  }
});
