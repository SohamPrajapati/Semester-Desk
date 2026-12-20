const encryptedDiaryTitle='Encrypted diary entry';
const maxDiaryMigrationBytes=1500000;
const diaryEncoder=new TextEncoder();
const validDiaryDocumentBody=value=>typeof value==='string' && value.length<=80000 && (()=>{try{return Array.isArray(JSON.parse(value));}catch{return false;}})();
const diaryPacket=value=>typeof value==='string' && value.length<=330000
  && /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/.test(value);
const diaryVerifierPacket=value=>diaryPacket(value) || (typeof value==='string' && value.length<=200 && (()=>{
  const parts=value.match(/^v2\.(v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,})\.(v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,})$/);
  return Boolean(parts && diaryPacket(parts[1]) && diaryPacket(parts[2]));
})());
const diarySalt=value=>typeof value==='string' && /^[A-Za-z0-9_-]{22}$/.test(value);

async function diaryVersion(entries) {
  const fields=entries.map(({id,title,date,body})=>({id,title,date,body}));
  const hash=await crypto.subtle.digest('SHA-256',diaryEncoder.encode(JSON.stringify(fields)));
  return [...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
function diaryQueries(db,owner) {
  return [
    db.prepare("SELECT id,type,title,date,body FROM records WHERE owner=? AND type='diary' ORDER BY date DESC,rowid DESC").bind(owner),
    db.prepare('SELECT salt,verifier FROM diary_encryption WHERE owner=?').bind(owner)
  ];
}
async function loadDiaryRecords(db,owner) {
  const [rows,settings]=await db.batch(diaryQueries(db,owner));
  const encryption=settings.results[0] ?? null;
  return json({entries:rows.results,encryption,version:encryption ? null : await diaryVersion(rows.results)});
}

async function updateDiaryEncryption(request,url,db,owner) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const input=await request.json().catch(()=>null);
  if (!diarySalt(input?.salt) || !diaryVerifierPacket(input?.verifier) || input.verifier.length>200
      || !Array.isArray(input.entries) || typeof input.version!=='string') return fail('Invalid diary encryption data.');
  const [rows,settings]=await db.batch(diaryQueries(db,owner));
  if (settings.results.length) return fail('Diary encryption is already enabled. Reopen Diary and unlock it.',409);
  const original=rows.results;
  if (await diaryVersion(original)!==input.version) return fail('Your diary changed. Reopen Diary before enabling encryption.',409);
  const encrypted=new Map();
  for (const item of input.entries) {
    if (!item || typeof item.id!=='string' || !idPattern.test(item.id) || !diaryPacket(item.cipher) || encrypted.has(item.id)) return fail('Invalid encrypted entry.');
    encrypted.set(item.id,item.cipher);
  }
  if (encrypted.size!==original.length || !original.every(row=>encrypted.has(row.id))) return fail('Missing encrypted diary entries.');
  const before=JSON.stringify(original.map(({id,title,date,body})=>({id,title,date,body})));
  const after=JSON.stringify(input.entries);
  if ([before,after].some(value=>diaryEncoder.encode(value).length>maxDiaryMigrationBytes)) {
    return fail('Your existing diary is too large to encrypt in one step. Your entries are unchanged.',413);
  }
  // The snapshot comparison and replacement run in a single D1 transaction.
  const [created]=await db.batch([
    db.prepare(`INSERT INTO diary_encryption (owner,salt,verifier)
      SELECT ?,?,? WHERE
        (SELECT count(*) FROM records WHERE owner=? AND type='diary')=?
        AND NOT EXISTS (
          SELECT 1 FROM json_each(?) snapshot WHERE NOT EXISTS (
            SELECT 1 FROM records WHERE owner=? AND type='diary'
              AND id=json_extract(snapshot.value,'$.id') AND title=json_extract(snapshot.value,'$.title')
              AND date=json_extract(snapshot.value,'$.date') AND body IS json_extract(snapshot.value,'$.body')
          )
        )
      ON CONFLICT(owner) DO NOTHING`)
      .bind(owner,input.salt,input.verifier,owner,original.length,before,owner),
    db.prepare(`UPDATE records SET title=?,body=json_extract(item.value,'$.cipher')
      FROM json_each(?) item
      WHERE records.owner=? AND records.type='diary' AND records.id=json_extract(item.value,'$.id')
        AND EXISTS (SELECT 1 FROM diary_encryption WHERE owner=? AND salt=? AND verifier=?)`)
      .bind(encryptedDiaryTitle,after,owner,owner,input.salt,input.verifier)
  ]);
  return created.meta.changes ? json({ok:true}) : fail('Your diary changed. Reopen Diary before enabling encryption.',409);
}

async function updateDiaryRecovery(request,url,db,owner) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const input=await request.json().catch(()=>null);
  if (!diarySalt(input?.salt) || !diaryVerifierPacket(input?.currentVerifier) || !diaryVerifierPacket(input?.verifier) ||
      !input.verifier.startsWith('v2.')) return fail('Invalid diary recovery data.');
  const result=await db.prepare('UPDATE diary_encryption SET verifier=? WHERE owner=? AND salt=? AND verifier=?')
    .bind(input.verifier,owner,input.salt,input.currentVerifier).run();
  return result.meta.changes ? json({ok:true}) : fail('Diary security changed. Reload Diary and try again.',409);
}

async function putEncryptedDiary(request,url,db,owner) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const item=await request.json().catch(()=>null);
  if (typeof item?.id!=='string' || !idPattern.test(item.id) || !validDate(item.date) || !diarySalt(item.salt)
      || !diaryPacket(item.cipher) || typeof item.title!=='string' || !item.title.trim() || item.title.length>180 || typeof item.editing!=='boolean') return fail('Invalid encrypted diary entry.');
  const previous=item.previousBody ?? null;
  if (previous!==null && (!item.editing || typeof previous!=='string' || previous.length>80000 || !(diaryPacket(previous) || validDiaryDocumentBody(previous)))) return fail('Invalid diary version.');
  const result=await db.prepare(
    `INSERT INTO records (owner,id,type,title,date,repeat,body)
      SELECT ?,?,'diary',?,?,'none',?
      WHERE EXISTS (SELECT 1 FROM diary_encryption WHERE owner=? AND salt=?)
        AND (?=0 OR EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type='diary'))
      ON CONFLICT(owner,id) DO UPDATE SET title=excluded.title,date=excluded.date,body=excluded.body
      WHERE records.type='diary' AND (? IS NULL OR records.body=?)`
  ).bind(owner,item.id,encryptedDiaryTitle,item.date,item.cipher,owner,item.salt,item.editing?1:0,owner,item.id,previous,previous).run();
  if (!result.meta.changes && previous!==null)
    return fail('This diary entry changed elsewhere. Copy your draft before opening the latest version.',409);
  return result.meta.changes ? json({ok:true}) : fail('This entry is unavailable. Reopen Diary and try again.',409);
}

async function lockDiaryEntry(request,url,db,owner) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const item=await request.json().catch(()=>null);
  if (typeof item?.id!=='string' || !idPattern.test(item.id) || !validDate(item.date) || !diarySalt(item.salt) ||
      !diaryPacket(item.cipher) || typeof item.title!=='string' || !item.title.trim() || item.title.length>180 ||
      typeof item.previousBody!=='string' || item.previousBody.length>80000 || !validDiaryDocumentBody(item.previousBody)) return fail('Invalid diary lock request.');
  const verifierValid=diaryVerifierPacket(item.verifier) && item.verifier.length<=200;
  if (item.verifier!==undefined && !verifierValid) return fail('Invalid diary security settings.');
  const [,updated]=await db.batch([
    db.prepare(`INSERT INTO diary_encryption(owner,salt,verifier)
      SELECT ?,?,? WHERE ?=1 AND NOT EXISTS(SELECT 1 FROM diary_encryption WHERE owner=?)
      ON CONFLICT(owner) DO NOTHING`).bind(owner,item.salt,item.verifier || '',item.verifier?1:0,owner),
    db.prepare(`UPDATE records SET title=?,body=? WHERE owner=? AND id=? AND type='diary' AND title=? AND date=? AND body=?
      AND EXISTS(SELECT 1 FROM diary_encryption WHERE owner=? AND salt=?)`)
      .bind(encryptedDiaryTitle,item.cipher,owner,item.id,item.title.trim(),item.date,item.previousBody,owner,item.salt)
  ]);
  return updated.meta.changes?json({ok:true}):fail('This diary entry or its lock settings changed. Reload and try again.',409);
}

async function removeDiaryEntryLock(request,url,db,owner) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const item=await request.json().catch(()=>null);
  if (typeof item?.id!=='string' || !idPattern.test(item.id) || !validDate(item.date) || !diarySalt(item.salt) ||
      !diaryPacket(item.cipher) || typeof item.title!=='string' || !item.title.trim() || item.title.length>180 ||
      !validDiaryDocumentBody(item.body)) return fail('Invalid diary unlock request.');
  const result=await db.prepare(`UPDATE records SET title=?,date=?,body=? WHERE owner=? AND id=? AND type='diary'
    AND body=? AND EXISTS(SELECT 1 FROM diary_encryption WHERE owner=? AND salt=?)`)
    .bind(item.title.trim(),item.date,item.body,owner,item.id,item.cipher,owner,item.salt).run();
  return result.meta.changes?json({ok:true}):fail('This diary entry changed. Reload and try again.',409);
}

async function rotateDiaryPassphrase(request,url,db,owner) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const input=await request.json().catch(()=>null);
  if (!diarySalt(input?.oldSalt) || !diaryVerifierPacket(input?.oldVerifier) || !diarySalt(input?.salt) ||
      !diaryVerifierPacket(input?.verifier) || !input.verifier.startsWith('v2.') || !Array.isArray(input.entries) ||
      input.entries.length>250 || input.entries.some(item=>!item || typeof item.id!=='string' || !idPattern.test(item.id) ||
        !validDate(item.date) || !diaryPacket(item.previousCipher) || !diaryPacket(item.cipher)) ||
      new Set(input.entries.map(item=>item.id)).size!==input.entries.length ||
      diaryEncoder.encode(JSON.stringify(input.entries)).length>2_500_000)
    return fail('Invalid diary passphrase change.');
  const [rows,settings]=await db.batch(diaryQueries(db,owner));
  const currentSettings=settings.results[0];
  const encrypted=rows.results.filter(row=>String(row.body||'').startsWith('v1.'));
  if (!currentSettings || currentSettings.salt!==input.oldSalt || currentSettings.verifier!==input.oldVerifier || encrypted.length!==input.entries.length)
    return fail('Diary security changed or the entry list is out of date. Reload Diary and try again.',409);
  const byId=new Map(input.entries.map(item=>[item.id,item]));
  if (!encrypted.every(row=>{
    const item=byId.get(row.id);
    return item && item.date===row.date && item.previousCipher===row.body;
  })) return fail('A locked entry changed. Reload Diary before changing the passphrase.',409);
  const snapshot=JSON.stringify(encrypted.map(({id,date,body})=>({id,date,body})));
  const replacement=JSON.stringify(input.entries);
  const [settingsChanged,entriesChanged]=await db.batch([
    db.prepare(`UPDATE diary_encryption SET salt=?,verifier=? WHERE owner=? AND salt=? AND verifier=?
      AND (SELECT count(*) FROM records WHERE owner=? AND type='diary' AND substr(body,1,3)='v1.')=?
      AND NOT EXISTS (SELECT 1 FROM json_each(?) snapshot WHERE NOT EXISTS (
        SELECT 1 FROM records WHERE owner=? AND type='diary' AND id=json_extract(snapshot.value,'$.id')
          AND date=json_extract(snapshot.value,'$.date') AND body IS json_extract(snapshot.value,'$.body')
      ))`)
      .bind(input.salt,input.verifier,owner,input.oldSalt,input.oldVerifier,owner,encrypted.length,snapshot,owner),
    db.prepare(`UPDATE records SET body=json_extract(item.value,'$.cipher') FROM json_each(?) item
      WHERE records.owner=? AND records.type='diary' AND records.id=json_extract(item.value,'$.id')
        AND records.date=json_extract(item.value,'$.date') AND records.body=json_extract(item.value,'$.previousCipher')
        AND EXISTS (SELECT 1 FROM diary_encryption WHERE owner=? AND salt=? AND verifier=?)`)
      .bind(replacement,owner,owner,input.salt,input.verifier)
  ]);
  if (!settingsChanged.meta.changes || entriesChanged.meta.changes!==input.entries.length)
    return fail('Diary entries changed during the passphrase update. Reload Diary and check which entries are locked.',409);
  return json({ok:true,entries:entriesChanged.meta.changes});
}
