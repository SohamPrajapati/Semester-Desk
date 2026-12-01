import {readFile,writeFile} from 'node:fs/promises';

const [snapshotFile,mappingFile,outputFile] = process.argv.slice(2);
if (!snapshotFile || !mappingFile || !outputFile) {
  throw new Error('Usage: node portable/make-import.mjs snapshot.json owner-map.json private-import.sql');
}
const snapshot = JSON.parse(await readFile(snapshotFile,'utf8'));
const ownerMap = JSON.parse(await readFile(mappingFile,'utf8'));
const fields = {
  records:['owner','id','parent','type','title','date','time','repeat','format','location','weekday','end_time','project_id','body'],
  completions:['owner','record_id','occurrence'],
  section_shares:['id','owner','record_id','recipient_email','permission','semester_details']
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
function sqlText(value) {
  if (value === null) return 'NULL';
  if (typeof value !== 'string') throw new Error('Invalid value in source data.');
  const hex=Array.from(encoder.encode(value),byte=>byte.toString(16).padStart(2,'0')).join('');
  return "CAST(X'"+hex+"' AS TEXT)";
}
function migrateOwner(row) {
  if (!Object.hasOwn(ownerMap,row.owner)) throw new Error('An existing workspace has no verified new account mapping.');
  const owner = ownerMap[row.owner];
  if (typeof owner !== 'string' || !uuid.test(owner)) throw new Error('Invalid Supabase user ID.');
  return {...row,owner};
}
const mappedOwners=Object.values(ownerMap).map(owner=>String(owner).toLowerCase());
if (new Set(mappedOwners).size!==mappedOwners.length) throw new Error('Each workspace needs its own account.');
const pending = new Map();
if (!Array.isArray(snapshot.records)) throw new Error('Missing records export.');
for (const row of snapshot.records.map(migrateOwner)) {
  const key=row.owner+'/'+row.id;
  if (pending.has(key)) throw new Error('Duplicate record in export.');
  pending.set(key,row);
}
const ordered=[];
const inserted=new Set();
while (pending.size) {
  const count=pending.size;
  for (const [key,row] of pending) {
    if (row.parent && !inserted.has(row.owner+'/'+row.parent)) continue;
    ordered.push(row);
    inserted.add(key);
    pending.delete(key);
  }
  if (count===pending.size) throw new Error('Export contains a broken or circular parent link.');
}
for (const row of ordered) {
  if (row.project_id && !inserted.has(row.owner+'/'+row.project_id)) throw new Error('Export has a missing linked project.');
}
const statements=[];
for (const [table,columns] of Object.entries(fields)) {
  if (!Array.isArray(snapshot[table])) throw new Error('Missing '+table+' export.');
  const rows=table==='records'?ordered:snapshot[table].map(migrateOwner);
  for(const row of rows) {
    if (table!=='records' && !inserted.has(row.owner+'/'+row.record_id)) throw new Error('Export has a missing referenced record.');
    statements.push('INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+columns.map(key=>{
      if (key==='permission') return sqlText(row[key] ?? 'viewer');
      if (key==='semester_details') return row[key]===1 || row[key]==='1'?'1':'0';
      if (key==='owner' && !row.owner) throw new Error('Missing record owner.');
      if (!Object.hasOwn(row,key)) throw new Error('Incomplete '+table+' row.');
      return sqlText(row[key]);
    }).join(',')+');');
  }
}
await writeFile(outputFile,statements.join('\n')+'\n',{mode:0o600,flag:'wx'});
