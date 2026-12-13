const workspaceBackupSchema={
  diary_encryption:['salt','verifier'],
  records:['id','parent','type','title','date','time','repeat','format','location','weekday','end_time','project_id','body'],
  completions:['record_id','occurrence','minutes'],
  reminder_settings:['minutes'],
  push_reminder_preferences:['enabled'],
  custom_tables:['id','title'],
  custom_columns:['table_id','id','title','kind','target_table','is_url'],
  custom_rows:['table_id','id','title'],
  custom_cells:['table_id','row_id','column_id','value','linked_table','linked_row','linked_record'],
  custom_views:['table_id','id','title','options'],
  workspace_list_layouts:['list_key','layout'],
  section_shares:['id','record_id','recipient_email','permission','semester_details'],
  table_shares:['id','table_id','recipient_email']
};
const backupIDs=new Set(['id','parent','record_id','project_id','table_id','target_table','row_id','column_id','linked_table','linked_row','linked_record']);
const backupRequired={
  diary_encryption:['salt','verifier'],records:['id','type','title','repeat'],completions:['record_id','occurrence'],
  reminder_settings:['minutes'],push_reminder_preferences:['enabled'],custom_tables:['id','title'],custom_columns:['id','table_id','title','kind'],
  custom_rows:['id','table_id','title'],custom_cells:['table_id','row_id','column_id','value'],
  custom_views:['table_id','id','title','options'],workspace_list_layouts:['list_key','layout'],section_shares:['id','record_id','recipient_email','permission'],
  table_shares:['id','table_id','recipient_email']
};
function validBackupRow(table,row,columns) {
  if (!row || typeof row!=='object' || Array.isArray(row) || !columns.every(column=>Object.hasOwn(row,column) || (table==='completions' && column==='minutes'))) return false;
  if (!backupRequired[table].every(key=>row[key]!==null)) return false;
  if (table==='completions') return idPattern.test(row.record_id) && (validDate(row.occurrence) || (row.occurrence==='' && row.minutes==null)) &&
    (row.minutes==null || (Number.isInteger(row.minutes) && row.minutes>=1 && row.minutes<=1440));
  if (table==='reminder_settings') return [0,60,1440].includes(row.minutes);
  if (table==='push_reminder_preferences') return Number.isInteger(row.enabled) && row.enabled>=0 && row.enabled<=allReminderTypes;
  if (table==='workspace_list_layouts' && row.list_key==='shortcuts')
    return typeof row.layout==='string' && row.layout.length<8000 && Boolean(readShortcutLayout(row.layout));
  if (table==='workspace_list_layouts') return validListKey(row.list_key) && typeof row.layout==='string' &&
    row.layout.length<=1800000 && Boolean(parseListLayout(row.layout));
  if (table==='custom_columns' && (![0,1].includes(row.is_url) || (row.is_url && row.kind!=='text'))) return false;
  if (table==='section_shares' && ![0,1].includes(row.semester_details)) return false;
  if (!columns.every(key=>(table==='custom_columns' && key==='is_url') || (table==='section_shares' && key==='semester_details')
    || row[key]===null || (typeof row[key]==='string' && row[key].length<=330000
    && (!backupIDs.has(key) || idPattern.test(row[key]))))) return false;
  if (table==='records') {
    if (row.type==='appearance' && row.id!==appearanceRecordId) return false;
    if (row.type==='profile' && row.id!==profileRecordId) return false;
    if (plannerBodyTypes.includes(row.type) && row.body!==null && !validatedPlannerBody(row.type,row.body)) return false;
    if (['appearance','profile','study','revision','gradeComponent'].includes(row.type) && row.body===null) return false;
    if (row.type==='habit' && (!validDate(row.date) || !serverHabitSettings(row.body))) return false;
    if (!Object.hasOwn(types,row.type) || !row.title || row.title.length>180 || (row.date!==null && !validDate(row.date))
      || (row.time!==null && !/^\d{2}:\d{2}$/.test(row.time)) || !['none','daily','weekly'].includes(row.repeat)) return false;
  }
  if (table==='custom_views') {
    try {
      const options=JSON.parse(row.options);
      if (!options || !['query','filter','sort','order'].every(key=>typeof options[key]==='string')
        || !['asc','desc'].includes(options.order)) return false;
    } catch { return false; }
  }
  if (table==='diary_encryption') return diarySalt(row.salt) && diaryPacket(row.verifier);
  if (table==='table_shares') return validEmail(row.recipient_email);
  if (table==='section_shares') return ['viewer','editor'].includes(row.permission) && validEmail(row.recipient_email);
  return true;
}
async function workspaceBackupAPI(request,url,env,identity) {
  const owner=identity.id;
  if (request.method==='GET') {
    const entries=Object.entries(workspaceBackupSchema);
    const groups=await env.DB.batch(entries.map(([table,fields])=>
      env.DB.prepare(`SELECT ${fields.join(',')} FROM ${table} WHERE owner=?`).bind(owner)));
    const tables=Object.fromEntries(entries.map(([name],index)=>[name,groups[index].results]));
    return new Response(JSON.stringify({format:'semester-desk-workspace',version:1,workspace:owner,exportedAt:new Date().toISOString(),tables},null,2),{
      headers:{...authHeaders,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="semester-desk-backup.json"'}
    });
  }
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const data=await request.json().catch(()=>null);
  const backup=data?.backup;
  if (backup?.format!=='semester-desk-workspace' || backup.version!==1 || backup.workspace!==owner ||
    !backup.tables || typeof backup.tables!=='object' || Array.isArray(backup.tables)) {
    return fail('Choose a Semester Desk backup from this workspace.');
  }
  if (!Object.hasOwn(backup.tables,'push_reminder_preferences')) backup.tables.push_reminder_preferences=[];
  if (!Object.hasOwn(backup.tables,'table_shares')) backup.tables.table_shares=[];
  if (!Object.hasOwn(backup.tables,'workspace_list_layouts')) backup.tables.workspace_list_layouts=[];
  for (const [name,fields] of Object.entries(workspaceBackupSchema)) {
    const rows=backup.tables?.[name];
    if (name==='custom_columns' && Array.isArray(rows)) for (const row of rows) {if (row && typeof row==='object' && !Array.isArray(row) && !Object.hasOwn(row,'is_url')) row.is_url=0;}
    if (name==='section_shares' && Array.isArray(rows)) for (const row of rows) {
      if (row && typeof row==='object' && !Array.isArray(row) && !Object.hasOwn(row,'semester_details')) row.semester_details=0;
    }
    if (name==='records' && Array.isArray(rows)) {
      for (const row of rows) if (row?.type==='milestone') row.type='projectTask';
    }
    if (!Array.isArray(rows) || !rows.every(row=>validBackupRow(name,row,fields))) return fail('Invalid data in '+name+'. Nothing was restored.');
    if (new TextEncoder().encode(JSON.stringify(rows)).length>1800000) return fail('This backup is too large to restore in one step.',413);
  }
  if (backup.tables.diary_encryption.length>1 || backup.tables.reminder_settings.length>1 || backup.tables.push_reminder_preferences.length>1) return fail('Invalid workspace settings.');
  const encrypted=backup.tables.diary_encryption[0];
  const containsDiary=backup.tables.records.some(record=>record.type==='diary');
  const [current,existingDiary]=await env.DB.batch([
    env.DB.prepare('SELECT salt,verifier FROM diary_encryption WHERE owner=?').bind(owner),
    env.DB.prepare("SELECT 1 FROM records WHERE owner=? AND type='diary' LIMIT 1").bind(owner)
  ]);
  const existing=current.results[0];
  if ((encrypted && existing && (encrypted.salt!==existing.salt || encrypted.verifier!==existing.verifier))
    || (containsDiary && !encrypted && existing) || (encrypted && !existing && existingDiary.results.length)) {
    return fail('The backup uses different diary encryption settings. Nothing was restored.',409);
  }
  if (backup.tables.records.some(row=>row.type==='diary' && (encrypted?(!diaryPacket(row.body) || row.title!==encryptedDiaryTitle):diaryPacket(row.body)))) {
    return fail('The diary data does not match its protection settings.');
  }
  const entries=Object.entries(workspaceBackupSchema).filter(([name])=>!['section_shares','table_shares'].includes(name) || data.restoreSharing===true);
  const statements=entries.map(([name,fields])=>{
    const columns=fields.map(field=>"json_extract(item.value,'$."+field+"')").join(',');
    const guard=name==='records'?` AND (
      json_extract(item.value,'$.type')<>'diary' OR
      (? IS NULL AND NOT EXISTS (SELECT 1 FROM diary_encryption WHERE owner=?)) OR
      EXISTS (SELECT 1 FROM diary_encryption WHERE owner=? AND salt=? AND verifier=?)
    )`:'';
    const stmt=env.DB.prepare(`INSERT INTO ${name}(owner,${fields.join(',')}) SELECT ?,${columns}
      FROM json_each(?) item WHERE 1${guard} ON CONFLICT DO NOTHING`);
    const args=[owner,JSON.stringify(backup.tables[name])];
    if (name==='records') args.push(encrypted?.salt??null,owner,owner,encrypted?.salt??null,encrypted?.verifier??null);
    return stmt.bind(...args);
  });
  try {
    const results=await env.DB.batch(statements);
    return json({restored:entries.reduce((sum,_,index)=>sum+results[index].meta.changes,0)});
  } catch {
    return fail('The backup has a missing or conflicting link. Nothing was restored.',409);
  }
}
