import {buildPushPayload} from '@block65/webcrypto-web-push';

const reminderBits={assignment:1,assessment:2,projectTask:4,task:8};
const allReminderTypes=15;
const calendarDay = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const calendarTime = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function scheduleShift(date,days) {
  const result=new Date(date+'T12:00:00Z');
  result.setUTCDate(result.getUTCDate()+days);
  return result.toISOString().slice(0,10);
}
async function scheduleRows(db,owner) {
  const [events,checks,setting,prefs]=await db.batch([
    db.prepare(`SELECT r.id,r.type,r.title,r.date,r.time,r.repeat,r.format,r.location,r.body,p.title AS parent_title
      FROM records r LEFT JOIN records p ON p.owner=r.owner AND p.id=r.parent
      WHERE r.owner=? AND r.date IS NOT NULL AND r.type IN ('task','assignment','assessment','projectTask','study')
      ORDER BY r.date,r.time`).bind(owner),
    db.prepare('SELECT record_id,occurrence FROM completions WHERE owner=?').bind(owner),
    db.prepare('SELECT minutes FROM reminder_settings WHERE owner=?').bind(owner),
    db.prepare('SELECT enabled FROM push_reminder_preferences WHERE owner=?').bind(owner)
  ]);
  return {events:events.results,checks:new Set(checks.results.map(row=>row.record_id+'/'+row.occurrence)),
    minutes:setting.results[0]?.minutes ?? 1440,enabled:prefs.results[0]?.enabled ?? allReminderTypes};
}
const agendaName={task:'Personal task',assignment:'Assignment',assessment:'Assessment',projectTask:'Project task',study:'Study block'};
function subscriptionCalendar(events,now) {
  const lower=scheduleShift(calendarDay.format(now),-30);
  const upper=scheduleShift(calendarDay.format(now),370);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Semester Desk//Private Schedule//EN','CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Semester Desk',...berlinCalendarTimezone];
  for (const row of events) {
    if (!validDate(row.date) || row.date>upper || (row.date<lower && !['daily','weekly'].includes(row.repeat))) continue;
    const date=row.date.replaceAll('-','');
    lines.push('BEGIN:VEVENT','UID:'+row.id+'@semester-desk', 'DTSTAMP:'+calendarStamp(now),
      row.time?'DTSTART;TZID=Europe/Berlin:'+date+'T'+row.time.replace(':','')+'00':'DTSTART;VALUE=DATE:'+date,
      'SUMMARY:'+calendarText(row.title),'DESCRIPTION:'+calendarText([agendaName[row.type],row.parent_title].filter(Boolean).join(' · ')));
    if (row.type==='study') {
      const duration=validatedPlannerBody('study',row.body)?.duration;
      if (duration) lines.push('DURATION:PT'+duration+'M');
    }
    if (row.location) lines.push('LOCATION:'+calendarText(row.location));
    if (row.repeat==='daily' || row.repeat==='weekly') lines.push('RRULE:FREQ='+row.repeat.toUpperCase());
    lines.push('END:VEVENT');
  }
  return [...lines,'END:VCALENDAR'].map(foldCalendarLine).join('\r\n')+'\r\n';
}
async function activeDeliveryAccount(env,owner,email) {
  return await invited(env,email) && (owner!==env.INVITE_ADMIN_ID || (await loginAddresses(env)).includes(email));
}
async function servePrivateCalendar(request,url,env) {
  const token=url.pathname.match(/^\/calendar-feed\/([0-9a-f]{64})\.ics$/)?.[1];
  if (!token || request.method!=='GET') return fail('Calendar feed unavailable.',404);
  const feed=await env.DB.prepare('SELECT owner,email FROM private_calendars WHERE token_hash=?').bind(await tokenHash(token)).first();
  if (!feed || !await activeDeliveryAccount(env,feed.owner,feed.email)) return fail('Calendar feed unavailable.',404);
  const {events}=await scheduleRows(env.DB,feed.owner);
  return new Response(subscriptionCalendar(events,new Date()),{
    headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}
  });
}
function validPushEndpoint(endpoint) {
  if (typeof endpoint!=='string' || endpoint.length>1800) return false;
  try {
    const url=new URL(endpoint);
    return url.protocol==='https:' && !url.port && !url.username && !url.password && !url.hash &&
      (['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(url.hostname) || url.hostname.endsWith('.notify.windows.com'));
  } catch { return false; }
}
async function sendWorkspacePush(env,device,message,options={ttl:3600}) {
  const payload=await buildPushPayload({data:JSON.stringify(message),options},{
    endpoint:device.endpoint,expirationTime:null,keys:{p256dh:device.p256dh,auth:device.auth}
  },{subject:env.PUSH_SUBJECT,publicKey:env.PUSH_PUBLIC_KEY,privateKey:env.PUSH_PRIVATE_KEY});
  const response=await fetch(device.endpoint,{...payload,redirect:'manual'});
  if ([404,410].includes(response.status)) await env.DB.prepare('DELETE FROM push_devices WHERE endpoint=? AND owner=?').bind(device.endpoint,device.owner).run();
  return response.ok;
}
async function calendarServicesAPI(request,url,env,identity) {
  const {id:owner,email}=identity;
  if (request.method==='GET') {
    const [feed,prefs]=await env.DB.batch([
      env.DB.prepare('SELECT email FROM private_calendars WHERE owner=?').bind(owner),
      env.DB.prepare('SELECT enabled FROM push_reminder_preferences WHERE owner=?').bind(owner)
    ]);
    return json({calendarActive:feed.results[0]?.email===email,pushKey:env.PUSH_PUBLIC_KEY || null,
      reminderTypes:prefs.results[0]?.enabled ?? allReminderTypes});
  }
  if (request.method!=='PUT') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const data=await request.json().catch(()=>null);
  if (data?.action==='create-calendar') {
    const token=randomAuthToken();
    await env.DB.prepare('INSERT INTO private_calendars(owner,token_hash,email) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET token_hash=excluded.token_hash,email=excluded.email')
      .bind(owner,await tokenHash(token),email).run();
    return json({url:shareOrigin(env,url)+'/calendar-feed/'+token+'.ics'});
  }
  if (data?.action==='revoke-calendar') {
    await env.DB.prepare('DELETE FROM private_calendars WHERE owner=?').bind(owner).run();
    return json({ok:true});
  }
  if (data?.action==='reminder-types') {
    const enabled=data.enabled;
    if (!Number.isInteger(enabled) || enabled<0 || enabled>allReminderTypes) return fail('Choose valid reminder categories.');
    await env.DB.prepare(`INSERT INTO push_reminder_preferences(owner,enabled) VALUES (?,?)
      ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled`).bind(owner,enabled).run();
    return json({reminderTypes:enabled});
  }
  if (!validPushEndpoint(data?.endpoint)) return fail('This browser’s notification service is unsupported.');
  if (data.action==='remove-push') {
    await env.DB.prepare('DELETE FROM push_devices WHERE owner=? AND endpoint=?').bind(owner,data.endpoint).run();
    return json({ok:true});
  }
  if (data.action==='test-push') {
    const device=await env.DB.prepare('SELECT endpoint,owner,p256dh,auth FROM push_devices WHERE owner=? AND endpoint=?').bind(owner,data.endpoint).first();
    if (!device) return fail('Enable notifications on this device first.',404);
    try {
      if (await sendWorkspacePush(env,device,{title:'Semester Desk',body:'Notifications are ready on this device.',tag:'semester-desk-test'})) return json({ok:true});
    } catch {}
    return fail('The push service could not reach this device.',502);
  }
  if (data.action!=='add-push' || !env.PUSH_PUBLIC_KEY || !/^[A-Za-z0-9_-]{87}$/.test(data.p256dh || '')
       || !/^[A-Za-z0-9_-]{22}$/.test(data.auth || '')) return fail('Invalid notification subscription.');
  const existing=await env.DB.prepare('SELECT owner FROM push_devices WHERE endpoint=?').bind(data.endpoint).first();
  if (existing && existing.owner!==owner) return fail('This browser is already registered with another workspace.',409);
  await env.DB.prepare(`INSERT INTO push_devices(endpoint,owner,email,p256dh,auth) VALUES (?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET email=excluded.email,p256dh=excluded.p256dh,auth=excluded.auth WHERE owner=excluded.owner`)
    .bind(data.endpoint,owner,email,data.p256dh,data.auth).run();
  return json({ok:true});
}
function scheduledReminderKeys(schedule,instant) {
  if (!schedule.minutes) return [];
  const today=calendarDay.format(instant);
  const now=instant.getTime();
  const keys=[];
  for (const date of [today,scheduleShift(today,1),scheduleShift(today,2)]) {
    for (const row of schedule.events) {
      if (!((schedule.enabled ?? allReminderTypes) & reminderBits[row.type]) || !validOccurrence({...row,type:row.type==='task'?'task':'assignment'},date)
          || (!['daily','weekly'].includes(row.repeat) && row.date!==date)
          || row.format==='done' || schedule.checks.has(row.id+'/'+date)) continue;
      let alert;
      if (row.time) {
        const due=berlinScheduleInstant(date,row.time);
        if (due<=now) continue;
        alert=due-schedule.minutes*60000;
      } else {
        alert=berlinScheduleInstant(scheduleShift(date,-1),'18:00');
      }
      if (alert<=now && alert>now-30*60000) keys.push(row.id+'/'+date);
    }
  }
  return keys;
}
const scheduleOffset=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',timeZoneName:'longOffset'});
function berlinScheduleInstant(date,time) {
  const nominal=Date.parse(date+'T'+time+':00Z');
  const candidates=[-12,12].map(hours=>{
    const offset=scheduleOffset.formatToParts(new Date(nominal+hours*3600000)).find(part=>part.type==='timeZoneName')?.value;
    const number=offset?.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    const minutes=number ? (Number(number[2])*60+Number(number[3]))*(number[1]==='+'?1:-1) : 0;
    return nominal-minutes*60000;
  }).sort((a,b)=>a-b);
  return candidates.find(candidate=>calendarDay.format(candidate)===date && calendarTime.format(candidate)===time) ?? candidates.at(-1);
}
async function deliverScheduledPush(env,instant) {
  if (!env.PUSH_PRIVATE_KEY) return;
  await env.DB.prepare('DELETE FROM push_deliveries WHERE delivered_at<?').bind(nowSeconds()-3*86400).run();
  const {results}=await env.DB.prepare('SELECT endpoint,owner,email,p256dh,auth FROM push_devices').all();
  const schedules=new Map();
  for (const device of results) {
    try {
      if (!await activeDeliveryAccount(env,device.owner,device.email)) continue;
      try { await deliverSupabaseReminder(env,device); } catch { /* Retry this reminder on the next scheduled run. */ }
      if (!schedules.has(device.owner)) schedules.set(device.owner,scheduledReminderKeys(await scheduleRows(env.DB,device.owner),instant));
      const keys=schedules.get(device.owner);
      const claimed=[];
      for (const key of keys) {
        const result=await env.DB.prepare('INSERT INTO push_deliveries(endpoint,event_key,delivered_at) VALUES (?,?,?) ON CONFLICT(endpoint,event_key) DO NOTHING')
          .bind(device.endpoint,key,nowSeconds()).run();
        if (result.meta.changes) claimed.push(key);
      }
      if (!claimed.length) continue;
      let delivered=false;
      try {
        delivered=await sendWorkspacePush(env,device,{title:'Semester Desk',body:claimed.length===1?'You have a deadline reminder.':'You have '+claimed.length+' deadline reminders.',tag:'semester-desk-reminders'});
      } catch {}
      if (!delivered) for (const key of claimed) await env.DB.prepare('DELETE FROM push_deliveries WHERE endpoint=? AND event_key=?').bind(device.endpoint,key).run();
    } catch { /* Continue with other devices after an individual failure. */ }
  }
}
