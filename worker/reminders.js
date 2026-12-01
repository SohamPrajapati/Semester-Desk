const berlinOffset = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',timeZoneName:'longOffset'});
let reminderMinutes=1440;
let exportReminders=false;
const reminderCategories=[
  ['assignment',1,'Assignments','Deadlines for module coursework'],
  ['assessment',2,'Assessments and exams','Final exams and in-semester assessments'],
  ['projectTask',4,'Project deadlines','Dated tasks in your projects'],
  ['task',8,'Personal tasks','Dated and recurring personal tasks']
];
const reminderCategoryBits=Object.fromEntries(reminderCategories.map(([kind,bit])=>[kind,bit]));
let reminderTypes=15;

function berlinInstant(date,time) {
  const nominal=Date.parse(date+'T'+time+':00Z');
  const candidates=[-12,12].map(hours=>{
    const formatted=berlinOffset.formatToParts(new Date(nominal+hours*3600000))
      .find(part=>part.type==='timeZoneName')?.value;
    const offset=formatted?.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    const minutes=offset ? (Number(offset[2])*60+Number(offset[3]))*(offset[1]==='+'?1:-1) : 0;
    return nominal-minutes*60000;
  }).sort((a,b)=>a-b);
  return candidates.find(candidate=>{
    const instant=new Date(candidate);
    return dateKey(instant)===date && berlinClock.format(instant)===time;
  }) ?? candidates.at(-1);
}
function reminderAt(record,date,minutes) {
  return record.time ? berlinInstant(date,record.time)-minutes*60000 : berlinInstant(shift(date,-1),'18:00');
}
function isReminderItem(record) {
  if (projectItem(record)) return record.format!=='done';
  return ['task','assignment','assessment'].includes(record.type)
    && !completions.has(occurrenceKey(record.id,record.occurrence || record.date));
}
function dueReminders(now=new Date()) {
  if (!reminderMinutes) return [];
  const date=dateKey(now), current=now.getTime();
  return [date,shift(date,1),shift(date,2)].flatMap(itemsOn).filter(record=>{
    if (!(reminderTypes & reminderCategoryBits[record.type]) || !isReminderItem(record)) return false;
    const day=record.occurrence;
    const due=record.time ? berlinInstant(day,record.time) : berlinInstant(shift(day,1),'00:00');
    return current<due && current>=reminderAt(record,day,reminderMinutes);
  });
}
function reminderList() {
  const items=dueReminders();
  if (items.length) return items.map(entry).join('');
  return '<p class="empty">'+(reminderMinutes && reminderTypes?'No reminders due right now.':'Reminders are off.')+'</p>';
}
function reminderPanel() {
  return '<section class="tools-section reminder-panel"><div class="section-head"><h3>Reminder timing</h3>'
    +select('reminderMinutes','Timed items',String(reminderMinutes),[['1440','24 hours before'],['60','1 hour before'],['0','Off']])
    +'</div>'+(reminderMinutes?'<p class="hint">Date-only items appear from 18:00 the day before, Berlin time.</p>':'')
    +'<details class="reminder-preview"><summary>Reminders due now</summary><div id="reminder-items">'+reminderList()+'</div></details></section>';
}
function refreshReminders() {
  const output=$('#reminder-items');
  if (output && !output.contains(document.activeElement)) {
    const html=reminderList();
    if (output.innerHTML!==html) output.innerHTML=html;
  }
}
async function saveReminderMinutes(value) {
  const data=await api('/reminders',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({minutes:Number(value)})});
  reminderMinutes=data.minutes;
}
