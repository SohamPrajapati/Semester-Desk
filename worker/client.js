const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[character]);
const berlin = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit'});
const dateKey = date => {
  const {year,month,day}=Object.fromEntries(berlin.formatToParts(date).map(({type,value})=>[type,value]));
  return year+'-'+month+'-'+day;
};
const utc = date => new Date(date + 'T12:00:00Z');
const shift = (date, days) => {
  const result = utc(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0,10);
};
const dayLabel = date => utc(date).toLocaleDateString('en-GB',{dateStyle:'full',timeZone:'UTC'});
const shortDay = date => utc(date).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
let today = dateKey(new Date());
let selected = today;
let month = today.slice(0,7);
let view = 'Today';
let showAllTasks=false;
let deadlineLayout='table';
let openModuleId='';
let records = [];
let completions = new Set();
let completionTimes = new Map();
let ready = false;
let formRecord;
let workspaceOffline;
const editor = $('#editor');
const notice = $('#notice');
let saveToastTimer;
function showSaveToast(message,id) {
  const toast=$('#save-toast');
  if (id && workspaceOffline?.hasPending?.(id)) message='Saved on this device.';
  $('#save-announcement').textContent=message;
  $('#save-toast-message').textContent=message;
  if (typeof toast.showPopover==='function') {
    if (toast.matches(':popover-open')) toast.hidePopover();
    toast.hidden=false;
    toast.showPopover();
  } else {
    (topDeskDialog() || document.body).append(toast);
    toast.hidden=false;
  }
  clearTimeout(saveToastTimer);
  saveToastTimer=setTimeout(()=>{
    if (typeof toast.hidePopover==='function' && toast.matches(':popover-open')) toast.hidePopover();
    toast.hidden=true;
    $('#save-announcement').textContent='';
  },3400);
}
const label = {profile:'Profile',study:'Study block',revision:'Review',gradeComponent:'Component score',habit:'Habit',task:'Personal task', semester:'Semester', module:'Module', assignment:'Assignment', assessment:'Assessment', class:'Class', project:'Project', projectTask:'Project task', note:'Note', diary:'Diary entry'};
const byId = id => records.find(record => record.id === id);
const occurrenceKey = (id,date) => id + '/' + date;
const fmt = record => record.time ? record.time + ' Berlin time' : '';
const weekdays = [['1','Monday'],['2','Tuesday'],['3','Wednesday'],['4','Thursday'],['5','Friday'],['6','Saturday'],['0','Sunday']];
const weekLabel = day => weekdays.find(([key]) => key === day)?.[1];
const academicOptions = [['assignment','Assignments'],['assessment','Assessments'],['project','Project deadlines']];
const filters = {universitySemester:'',calendarLayout:'month',deadlineSemester:null,sort:'asc',semester:null,timetableLayout:globalThis.matchMedia?.('(max-width: 686px)').matches?'agenda':'grid', activeProject:'',projectScope:'all', projectLayout:'phases', noteModule:'', noteProject:''};
const modules = () => records.filter(record => record.type === 'module');
const semesters = () => records.filter(record => record.type === 'semester');
const berlinClock = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

function semesterChoices() {
  const dated=semesters().map(term=>({term,period:semesterPeriod(term.title)}));
  const ordered=dated.filter(entry=>entry.period).sort((a,b)=>a.period.start.localeCompare(b.period.start));
  const options=ordered.map(({term,period},index)=>({term,label:'Semester '+(index+1)+' · '+period.title})).reverse();
  return [...options,...dated.filter(entry=>!entry.period).map(({term})=>({term,label:term.title}))];
}
function semesterPicker(name,value,label,allValue='') {
  const options=[[allValue,'All semesters']];
  options.push(...semesterChoices().map(({term,label})=>[term.id,label]));
  return select(name,label,value,options).replace('<label style="margin-bottom:10px">','<label class="term-select">');
}
function selectedSemester(choice) {
  if (choice!==null) return choice;
  const choices=semesterChoices();
  const active=choices.find(({term})=>{
    const period=semesterPeriod(term.title);
    return period && today>=period.start && today<period.end;
  });
  const previous=choices.find(({term})=>semesterPeriod(term.title)?.start<=today);
  return (active || previous || choices[0])?.term.id || '';
}
function classesOn(date) {
  const breaks=dataFor(byId(workspaceAppearanceId)).breaks || [];
  if (breaks.some(item=>{
    if (!item.annual) return date>=item.start&&date<=item.end;
    const from=item.start.slice(5),through=item.end.slice(5),current=date.slice(5);
    return from<=through?current>=from&&current<=through:current>=from||current<=through;
  })) return [];
  return records.filter(record=>{
    if (record.type!=='class' || Number(record.weekday)!==utc(date).getUTCDay()) return false;
    const period=semesterPeriod(byId(byId(record.parent)?.parent)?.title);
    return !period || (date>=period.start && date<period.end);
  }).sort((left,right)=>left.time.localeCompare(right.time));
}
function nextClass(now) {
  const date=dateKey(now), clock=berlinClock.format(now);
  for (let offset=0;offset<=7;offset++) {
    const day=shift(date,offset);
    const record=classesOn(day).find(item=>offset>0 || (item.end_time || item.time)>clock);
    if (record) {
      const label=offset===0?(record.time<=clock?'In progress today':'Next class today'):
        offset===1?'Tomorrow':'Next class · '+shortDay(day);
      return {record,label,day};
    }
  }
  return null;
}
let upcomingClassKey='';
function upcomingClassCard(now=new Date()) {
  const item=nextClass(now);
  upcomingClassKey=item?[item.record.id,item.day,item.label].join('/'): '';
  if (!item) return '';
  const {record,label}=item;
  return '<div class="first-class"><small>'+escape(label+' · '+record.time+(record.end_time?'–'+record.end_time:''))+
    '</small><strong>'+escape(byId(record.parent)?.title || record.title)+'</strong><small>'+
    escape([record.format,record.location].filter(Boolean).join(' · '))+'</small></div>';
}
function scheduleFor(date) {
  return [...classesOn(date),...itemsOn(date).filter(record=>record.type==='study')]
    .sort((left,right)=>left.time.localeCompare(right.time));
}
function scheduleForDashboard(now) {
  const date=dateKey(now);
  const slots=scheduleFor(date);
  const current=slots.some(record=>{
    const end=record.type==='study'?berlinInstant(date,record.time)+(dataFor(record).duration || 0)*60000:
      berlinInstant(date,record.end_time || record.time);
    return end>now.getTime();
  });
  if (current) return {date,slots};
  const tomorrow=shift(date,1);
  const next=scheduleFor(tomorrow);
  return slots.length || next.length?{date:tomorrow,slots:next}:{date,slots};
}
function dashboardScheduleMarkup({date,slots}) {
  const tomorrow=date!==today;
  const rows=slots.map(record=>{
    const study=record.type==='study';
    const tone=study?'study':'class';
    const title=study?record.title:byId(record.parent)?.title || record.title;
    const detail=study?[byId(record.parent)?.title,planMinutes(dataFor(record).duration || 0)].filter(Boolean).join(' · '):record.location;
    return '<div class="today-board-row today-schedule-row"><span class="today-time">'+escape(record.time)+'</span>'+
      '<span class="today-slot" data-tone="'+tone+'"></span><span class="today-row-text"><strong>'+escape(title)+
      '</strong><small>'+escape(detail || '')+'</small></span>'+todayPill(study?'Study block':record.format,tone)+
      (study?'<button type="button" class="desk-link today-row-action" data-focus="'+record.id+'" aria-label="Focus timer for '+escape(title)+'">'+deskIcon('clock')+'</button>'+
        '<button type="button" class="desk-link today-row-action" data-edit="'+record.id+'" aria-label="Edit '+escape(title)+'">'+deskIcon('pencil')+'</button>':'')+'</div>';
  }).join('');
  return todayBoardHeading(tomorrow?'Tomorrow’s schedule':'Schedule','clock','data-view="Timetable"','Timetable')+
    (rows || '<p class="empty">Nothing scheduled for '+(tomorrow?'tomorrow':'today')+'.</p>');
}
function refreshTodayClock() {
  const now=new Date();
  const day=dateKey(now);
  if (day!==today) {
    if (selected===today) {selected=day;month=day.slice(0,7);}
    today=day;
    if (ready && ['Today','Calendar','Deadlines'].includes(view)) render();
    updateInbox();
    return;
  }
  const slot=$('#today-next-class');
  if (!slot) return;
  const previous=upcomingClassKey;
  const html=upcomingClassCard(now);
  if (previous!==upcomingClassKey) {
    slot.innerHTML=html;
    slot.hidden=!html;
  }
  const schedule=$('#today-schedule');
  if (schedule) {
    const next=scheduleForDashboard(now);
    if (schedule.dataset.scheduleDate!==next.date) {
      schedule.dataset.scheduleDate=next.date;
      schedule.innerHTML=dashboardScheduleMarkup(next);
    }
  }

}

function assignmentDefault(module,now = new Date()) {
  if (!module?.weekday || !module.time) return {};
  const current = dateKey(now);
  const offset = (Number(module.weekday) - utc(current).getUTCDay() + 7) % 7;
  let date = shift(current, offset);
  if (date === current && module.time <= berlinClock.format(now)) date = shift(date,7);
  const used = new Set(records.filter(record => record.type === 'assignment' && record.parent === module.id && record.time === module.time).map(record => record.date));
  while (used.has(date)) date = shift(date,7);
  return {date,time:module.time};
}

function itemsOn(date,source=records) {
  if (!Array.isArray(source)) source=Array.isArray(records)?records:[];
  return source.filter(record => {
    if (['habit','revision'].includes(record.type) || !record.date || record.date > date) return false;
    if (record.date === date) return true;
    if(record.type==='study') {
      const settings=dataFor(record);
      if(settings.days?.length) return (!settings.until || date<=settings.until) && settings.days.includes(utc(date).getUTCDay());
    }
    if (record.repeat === 'daily') return true;
    return record.repeat === 'weekly' && utc(date).getUTCDay() === utc(record.date).getUTCDay();
  }).map(record => ({...record, occurrence:date})).sort((a,b) => (a.time || '').localeCompare(b.time || ''));
}
function entry(record,compact=false) {
  if (compact===true && view==='Calendar') return calendarEntry(record);
  if (record.grant) return receivedRow(record);
  compact=compact===true;
  const date = record.occurrence || record.date || '';
  const planned = projectItem(record);
  const done = planned ? record.format==='done' : completions.has(occurrenceKey(record.id,date));
  const check = ['assessment','study','class'].includes(record.type) ? '' : '<input type="checkbox" class="check" data-check="' + record.id + '" data-date="' + date + '"' + (planned ? ' data-planned="true"' : '') + ' aria-label="Complete ' + escape(record.title) + '"' + (done ? ' checked' : '') + '>';
  const related=record.type==='study' ? [byId(dataFor(record).reference)?.title,planMinutes(dataFor(record).duration||0).trim()] : [];
  if (record.type==='assessment' && openModuleId===record.parent) related.push(assessmentCaption(record));
  const details = [byId(record.parent)?.title,label[record.type],!compact&&date&&dayLabel(date),
    !compact&&fmt(record),record.location,...related].filter(Boolean).map(escape).join(' · ');
  const editControl=compact ? '<button type="button" class="small desk-inline-edit" data-edit="'+record.id+'" aria-label="Edit '+escape(record.title)+'">⋯</button>' :
    '<button class="small" data-edit="'+record.id+'">Edit</button>';
  return '<div class="row">'+check+'<div class="row-info"><strong class="'+(done?'checked':'')+'">'+escape(record.title)+
    '</strong><small>'+details+'</small></div>'+(compact && record.time?'<span class="today-time">'+escape(record.time)+'</span>':'')+
    editControl+(record.type==='study'?'<button class="small" data-focus="'+record.id+'">Focus</button>':'')+'</div>';
}
function section(title, items, empty) {
  return '<section class="panel"><div class="section-head"><h2>'+escape(title)+'</h2></div>'+(items.length?items.map(entry).join(''):'<p class="empty">'+escape(empty)+'</p>')+'</section>';
}
function deskMetrics(items,className='') {
  return '<dl class="desk-metrics '+className+'">'+items.map(([name,value])=>'<div><dt>'+escape(name)+'</dt><dd>'+
    escape(value)+'</dd></div>').join('')+'</dl>';
}
function todayPill(title,tone='') {
  return '<span class="today-pill" data-tone="'+tone+'">'+escape(title)+'</span>';
}
function todayBoardHeading(title,icon,attributes,action) {
  return '<div class="section-head today-board-head"><h2>'+deskIcon(icon)+escape(title)+'</h2>'+
    '<button type="button" class="desk-link" '+attributes+'>'+escape(action)+deskIcon('chevron')+'</button></div>';
}
function todayTaskRow(record) {
  if (record.grant) return todayAcademicRow(record);
  const date=record.occurrence || record.date;
  const planned=projectItem(record);
  const done=planned?record.format==='done':completions.has(occurrenceKey(record.id,date));
  const detail=[byId(record.parent)?.title,label[record.type],shortDay(date),
    record.repeat==='daily'?'Daily':record.repeat==='weekly'?'Weekly':''].filter(Boolean).join(' · ');
  const copy='<span class="today-row-text"><strong>'+escape(record.title)+'</strong><small>'+escape(detail)+'</small></span>';
  const item='<label class="today-task-check"><input type="checkbox" class="check" data-check="'+record.id+'" data-date="'+date+'"'+
    (planned?' data-planned="true"':'')+(done?' checked':'')+'>'+copy+'</label>';
  return '<div class="today-board-row today-task-row">'+item+todayPill(done?'Done':'Due today',done?'done':'soon')+
    (record.time?'<span class="today-time">'+escape(record.time)+'</span>':'')+
    '<button type="button" class="desk-link today-row-action" data-edit="'+record.id+'" aria-label="Edit '+escape(record.title)+'">'+deskIcon('pencil')+'</button></div>';
}
function todayAcademicRow(record) {
  const module=record.grant?null:byId(record.parent);
  const assessment=record.type==='assessment';
  const when=record.date===today?'Today':record.date===shift(today,1)?'Tomorrow':shortDay(record.date);
  const detail=[record.grant?(record.direct?'':record.grant.title):module?.title,record.time && record.time+' Berlin time',record.location,assessment && examPrep(record)].filter(Boolean).join(' · ');
  const kind=assessment?(assessmentFormat(record)==='MAP'?'Exam':assessmentFormat(record)==='MCA'?'Test':'Assessment'):'Assignment';
  return '<div class="today-board-row today-academic-row"><time class="today-academic-date" datetime="'+escape(record.date)+'">'+escape(when)+'</time>'+
    '<span class="today-row-text">'+(record.grant?'<button type="button" class="desk-link"'+receivedAction(record)+'>'+escape(record.title)+sharedSignature(record)+'</button>':module?'<button type="button" class="desk-link" data-jump-module="'+module.id+'" data-module-item="'+record.id+'">'+escape(record.title)+'</button>':
      '<strong>'+escape(record.title)+'</strong>')+(detail?'<small>'+escape(detail)+'</small>':'')+'</span>'+
    (assessment?todayPill(kind,'assessment'):'')+'</div>';
}
function todayView() {
  const dated=calendarItems(today);
  const due=dated.filter(record=>['task','assignment','projectTask'].includes(record.type));
  const personalTasks=records.filter(record=>record.type==='task').concat(sharedRecords('task'));
  if(showAllTasks) {
    const taskRows=personalTasks.map((source,index)=>{
      if(source.grant) return {html:receivedRow(source),done:false,time:0,index};
      let record=source;
      const scheduled=itemsOn(today).find(item=>item.id===record.id);
      if(scheduled) record={...record,occurrence:scheduled.occurrence};
      if(record.date && record.repeat!=='none' && record.date<today) {
        const next=Array.from({length:7},(_,i)=>shift(today,i+1)).flatMap(date=>itemsOn(date)).find(item=>item.id===record.id);
        if(next) record={...record,occurrence:next.occurrence};
      }
      const occurrence=record.occurrence || record.date || '';
      const key=occurrenceKey(record.id,occurrence);
      return {html:entry(record),done:completions.has(key),time:completionTimes.get(key)||0,index};
    }).sort((a,b)=>Number(a.done)-Number(b.done) || (a.done ? b.time-a.time : 0) || a.index-b.index);
    return '<section class="panel"><div class="section-head all-tasks-head"><h2>Personal tasks</h2><div class="module-actions all-tasks-actions"><button class="small primary" data-new="task">+ Add personal task</button>'+ 
    '<button class="small" data-all-tasks="back">Back to Today</button></div></div>'+
    (taskRows.length ? taskRows.map(row=>row.html).join('') : '<p class="empty">Add a personal task from Quick add.</p>')+'</section>';
  }
  const classes=classesOn(today);
  const classSummary=upcomingClassCard();
  const overdue=records.filter(r=>r.date && r.date<today && (projectItem(r)?r.format!=='done':
    ['task','assignment'].includes(r.type)&&r.repeat==='none'&&!completions.has(occurrenceKey(r.id,r.date)))).sort((a,b)=>a.date.localeCompare(b.date));
  const starts=habitMonday(today);
  const days=Array.from({length:7},(_,i)=>shift(starts,i));
  const tomorrow=shift(today,1);
  const through=[tomorrow,days[6]].sort().at(-1);
  const inDateOrder=(a,b)=>a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99') || a.title.localeCompare(b.title);
  const assessments=records.concat(sharedRecords('assessment')).filter(r=>r.type==='assessment' && r.date>=today).sort(inDateOrder);
  const soon=assessments.filter(r=>r.date<=through);
  const exams=soon.length?soon:assessments.slice(0,1);
  const assessmentPanel=exams.length?'<section class="panel today-board today-assessments">'+
    todayBoardHeading(soon.length?'Exams & tests':'Next assessment','University','data-view="Deadlines" data-academic-filter="assessment"','Assessments')+
    exams.map(todayAcademicRow).join('')+'</section>':'';
  const assignments=records.concat(sharedRecords('assignment')).filter(r=>r.type==='assignment' && r.date>today && r.date<=shift(today,7) &&
    !completions.has(occurrenceKey(r.id,r.date))).sort(inDateOrder);
  const assignmentPanel=assignments.length?'<section class="panel today-board">'+
    todayBoardHeading('Upcoming assignments','Deadlines','data-view="Deadlines" data-academic-filter="assignment"','All assignments')+
    assignments.map(todayAcademicRow).join('')+'</section>':'';
  const schedule=scheduleForDashboard(new Date());
  const dueReviews=records.filter(r=>r.type==='revision'&&r.date<=today).length;
  const revisionPanel=dueReviews?'<section class="panel"><div class="section-head"><h2>Revision</h2><button class="desk-link" data-view="Revision">Open queue</button></div><p class="hint">'+
    dueReviews+(dueReviews===1?' review due':' reviews due')+'</p></section>':'';
  const dueCount=due.filter(record=>!(projectItem(record)?record.format==='done':completions.has(occurrenceKey(record.id,today)))).length;
  const metrics=[['Due today',dueCount],['Classes',classes.length],['Study blocks',dated.filter(record=>record.type==='study').length]];
  return '<section class="today-hero spotlight"><div><p>'+deskIcon('Calendar')+' '+escape(dayLabel(today))+'<button type="button" class="desk-link" data-layout-today aria-label="Customize Today" title="Customize Today">'+deskIcon('filter')+' Layout</button></p><h1>Today</h1><div id="today-next-class"'+(classSummary?'':' hidden')+'>'+classSummary+'</div></div>'+
    deskMetrics(metrics,'hero-metrics')+'</section>'+
    dashboardPanels({
      schedule:'<section class="panel today-board" id="today-schedule" data-schedule-date="'+schedule.date+'">'+dashboardScheduleMarkup(schedule)+'</section>',
      assessments:assessmentPanel,
      due:'<section class="panel today-board">'+todayBoardHeading('Due today','check','data-all-tasks="open"','All tasks')+
    (due.length?due.map(todayTaskRow).join(''):'<p class="empty">Nothing due today.</p>')+
    '</section>',
      assignments:assignmentPanel,overdue:overdue.length?section('Overdue',overdue,''):'',
      week:'<section class="panel"><div class="section-head"><h2>'+deskIcon('Plan')+'This week</h2><button class="desk-link" data-view="Calendar">Calendar</button></div>'+
    '<div class="today-week">'+days.map((date,i)=>{
      const entries=calendarCounts(date);
      const dot=entries.some(item=>item.key==='assessment')?
        '<span class="week-dot week-dot-exam"><span class="screen-reader">Assessment scheduled</span></span>':
        entries.length?'<span class="week-dot"></span>':'';
      return '<button type="button" data-open-date="'+date+'"'+(date===today?' aria-current="date"':'')+
        '><small>'+habitDays[i]+'</small><span>'+Number(date.slice(8))+'</span>'+dot+'</button>';
    }).join('')+'</div></section>',
      revision:revisionPanel,habits:habitCheckIns(),project:todayProject()
    });
}
const calendarKinds = [
  {key:'assignment', abbreviation:'A', singular:'assignment', plural:'assignments'},
  {key:'assessment', abbreviation:'E', singular:'assessment', plural:'assessments'},
  {key:'project', abbreviation:'P', singular:'project deadline', plural:'project deadlines'},
  {key:'task', abbreviation:'T', singular:'personal task', plural:'personal tasks'},
  {key:'study',abbreviation:'S',singular:'study block',plural:'study blocks'}
];
function calendarCounts(date) {
  const counts = {assignment:0,assessment:0,project:0,task:0,study:0};
  for (const record of calendarItems(date)) {
    const key = projectItem(record) ? 'project' : record.type;
    if (Object.hasOwn(counts,key)) counts[key]++;
  }
  return calendarKinds.filter(kind=>counts[kind.key]).map(kind=>{
    const count=counts[kind.key];
    return {...kind,count,description:count+' '+(count===1 ? kind.singular : kind.plural)};
  });
}
function calendarView() {
  const first = utc(month+'-01');
  const mode=filters.calendarLayout;
  const inWeek=mode==='week';
  const week=habitMonday(selected);
  const offset = inWeek?0:(first.getUTCDay()+6)%7;
  const count = inWeek?7:new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const dates=Array.from({length:count},(_,index)=>shift(inWeek?week:month+'-01',index));
  const cells = Array.from({length:offset},()=>'<span></span>');
  for (const date of dates) {
    const day=Number(date.slice(8));
    const counts=calendarCounts(date);
    const description=[dayLabel(date),...counts.map(kind=>kind.description)].join(', ');
    const badges=counts.map(kind=>'<span class="calendar-count '+kind.key+'-count" title="'+kind.description+'">'+kind.abbreviation+kind.count+'</span>').join('');
    const names=dayEvents(date,inWeek).slice(0,2).map(record=>'<span class="calendar-event-name" title="'+escape(record.title)+'">'+escape(record.title)+'</span>').join('');
    cells.push('<button class="day" data-day="'+date+'" aria-label="'+escape(description)+'" aria-pressed="'+(date===selected)+'"'+(date===today?' aria-current="date"':'')+'><span class="day-number">'+day+'</span>'
      +(badges?'<span class="day-counts" aria-hidden="true">'+badges+'</span>':'')+
      (names?'<span class="calendar-event-names" aria-hidden="true">'+names+'</span>':'')+'</button>');
  }
  const legend = '<ul class="calendar-legend" aria-label="Calendar legend">'+calendarKinds.map(kind=>
    '<li><span class="calendar-count '+kind.key+'-count" aria-hidden="true">'+kind.abbreviation+'</span>'+kind.plural+'</li>').join('')+'</ul>';
  const alarmChoice=reminderMinutes ? '<label class="export-options"><input type="checkbox" id="export-reminders"'+(exportReminders?' checked':'')+'> Include reminders in export</label>' : '';
  const title=inWeek?shortDay(week)+' – '+shortDay(shift(week,6)):
    first.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
  const toggles=[['month','Month'],['week','Week'],['agenda','Agenda']].map(([key,name])=>'<button type="button" class="small" data-calendar-mode="'+key+
    '" aria-pressed="'+String(mode===key)+'">'+name+'</button>').join('');
  const grid=mode==='agenda' ? '' : legend+'<div class="calendar">'+habitDays.map(d=>'<span class="weekday">'+d+'</span>').join('')+cells.join('')+'</div>';
  const activeDate=dayLabel(selected);
  const agenda=dates.map(date=>[date,calendarItems(date)]).filter(([,items])=>items.length);
  const details=mode==='agenda'
    ? (agenda.length ? agenda.map(([date,items])=>'<h3 class="timeline-date">'+escape(shortDay(date))+'</h3>'+items.map(item=>entry(item,true)).join('')).join('')
      : '<p class="empty">Nothing scheduled for this month.</p>')
    : '<h3 class="calendar-selected-date">'+escape(activeDate)+'</h3>'+
      (dayEvents(selected,inWeek).map(item=>entry(item,true)).join('') || '<p class="empty">Nothing scheduled for this day.</p>');
  const move=(direction,step)=>'<button class="small calendar-arrow" data-month="'+step+
    '" aria-label="'+direction+' '+(inWeek?'week':'month')+'">'+deskIcon('chevron')+'</button>';
  const dayPanel='<section class="panel calendar-detail" aria-label="'+(mode==='agenda'?'Calendar agenda':'Selected date')+'">'+details+'</section>';
  return scheduleNotice()+'<div class="calendar-workspace" data-calendar-layout="'+mode+'"><section class="panel calendar-panel"><div class="calendar-toolbar"><div class="calendar-period">'+
    move('Previous',-1)+'<h2>'+escape(title)+'</h2>'+move('Next',1)+'</div>'+
    '<div class="calendar-display" role="group" aria-label="Calendar view">'+toggles+'</div>'+
    '<button class="small calendar-add" data-new="study">Add study block</button></div>'+grid+
    '<div class="calendar-utils"><button class="desk-link" data-calendar-today>Today</button><button class="desk-link" data-calendar-breaks>Academic breaks</button>'+
    '<details><summary>Calendar tools</summary><div class="calendar-file-actions"><button class="small" data-student="schedule">Check schedule</button><button class="small" data-export-month>Export month (.ics)</button>'+
    '<button class="small" data-workspace-tools="calendar">Subscriptions &amp; notifications</button></div>'+alarmChoice+'</details></div></section>'+dayPanel+'</div>'+
    (inWeek && !workspaceOffline?.limited?weeklyWorkload(selected):'');
}
function universityView() {
  const sharedModules=sharedRecords('module').filter(row=>receivedTerm(row,filters.universitySemester==='all'?'':filters.universitySemester));
  const receivedGrid=sharedModules.length?'<div class="module-grid">'+sharedModules.map(receivedModuleCard).join('')+'</div>':'';
  const terms=semesterChoices();
  if (!terms.length && (receivedGrid || sharedRecords('semester').length)) return receivedSemesterCards()+receivedGrid;
  if (!terms.length) return '<section class="panel"><p class="empty">Add a semester, then add your modules and deadlines.</p><button class="small" data-view="Analytics">Study analytics</button></section>';
  const all=filters.universitySemester==='all';
  const activeId=selectedSemester(null);
  const current=terms.find(({term})=>term.id===filters.universitySemester) ||
    terms.find(({term})=>term.id===activeId) || terms[0];
  const term=current.term;
  filters.universitySemester=all?'all':term.id;
  const everyModule=modules();
  const subjects=all?everyModule:everyModule.filter(record=>record.parent===term.id);
  const credits=subjects.reduce((sum,record)=>sum+(dataFor(record).scale==='india'?0:dataFor(record).credits || 0),0);
  const indiaCredits=subjects.reduce((sum,record)=>sum+(dataFor(record).scale==='india'?dataFor(record).credits || 0:0),0);
  const subjectIds=new Set(subjects.map(record=>record.id));
  const assignments=records.filter(record=>record.type==='assignment' && subjectIds.has(record.parent));
  const semesterMetrics=all?gradeMetrics(everyModule,true):[...gradeMetrics(subjects),...gradeMetrics(everyModule,true)];
  const completed=assignments.filter(item=>liveDeadlineStatus(item)==='Done').length;
  const picker=semesterPicker('universitySemester',all?'all':term.id,'Semester','all');
  const boards=(items)=>'<div class="module-grid">'+items.map(subject=>{
      if (subject.grant) return receivedModuleCard(subject);
      const exams=records.filter(record=>record.type==='assessment'&&record.parent===subject.id);
      const completedTests=exams.filter(record=>record.date<today).length;
      const classes=[...new Set(records.filter(record=>record.type==='class'&&record.parent===subject.id).map(record=>record.format))];
      const work=assignments.filter(record=>record.parent===subject.id);
      const finished=work.filter(record=>liveDeadlineStatus(record)==='Done').length;
      const dueThisWeek=work.filter(record=>record.date>=today && record.date<=shift(habitMonday(today),6) && liveDeadlineStatus(record)!=='Done').length;
      const settings=dataFor(subject);
      const {grade,failed,passed}=moduleGradeResult(subject);
      const gradeText=grade!=null?(settings.scale==='india'?grade+' / 10':Number(grade).toFixed(1)):'';
      return '<section class="panel module-card" data-module-format="'+escape(subject.format)+'">'+
        '<div class="module-card-top"><span class="card-icon">'+deskIcon('University')+'</span>'+
        '<div class="module-card-tags"><span class="desk-chip">'+escape(subject.format)+'</span>'+(settings.code?'<span class="desk-chip">'+escape(settings.code)+'</span>':'')+
        (settings.credits?'<span class="desk-chip">'+escape(settings.credits)+(settings.scale==='india'?' credits':' ECTS')+'</span>':'')+'</div></div>'+
        '<h2>'+escape(subject.title)+'</h2><p class="hint">'+escape(classes.join(' · ') || 'No classes yet')+'</p>'+
        '<div class="module-card-info"><span>'+deskIcon('Calendar')+exams.length+(exams.length===1?' assessment':' assessments')+(subject.format==='MCA'?' · '+completedTests+'/'+exams.length+' completed':'')+'</span>'+
        (passOnly(subject.format)?'<span class="'+(failed?'module-failed':'')+'">'+deskIcon(passed?'check':'University')+(passed?'Passed':failed?'Failed':'Pass / fail')+'</span>':gradeText || failed?'<span class="'+(failed?'module-failed':'')+'">'+deskIcon('check')+
          (gradeText?'Grade '+escape(gradeText)+(failed?' · ':''):'')+(failed?'Failed':'')+'</span>':'')+'</div>'+
        (work.length?'<div class="module-progress"><small>'+finished+' of '+work.length+' assignments done</small>'+
          '<progress aria-label="Assignments complete" value="'+finished+'" max="'+work.length+'"></progress></div>':'')+
        '<div class="module-card-footer">'+(dueThisWeek?'<small>'+dueThisWeek+' due this week</small>':'')+
        '<button type="button" class="desk-link" data-module-details="'+subject.id+'" aria-label="Open module '+escape(subject.title)+
        '">Open module'+deskIcon('chevron')+'</button></div></section>';
    }).join('')+'</div>';
  const results=all?terms.map(({term,label})=>{
    const items=subjects.filter(record=>record.parent===term.id);
    return '<section class="semester-group"><div class="semester-group-heading"><h3>'+escape(label)+'</h3>'+
      '<span class="desk-chip">'+items.length+' '+(items.length===1?'module':'modules')+'</span></div>'+
      (items.length?boards(items):'<p class="hint">No modules yet.</p>')+'</section>';
  }).join('')+receivedGrid:subjects.length || sharedModules.length?boards([...subjects,...sharedModules]):'<section class="panel"><p class="empty">Add a module to this semester.</p></section>';
  const period=semesterPeriod(term.title);
  const ordinal=period?current.label.split(' · ')[0]:'Semester';
  const status=period?(today<period.start?'Upcoming':today<period.end?'Current':'Past'):'';
  const range=period?shortDay(period.start)+' – '+shortDay(shift(period.end,-1)):'';
  const description=all?terms.length+' '+(terms.length===1?'semester':'semesters'):range;
  const creditMetrics=indiaCredits?[...(credits?[['ECTS',credits]]:[]),['India credits',indiaCredits]]:[['ECTS',credits]];
  return '<section class="panel semester-summary academic-summary" aria-labelledby="semester-overview-title">'+
    '<div class="semester-overview-head"><div class="semester-heading"><span class="card-icon">'+deskIcon('University')+'</span>'+
    '<div><div class="semester-title-meta"><span>'+(all?'Academic overview':escape(ordinal))+'</span>'+
    (!all && status?'<span class="desk-chip">'+status+'</span>':'')+'</div>'+
    '<h2 id="semester-overview-title">'+escape(all?'All semesters':period?.title || term.title)+'</h2>'+
    (description?'<small>'+escape(description)+'</small>':'')+'</div></div><div class="semester-picker-row">'+picker+
    (all?'':'<button type="button" class="small" data-edit="'+term.id+'">Edit semester</button>')+'</div></div>'+
    '<div class="semester-overview-stats">'+deskMetrics(semesterMetrics,'semester-metrics semester-grades')+
    deskMetrics([['Modules',subjects.length],...creditMetrics,['Assignments done',completed+' / '+assignments.length]],'semester-metrics')+
    '</div></section><div class="semester-modules"><div class="section-head"><h2>Modules</h2><button class="small" data-view="Analytics" data-analytics>'+deskIcon('Analytics')+' Study analytics</button></div>'+results+'</div>'+receivedSemesterCards();
}

function moduleDetails(id,itemId) {
  const subject=byId(id);
  if(subject?.type!=='module') return;
  openModuleId=id;
  const dialog=$('#module-details');
  $('#module-details-title').textContent=subject.title;
  $('#module-details-close').textContent='Back to '+view;
  const children=records.filter(record=>record.parent===id);
  const byDate=(a,b)=>(a.date || '').localeCompare(b.date || '');
  const assignments=children.filter(record=>record.type==='assignment').sort(byDate);
  const lessons=children.filter(record=>record.type==='class').sort((a,b)=>a.weekday-b.weekday||a.time.localeCompare(b.time));
  const assessments=children.filter(record=>record.type==='assessment').sort(byDate);
  const legacy=children.filter(record=>record.type==='gradeComponent');
  const links=children.filter(record=>['project','note'].includes(record.type));
  const add=(type,title)=>'<button class="small" data-new="'+type+'" data-parent="'+id+'">'+title+'</button>';
  const row=(record,text)=>'<div class="row"><div class="row-info"><strong>'+escape(record.title)+'</strong><small>'+
    escape(text)+'</small></div>'+editButton(record)+'</div>';
  $('#module-details-body').innerHTML='<div class="module-dialog-context"><span class="desk-chip">'+escape(subject.format)+'</span>'+
    '<button type="button" class="desk-link" data-rename-module="'+id+'">Rename module</button></div>'+
    '<section class="module-dialog-section"><div class="section-head"><h2>'+deskIcon('Calendar')+' Assessments</h2>'+
    add('assessment',subject.format==='MAP'?'Add final exam':'Add assessment')+'</div>'+
    moduleAssessmentSummary(subject,assessments,legacy)+(passOnly(subject.format)?'':'<button type="button" class="desk-link simulate-link" data-simulate="'+id+'">'+deskIcon('phases')+' Grade simulator</button>')+
    (assessments.length?assessments.map(record=>entry(record)).join(''):(passOnly(subject.format)?'<p class="empty">Add assessment dates here. Set the result once for the module.</p>':'<p class="empty">Add an assessment to record its date and result.</p>'))+
    (legacy.length && !passOnly(subject.format)?'<details class="legacy-scores"><summary>Earlier score entries ('+legacy.length+')</summary>'+
      legacy.map(record=>row(record,dataFor(record).score+'% earned · '+dataFor(record).weight+'% module weight')).join('')+'</details>':'')+
    '</section><section class="module-dialog-section"><div class="section-head"><h2>'+deskIcon('Timetable')+' Assignments</h2><div class="module-actions">'+
    add('assignment','Add assignment')+'</div></div>'+assignments.map(record=>entry(record)).join('')+
    (assignments.length?'':'<p class="empty">No assignments yet.</p>')+'<button type="button" class="desk-link simulate-link" data-weekly="'+id+'">'+deskIcon('Calendar')+' Schedule weekly assignments</button></section>'+
    '<section class="module-dialog-section"><div class="section-head"><h2>'+deskIcon('Timetable')+' Classes</h2>'+add('class','Add class')+'</div>'+(lessons.length?lessons.map(record=>entry(record)).join(''):'<p class="empty">No classes scheduled.</p>')+'</section>'+
    '<section class="module-dialog-section"><div class="section-head"><h2>'+(passOnly(subject.format)?'Result':'Grading')+' &amp; recurring deadlines</h2>'+
    '<button type="button" class="small" data-module-settings="'+id+'">Open settings</button></div>'+
    (subject.weekday?'<p class="hint">'+escape(weekLabel(subject.weekday)+' · '+subject.time)+'</p>':'<p class="hint">No weekly default set.</p>')+'</section>'+
    (links.length?'<section class="module-dialog-section"><h2>Linked items</h2>'+links.map(record=>row(record,label[record.type])).join('')+'</section>':'')+
    '<div class="module-actions">'+add('project','Add project')+add('note','Add note')+
    '<button class="small" data-share-record="'+id+'">Share</button></div>';
  if(!dialog.open) dialog.showModal();
  workspaceOffline?.updateControls();
  if (itemId) dialog.querySelector('[data-edit="'+itemId+'"]')?.closest('.row')?.scrollIntoView({block:'nearest'});
}
function table(headers, rows, title, renderHeader=escape, rowIds=[], orderScope='') {
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="'+escape(title)+'"><table class="schedule" aria-label="'+escape(title)+'"><thead><tr>'
    +headers.map((heading,index)=>'<th scope="col">'+renderHeader(heading,index)+'</th>').join('')
    +'</tr></thead><tbody'+(orderScope?' data-order-scope="'+orderScope+'"':'')+'>'+rows.map((cells,index)=>'<tr'+
      (rowIds[index]?' id="table-row-'+rowIds[index]+'"':'')+(orderScope?' data-order-item="'+rowIds[index]+'"':'')+'>'+
      cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function editButton(record) {
  if (record.grant) return '<button class="small"'+receivedAction(record)+'>'+(record.permission==='editor'?'Edit':'View')+'</button>';
  const title = record.type === 'class' ? [byId(record.parent)?.title,record.format,weekLabel(record.weekday),record.time].join(' ') : record.title;
  return '<button class="small" data-edit="'+record.id+'" aria-label="Edit '+escape(title)+'">Edit</button>';
}
function pastAssessmentState(record) {
  if (record.type!=='assessment' || !record.date || record.date>=today) return '';
  if (record.grant) return 'past';
  const result=dataFor(record).result;
  if (passOnly(assessmentFormat(record))) return 'past';
  if (assessmentFormat(record)==='MCA') return Number.isFinite(result?.score)?'graded':'grade-needed';
  return Number.isFinite(result?.grade) || result?.failed===true || Number.isFinite(result?.score)?'graded':'past';
}
const liveDeadlineStatus = record => {
  const assessment=pastAssessmentState(record);
  if (assessment) return {'graded':'Done','grade-needed':'Grade needed','past':'Past'}[assessment];
  if (record.type==='assessment') return 'Scheduled';
  if (projectItem(record) ? record.format==='done' : completions.has(occurrenceKey(record.id,record.date))) return 'Done';
  if (record.date < today) return 'Overdue';
  return record.date===today ? 'Due today' : 'Upcoming';
};
function deadlineModules() {
  const semester=selectedSemester(filters.deadlineSemester);
  return modules().filter(module=>!semester || module.parent===semester);
}
function liveEstimate(record) {
  const estimate=dataFor(record).estimate;
  return Number.isInteger(estimate)?estimate:null;
}
const liveDeadlineColumns = [
  {key:'date',name:'Date',cell:r=>escape(r.date)},
  {key:'time',name:'Time',cell:r=>escape(r.time || '—')},
  {key:'context',name:'Module / project',cell:r=>escape(r.grant?(r.direct?'—':r.grant.title):byId(r.parent)?.title || '—')},
  {key:'title',name:'Item',cell:r=>escape(r.title)+(r.grant?sharedSignature(r):'')},
  {key:'type',name:'Type',cell:r=>escape(label[r.type])},
  {key:'status',name:'Status',cell:r=>'<span class="deadline-status" data-status="'+liveDeadlineStatus(r)+'">'+liveDeadlineStatus(r)+'</span>'},
  {key:'location',name:'Location',cell:r=>escape(r.location || '—')},
  {key:'estimate',name:'Work estimate',cell:r=>liveEstimate(r)===null?'—':liveEstimate(r)+' min'}
];
const deadlineOptions = {};
function focusAcademicDeadlines(type) {
  if (!['assignment','assessment'].includes(type)) return;
  Object.keys(deadlineOptions).forEach(key=>delete deadlineOptions[key]);
  deadlineOptions.typeFilter=type;
  filters.deadlineSemester='';
  filters.sort='asc';
  deadlineLayout='upcoming';
}
let hiddenDeadlines = new Set();
function restoreDeadlineColumns(saved) {
  const hidden=Array.isArray(saved)?liveDeadlineColumns.filter(column=>saved.includes(column.key)).map(column=>column.key):[];
  hiddenDeadlines=new Set(hidden.length===liveDeadlineColumns.length?[]:hidden);
}
const deadlineDialog=()=>$('#deadline-display');
function openDeadlineOptions(key) {
  const visibility=key==='columns';
  const selected=key==='all' ? liveDeadlineColumns : liveDeadlineColumns.filter(item=>item.key===key);
  const value=fieldKey=>deadlineOptions[fieldKey] || '';
  const contextOptions=[['','All modules and projects'],...optionsFor([...deadlineModules(),...projects()],'').slice(1)];
  const source=semesterDeadlines();
  const options=(column,blank)=>[['',blank],...Array.from(new Set(source.map(row=>row[column]?.trim()).filter(Boolean))).sort((a,b)=>a.localeCompare(b)).map(v=>[v,v])];
  const fields={
    date:field('from','From',value('from'),'date')+field('to','To',value('to'),'date')+
      select('sort','Date order',filters.sort,[['asc','Earliest first'],['desc','Latest first']]),
    time:field('timeFilter','Exact time (Berlin)',value('timeFilter'),'time'),
    context:select('context','Module or project',value('context'),contextOptions),
    title:select('exactTitle','Item',value('exactTitle'),options('title','All items')),
    type:select('typeFilter','Type',value('typeFilter'),[['','All types'],...academicOptions]),
    status:select('statusFilter','Status',value('statusFilter'),[['','All statuses'],...['Due today','Upcoming','Scheduled','Overdue','Done','Grade needed','Past'].map(status=>[status,status])]),
    location:select('locationFilter','Location',value('locationFilter'),options('location','All locations').concat(source.some(row=>!row.location)?[['(empty)','No location']]:[])),
    estimate:select('estimateFilter','Work estimate',value('estimateFilter'),[['','All'],['yes','Has estimate'],['no','No estimate']])
  };
  $('#deadline-title').textContent=visibility?'Deadline columns':key==='all'?'Deadline filters':'Filter '+selected[0].name;
  $('#deadline-fields').innerHTML=visibility ? '<div class="deadline-columns">'+liveDeadlineColumns.map(({key,name})=>
    '<label><input type="checkbox" name="visible" value="'+key+'"'+(!hiddenDeadlines.has(key)?' checked':'')+'>'+escape(name)+'</label>').join('')+'</div>' :
    selected.map(column=>fields[column.key]).join('');
  deadlineDialog().dataset.mode=visibility?'columns':'filter';
  $('#deadline-error').textContent='';
  deadlineDialog().showModal();
}
function semesterDeadlines() {
  const semester=selectedSemester(filters.deadlineSemester);
  const currentModules=new Set(deadlineModules().map(module=>module.id));
  return records.concat(['assignment','assessment','projectTask'].flatMap(sharedRecords)).filter(record=>{
    if (!record.date || !['assignment','assessment','projectTask'].includes(record.type)) return false;
    const project=projectItem(record);
    return (record.grant?receivedTerm(record,semester):!semester || currentModules.has(project ? byId(record.parent)?.parent : record.parent));
  });
}
function deadlinesView() {
  const option=deadlineOptions;
  const semester=selectedSemester(filters.deadlineSemester);
  const columns=liveDeadlineColumns.filter(column=>!hiddenDeadlines.has(column.key));
  const items=semesterDeadlines().filter(record=>{
    const project=projectItem(record);
    return (!option.exactTitle || record.title===option.exactTitle)
      && (!option.context || record.parent===option.context)
      && (!option.typeFilter || option.typeFilter===(project?'project':record.type))
      && (!option.from || record.date>=option.from) && (!option.to || record.date<=option.to)
      && (!option.timeFilter || record.time===option.timeFilter)
      && (!option.titleFilter || record.title.toLowerCase().includes(option.titleFilter))
      && (!option.statusFilter || liveDeadlineStatus(record)===option.statusFilter)
      && (!option.locationFilter || (record.location || '(empty)')===option.locationFilter)
      && (!option.estimateFilter || (liveEstimate(record)!==null)===(option.estimateFilter==='yes'));
  }).sort((a,b)=>(a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title))*(filters.sort==='asc'?1:-1));
  const modes='<div class="deadline-display-modes" role="group" aria-label="Deadline view">'+
    [['table','Table'],['upcoming','Upcoming']].map(([key,text])=>'<button class="small" type="button" data-deadline-mode="'+key+
    '" aria-pressed="'+String(deadlineLayout===key)+'">'+text+'</button>').join('')+'</div>';
  const rows=items.length ? items.map(item=>{
    const state=pastAssessmentState(item);
    const action=state==='grade-needed'?'<button type="button" class="small" data-add-grade="'+item.id+
      '" aria-label="Add grade for '+escape(item.title)+'">+ Grade</button>':editButton(item);
    return '<tr'+(state?' data-assessment-state="'+state+'"':'')+'>'+columns.map(column=>'<td data-field="'+column.key+'">'+column.cell(item)+'</td>').join('')+'<td>'+(item.grant && hiddenDeadlines.has('title')?sharedSignature(item):'')+action+'</td></tr>';
  }).join('') :
    '<tr><td colspan="'+(columns.length+1)+'" class="empty">No deadlines match this view.</td></tr>';
  const through=shift(habitMonday(today),6);
  const summary=deskMetrics([
    ['Due today',items.filter(item=>liveDeadlineStatus(item)==='Due today').length],
    ['Due this week',items.filter(item=>item.type!=='assessment' && item.date>=today && item.date<=through && liveDeadlineStatus(item)!=='Done').length],
    ['Completed',items.filter(item=>liveDeadlineStatus(item)==='Done').length]
  ],'deadline-metrics');
  const types='<div class="project-modes deadline-types" role="group" aria-label="Deadline type">'+
    [['','All types'],...academicOptions].map(([key,title])=>'<button type="button" class="small" data-deadline-type="'+key+
      '" aria-pressed="'+String((option.typeFilter || '')===key)+'">'+title+'</button>').join('')+'</div>';
  const controls='<div class="deadline-search-row"><label class="desk-search">'+deskIcon('search')+
    '<span class="screen-reader">Search deadlines</span><input data-deadline-search type="search" placeholder="Search deadlines" value="'+
    escape(option.titleFilter || '')+'"></label>'+modes+'</div><div class="deadline-top"><div class="filters deadline-controls">'+
    select('deadlineSemester','Semester',semester,[['','All semesters'],...semesterChoices().map(({term,label})=>[term.id,label])])+
    '<button type="button" class="small" data-deadline="all">Filters</button>'+
    (deadlineLayout==='table'?'<button type="button" class="small" data-deadline="columns">Columns</button>':'')+'</div></div><div class="deadline-quick">'+types+'</div>'+
    '<button type="button" class="small" data-deadline-clear'+(Object.values(option).some(Boolean)?'':' hidden')+'>Clear filters</button>';
  if (deadlineLayout==='upcoming') {
    const upcoming=items.filter(item=>item.date>=today).sort((a,b)=>a.date.localeCompare(b.date)||(a.time || '').localeCompare(b.time || ''));
    return summary+'<section class="panel">'+controls+'<div id="deadline-results">'+
      (upcoming.length?upcoming.map(entry).join(''):'<p class="empty">No upcoming deadlines match.</p>')+'</div></section>';
  }
  return summary+'<section class="panel">'+controls+'<div id="deadline-results" class="table-wrap" tabindex="0" role="region" aria-label="Deadlines"><table class="schedule" aria-label="Deadlines"><thead><tr>'+
    columns.map(column=>'<th scope="col"><div class="deadline-header">'+escape(column.name)+
      '<button type="button" class="small" data-deadline="'+column.key+'" aria-label="Filter '+escape(column.name)+
      '"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg></button></div></th>').join('')+
    '<th scope="col">Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}
function timetableGrid(classes) {
  const slots = new Map();
  for (const record of classes) {
    if (!slots.has(record.time)) slots.set(record.time,new Map());
    const days = slots.get(record.time);
    if (!days.has(record.weekday)) days.set(record.weekday,[]);
    days.get(record.weekday).push(record);
  }
  const visibleDays = weekdays.filter(([key])=> !['6','0'].includes(key) || classes.some(record=>record.weekday===key));
  const rows = [...slots].sort(([a],[b])=>a.localeCompare(b)).map(([time,days])=>
    '<tr><th scope="row">'+escape(time)+'</th>'+visibleDays.map(([key])=>
      '<td>'+(days.get(key) || []).map(record=>{
        const tag=workspaceOffline?.limited?'div':'button';
        return '<'+tag+' class="class-slot" data-class-type="'+escape(record.format)+'"'+(record.grant?receivedAction(record):tag==='button'?' data-edit="'+record.id+'"':'')+
          '><strong>'+escape(record.grant?record.title:byId(record.parent)?.title)+(record.grant?sharedSignature(record):'')+'</strong><span>'+escape(record.time+'–'+record.end_time)+
          '</span><span>'+escape([record.format,record.location].filter(Boolean).join(' · '))+'</span></'+tag+'>';
      }
      ).join('')+'</td>'
    ).join('')+'</tr>'
  ).join('');
  return '<div class="table-wrap timetable-scroll" tabindex="0" role="region" aria-label="Weekly timetable"><table class="schedule timetable"><thead><tr><th scope="col">Start</th>'
    +visibleDays.map(([key,day])=>'<th scope="col"'+(Number(key)===utc(today).getUTCDay()?' class="current-weekday"':'')+'>'+day+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function timetableAgenda(classes) {
  return '<div class="timetable-agenda">'+weekdays.map(([key,day])=>{
    const sessions=classes.filter(record=>record.weekday===key).sort((a,b)=>a.time.localeCompare(b.time));
    if (!sessions.length) return '';
    return '<section class="agenda-day" aria-label="'+day+'"><h2>'+day+'</h2><ul>'+sessions.map(record=>
      '<li><span class="agenda-time">'+escape(record.time+'–'+record.end_time)+'</span>'
      +'<div class="agenda-details"><strong>'+escape(record.grant?record.title:byId(record.parent)?.title)+(record.grant?sharedSignature(record):'')+'</strong>'
      +'<span>'+escape([record.format,record.location].filter(Boolean).join(' · '))+'</span></div>'
      +editButton(record)+'</li>'
    ).join('')+'</ul></section>';
  }).join('')+'</div>';
}
function timetableView() {
  const semester=selectedSemester(filters.semester);
  const classes=records.filter(record=>record.type==='class' && (!semester || byId(record.parent)?.parent===semester)).concat(sharedRecords('class').filter(row=>receivedTerm(row,semester)));
  const schedule = filters.timetableLayout === 'agenda' ? timetableAgenda : timetableGrid;
  const modes=[['grid','Week grid'],['agenda','Agenda']].map(([id,name])=>
    '<button type="button" class="small" data-timetable-mode="'+id+'" aria-pressed="'+String(filters.timetableLayout===id)+'">'+name+'</button>'
  ).join('');
  return scheduleNotice()+'<section class="panel"><div class="timetable-toolbar">'+
    semesterPicker('semester',semester,'Semester')+
    '<div class="timetable-controls"><div class="project-modes" role="group" aria-label="Timetable view">'+modes+'</div>'+
    '<button class="small" data-new="class"'+(modules().length?'':' disabled data-disabled-reason="Add a module in University first."')+'>Add class</button></div></div>'+
    '<p class="hint">Weekly class times in Berlin.</p>'+
    (classes.length ? schedule(classes) : '<p class="empty">'+(modules().length ? 'Add a class to build your weekly timetable.' : 'Add a module in University to start your timetable.')+'</p>')+'</section>';
}
const planSections=['Calendar','Timetable','Deadlines','Habits','Revision'];
const librarySections=['Notes','Tables','Diary'];
const navIcons={Analytics:'Analytics',Today:'Today',Calendar:'Plan',University:'University',Projects:'Projects',Notes:'Library'};
function initializeDeskIcons(){
  document.querySelectorAll('[data-desk-icon]').forEach(element=>{element.innerHTML=deskIcon(element.dataset.deskIcon);});
  document.querySelectorAll('.nav [data-view],.mobile-workspace-nav [data-view]').forEach(button=>{
    button.insertAdjacentHTML('afterbegin',deskIcon(navIcons[button.dataset.view]));
  });
}
function sectionNavigation() {
  const group=planSections.includes(view) ? planSections : librarySections.includes(view) ? librarySections : [];
  const nav=$('#section-nav');
  nav.hidden=!group.length;
  nav.innerHTML=group.map(name=>'<button type="button" data-view="'+name+'"'+(name===view?' aria-current="page"':'')+'>'+
    deskIcon(name)+(name==='Diary'?'Private Diary':name)+'</button>').join('');
  document.querySelectorAll('.nav [data-view],.mobile-workspace-nav [data-view]').forEach(button=>{
    const name=button.dataset.view;
    const current=name===view || (name==='University' && view==='Analytics' && !!button.closest('.mobile-workspace-nav')) || (name==='Calendar' && planSections.includes(view)) || (name==='Notes' && librarySections.includes(view));
    button.setAttribute('aria-current',String(current));
  });
}
function render() {
  captureDocumentDraft(undefined,false);
  const locationLabel=view==='Analytics'?'Study analytics':view==='Today' && showAllTasks?'All tasks':view==='Diary'?'Private diary':view;
  const section=planSections.includes(view)?'Plan':librarySections.includes(view)?'Library':'';
  $('#desk-location').textContent=locationLabel;
  $('#desk-section').textContent=section;
  $('#desk-section').hidden=!section;
  $('#desk-section-icon').innerHTML=deskIcon(view==='Sharing'?'sharing':navIcons[view] || view);
  $('#heading').textContent=view==='Today'&&showAllTasks?'All tasks':librarySections.includes(view)?'Library':view;
  $('#date').textContent=({Today:'',Calendar:'Study blocks and deadlines',Timetable:'Recurring classes',Deadlines:'Assignments, assessments, and project deadlines',Habits:'Personal and study routines',Revision:'Topics to review',University:'Semesters and modules',Projects:'Phases and tasks'})[view] || '';
  document.body.dataset.view=view;
  $('#add').textContent=({University:'+ Add semester',Timetable:'+ Add class',Habits:'+ Add habit',Revision:'+ Add review',Projects:'+ Add project',Tables:'+ Add table',Notes:'+ Add note',Diary:'+ Write today'})[view] || '+ Add task';
  $('#semester-import').hidden=view!=='University';
  $('#add').disabled=!ready || (view === 'Timetable' && !modules().length) || (view==='Diary' && !diaryLoaded);
  $('#add').hidden=['Today','Analytics','Calendar','Timetable','Deadlines','Sharing'].includes(view);
  $('#add').dataset.disabledReason=view==='Diary'?'Unlock the diary first.':'Wait for the workspace to load.';
  $('#quick-add').dataset.disabledReason='Wait for the workspace to load.';
  const moduleAction=$('#add-module');
  moduleAction.hidden=!(view==='University' && semesters().length);
  moduleAction.disabled=!ready;
  moduleAction.dataset.parent=byId(filters.universitySemester)?.id || (filters.universitySemester==='all'?'':selectedSemester(null));
  sectionNavigation();
  applyTheme();
  updateAvatar();
  $('#focus-shortcut').hidden=!byId(focusRecord);
  $('#quick-add').disabled=!ready;
  $('#profile-avatar').disabled=!ready;
  if (!ready) {
    workspaceOffline?.updateControls();
    return;
  }
  const offline=workspaceOffline?.limited;
  const displays={Analytics:analyticsView,Today:todayView,Calendar:calendarView,University:universityView,Deadlines:deadlinesView,Timetable:timetableView,Habits:habitsView,Revision:revisionView,Projects:projectView,Notes:notesView,Diary:diaryView,Sharing:sharingView,Tables:customTableView};
  const unavailable=offline && !workspaceOffline.offlineViews.has(view) && !(view==='Diary' && diaryLoaded);
  const missingSnapshot=offline && !unavailable && view!=='Diary' && !workspaceOffline.hasSnapshot(view);
  $('#content').innerHTML=unavailable || missingSnapshot
    ? '<section class="panel"><p class="offline-unavailable">'+(missingSnapshot?'Reconnect once to save this section for offline use.':
      'Reconnect to open this section.')+'</p></section>'
    : displays[view]();
  $('#content').setAttribute('aria-busy','false');
  if (['Notes','Diary'].includes(view)) initializeDocumentEditor();

  if (view==='Sharing') refreshShareChoices($('#share-form'));
  workspaceOffline?.updateControls();
  refreshDeskHistory();
}
let requestWorkspace=(path,options)=>fetch('/api/workspace'+path,{cache:'no-store',...options});
async function api(path='', options={}) {
  if (workspaceOffline?.queueWrite(path,options)) return {ok:true};
  let response;
  try {
    response=await requestWorkspace(path,options);
  } catch (error) {
    if (options.method && options.method!=='GET' && workspaceOffline) {
      try {
        if (workspaceOffline.queueWrite(path,options,true)) return {ok:true};
      } finally {
        workspaceOffline.updateControls();
      }
    }
    throw error;
  }
  if (!response.ok) {
    const error=new Error((await response.json().catch(()=>({}))).error || 'Couldn’t reach Semester Desk. Try again.');
    error.status=response.status;
    throw error;
  }
  if (['POST','PUT','DELETE'].includes(options.method) && ['/record','/project-status','/completion','/habit-minutes','/custom-data','/semester-import','/recycle'].includes(path.split('?')[0]))
    document.dispatchEvent(new Event('semester-desk:changed'));
  return response.json();
}
function clearWorkspaceForSignIn() {
  for (const id of documentDrafts.keys()) discardDocumentDraft(id);
  setAdminAccount(false);
  membership=null;accountEmail='';
  shareData=undefined;
  customData=undefined;
  initializeTableDisplay('');
  initializeListLayouts();
  initializeInbox('');
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('#fields').replaceChildren();
  records=[];
  completions.clear();
  completionTimes.clear();
  habitMinutes.clear();
  ready=false;
  updateInbox();
  clearDiaryKey();
  $('#content').setAttribute('aria-busy','false');
  $('#content').innerHTML='<section class="panel"><p class="offline-unavailable">Connect and sign in to open your workspace.</p>'+
    '<a href="/">Open sign-in</a></section>';
  render();
}
function setAdminAccount(admin) {
  siteAdmin=admin;
  if (!admin) dashboardReminder=null;
  document.querySelectorAll('[data-site-owner]').forEach(control=>control.hidden=!admin);
  const label=$('[data-account-email-label]');
  if (label) label.textContent=admin?'Admin email':'Account email';
}
let accountEmail='',membership=null;
async function load() {
  const shortcutLoad=deskKeys.version;
  const layoutRevision=listLayoutRevision;
  try {
    const data=await (workspaceOffline ? workspaceOffline.readWorkspace(()=>api()) : api());
    if (!Array.isArray(data?.records) || !Array.isArray(data?.completions)) throw Error('Your workspace returned an unexpected data format. Reload and try again.');
    records=data.records;
    const workspace=data.workspace || $('.layout').dataset.workspace;
    initializeTableDisplay(workspace);
    deskKeys.initialize(data.shortcuts,shortcutLoad);
    if (!listLayoutSaving && listLayoutRevision===layoutRevision) initializeListLayouts(data.listLayouts);
    initializeInbox(workspace);
    const firstLoad=!ready;
    if (firstLoad) resumeLibrary();
    if (workspaceOffline?.limited && view==='Tables') customData=workspaceOffline.savedTables || customData;
    membership=data.membership || membership;
    accountEmail=data.accountEmail || accountEmail;
    if (!workspaceOffline?.limited) setAdminAccount(data.canManageSite===true);
    reminderMinutes=data.reminderMinutes ?? 1440;
    completions=new Set(data.completions.map(r=>occurrenceKey(r.record_id,r.occurrence)));
    completionTimes=new Map(data.completions.map((row,index)=>[occurrenceKey(row.record_id,row.occurrence),(Number(row.completed_at)||0)*1000000+(Number(row.completion_order)||index+1)]));
    habitMinutes=new Map(data.completions.filter(item=>item.minutes!=null).map(item=>[occurrenceKey(item.record_id,item.occurrence),item.minutes]));
    for (const key of ['deadlineSemester','semester','noteModule','noteProject']) {
      if (filters[key] && filters[key]!=='all' && !byId(filters[key])) filters[key]=key==='deadlineSemester' || key==='semester'?null:'';
    }
    ready=true;
    const openLinkedDetail=firstLoad?applyDeskLink(pendingDeskLink):null;
    pendingDeskLink=undefined;
    render();
    openLinkedDetail?.();
    if (!workspaceOffline?.limited) {
      for (const [id,error] of documentErrors) if (error.disconnected) scheduleDocumentSave(id);
    }
    notice.textContent='';
    if (firstLoad || (view==='Diary' && !diaryLoaded)) loadDeskDestination();
    refreshInbox();
  } catch (error) {
    if (workspaceOffline?.locked) {
      clearWorkspaceForSignIn();
      return;
    }
    notice.textContent=workspaceOffline?.limited?'Open Semester Desk online to save this workspace for offline use.':error.message;
    if (!ready) {
      $('#content').setAttribute('aria-busy','false');
      $('#content').innerHTML='<button class="secondary" data-retry>Retry</button>';
    }
    workspaceOffline?.updateControls();
  }
}
function field(name,title,value='',type='text',required=false) {
  return '<label style="margin-bottom:10px">'+title+'<input name="'+name+'" type="'+type+'" value="'+escape(value)+'" '+(required?'required':'')+(type==='text'?' maxlength="180"':'')+'></label>';
}
function select(name,title,value,options,required=false) {
  return '<label style="margin-bottom:10px">'+title+'<select name="'+name+'" aria-label="'+escape(title)+'"'+(required?' required':'')+'>'+options.map(([key,text])=>'<option value="'+escape(key)+'"'+(key===value?' selected':'')+'>'+escape(text)+'</option>').join('')+'</select></label>';
}
function edit(record) {
  const suggested = !record.id && record.type === 'assignment' ? assignmentDefault(byId(record.parent)) : {};
  record = {...suggested,...record};
  formRecord={...record,id:record.id || (record.type==='profile'?workspaceProfileId:crypto.randomUUID()),editing:Boolean(record.id)};
  $('#delete-record').hidden=!record.id || Boolean(record.share_id) || record.mode==='rename';
  const documentEntry = ['note','diary'].includes(record.type);
  editor.classList.toggle('document-dialog',documentEntry);
  richSelection=null;
  const kind=record.type==='assessment'?assessmentFormat(record):'';
  $('#form-title').textContent=record.mode==='settings'?'Module settings':record.mode==='rename'?'Rename module':
    (record.id?'Edit ':'Add ')+(kind==='MAP'?'final exam':label[record.type].toLowerCase());
  const source=record.share_id && shareData?.incoming.find(item=>item.share_id===record.share_id);
  if (source) $('#form-title').textContent='Edit shared '+label[record.type].toLowerCase();
  $('#form-error').textContent='';
  $('#cancel').textContent=openModuleId?'Back to module':$('#quick-dialog').open?'Back to Quick add':$('#desk-settings').open?'Back to settings':'Cancel';
  const nameMarkup=record.mode==='settings'?'<label class="locked-name">Name<input type="text" value="'+escape(record.title)+'" disabled></label>':
    record.type==='assessment'?(kind==='MCA'?'<label>Assessment name<input name="title" maxlength="180" required placeholder="e.g. Test 2" value="'+escape(record.title)+'"></label>':''):
    ['class','profile'].includes(record.type)?'':record.type==='semester'?
      semesterInput(record.title):
      field('title','Name',record.title,'text',true);
  $('#fields').innerHTML=record.mode==='rename'?nameMarkup:
    (source?'<p class="shared-edit-context">Changes will be saved to '+escape(senderLabel(source))+'’s original.</p>':'')+nameMarkup
    +(record.shared_title && record.shared_title!==record.title ? '<p class="hint">'+escape(record.shared_title)+'</p>' : '')
    +(record.type==='module' && !record.share_id && !record.parent?select('parent','Semester','',
      [['','Choose a semester'],...semesterChoices().map(({term,label})=>[term.id,label])],true):'')
    +(record.type==='habit'?habitFields(record):'')+(record.share_id && !record.sharedProject?'':extraFields(record))
    +(record.type==='task'?field('date','Due date (optional)',record.date ?? (record.id?'':view==='Calendar'?selected:''),'date'):'')
    +(['assignment','assessment','diary'].includes(record.type)?field('date','Date',record.date || (view==='Calendar'?selected:today),'date',true):'')
    +(record.type==='class' && record.parent ? '<p class="hint">'+escape(byId(record.parent)?.title)+'</p>' : '')
    +(['class','assignment'].includes(record.type) && !record.parent && !record.share_id ? select('parent','Module','',
      [['','Choose a module'],...modules().map(m=>[m.id,m.title+' · '+(byId(m.parent)?.title || '')])],true) : '')
    +(record.type==='module'?select('weekday','Weekly assignment deadline',record.weekday || '',[['','No weekly default'],...weekdays]):'')
    +(record.type==='module'?'<div id="weekly-time"'+(record.weekday?'':' hidden')+'>'+field('time','Deadline time (Berlin)',record.time || '00:00','time',Boolean(record.weekday))+'</div>':'')
    +(suggested.date?'<p class="hint">Suggested from the module’s weekly deadline.</p>':'')
    +(['task','assignment','assessment'].includes(record.type)?field('time','Time (optional, Berlin)',record.time,'time'):'')
    +(record.type==='class'?select('weekday','Day of week',record.weekday || '1',weekdays)+field('time','Start time',record.time,'time',true)+field('end_time','End time',record.end_time,'time',true):'')
    +(record.type==='class'?select('format','Class type',record.format,['Lecture','Lab','Seminar','Tutorial','Other'].map(kind=>[kind,kind])):'')
    +(['assessment','class'].includes(record.type)?field('location','Location (optional)',record.location):'')
    +(record.type==='task'?select('repeat','Repeat',record.repeat,[['none','Does not repeat'],['daily','Daily'],['weekly','Weekly']]):'')
    +(projectItem(record) ? field('date','Due date (optional)',record.date,'date')+select('format','Status',record.format || 'todo',statuses) : '')
    +(!record.share_id && ['project','note'].includes(record.type) ? select('parent','Module',record.parent || '',optionsFor(modules(),'No module')) : '')
    +(record.type==='note' && !record.share_id ? select('project_id','Project',record.project_id || '',optionsFor(projects(),'No project')) : '')
    +(record.type==='assessment' && !record.share_id ? assessmentGradeFields(record) : '')
    +(documentEntry ? editorMarkup(record.body) : '');
  styleDeskEditor(record);
  editor.showModal();
  editor.scrollTop=0;
  workspaceOffline?.updateControls();
}
function openAssessmentGrade(id) {
  const record=byId(id);
  if (!record || pastAssessmentState(record)!=='grade-needed' || workspaceOffline?.limited) return;
  edit(record);
  editor.querySelector('[name="score"]')?.focus();
}
function navigateWorkspace(destination,academicFilter,allTasks=false) {
  if ($('#desk-settings').open) $('#desk-settings').close();
  changeDeskScreen(()=>{
    view=destination;
    openModuleId='';
    showAllTasks=allTasks;
    projectDetail=false;
    activeDocumentId='';
    documentDetail=false;
    if (academicFilter) focusAcademicDeadlines(academicFilter);
    restoreLibraryDocument();
    if (view==='Calendar') focusCalendarToday();
  });
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button) return;
  const data=button.dataset;
  if (data.view) navigateWorkspace(data.view,data.academicFilter);
  if(data.allTasks==='open') changeDeskScreen(()=>showAllTasks=true);
  if(data.allTasks==='back') returnDeskScreen(s=>s.view==='Today' && !s.showAllTasks,()=>showAllTasks=false);
  if (data.openDate) changeDeskScreen(()=>{
    selected=data.openDate;
    month=selected.slice(0,7);
    view='Calendar';
    filters.calendarLayout='week';
  });
  if (data.timetableMode) {
    filters.timetableLayout=data.timetableMode;
    render();
    $('[data-timetable-mode="'+data.timetableMode+'"]')?.focus();
  }
  if (data.moduleDetails) moduleDetails(data.moduleDetails);
  if (data.addGrade) openAssessmentGrade(data.addGrade);
  if (data.moduleSettings || data.renameModule) {
    const module=byId(data.moduleSettings || data.renameModule);
    if (module) {
      $('#module-details').close();
      edit({...module,mode:data.renameModule?'rename':'settings'});
    }
  }
  if (button.id==='module-details-close') {openModuleId='';$('#module-details').close();}
  if (data.shareRecord || data.shareTable) {
    flushDocumentDrafts();
    if ($('#module-details').open) $('#module-details').close();
    openModuleId='';
    chooseSectionsForSharing(data.shareRecord || data.shareTable,data.shareTable?'table':'record');
    changeDeskScreen(()=>view='Sharing');
  }
  if ((data.new || data.edit) && $('#module-details').open) $('#module-details').close();
  if (button.id==='add' && view==='Tables') editCustomItem('table');
  if (button.id==='add' && view!=='Tables') edit({type:({University:'semester',Timetable:'class',Habits:'habit',Revision:'revision',Projects:'project',Notes:'note',Diary:'diary'})[view] || 'task'});
  if (button.id==='cancel') { editor.close(); if(openModuleId) moduleDetails(openModuleId); }
  if (button.id==='delete-record') confirmDelete();
  if (button.id==='keep-record') $('#delete-dialog').close();
  if (data.habitMinutes) incrementHabitMinutes(button);
  if (data.manageHabit) openHabitActions(byId(data.manageHabit));
  if (data.deleteHabit) {
    const habit=byId(data.deleteHabit);
    if (habit?.type==='habit') confirmDelete({...habit,editing:true});
  }
  if (button.id==='habit-actions-close') $('#habit-actions').close();
  if (data.edit && $('#habit-actions').open) $('#habit-actions').close();
  if ('habitShift' in data) {
    habitWeek=Number(data.habitShift) ? shift(habitWeek || habitMonday(today),7*Number(data.habitShift)) : habitMonday(today);
    render();
    document.querySelector('[data-habit-shift="'+data.habitShift+'"]')?.focus();
  }
  if (data.focus) showFocus(byId(data.focus));
  if (button.id==='focus-shortcut') {
    const block=byId(focusRecord);
    if (block) showFocus(block);
  }
  if (['focus-close','focus-reset','focus-toggle'].includes(button.id)) focusAction(button.id);
  if ('deadlineType' in data) {deadlineOptions.typeFilter=data.deadlineType;render();$('[data-deadline-type="'+data.deadlineType+'"]')?.focus();}
  if (data.deadlineMode) {deadlineLayout=data.deadlineMode;render();$('[data-deadline-mode="'+deadlineLayout+'"]')?.focus();}
  if (data.deadline) openDeadlineOptions(data.deadline);
  if ('deadlineClear' in data) {
    Object.keys(deadlineOptions).forEach(key=>delete deadlineOptions[key]);
    render();
    $('[data-deadline="all"]')?.focus();
  }
  if (button.id==='deadline-cancel') deadlineDialog().close();
  if ('openSettings' in data && ready) {openModuleId='';$('#desk-settings').showModal();}
  if (button.id==='desk-settings-close') $('#desk-settings').close();
  if (button.id==='edit-desk-profile') {
    edit(byId(workspaceProfileId) || {type:'profile',title:'Profile'});
    updateAvatar();
  }
  if (button.id==='quick-add') {
    const dialog=$('#quick-dialog');
    const assignment=dialog.querySelector('[data-new=assignment]');
    assignment.disabled=!modules().length;
    assignment.dataset.disabledReason='Add a module in University first.';
    dialog.showModal();
    workspaceOffline?.updateControls();
  }
  if (button.id==='quick-close') $('#quick-dialog').close();
  if (button.id==='open-appearance') openAppearance();
  if (button.id==='appearance-cancel') appearanceDialog().close();
  if (data.new) {
    edit({type:data.new,parent:data.parent,project_id:data.project,phase:data.phase});
  }
  if ('addPhaseField' in data) {
    const list=$('#phase-fields');
    if (list.children.length<30) {
      list.insertAdjacentHTML('beforeend',phaseField({id:crypto.randomUUID(),title:''}));
      list.lastElementChild.querySelector('input').focus();
    }
    button.disabled=list.children.length>=30;
  }
  if ('removePhaseField' in data) {
    button.closest('.phase-field').remove();
    const add=$('[data-add-phase-field]');
    add.disabled=false;
    add.focus();
  }
  if (data.projectScope) {
    filters.projectScope=data.projectScope;
    render();
    $('[data-project-scope="'+data.projectScope+'"]')?.focus({preventScroll:true});
  }
  if (data.projectMode) {
    filters.projectLayout=data.projectMode;
    render();
    $('[data-project-mode="'+data.projectMode+'"]')?.focus();
  }
  if (data.edit) {
    const record=view==='Diary' ? diaryEntries.find(entry=>entry.id===data.edit) : byId(data.edit);
    if (record) edit(record);
  }
  if (data.documentReload && confirm('Discard this draft and load the latest saved version?')) {
    editorForm(data.documentReload)?.remove();
    discardDocumentDraft(data.documentReload);
    if (view==='Diary') loadDiary();
    else if (data.documentReload.startsWith('s-')) {
      const item=sharedLookup('note',data.documentReload);
      if (item) openReceived(item);
    } else load();
  }
  if (data.deleteDocument) {
    const record=documentRecord(data.deleteDocument,view==='Diary'?'diary':'note');
    if (record) confirmDelete({...record,editing:true});
  }
  if (data.selectDocument) {
    const shared=sharedLookup('note',data.selectDocument);
    if (shared) openReceived(shared);
    else changeDeskScreen(()=>rememberLibraryDocument(data.selectDocument));
    const heading=$('[data-document-reader] :is(.note-title input,h2)');
    if (heading && matchMedia('(max-width: 686px)').matches) {
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
    } else $('[data-select-document="'+activeDocumentId+'"]')?.focus({preventScroll:true});
  }
  if ('documentList' in data) returnDeskScreen(s=>s.view===view && !s.documentDetail,()=>documentDetail=false);
  if ('projectList' in data) returnDeskScreen(s=>s.view==='Projects' && !s.projectDetail,()=>projectDetail=false);
  if (data.openProjectNote) changeDeskScreen(()=>{
    view='Notes';
    noteQuery='';
    filters.noteModule=filters.noteProject='';
    rememberLibraryDocument(data.openProjectNote);
  });
  if (data.openProjectTable) changeDeskScreen(()=>{
    selectCustomTable(data.openProjectTable);
    view='Tables';
  });
  if (data.command) applyRichCommand(data.command);
  if ('retryDiary' in data) loadDiary();
  if ('diaryPrompt' in data) {diaryPromptIndex=(diaryPromptIndex+1)%diaryPrompts.length;render();$('[data-diary-prompt]')?.focus();}
  if ('lockDiary' in data) void lockDiary();
  if ('retrySharing' in data) loadSharing();
  if (data.openShared) openGrant(data.openShared,data.shareKind);
  if (data.copyShare) copyReceivedShare(button);
  if (data.revokeShare) revokeShare(button);
  if (data.editShare) openSharedEditor(data.editShare,data.sharedItem);
  if ('customRetry' in data) loadCustomData();
  if (data.workspaceTools) openWorkspaceTools(data.workspaceTools);
  if (data.calendarService) calendarAction(button);
  if (data.pushAction) pushAction(button);
  if (button.id==='workspace-tools-close') $('#workspace-tools').close();
  if (button.closest('.table-menu-panel')) button.closest('details').open=false;
  if (data.customDeleteTable) confirmCustomDeletion({entity:'table',id:data.customDeleteTable,editing:true});
  if ('customExport' in data) exportCustomTable();
  if ('toggleTableFilters' in data) openTableDisplay('filters');
  if ('tableColumnVisibility' in data) openTableDisplay('columns');
  if (data.tableColumn) openTableDisplay('column',data.tableColumn);
  if (data.tableCreate) openTableCreation(data.tableCreate);
  if (button.id==='table-create-cancel') $('#table-create-dialog').close();
  if (data.inlineColumn) openInlineCell(button);
  if (data.tablePick) {selectCustomTable(data.tablePick);render();}
  if ('tableView' in data) {
    const saved=customData.views.find(item=>item.id===data.tableView && item.table_id===currentTable);
    selectCustomTableView(currentTable,saved);
    render();
  }
  if (data.customNew) editCustomItem(data.customNew,data.table);
  if (data.customEdit) editCustomItem(data.customEdit,data.table,data.id);
  if (button.id==='custom-cancel') $('#custom-editor').close();
  if (button.id==='custom-remove') confirmCustomDeletion();
  if (data.customJump) {
    selectCustomTable(data.customJump);
    render();
    if (workspaceOffline?.limited) document.getElementById('table-row-'+data.id)?.scrollIntoView({block:'nearest'});
    else editCustomItem('row',data.customJump,data.id);
  }
  if (data.jumpProject?.startsWith('s-')) return openReceived(sharedLookup('project',data.jumpProject));
  if (data.jumpProject) changeDeskScreen(()=>{
    filters.activeProject=data.jumpProject;
    projectDetail=true;
    view='Projects';
  });
  if (data.jumpModule) moduleDetails(data.jumpModule,data.moduleItem);

  if (data.day) {selected=data.day;month=selected.slice(0,7);render();document.querySelector('[data-day="'+selected+'"]')?.focus();}
  if ('exportMonth' in data) exportCalendarMonth(month,exportReminders ? reminderMinutes : 0);
  if ('calendarToday' in data) {
    focusCalendarToday();
    render();
    document.querySelector('[data-calendar-today]')?.focus();
  }
  if (data.calendarMode) {
    filters.calendarLayout=data.calendarMode;
    render();
    document.querySelector('[data-calendar-mode="'+data.calendarMode+'"]')?.focus();
  }
  if (data.month) {
    const date=utc(month+'-01');
    date.setUTCMonth(date.getUTCMonth()+Number(data.month));
    selected=filters.calendarLayout==='week'?shift(selected,7*Number(data.month)):date.toISOString().slice(0,10);
    month=selected.slice(0,7);
    render();
    document.querySelector('[data-month="'+data.month+'"]')?.focus();
  }
  if ('retry' in data) load();
});
let calendarTouchStart;
document.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch'||!event.target.closest('.calendar-panel')||event.target.closest('input,select,textarea,a,.calendar-arrow,.calendar-display,.calendar-add')){calendarTouchStart=null;return;}
  calendarTouchStart={x:event.clientX,y:event.clientY};
},{passive:true});
document.addEventListener('pointerup',event=>{
  if(!calendarTouchStart||event.pointerType!=='touch')return;
  const dx=event.clientX-calendarTouchStart.x,dy=event.clientY-calendarTouchStart.y;calendarTouchStart=null;
  if(Math.abs(dx)<64||Math.abs(dy)>58)return;
  event.preventDefault();const step=dx<0?1:-1;
  if(filters.calendarLayout==='week') selected=shift(selected,7*step);
  else {const first=utc(month+'-01');first.setUTCMonth(first.getUTCMonth()+step);month=first.toISOString().slice(0,7);selected=month+'-01';}
  month=selected.slice(0,7);render();
},{passive:false});
deadlineDialog().querySelector('form').addEventListener('submit',event=>{
  event.preventDefault();
  const data=new FormData(event.target);
  const changingColumns=deadlineDialog().dataset.mode==='columns';
  if (changingColumns) {
    const visible=data.getAll('visible');
    if (!visible.length) { $('#deadline-error').textContent='Keep at least one column visible.'; return; }
    hiddenDeadlines=new Set(liveDeadlineColumns.filter(column=>!visible.includes(column.key)).map(column=>column.key));
    writeTableDisplay('deadlines',[...hiddenDeadlines]);
  } else {
    const from=data.get('from'), to=data.get('to');
    if (from && to && from>to) { $('#deadline-error').textContent='Choose an end date on or after the start date.'; return; }
    for (const [key,value] of data) {
      if (key==='sort') filters.sort=value;
      else deadlineOptions[key]=value.trim();
    }
    if (data.has('typeFilter')) deadlineOptions.typeFilter=data.get('typeFilter');
    if (data.has('statusFilter')) deadlineOptions.statusFilter=data.get('statusFilter');
  }
  deadlineDialog().close();
  render();
  $('[data-deadline="all"]')?.focus();
  if (changingColumns) showSaveToast('Columns updated.');
});
const deleteDialog = $('#delete-dialog');
let deleting = false, deletionRecord;
function confirmDelete(record=formRecord) {
  if (!record?.editing || record.share_id) return;
  deletionRecord=record;
  const linked = {
    semester:'Its modules, assignments, assessments, and classes will also be deleted. Linked projects and notes will be kept and unlinked from those modules.',
    module:'Its assignments, assessments, classes and component scores will also be deleted. Linked projects, notes, study blocks and reviews will be kept and unlinked.',
    project:'Its tasks will also be deleted. Linked notes will be kept and unlinked.',
    task:'All occurrences of this task and their completion history will be deleted.',
    habit:'Its check-in history will also be deleted.'
  };
  const title = record.type==='class'
    ? [byId(record.parent)?.title,record.format].filter(Boolean).join(' · ')
    : record.title;
  $('#delete-title').textContent='Delete '+label[record.type].toLowerCase()+'?';
  $('#delete-description').textContent='“'+title+'” '+(['profile','diary'].includes(record.type)?'will be permanently deleted.':'will move to the recycle bin for 30 days. Sharing will end.')+(linked[record.type]?' '+linked[record.type]:'');
  $('#delete-error').textContent='';
  deleteDialog.showModal();
}
deleteDialog.addEventListener('cancel',event=>{
  if (deleting) event.preventDefault();
});
deleteDialog.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (deleting || !deletionRecord) return;
  const record=deletionRecord;
  const keep=$('#keep-record');
  const submit=event.submitter;
  deleting=true;
  keep.disabled=true;
  submit.disabled=true;
  try {
    clearTimeout(documentTimers.get(record.id));
    documentTimers.delete(record.id);
    if (record.type==='note' && documentDrafts.has(record.id)) {await saveDocument(record.id);if (documentDrafts.has(record.id)) throw Error('Save your note before deleting.');}
    await documentWrites.get(record.id);
    await api('/record?id='+encodeURIComponent(record.id),{method:'DELETE'});
    deleteDialog.close();
    if (editor.open) editor.close();
    if (record.type==='habit') $('#habit-actions').close();
    formRecord=null;
    $('#fields').replaceChildren();
    if (['note','diary'].includes(record.type)) {
      editorForm(record.id)?.remove();
      discardDocumentDraft(record.id);
    }
    if (record.type==='diary') {
      diaryEntries=diaryEntries.filter(entry=>entry.id!==record.id);
      render();
      await loadDiary();
    } else {
      await load();
    }
    if (openModuleId && byId(openModuleId)) moduleDetails(openModuleId);
    showSaveToast(['diary','profile'].includes(record.type)?'Deleted.':'Moved to recycle bin.');
  } catch (error) {
    $('#delete-error').textContent=error.message;
  } finally {
    deleting=false;
    keep.disabled=false;
    submit.disabled=false;
  }
});
$('#content').addEventListener('input',event=>{
  const input=event.target;
  if (!input.matches('[data-deadline-search]')) return;
  if (event.isComposing) return;
  deadlineOptions.titleFilter=input.value.trim().toLowerCase();
  const template=document.createElement('template');
  template.innerHTML=deadlinesView();
  for(const selector of ['.deadline-metrics','#deadline-results','[data-deadline-clear]']){
    $(selector).replaceWith(template.content.querySelector(selector));
  }
  workspaceOffline?.updateControls();
});
$('#content').addEventListener('input',event=>{
  if (event.target.id!=='custom-search') return;
  const selected=customData?.tables.find(item=>item.id===currentTable);
  if (!selected) return;
  customTableOptions(currentTable).query=event.target.value;
  rememberTableDisplay(currentTable);
  $('#custom-grid').innerHTML=customGrid(selected);
});
$('#content').addEventListener('input',event=>{
  if (event.target.id!=='note-query') return;
  noteQuery=event.target.value;
  const notes=filteredNotes();
  $('#note-results').innerHTML=documentPicker(notes);

  $('#note-count').textContent=notes.length+' '+(notes.length===1?'note':'notes');
  $('.document-workspace').dataset.documentDetail=String(documentDetail && Boolean(notes.length));
  captureDocumentDraft(undefined,false);
  $('#note-preview').innerHTML=documentEditor(selectedDocument(notes));
  initializeDocumentEditor();
});
document.addEventListener('change',async event=>{
  const input=event.target;
  if (!input.closest('#content') && input.name!=='reminderMinutes') return;
  if (input.matches('input[type="checkbox"][data-inline-column]')) {
    const desired=input.checked;
    input.disabled=true;
    const ok=await writeInlineCell(input,desired?'true':'',desired?'':'true');
    if (!ok) input.checked=!desired;
    else {refreshCustomGrid();restoreCellFocus(input.dataset);}
    input.disabled=false;
    return;
  }
  if (input.name==='customSavedView') {
    const saved=customData?.views.find(item=>item.id===input.value && item.table_id===currentTable);
    selectCustomTableView(currentTable,saved);
    render();
    $('[name="customSavedView"]')?.focus();
    return;
  }
  if (input.name==='activeProject' && input.value.startsWith('s-')) return openReceived(sharedLookup('project',input.value));
  if (input.name==='customTable') {
    if (input.value.startsWith('s-')) return openReceived(sharedLookup('table',input.value));
    selectCustomTable(input.value);
    render();
    document.querySelector('[name="customTable"]')?.focus();
    return;
  }
  if (input.id==='export-reminders') {
    exportReminders=input.checked;
    return;
  }
  if (input.name==='reminderMinutes') {
    input.disabled=true;
    try {
      await saveReminderMinutes(input.value);
      render();
      input.disabled=false;
      document.querySelector('[name="reminderMinutes"]')?.focus();
      const settingsStatus=$('#workspace-tools-status');
      if ($('#workspace-tools').open) settingsStatus.textContent='Reminder setting saved.';
      else notice.textContent='Reminder setting saved.';
    } catch (error) {
      input.value=String(reminderMinutes);
      input.disabled=false;
      notice.textContent=error.message;
    }
    return;
  }
  if (Object.hasOwn(filters,input.name)) {
    filters[input.name]=input.name==='universitySemester'?(input.value || 'all'):input.value;
    if (input.name==='universitySemester') writeTableDisplay('analytics-semester',filters.universitySemester);
    if (input.name === 'deadlineSemester') for (const key of ['context','exactTitle','locationFilter']) delete deadlineOptions[key];
    render();
    $('#content select[name="'+input.name+'"]')?.focus();
    return;
  }
  const statusId = input.dataset.projectStatus;
  if (statusId) {
    input.disabled=true;
    try {
      await setProjectStatus(statusId,input.value);
      render();
      document.querySelector('[data-project-status="'+statusId+'"]')?.focus();
      notice.textContent='';
    } catch (error) {
      input.value=byId(statusId)?.format || 'todo';
      input.disabled=false;
      notice.textContent=error.message;
    }
    return;
  }
  if (!input.dataset.check) return;
  input.disabled=true;
  try {
    if (input.dataset.planned) {
      await setProjectStatus(input.dataset.check,input.checked ? 'done' : 'todo');
    } else {
      await api('/completion',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:input.dataset.check,date:input.dataset.date,done:input.checked})});
      const key=occurrenceKey(input.dataset.check,input.dataset.date);
      if(input.checked) {completions.add(key);completionTimes.set(key,Date.now()*1000);}
      else {completions.delete(key);completionTimes.delete(key);}
    }
    render();
    document.querySelector('[data-check="'+input.dataset.check+'"][data-date="'+input.dataset.date+'"]')?.focus();
    notice.textContent='';
  } catch(error) {
    input.checked=!input.checked;
    input.disabled=false;
    notice.textContent=error.message;
  }
});
$('#theme-shortcut').addEventListener('click',async event=>{
  const button=event.currentTarget;
  const dark=isDarkTheme(currentTheme());
  button.disabled=true;
  try {await saveAppearance(dark?preferredLightTheme:(dataFor(byId(workspaceAppearanceId)).darkTheme || themePairs[preferredLightTheme] || 'night'));}
  catch(error) {notice.textContent=error.message;}
  finally {workspaceOffline?.updateControls();applyTheme();}
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyTheme);
appearanceDialog().querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=event.submitter;
  const theme=new FormData(event.target).get('theme');
  submit.disabled=true;
  try {
    await saveAppearance(theme,{accent:new FormData(event.target).get('accent'),darkTheme:theme==='solstice'?'solstice':null});
    appearanceDialog().close();
    applyTheme();
    $('#profile-avatar').focus();
    showSaveToast('Theme saved.');
  } catch(error) {
    $('#appearance-error').textContent=error.message;
  } finally { submit.disabled=false; }
});
editor.addEventListener('change',event=>{
  if (formRecord?.type==='assignment' && !formRecord.editing && event.target.name==='parent') {
    const suggested=assignmentDefault(byId(event.target.value));
    if (suggested.date) {
      editor.querySelector('[name=date]').value=suggested.date;
      editor.querySelector('[name=time]').value=suggested.time;
    }
    return;
  }
  if (formRecord?.type==='habit' && event.target.name==='habitMode') {
    const custom=event.target.value==='custom';
    $('#habit-days').hidden=$('#habit-days').disabled=!custom;
    $('#habit-goal').hidden=event.target.value!=='flexible';
    return;
  }
  if(formRecord?.type==='study' && event.target.name==='parent') {
    const reference=editor.querySelector('[name=reference]');
    const rows=records.filter(row=>['assignment','assessment','projectTask'].includes(row.type)&&(!event.target.value||row.parent===event.target.value));
    reference.innerHTML='<option value="">No linked deadline</option>'+optionsFor(rows,'').slice(1).map(([id,title])=>'<option value="'+escape(id)+'">'+escape(title)+'</option>').join('');
    return;
  }
  if (formRecord?.type==='module' && event.target.name==='format') {
    updateGradingControls();
    return;
  }
  if (formRecord?.type==='module' && event.target.name==='gradeScale') {
    const india=event.target.value==='india';
    $('#module-btu-grade').hidden=india;
    $('#module-india-grade').hidden=!india;
    $('#module-india-grade input').disabled=!india;
    $('#module-btu-grade select').disabled=india;
    return;
  }
  if (formRecord.type !== 'module' || event.target.name !== 'weekday') return;
  const wrapper = $('#weekly-time');
  wrapper.hidden = !event.target.value;
  wrapper.querySelector('input').required = !wrapper.hidden;
});
editor.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=event.submitter;
  submit.disabled=true;
  try {
    const payload={...formRecord,...Object.fromEntries(new FormData(event.target))};
    if (payload.type==='semester') {
      const period=semesterPeriod(intakeName(payload.intake,payload.intakeYear));
      if (!period) throw Error('Use Summer YYYY or Winter YYYY/YY, for example Winter 2026/27.');
      payload.title=period.title;
    }
    if (payload.type==='profile') {
      payload.avatar=await profileAvatar(event.target,formRecord);
      delete payload.avatarFile;
    }
    if (payload.type==='habit') payload.body=habitPayload(payload,event.target);
    else if(payload.mode!=='rename' && (!payload.share_id || payload.sharedProject) && !(workspaceOffline?.limited && ['assignment','projectTask'].includes(payload.type)))
      payload.body=extraPayload(payload,event.target);
    const richBody=$('#rich-body');
    if (richBody) payload.body=JSON.stringify(Array.from(richBody.childNodes,node=>richNode(node)));
    if (payload.type==='task' && !payload.date && ((payload.repeat && payload.repeat!=='none') || payload.time))
      throw Error('Choose a date for a timed or repeating task.');

    if (payload.type==='diary') await saveDiaryForm(payload);
    else await api(payload.share_id ? '/shared-item' : '/record',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    editor.close();
    if ($('#quick-dialog').open) $('#quick-dialog').close();
    if (!payload.share_id && ['note','diary'].includes(payload.type) && view===(payload.type==='note'?'Notes':'Diary'))
      changeDeskScreen(()=>rememberLibraryDocument(payload.id));
    if (payload.share_id) {
      if (![...documentDrafts.keys()].some(id=>id.startsWith('s-'+payload.share_id))) receivedCache.delete(payload.share_id);
      await loadSharing();
      if (view==='Projects' && projectDetail) render();
      if (sharedPreview?.id===payload.share_id) await refreshSharedPreview();
    } else if (payload.type==='diary') {
      await loadDiary();
    } else {
      if (payload.type==='project' && !payload.editing) changeDeskScreen(()=>{view='Projects';filters.activeProject=payload.id;projectDetail=true;});
      if (payload.type==='semester') filters.universitySemester=payload.id;
      if (payload.type==='task' && !payload.editing) changeDeskScreen(()=>{view='Today';showAllTasks=true;});
      await load();
      if(openModuleId) moduleDetails(openModuleId);
    }
    showSaveToast(label[payload.type]+(payload.editing?' saved.':' added.'),payload.id);
  } catch(error) {
    $('#form-error').textContent=error.message;
  } finally {
    submit.disabled=false;
    workspaceOffline?.updateControls();
  }
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible' && !workspaceOffline?.limited && !editor.open && !deadlineDialog().open && !$('#focus-dialog').open && !appearanceDialog().open && !$('#quick-dialog').open && !$('#custom-editor').open && !$('#table-display').open && !$('#table-create-dialog').open && !inlineEdit?.isConnected && view!=='Notes') { if (view==='Diary') {if (!editorForm()) loadDiary();} else if (view==='Sharing') loadSharing(); else if (view==='Tables') {load();loadCustomData();} else load(); }});
$('#module-details').addEventListener('cancel',()=>{openModuleId='';});
editor.addEventListener('cancel',event=>{
  if(openModuleId){event.preventDefault();editor.close();moduleDetails(openModuleId);}
});
document.addEventListener('DOMContentLoaded',()=>{
  initializeDeskIcons();
  initializeDeskHistory();
  workspaceOffline?.start();
  render();
  load();
  if (new URLSearchParams(location.search).get('settings')==='1') {
    const url=new URL(location.href);
    url.searchParams.delete('settings');
    history.replaceState(history.state,'',url);
    $('#desk-settings').showModal();
  }
  setInterval(()=>{if(!workspaceOffline?.limited) refreshReminders();},60000);
  setInterval(()=>{if($('#focus-dialog').open) focusText();},250);
});

setInterval(refreshTodayClock,15000);
document.addEventListener('visibilitychange',()=>{
  if (document.visibilityState==='visible') refreshTodayClock();
});

const disabledHint=$('#disabled-hint');
let hintedControl;
function hideDisabledHint() {
  if (!hintedControl) return;
  hintedControl.removeAttribute('aria-describedby');
  hintedControl=undefined;
  disabledHint.hidden=true;
}
document.addEventListener('pointermove',event=>{
  if (event.pointerType==='touch') return;
  const control=document.elementFromPoint(event.clientX,event.clientY)?.closest(':disabled,[aria-disabled=true]');
  const reason=control?.hasAttribute('data-sync-disabled')?'Reconnect to use this.':control?.dataset.disabledReason;
  if (!reason) {hideDisabledHint();return;}
  if (hintedControl===control && disabledHint.textContent===reason) return;
  hideDisabledHint();
  if (control.hasAttribute('aria-describedby')) return;
  hintedControl=control;
  control.setAttribute('aria-describedby','disabled-hint');
  (control.closest('dialog') || document.body).append(disabledHint);
  disabledHint.textContent=reason;
  disabledHint.hidden=false;
  const anchor=control.getBoundingClientRect();
  const width=disabledHint.offsetWidth, height=disabledHint.offsetHeight;
  disabledHint.style.left=Math.max(6,Math.min(innerWidth-width-6,anchor.left+(anchor.width-width)/2))+'px';
  disabledHint.style.top=(anchor.top>=height+10?anchor.top-height-6:anchor.bottom+6)+'px';
},{passive:true});
document.addEventListener('pointerdown',hideDisabledHint);
window.addEventListener('scroll',hideDisabledHint,true);
