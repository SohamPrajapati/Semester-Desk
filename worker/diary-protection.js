const diaryTextEncoder=new TextEncoder();
const diaryTextDecoder=new TextDecoder('utf-8',{fatal:true});
let diaryKey=null;
let diaryEncryption=null;
let plainDiaryVersion=null;
let diarySetup=false;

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
  },material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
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
    return '<button type="button" class="diary-security" data-lock-diary aria-label="Lock diary" title="Diary unlocked">'+deskIcon('Diary')+'<span>Lock diary</span></button>';
  }
  if (!diaryEncryption && !diarySetup) {
    return '<button type="button" class="diary-security" data-encrypt-diary aria-label="Protect diary with a passphrase">'+deskIcon('Diary')+'<span>Protect diary</span></button>';
  }
  const enable=!diaryEncryption;
  return '<form id="diary-protection-form" class="diary-protection"><h2>'+(enable?'Encrypt your diary':'Unlock diary')+'</h2>'
    +(enable?'<p>Encrypts titles and text, including existing entries. Entry dates remain visible. Save your passphrase somewhere safe because it cannot be recovered.</p>':'<p>Enter your diary passphrase to read or edit entries on this device.</p>')
    +'<label>Passphrase<input type="password" name="phrase" required maxlength="256" '+(enable?'minlength="12" autocomplete="new-password"':'autocomplete="current-password"')+'></label>'
    +(enable?'<label>Repeat passphrase<input type="password" name="confirm" required minlength="12" maxlength="256" autocomplete="new-password"></label>'
      +'<label class="diary-confirm"><input type="checkbox" name="understand" required> I saved my passphrase and want to encrypt my existing entries.</label>':'')
    +'<div class="module-actions"><button class="primary">'+(enable?'Encrypt diary':'Unlock diary')+'</button>'
    +(enable?'<button type="button" class="secondary" data-cancel-diary-encryption>Cancel</button>':'')+'</div><p id="diary-protection-error" role="alert" class="error"></p></form>';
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
      const verifier=await encryptDiaryText(key,diaryVerifier,diaryVerifier);
      const entries=await Promise.all(diaryEntries.map(async entry=>({id:entry.id,cipher:await encryptDiaryEntry(key,entry)})));
      if (view!=='Diary' || !form.isConnected || !diarySetup) return;
      await api('/diary-encryption',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({salt,verifier,version,entries})});
    } else {
      if (await decryptDiaryText(key,settings.verifier,diaryVerifier)!==diaryVerifier) throw Error('Incorrect diary passphrase.');
    }
    if (view!=='Diary') return;
    if (form.isConnected) diaryKey=key;
    diarySetup=false;
    await loadDiary();
  } catch (error) {
    const message=$('#diary-protection-error');
    if (message) message.textContent=error.name==='OperationError'?'Incorrect diary passphrase.':error.message;
  } finally {
    button.disabled=false;
  }
});
