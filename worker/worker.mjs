const profileRecordId="00000000-0000-4000-8000-000000000001";
const appearanceRecordId="00000000-0000-4000-8000-000000000002";
const types = {appearance:null,profile:null,study:null,revision:null,gradeComponent:'module',habit:null,task:null, semester:null, module:'semester', assignment:'module', assessment:'module', class:'module', project:null, projectTask:'project', note:null, diary:null};
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const validDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
};
const json = (payload,status=200) => Response.json(payload,{status,headers:{'Cache-Control':'no-store'}});
const fail = (error,status=400) => json({error},status);

function serverHabitSettings(body) {
  try {
    const config=JSON.parse(body);
    const allDays=config?.days?.length===7;
    if (!['Personal','Study'].includes(config?.group) || !['daily','custom','flexible'].includes(config.mode) ||
        !Array.isArray(config.days) || !config.days.length || new Set(config.days).size!==config.days.length ||
        !config.days.every(day=>Number.isInteger(day) && day>=0 && day<=6) ||
        !Number.isInteger(config.goal) || config.goal<1 || config.goal>7 ||
        (config.mode!=='custom' && !allDays) || (config.mode!=='flexible' && config.goal!==config.days.length)) return null;
    const tracking=config.tracking ?? 'check';
    if (!['check','minutes'].includes(tracking)) return null;
    return {...config,tracking};
  } catch { return null; }
}

function validOccurrence(record,date) {
  if (record?.type==='task' && !record.date) return date==='';
  if (record?.type==='habit') {
    const day=(new Date(date+'T00:00:00Z').getUTCDay()+6)%7;
    return Boolean(record.date && date>=record.date && serverHabitSettings(record.body)?.days.includes(day));
  }
  if (!record || !['task','assignment'].includes(record.type) || !record.date || date < record.date) return false;
  if (date === record.date || record.repeat === 'daily') return true;
  const weekday = key => new Date(key+'T00:00:00Z').getUTCDay();
  return record.repeat === 'weekly' && weekday(date) === weekday(record.date);
}

const plannerBodyTypes=['appearance','profile','study','revision','gradeComponent','module','assignment','assessment','project','projectTask'];
function validatedPlannerBody(type,raw) {
  try {
    const data=JSON.parse(raw);
    const between=(value,from,to)=>typeof value==='number'&&Number.isFinite(value)&&value>=from&&value<=to;
    if (type==='appearance') {
      if (!['system','indigo','forest','night','aurora-light','aurora-dark','meridian-light','meridian-dark','solstice'].includes(data.theme) ||
        (data.lightTheme!==undefined && !['indigo','forest','aurora-light','meridian-light'].includes(data.lightTheme))) return null;
      const options={};
      if (data.accent && ['default','lagoon','rose','iris','gold','blue'].includes(data.accent)) options.accent=data.accent;
      if (data.darkTheme==='solstice') options.darkTheme=data.darkTheme;
      if (Array.isArray(data.breaks) && data.breaks.length<=24 && data.breaks.every(b=>b&&validDate(b.start)&&validDate(b.end)&&
        (b.annual===true || b.end>=b.start)&&typeof b.title==='string'&&b.title.trim().length>0&&b.title.length<=80))
        options.breaks=data.breaks.map(b=>({title:b.title.trim(),start:b.start,end:b.end,...(b.annual===true?{annual:true}:{})}));
      if (data.creditsGoal!=null && between(data.creditsGoal,1,1000)) options.creditsGoal=data.creditsGoal;
      if (data.layout) {
        const keys=['schedule','assessments','due','assignments','overdue','week','revision','habits','project'];
        const {order,hidden}=data.layout;
        if (!Array.isArray(order) || !Array.isArray(hidden) || order.length!==keys.length || hidden.length>=keys.length ||
          !keys.every(key=>order.includes(key)) || hidden.some(key=>!keys.includes(key))) return null;
        options.layout={order,hidden};
      }
      return {theme:data.theme,...options,...(data.lightTheme?{lightTheme:data.lightTheme}:{})};
    }
    if (type==='profile') {
      const first=typeof data.first==='string'?data.first.trim():'';
      const last=typeof data.last==='string'?data.last.trim():'';
      const avatar=data.avatar ?? '';
      if (typeof avatar!=='string' || avatar.length>48000 || (avatar && !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(avatar)))
        return null;
      return first&&first.length<=75&&last.length<=75?{first,last,...(avatar?{avatar}:{})}:null;
    }
    if (type==='study' || type==='revision') {
      const reference=data.reference ?? null;
      if (reference!==null && (typeof reference!=='string' || !idPattern.test(reference))) return null;
      if (type==='study') return Number.isInteger(data.duration)&&between(data.duration,5,720) &&
        (data.days===undefined || Array.isArray(data.days)&&data.days.length>0&&data.days.length<=7&&data.days.every(day=>Number.isInteger(day)&&day>=0&&day<=6)) &&
        (data.until===undefined || validDate(data.until)) &&
        (data.actual==null || Number.isInteger(data.actual) && between(data.actual,0,1440))?
        {duration:data.duration,reference,...(data.days?{days:data.days}:{}),...(data.until?{until:data.until}:{}),...(data.actual!=null?{actual:data.actual}:{})}:null;
      return ['Low','Medium','High'].includes(data.confidence)?{confidence:data.confidence,reference}:null;
    }
    if (type==='gradeComponent') return between(data.score,0,100)&&between(data.weight,.01,100)?{score:data.score,weight:data.weight}:null;
    const grades=[1,1.3,1.7,2,2.3,2.7,3,3.3,3.7,4,5];
    const validGrade=(scale,grade)=>['btu','india'].includes(scale) &&
      (grade===null || (scale==='btu'?grades.includes(grade):between(grade,0,10)));
    if (type==='assessment') {
      const estimate=data.estimate ?? null;
      if (estimate!==null && (!Number.isInteger(estimate) || !between(estimate,0,10080))) return null;
      if (!Object.hasOwn(data,'result')) return {estimate};
      const result=data.result;
      if (result?.kind==='map' && validGrade(result.scale,result.grade) && (result.failed===undefined || typeof result.failed==='boolean'))
        return {estimate,result:{kind:'map',scale:result.scale,grade:result.grade,...(result.failed?{failed:true}:{})}};
      if (result?.kind==='weighted' && (result.score===null || between(result.score,0,100)) &&
          (result.weight===null || between(result.weight,.01,100)))
        return {estimate,result:{kind:'weighted',score:result.score,weight:result.weight}};
      if (result===null) return {estimate,result:null};
      return null;
    }
    if (type==='module') {
      const {credits,scale,grade,include,failed,code,outcome}=data;
      if (outcome!==undefined && !['pending','pass','fail'].includes(outcome)) return null;
      if ((credits!==null && (!between(credits,0,180)||!Number.isInteger(credits*2))) || !validGrade(scale,grade) || typeof include!=='boolean' || (failed!==undefined && typeof failed!=='boolean')) return null;
      if (code!==undefined && (typeof code!=='string' || (code && !/^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,39}$/u.test(code)))) return null;
      return {credits,scale,grade,include,...(outcome?{outcome}:{}),...(failed?{failed:true}:{}),...(code?{code}:{})};
    }
    if (type==='project') {
      if (!Array.isArray(data.phases) || data.phases.length>30) return null;
      const phases=data.phases.map(({id,title})=>({id,title:typeof title==='string'?title.trim():''}));
      if (phases.some(({id,title})=>typeof id!=='string' || !idPattern.test(id) || !title || title.length>100)
        || new Set(phases.map(phase=>phase.id)).size!==phases.length
        || new Set(phases.map(phase=>phase.title.toLowerCase())).size!==phases.length) return null;
      return {phases};
    }
    const {estimate}=data;
    if (estimate!==null && (!Number.isInteger(estimate) || !between(estimate,0,10080))) return null;
    if (type==='projectTask') {
      const phase=data.phase ?? null;
      if (phase!==null && (typeof phase!=='string' || !idPattern.test(phase))) return null;
      return {estimate,phase};
    }
    return {estimate};
  } catch { return null; }
}

function validDocumentBody(body) {
  if (typeof body!=='string' || body.length>80000) return false;
  try {return Array.isArray(JSON.parse(body));}
  catch {return false;}
}

async function putRecord(db,owner,data,grant=null) {
  const {id,type} = data;
  if (type==='appearance' && id!==appearanceRecordId) return fail('Invalid appearance settings.');
  if (type==='profile' && id!==profileRecordId) return fail('Invalid profile.');
  let title = typeof data.title === 'string' ? data.title.trim() : '';
  if (!idPattern.test(id) || !Object.hasOwn(types,type) || (!['class','assessment'].includes(type) && (!title || title.length>180))) return fail('Enter a valid name and record type.');
  if (type==='semester') {
    const period=semesterPeriod(title);
    if (!period) return fail('Use Summer YYYY or Winter YYYY/YY, for example Winter 2026/27.');
    title=period.title;
  }
  if (!grant && type==='module' && data.mode==='rename' && data.editing===true) {
    const renamed=await db.prepare("UPDATE records SET title=? WHERE owner=? AND id=? AND type='module'")
      .bind(title,owner,id).run();
    return renamed.meta.changes?json({ok:true}):fail('This module is unavailable.',404);
  }
  const noteBase=!grant && type==='note' ? data.noteBase : null;
  if (noteBase!=null && (data.editing!==true || typeof noteBase.title!=='string' || typeof noteBase.body!=='string' ||
    typeof noteBase.parent!=='string' || typeof noteBase.project_id!=='string')) return fail('Invalid note version.');
  const diaryBase=!grant && type==='diary' ? data.diaryBase : null;
  if (diaryBase!=null && (data.editing!==true || typeof diaryBase.title!=='string' || typeof diaryBase.body!=='string' ||
    !validDate(diaryBase.date))) return fail('Invalid diary version.');
  const moduleLink = ['project','note','study','revision'].includes(type) && data.parent;
  const parentType = types[type] || (moduleLink ? 'module' : null);
  const parent = parentType ? data.parent : null;
  let parentFormat;
  if (parentType) {
    if (!idPattern.test(parent)) return fail('Choose a parent record.');
    const result = await db.prepare('SELECT type,title,format FROM records WHERE owner=? AND id=?').bind(owner,parent).first();
    if (result?.type !== parentType) return fail('The parent record is unavailable.');
    parentFormat=result.format;
    if (type === 'class') title = result.title;
    if (type === 'assessment') {
      if (result.format==='MAP') title='Final exam';
      else if (result.format!=='MCA') title='Assessment';
      else if (!title || title.length>180) return fail('Enter a name for this MCA assessment.');
    }
  }
  const projectId = type==='note' && data.project_id ? data.project_id : null;
  if (projectId) {
    if (!idPattern.test(projectId)) return fail('Choose a valid project.');
    const result = await db.prepare('SELECT type FROM records WHERE owner=? AND id=?').bind(owner,projectId).first();
    if (result?.type !== 'project') return fail('The project is unavailable.');
  }
  const projectItem = type==='projectTask';
  const dated = ['study','revision','habit','assignment','assessment','diary'].includes(type);
  const date = dated || projectItem || type==='task' ? data.date || null : null;
  if ((dated || date) && !validDate(date)) return fail('Enter a valid date.');
  const weekly = type==='class' || (type==='module' && Boolean(data.weekday));
  const weekday = weekly ? data.weekday : null;
  if (weekly && !['1','2','3','4','5','6','0'].includes(weekday)) return fail('Choose a valid weekday.');
  const time = weekly || (['task','study','assignment','assessment'].includes(type)) ? data.time || null : null;
  const endTime = type==='class' ? data.end_time || null : null;
  const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if ((type==='study' || weekly || time) && !validTime(time)) return fail('Enter a valid time.');
  if (type==='class' && (!validTime(endTime) || endTime <= time)) return fail('Choose an end time after the start time.');
  const repeat = type==='task' ? data.repeat : 'none';
  if (type==='task' && !date && (repeat!=='none' || time)) return fail('Choose a date for a timed or repeating task.');
  if (!['none','daily','weekly'].includes(repeat)) return fail('Choose a valid repeat setting.');
  const format = (['module','class'].includes(type) || projectItem) ? data.format : null;
  if (type==='module' && !['MAP','MCA','Other','Lab','Seminar'].includes(format)) return fail('Choose an assessment format.');
  if (type==='class' && !['Lecture','Lab','Seminar','Tutorial','Other'].includes(format)) return fail('Choose a class type.');
  const location = ['assessment','class'].includes(type) && typeof data.location==='string' ? data.location.trim().slice(0,180) : null;
  if (projectItem && !['todo','doing','done'].includes(format)) return fail('Choose a valid status.');
  const document = ['note','diary'].includes(type);
  if (document && typeof data.body !== 'string') return fail('Enter valid document content.');
  if (document && data.body.length > 80000) return fail('This entry is too long. Split it into smaller entries.');
  const habit = type==='habit' ? serverHabitSettings(data.body) : null;
  if (type==='habit' && !habit) return fail('Choose valid habit settings.');
  const planner=plannerBodyTypes.includes(type)&&data.body!=null ? validatedPlannerBody(type,data.body) : null;
  if ((['appearance','profile','study','revision','gradeComponent'].includes(type) || (plannerBodyTypes.includes(type)&&data.body!=null)) && !planner)
    return fail('Choose valid planner fields.');
  if (type==='module' && planner) {
    if (['Lab','Seminar'].includes(format)) {
      if (planner.scale!=='btu' || planner.grade!==null || planner.include || planner.failed) return fail('Use Pass or Fail for this module.');
    } else if (planner.outcome) return fail('Choose a numeric grading format.');
  }
  if (['Lab','Seminar'].includes(parentFormat) && (type==='gradeComponent' || type==='assessment' && planner?.result))
    return fail('Record Pass or Fail in the module settings.');
  if (planner?.reference) {
    const linked=await db.prepare('SELECT type FROM records WHERE owner=? AND id=?').bind(owner,planner.reference).first();
    const allowed=type==='revision'?['note']:['project','assignment','assessment','projectTask'];
    if (!allowed.includes(linked?.type)) return fail('The linked item is unavailable.');
  }
  const body = document ? data.body : habit ? JSON.stringify(habit) : planner ? JSON.stringify(planner) : null;
  if (document && !validDocumentBody(body)) return fail('Enter valid document content.');
  const write = db.prepare(
    `INSERT INTO records (owner,id,parent,type,title,date,time,repeat,format,location,weekday,end_time,project_id,body)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?
      WHERE (? <> 'diary' OR NOT EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type='diary' AND body LIKE 'v1.%'))
        AND (? IS NULL OR EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type='project'))
        AND (?=0 OR EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type=?))
        AND (? IS NULL OR EXISTS (
          SELECT 1 FROM records child WHERE child.owner=? AND child.id=? AND ${sharedEditGrantSQL('child')}
        ))
      ON CONFLICT(owner,id) DO UPDATE SET
        title=CASE WHEN records.type='class' OR (? AND records.type='module') THEN records.title ELSE excluded.title END,
        parent=excluded.parent,date=excluded.date,time=excluded.time,repeat=excluded.repeat,
        format=excluded.format,location=excluded.location,weekday=excluded.weekday,end_time=excluded.end_time,
        project_id=excluded.project_id,body=CASE WHEN ? THEN records.body ELSE excluded.body END
      WHERE records.type=excluded.type AND (records.parent IS excluded.parent OR records.type IN ('project','note','study','revision'))
        AND (?=0 OR (records.title=? AND COALESCE(records.parent,'')=? AND COALESCE(records.project_id,'')=?
          AND COALESCE(NULLIF(records.body,''),'[]')=?))
        AND (?=0 OR (records.title=? AND records.date=? AND COALESCE(NULLIF(records.body,''),'[]')=?))`
  ).bind(owner,id,parent,type,title,date,time,repeat,format,location,weekday,endTime,projectId,body,type,owner,id,projectId,owner,projectId,data.editing === true ? 1 : 0,owner,id,type,grant?.id ?? null,owner,id,grant?.id ?? null,grant?.email ?? null,data.mode==='settings'?1:0,((grant && !grant.writeBody) || (type==='assessment' && !Object.hasOwn(planner || {},'result'))) ? 1 : 0,
    noteBase?1:0,noteBase?.title ?? null,noteBase?.parent ?? null,noteBase?.project_id ?? null,noteBase?.body ?? null,
    diaryBase?1:0,diaryBase?.title ?? null,diaryBase?.date ?? null,diaryBase?.body ?? null);
  const result=grant?await runSharedWrite(db,owner,id,grant.actor,write):await write.run();
  if (result.meta.changes) return json({ok:true});
  if (noteBase) return fail('This note changed elsewhere. Copy your draft before opening the latest version.',409);
  if (diaryBase) return fail('This diary entry changed elsewhere. Copy your draft before opening the latest version.',409);
  if (type==='diary') return fail('Your diary may be locked or encrypted. Reopen Diary before saving.',409);
  return grant ? fail('This item is unavailable or your editing access changed.',403) : fail('This record cannot be moved or change type.');
}

async function deleteRecord(db,owner,id) {
  // Save the original records before unlinking related items.
  await db.batch([
    ...recycleSnapshot(db,owner,id),
    db.prepare(
      `UPDATE records SET parent=NULL
        WHERE owner=? AND type IN ('project','note','study','revision') AND parent IN (
          SELECT id FROM records WHERE owner=? AND type='module'
            AND (id=? OR parent=?)
        )`
    ).bind(owner,owner,id,id),
    db.prepare('UPDATE records SET project_id=NULL WHERE owner=? AND project_id=?').bind(owner,id),
    db.prepare(
      `WITH RECURSIVE descendants(id) AS (
        SELECT id FROM records WHERE owner=? AND id=?
        UNION ALL
        SELECT child.id FROM records child JOIN descendants ON child.parent=descendants.id WHERE child.owner=?
      )
      DELETE FROM records WHERE owner=? AND id IN (SELECT id FROM descendants)`
    ).bind(owner,id,owner,owner)
  ]);
  return json({ok:true});
}

const normalizeEmail = value => typeof value==='string' ? value.trim().toLowerCase() : '';
const validEmail = value => value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const shareableRecordSQL=shareRecordKinds.map(kind=>"'"+kind+"'").join(',');
const editableRecordSQL=[...shareEditorKinds].map(kind=>"'"+kind+"'").join(',');
function bundleMemberSQL(child,semesterDetails='share.semester_details=1') {
  const modules="SELECT module.id FROM records module WHERE module.owner=root.owner AND module.type='module' AND "+
    "(module.id=root.id OR (root.type='semester' AND module.parent=root.id))";
  const moduleProjects="SELECT project.id FROM records project WHERE project.owner=root.owner AND project.type='project' AND project.parent IN ("+modules+")";
  return `(
    (root.type='semester' AND ${child}.type='module' AND ${child}.parent=root.id)
    OR ((root.type='module' OR (root.type='semester' AND ${semesterDetails})) AND (
      (${child}.parent IN (${modules}) AND ${child}.type IN ('assignment','assessment','class','note','study','revision','project'))
      OR (${child}.type='projectTask' AND ${child}.parent IN (${moduleProjects}))
      OR (${child}.type='note' AND ${child}.project_id IN (${moduleProjects}))
    ))
    OR (root.type='project' AND (
      (${child}.type='projectTask' AND ${child}.parent=root.id)
      OR (${child}.type='note' AND ${child}.project_id=root.id)
    ))
  )`;
}
function sharedEditGrantSQL(child) {
  return `EXISTS (
    SELECT 1 FROM section_shares share
    JOIN records root ON root.owner=share.owner AND root.id=share.record_id
    WHERE share.id=? AND share.recipient_email=? AND share.owner=${child}.owner AND share.permission='editor'
      AND ${child}.type IN (${editableRecordSQL})
      AND (${child}.id=root.id OR ${bundleMemberSQL(child)})
  )`;
}
async function handleSharing(request,url,db,owner,email,recipients) {
  if (request.method==='GET') {
    const [outgoing,incoming,tables,outgoingTables,incomingTables] = await db.batch([
      db.prepare(
        `SELECT share.id,share.recipient_email,share.permission,share.semester_details,root.title,root.type
          FROM section_shares share JOIN records root ON root.owner=share.owner AND root.id=share.record_id
          WHERE share.owner=? AND root.type IN (${shareableRecordSQL})`
      ).bind(owner),
      db.prepare(
        `SELECT share.id AS share_id,share.owner AS sender_id,share.permission,root.title,root.type,root.format,root.id AS root_id,
          (SELECT MAX(event) FROM share_events WHERE share_id=share.id) AS revision,
          CASE WHEN json_valid(profile.body) THEN
            trim(coalesce(json_extract(profile.body,'$.first'),'')||' '||coalesce(json_extract(profile.body,'$.last'),'')) END AS sender_name,
          CASE WHEN root.type IN ('semester','module','project') THEN child.parent END AS child_parent,
          child.id AS child_id,child.title AS child_title,child.type AS child_type,
          child.date,child.time,child.end_time,child.weekday,child.location,child.repeat,child.format AS child_format,
          (SELECT format FROM records WHERE owner=child.owner AND id=child.parent AND type='module') AS module_format,
          CASE WHEN json_valid(child.body) THEN CASE child.type
            WHEN 'study' THEN json_object('duration',json_extract(child.body,'$.duration'))
            WHEN 'revision' THEN json_object('confidence',json_extract(child.body,'$.confidence'))
            WHEN 'habit' THEN json_object('mode',json_extract(child.body,'$.mode'),'goal',json_extract(child.body,'$.goal'),
              'days',json_extract(child.body,'$.days')) END END AS child_body
          FROM section_shares share
          JOIN records root ON root.owner=share.owner AND root.id=share.record_id
          LEFT JOIN records profile ON profile.owner=share.owner AND profile.id='${profileRecordId}' AND profile.type='profile'
          LEFT JOIN records child ON child.owner=root.owner AND (
            (child.type IN ('module','assignment','assessment','class','projectTask','note','project','revision','study') AND ${bundleMemberSQL('child')})
            OR (child.id=root.id AND root.type NOT IN ('semester','module','project','note'))
          )
          WHERE share.recipient_email=? AND share.owner<>? AND root.type IN (${shareableRecordSQL})
          ORDER BY root.title,share.id,child.date,child.time,child.title`
      ).bind(email,owner),
      db.prepare('SELECT id,title FROM custom_tables WHERE owner=? ORDER BY title').bind(owner),
      db.prepare(
        `SELECT share.id,share.recipient_email,'viewer' AS permission,root.title,'table' AS type
          FROM table_shares share JOIN custom_tables root ON root.owner=share.owner AND root.id=share.table_id
          WHERE share.owner=?`
      ).bind(owner),
      db.prepare(
        `SELECT share.id AS share_id,share.owner AS sender_id,'viewer' AS permission,root.title,'table' AS type,
          (SELECT MAX(event) FROM share_events WHERE share_id=share.id) AS revision,
          CASE WHEN json_valid(profile.body) THEN
            trim(coalesce(json_extract(profile.body,'$.first'),'')||' '||coalesce(json_extract(profile.body,'$.last'),'')) END AS sender_name
          FROM table_shares share JOIN custom_tables root ON root.owner=share.owner AND root.id=share.table_id
          LEFT JOIN records profile ON profile.owner=share.owner AND profile.id='${profileRecordId}' AND profile.type='profile'
          WHERE share.recipient_email=? AND share.owner<>?`
      ).bind(email,owner)
    ]);
    const titleOrder=(a,b)=>a.title.localeCompare(b.title);
    return json({
      recipients,
      outgoing:[...outgoing.results,...outgoingTables.results].sort(titleOrder),
      incoming:[...incoming.results,...incomingTables.results].sort(titleOrder),
      tables:tables.results
    });
  }
  if (!['PUT','DELETE'].includes(request.method)) return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open the workspace directly and try again.',403);
  if (request.method==='DELETE') {
    const id=url.searchParams.get('id');
    if (!idPattern.test(id)) return fail('Choose a valid share.');
    const table=url.searchParams.get('kind')==='table'?'table_shares':'section_shares';
    const result=await db.prepare(`DELETE FROM ${table} WHERE owner=? AND id=?`).bind(owner,id).run();
    return result.meta.changes ? json({ok:true}) : fail('This share is unavailable.',404);
  }
  const payload=await request.json().catch(()=>null);
  if (!payload || typeof payload!=='object') return fail('Choose at least one item to share.');
  const permission=payload.permission ?? 'viewer';
  if (!['viewer','editor'].includes(permission)) return fail('Choose a valid permission.');
  if (payload.change === true) {
    if (typeof payload.id!=='string' || !idPattern.test(payload.id)) return fail('Choose a valid share.');
    const result=await db.prepare(
      `UPDATE section_shares SET permission=? WHERE owner=? AND id=? AND EXISTS
        (SELECT 1 FROM records WHERE owner=section_shares.owner AND id=section_shares.record_id
          AND type IN (${permission==='editor'?editableRecordSQL:shareableRecordSQL}))`
    ).bind(permission,owner,payload.id).run();
    return result.meta.changes ? json({ok:true}) : fail('This permission is unavailable for the selected item.',404);
  }
  const recordIds=payload.ids ?? (payload.id?[payload.id]:[]);
  const tableIds=payload.tableIds ?? [];
  if (![recordIds,tableIds].every(ids=>Array.isArray(ids) && ids.every(id=>typeof id==='string' && idPattern.test(id))))
    return fail('Choose valid items to share.');
  const requested=[...new Set(recordIds)].map(id=>({id,kind:'record',shareId:crypto.randomUUID()}));
  for (const id of new Set(tableIds)) requested.push({id,kind:'table',shareId:crypto.randomUUID()});
  if (!requested.length || requested.length>200) return fail('Choose between 1 and 200 items to share.');
  if (permission==='editor' && tableIds.length) return fail('Choose Can view to share a table.');
  const recipient=normalizeEmail(payload.email);
  if (!validEmail(recipient) || recipient===email) return fail('Enter your friend’s sign-in email.');
  // Both grants use the same complete selection check. The batch commits them together.
  const selection=`WITH requested AS (
    SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.kind') AS kind,
      json_extract(value,'$.shareId') AS share_id FROM json_each(?)
  ), owned AS (
    SELECT requested.* FROM requested JOIN records ON records.id=requested.id
    WHERE requested.kind='record' AND records.owner=? AND records.type IN (${permission==='editor'?editableRecordSQL:shareableRecordSQL})
    UNION ALL
    SELECT requested.* FROM requested JOIN custom_tables ON custom_tables.id=requested.id
    WHERE requested.kind='table' AND custom_tables.owner=?
  )`;
  const args=[JSON.stringify(requested),owner,owner];
  const grants=await db.batch([
    db.prepare(selection+`
      INSERT INTO section_shares (id,owner,record_id,recipient_email,permission,semester_details)
      SELECT share_id,?,id,?,?,1 FROM owned WHERE kind='record' AND (SELECT COUNT(*) FROM owned)=?
      ON CONFLICT(owner,record_id,recipient_email) DO UPDATE SET permission=excluded.permission,semester_details=excluded.semester_details`
    ).bind(...args,owner,recipient,permission,requested.length),
    db.prepare(selection+`
      INSERT INTO table_shares (id,owner,table_id,recipient_email)
      SELECT share_id,?,id,? FROM owned WHERE kind='table' AND (SELECT COUNT(*) FROM owned)=?
      ON CONFLICT(owner,table_id,recipient_email) DO UPDATE SET recipient_email=excluded.recipient_email`
    ).bind(...args,owner,recipient,requested.length)
  ]);
  return grants.some(grant=>grant.meta.changes)?json({ok:true,count:requested.length}):
    fail('Some selected items are unavailable or can only be shared for viewing.',404);
}

async function openSharedBundle(db,id,visitor,email) {
  const scope='FROM section_shares share JOIN records root ON root.owner=share.owner AND root.id=share.record_id';
  const grant="WHERE share.id=? AND share.recipient_email=? AND share.owner<>? AND root.type IN ('semester','module','project')";
  const [roots,items]=await db.batch([
    db.prepare(`SELECT root.id,root.title,root.type,root.format,root.weekday,root.time,root.body,share.permission,share.semester_details
      ${scope} ${grant}`).bind(id,email,visitor),
    db.prepare(`SELECT child.id,child.parent,child.project_id,child.type,child.title,child.date,child.time,
      child.end_time,child.weekday,child.location,child.repeat,child.format,child.body,
      (SELECT format FROM records WHERE owner=child.owner AND id=child.parent AND type='module') AS module_format
      ${scope} JOIN records child ON child.owner=root.owner AND ${bundleMemberSQL('child')}
      ${grant} ORDER BY child.date,child.time,child.title`).bind(id,email,visitor)
  ]);
  if (!roots.results.length) return fail('This bundle is no longer shared with you.',404);
  const {permission,semester_details,...root}=roots.results[0];
  const details=root.type!=='semester' || Boolean(semester_details);
  return json({root:stripSharedGrades(root),permission,details,items:items.results.map(item=>
    details?stripSharedGrades(item):{id:item.id,parent:item.parent,type:item.type,title:item.title,format:item.format})});
}
async function openSharedItem(request,url,db,visitor,email) {
  if (request.method!=='GET') return fail('Method unavailable.',405);
  const id=url.searchParams.get('id');
  if (!email || !idPattern.test(id)) return fail('Choose a shared item.');
  if (url.pathname.endsWith('/shared-bundle')) return await openSharedBundle(db,id,visitor,email);
  if (url.pathname.endsWith('/shared-note')) {
    const note=await db.prepare(
      `SELECT note.id,note.title,note.body,share.permission FROM section_shares share
       JOIN records note ON note.owner=share.owner AND note.id=share.record_id AND note.type='note'
       WHERE share.id=? AND share.recipient_email=? AND share.owner<>?`
    ).bind(id,email,visitor).first();
    return note?json(note):fail('This note is no longer shared with you.',404);
  }
  const share=await db.prepare('SELECT owner,table_id FROM table_shares WHERE id=? AND recipient_email=? AND owner<>?')
    .bind(id,email,visitor).first();
  if (!share) return fail('This table is no longer shared with you.',404);
  const [table,order]=await Promise.all([
    readCustomData(db,share.owner,share.table_id),
    db.prepare('SELECT layout FROM workspace_list_layouts WHERE owner=? AND list_key=?')
      .bind(share.owner,'table:'+share.table_id).first()
  ]);
  const relations=new Set(table.columns.filter(column=>['module','project','table'].includes(column.kind)).map(column=>column.id));
  return table.tables.length?json({
    title:table.tables[0].title,
    columns:table.columns.map(({id,title,kind})=>({id,title,kind})),
    rows:orderListByLayout(table.rows,parseListLayout(order?.layout)).map(({id,title})=>({id,title})),
    cells:table.cells.map(({row_id,column_id,value})=>({row_id,column_id,value:relations.has(column_id)?null:value}))
  }):fail('This table is no longer shared with you.',404);
}

async function runSharedWrite(db,owner,item,actor,statement) {
  const [,result]=await db.batch([
    db.prepare('INSERT INTO share_writer(owner,item,actor) VALUES (?,?,?)').bind(owner,item,actor),
    statement,
    db.prepare('DELETE FROM share_writer WHERE owner=? AND item=?').bind(owner,item)
  ]);
  return result;
}
async function workspaceHistory(url,db,owner,email) {
  if (url.pathname.endsWith('/note-versions')) {
    const id=url.searchParams.get('id');
    if (!idPattern.test(id)) return fail('Choose a note.');
    const {results}=await db.prepare(`SELECT version,title,body,saved_at FROM note_versions
      WHERE owner=? AND note_id=? ORDER BY version DESC LIMIT 30`).bind(owner,id).all();
    return json({versions:results});
  }
  // Recheck the live grant and the item's current membership. Never send earlier text, grades or emails.
  const {results}=await db.prepare(`WITH visible AS (
    SELECT share_id,owner,recipient_email,item,item_title,root_title FROM shared_record_scope
      WHERE owner=? OR recipient_email=?
    UNION ALL
    SELECT grant_row.id,t.owner,grant_row.recipient_email,t.id,t.title,t.title
      FROM table_shares grant_row JOIN custom_tables t ON t.owner=grant_row.owner AND t.id=grant_row.table_id
      WHERE t.owner=? OR grant_row.recipient_email=?
  )
  SELECT MAX(e.event) AS event,e.changed_at,e.kind,v.item_title AS title,v.root_title AS context,
    CASE WHEN e.actor=? THEN 'You' ELSE COALESCE(
      CASE WHEN json_valid(p.body) THEN NULLIF(trim(json_extract(p.body,'$.first')||' '||coalesce(json_extract(p.body,'$.last'),'')),'') END,
      CASE WHEN e.actor=e.owner THEN 'Owner' ELSE 'Editor · ' || substr(e.actor,-6) END) END AS actor
    FROM share_events e JOIN visible v ON v.owner=e.owner AND v.share_id=e.share_id AND v.item=e.item
    LEFT JOIN records p ON p.owner=e.actor AND p.type='profile' AND p.id=?
    GROUP BY e.owner,e.actor,e.item,e.changed_at
    ORDER BY event DESC LIMIT 100`).bind(owner,email,owner,email,owner,profileRecordId).all();
  return json({events:results});
}

async function editSharedNote(db,owner,data,email,actor) {
  const title=typeof data.title==='string'?data.title.trim():'';
  const base=data.noteBase;
  if (!title || title.length>180) return fail('Enter a note title up to 180 characters.');
  if (!validDocumentBody(data.body) || typeof base?.title!=='string' || typeof base?.body!=='string')
    return fail('Enter valid note content.');
  const result=await runSharedWrite(db,owner,data.id,actor,db.prepare(
    `UPDATE records SET title=?,body=? WHERE owner=? AND id=? AND type='note'
      AND title=? AND COALESCE(NULLIF(body,''),'[]')=?
      AND ${sharedEditGrantSQL('records')}`
  ).bind(title,data.body,owner,data.id,base.title,base.body,data.share_id,email));
  return result.meta.changes?json({ok:true}):fail('The note or your access changed. Copy your draft before reopening the note.',409);
}

async function editSharedItem(request,url,db,visitor,email) {
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open the workspace directly and try again.',403);
  const data=await request.json().catch(()=>null);
  if (!email || !data || typeof data.id!=='string' || typeof data.share_id!=='string'
      || !idPattern.test(data.id) || !idPattern.test(data.share_id)) return fail('Choose a shared item.');
  const target=await db.prepare(
    `SELECT child.owner,child.parent,child.type FROM records child
      WHERE child.id=? AND child.owner<>? AND ${sharedEditGrantSQL('child')}`
  ).bind(data.id,visitor,data.share_id,email).first();
  if (!target) return fail('This item is unavailable or your editing access changed.',403);
  if (target.type==='projectTask' && data.statusOnly===true) {
    if (!['todo','doing','done'].includes(data.format)) return fail('Choose a valid status.');
    const result=await runSharedWrite(db,target.owner,data.id,visitor,db.prepare(
      `UPDATE records SET format=? WHERE owner=? AND id=? AND type='projectTask' AND ${sharedEditGrantSQL('records')}`
    ).bind(data.format,target.owner,data.id,data.share_id,email));
    return result.meta.changes?json({ok:true}):fail('Editing access changed.',403);
  }
  if (target.type==='note') return editSharedNote(db,target.owner,data,email,visitor);
  if (['module','project'].includes(target.type)) {
    const title=typeof data.title==='string'?data.title.trim():'';
    if (!title || title.length>180) return fail('Choose a valid name.');
    let sql='title=?',args=[title];
    if (target.type==='project') {
      const body=validatedPlannerBody('project',data.body);
      if (!body) return fail('Check the project phases.');
      sql+=',body=?'; args.push(JSON.stringify(body));
    } else {
      if (data.weekday && (!/^[0-6]$/.test(data.weekday) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(data.time))) return fail('Check the weekly deadline.');
      sql+=',weekday=?,time=?';args.push(data.weekday || null,data.weekday?data.time:null);
    }
    const result=await runSharedWrite(db,target.owner,data.id,visitor,db.prepare(
      `UPDATE records SET ${sql} WHERE owner=? AND id=? AND type=? AND ${sharedEditGrantSQL('records')}`
    ).bind(...args,target.owner,data.id,target.type,data.share_id,email));
    return result.meta.changes?json({ok:true}):fail('Editing access changed.',403);
  }
  return putRecord(db,target.owner,{...data,type:target.type,parent:target.parent,editing:true},{id:data.share_id,email,actor:visitor,writeBody:target.type==='projectTask' && data.body!=null});
}

async function handleWorkspace(request,env,identity,page) {
    const url = new URL(request.url);
    const owner = identity.id;
    const email = normalizeEmail(identity.email);
    if (url.pathname === '/' && request.method === 'GET') {
      return new Response(page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }
    try {
      if (request.method==='GET' && ['/api/workspace/note-versions','/api/workspace/share-activity'].includes(url.pathname))
        return await workspaceHistory(url,env.DB,owner,email);
      if (['/api/workspace/comments','/api/workspace/recycle','/api/workspace/semester-import'].includes(url.pathname))
        return await studentAPI(request,url,env.DB,owner,email);
      if (url.pathname==='/api/workspace/feedback') return await feedbackAPI(request,url,env.DB,owner,identity.canManageSite===true);
      if (url.pathname==='/api/workspace/shortcuts') return saveShortcutLayout(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/list-layout') return await listLayoutAPI(request,url,env.DB,owner,email);
      if (url.pathname === '/api/workspace/custom-data') return await customDataAPI(request,url,env.DB,owner);
      if (['/api/workspace/shared-note','/api/workspace/shared-table','/api/workspace/shared-bundle'].includes(url.pathname)) return await openSharedItem(request,url,env.DB,owner,email);
      if (url.pathname === '/api/workspace/shared-item') return await editSharedItem(request,url,env.DB,owner,email);
      if (url.pathname === '/api/workspace/sharing') return await handleSharing(request,url,env.DB,owner,email);
      if (url.pathname === '/api/workspace/copy-shared') return await copySharedAPI(request,url,env.DB,owner,email);
      if (url.pathname === '/api/workspace/reminders' && request.method === 'PUT') {
        if (request.headers.get('Origin') !== url.origin) return fail('Open the workspace directly and try again.',403);
        const settings=await request.json().catch(()=>null);
        if (![0,60,1440].includes(settings?.minutes)) return fail('Choose a valid reminder time.');
        await env.DB.prepare('INSERT INTO reminder_settings(owner,minutes) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET minutes=excluded.minutes')
          .bind(owner,settings.minutes).run();
        return json({minutes:settings.minutes});
      }
      if (url.pathname === '/api/workspace' && request.method === 'GET') {
        const [records,completions,reminders,layouts] = await env.DB.batch([
          env.DB.prepare("SELECT id,parent,type,title,date,time,repeat,format,location,weekday,end_time,project_id,body FROM records WHERE owner=? AND type != 'diary' ORDER BY rowid").bind(owner),
      env.DB.prepare('SELECT record_id,occurrence,minutes,completed_at,rowid AS completion_order FROM completions WHERE owner=?').bind(owner),
          env.DB.prepare('SELECT minutes FROM reminder_settings WHERE owner=?').bind(owner),
          env.DB.prepare('SELECT list_key,layout FROM workspace_list_layouts WHERE owner=?').bind(owner)
        ]);
        const shortcuts=readShortcutLayout(layouts.results.find(row=>row.list_key==='shortcuts')?.layout);
        const listLayouts=Object.fromEntries(layouts.results.filter(row=>row.list_key!=='shortcuts').map(row=>[row.list_key,parseListLayout(row.layout)]));
        return json({workspace:owner,shortcuts,membership:identity.membership,records:records.results,completions:completions.results,listLayouts,canManageSite:identity.canManageSite===true,accountEmail:identity.email,reminderMinutes:reminders.results[0]?.minutes ?? 1440});
      }
      if (url.pathname === '/api/workspace/diary' && request.method === 'GET') return await loadDiaryRecords(env.DB,owner);
      if (url.pathname === '/api/workspace/diary-encryption') return await updateDiaryEncryption(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/diary-recovery') return await updateDiaryRecovery(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/diary-passphrase') return await rotateDiaryPassphrase(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/encrypted-diary') return await putEncryptedDiary(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/diary-lock-entry') return await lockDiaryEntry(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/diary-unlock-entry') return await removeDiaryEntryLock(request,url,env.DB,owner);
      if (url.pathname === '/api/workspace/project-status' && request.method === 'PUT') {
        if (request.headers.get('Origin') !== url.origin) return fail('Open the workspace directly and try again.',403);
        const data = await request.json().catch(()=>null);
        if (!data || !idPattern.test(data.id) || !['todo','doing','done'].includes(data.status)) return fail('Choose a valid status.');
        const result = await env.DB.prepare("UPDATE records SET format=? WHERE owner=? AND id=? AND type='projectTask'").bind(data.status,owner,data.id).run();
        return result.meta.changes ? json({ok:true}) : fail('This item is unavailable.',404);
      }
      if (url.pathname === '/api/workspace/record' && request.method === 'DELETE') {
        if (request.headers.get('Origin') !== url.origin) return fail('Open the workspace directly and try again.',403);
        const id=url.searchParams.get('id');
        if (!idPattern.test(id)) return fail('Choose a valid record.');
        return await deleteRecord(env.DB,owner,id);
      }
      if (request.method==='PUT' && url.pathname==='/api/workspace/habit-minutes') {
        if (request.headers.get('Origin')!==url.origin) return fail('Open the workspace directly and try again.',403);
        const entry=await request.json().catch(()=>null);
        if (!idPattern.test(entry?.id) || !validDate(entry.date) || entry.date>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'}).format(new Date()))
          return fail('Choose a valid check-in date.');
        const record=await env.DB.prepare("SELECT type,date,body FROM records WHERE owner=? AND id=? AND type='habit'").bind(owner,entry.id).first();
        if (!validOccurrence(record,entry.date) || serverHabitSettings(record.body)?.tracking!=='minutes')
          return fail('This habit is unavailable on that date.',404);
        const updated=await env.DB.prepare(`INSERT INTO completions(owner,record_id,occurrence,minutes)
          SELECT ?,?,?,10 WHERE EXISTS (SELECT 1 FROM records WHERE owner=? AND id=? AND type='habit' AND date=? AND body=?)
          ON CONFLICT(owner,record_id,occurrence) DO UPDATE SET minutes=MIN(1440,COALESCE(minutes,0)+10)
          RETURNING minutes`).bind(owner,entry.id,entry.date,owner,entry.id,record.date,record.body).first();
        return updated ? json(updated) : fail('Habit settings changed. Refresh and try again.',409);
      }
      if (request.method === 'PUT' && ['/api/workspace/record','/api/workspace/completion'].includes(url.pathname)) {
        if (request.headers.get('Origin') !== url.origin) return fail('Open the workspace directly and try again.',403);
        const data = await request.json().catch(()=>null);
        if (!data || typeof data !== 'object') return fail('Invalid request.');
        if (url.pathname.endsWith('/record')) return await putRecord(env.DB,owner,data);
        const {id,date,done} = data;
        if (!idPattern.test(id) || (date!=='' && !validDate(date)) || typeof done!=='boolean') return fail('Invalid occurrence.');
        const record = await env.DB.prepare('SELECT type,date,repeat,body FROM records WHERE owner=? AND id=?').bind(owner,id).first();
        if (record?.type==='habit' && serverHabitSettings(record.body)?.tracking==='minutes') return fail('Log minutes for this habit.');
        if (!validOccurrence(record,date)) return fail('This occurrence is unavailable.',404);
        const sql = done
          ? 'INSERT INTO completions (owner,record_id,occurrence,completed_at) VALUES (?,?,?,unixepoch()) ON CONFLICT(owner,record_id,occurrence) DO UPDATE SET completed_at=unixepoch()'
          : 'DELETE FROM completions WHERE owner=? AND record_id=? AND occurrence=?';
        await env.DB.prepare(sql).bind(owner,id,date).run();
        return json({ok:true});
      }
      return fail('Page unavailable.',404);
    } catch (error) {
      console.error('Workspace request failed',error.message);
      return fail('Could not save or load your workspace. Try again.',503);
    }
}
