function intakeName(term,year) {
  return term+' '+year+(term==='Winter'?'/'+String(Number(year)+1).slice(-2):'');
}
function semesterInput(title) {
  const period=semesterPeriod(title),month=Number(today.slice(5,7));
  const term=period?.title.split(' ')[0] || (month>=4 && month<10?'Summer':'Winter');
  const current=Number(today.slice(0,4)),year=period?.start.slice(0,4) || String(current-Number(month<4));
  const years=Array.from({length:current+6-1900},(_,i)=>String(current+5-i));
  if (!years.includes(year)) years.unshift(year);
  return '<div class="student-pair intake-fields">'+select('intake','Intake',term,[['Winter','Winter'],['Summer','Summer']])+
    select('intakeYear','Start year',year,years.map(y=>[y,intakeName(term,y).split(' ')[1]]))+'</div>';
}
function membershipLine() {
  const date=membership?.joined || membership?.first_activity;
  if (!date) return '';
  const text=new Date(date*1000).toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'Europe/Berlin'});
  return '<p class="member-since">'+deskIcon('Calendar')+escape((membership.joined?'Member since ':'Active since at least ')+text)+'</p>';
}
function dayEvents(date,includeClasses){
  const events=calendarItems(date);
  if (!includeClasses) return events;
  return events.concat(classesOn(date).map(row=>({...row,title:byId(row.parent)?.title || row.title})))
    .sort((a,b)=>(a.time || '').localeCompare(b.time || ''));
}
function calendarEntry(item) {
  const context=item.grant?(item.direct?'':item.grant.title):byId(item.parent)?.title;
  const study=item.type==='study',planned=projectItem(item);
  const date=item.occurrence || item.date;
  const done=planned?item.format==='done':completions.has(occurrenceKey(item.id,date));
  const lesson=item.type==='class';
  const check=!item.grant && !study && !lesson && item.type!=='assessment';
  const actions=item.grant?receivedAction(item):' data-edit="'+item.id+'"';
  const details=lesson?[item.format,item.location].filter(Boolean):[context,label[item.type],item.location,study && planMinutes(dataFor(item).duration || 0).trim()].filter(Boolean);
  return '<div class="row calendar-row">'+(check?'<input type="checkbox" class="check" data-check="'+item.id+'" data-date="'+date+
    '" aria-label="Complete '+escape(item.title)+'"'+(planned?' data-planned="true"':'')+(done?' checked':'')+'>':
    '<span class="slot-accent" data-study="'+study+'"></span>')+
    '<div class="calendar-copy"><button type="button" class="desk-link calendar-name"'+actions+'>'+escape(item.title)+
    (item.grant?sharedSignature(item):'')+'</button><small>'+details.map(escape).join(' · ')+'</small></div>'+
    '<div class="calendar-actions">'+(item.time?'<time>'+escape(item.time)+(lesson?'<br>– '+escape(item.end_time):'')+'</time>':'')+
    (study && !item.grant?'<button class="desk-link" data-focus="'+item.id+'" title="Start focus timer" aria-label="Focus on '+escape(item.title)+'">'+deskIcon('clock')+' Focus</button>':'')+
    '</div></div>';
}
const studentDialog=()=>$('#student-dialog');
let studentState,installPrompt;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
window.addEventListener('appinstalled',()=>{installPrompt=null;if (studentState?.kind==='install') showInstall();});
const studentPanel=()=>$('#student-body');
const studentProblem=error=>$('#student-error').textContent=error.message || String(error);
function studentOpen(kind,title){
  studentState={kind};
  studentDialog().dataset.panel=kind;
  studentDialog().scrollTop=0;
  $('#student-title').textContent=title;
  $('#student-error').textContent='';
  studentPanel().innerHTML='<p role="status">Loading…</p>';
  if (!studentDialog().open) studentDialog().showModal();
  return studentState;
}
function manageAcademicBreaks(editIndex=-1){
  const state=studentOpen('breaks','Academic breaks');
  const breaks=dataFor(byId(workspaceAppearanceId)).breaks || [];
  const index=Number.isInteger(editIndex)?editIndex:-1,item=breaks[index];
  if(item) state.editBreak=index;
  const dateText=value=>new Date(value+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  studentPanel().innerHTML='<p class="hint">Classes are hidden during these breaks. Choose “Repeats every year” for holidays such as Christmas.</p>'+
    (breaks.length?breaks.map((row,rowIndex)=>'<div class="row academic-break-row"><div class="row-info"><strong>'+escape(row.title)+'</strong><small>'+escape(dateText(row.start)+' – '+dateText(row.end)+(row.annual?' · Every year':' · '+row.start.slice(0,4)))+'</small></div><div class="module-actions"><button class="small" data-edit-break="'+rowIndex+'">Edit</button><button class="small danger" data-remove-break="'+rowIndex+'">Remove</button></div></div>').join(''):'<p class="empty">No academic breaks added.</p>')+
    '<form id="academic-break-form" class="academic-break-form"><h3>'+(item?'Edit break':'Add a break')+'</h3><label>Name<input name="title" value="'+escape(item?.title || 'Christmas holidays')+'" maxlength="80" required></label><div class="student-pair"><label>From<input type="date" name="start" value="'+escape(item?.start || '2026-12-22')+'" required></label><label>Through<input type="date" name="end" value="'+escape(item?.end || '2027-01-04')+'" required></label></div><label class="academic-break-repeat"><input type="checkbox" name="annual"'+(item?item.annual?' checked':'':' checked')+'> Repeats every year</label><div class="module-actions"><button type="button" class="secondary" data-cancel-break-edit'+(item?'':' hidden')+'>Cancel edit</button><button class="primary">'+(item?'Save changes':'Save break')+'</button></div></form>';
}
function showInstall(){
  studentOpen('install','Install Semester Desk');
  const standalone=matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  studentPanel().innerHTML=standalone?'<p>Semester Desk is running as an app.</p>':
    '<p class="hint">Open your planner from your home screen or desktop. Sign in with your existing account.</p>'+
    (document.body.hasAttribute('data-demo')?'<p>The public demo only stores samples. Use the private site to install your planner.</p>':
    installPrompt?'<button class="primary" data-prompt-install>Install on this device</button>':'')+
    '<div class="student-list"><p><strong>iPhone &amp; iPad</strong><small>In Safari, tap Share → Add to Home Screen. Turn on Open as Web App if offered.</small></p>'+
    '<p><strong>Android</strong><small>In Chrome, use the ⋮ menu → Add to Home screen → Install.</small></p>'+
    '<p><strong>Computer</strong><small>Choose the install icon in Chrome or Edge, or File → Add to Dock in Safari on Mac.</small></p></div>';
}
function showSimulator(id) {
  const course=byId(id);
  if (course?.type!=='module' || passOnly(course.format)) return;
  const state=studentOpen('simulator','Grade simulator');
  const scores=records.filter(row=>row.parent===id && ['assessment','gradeComponent'].includes(row.type))
    .map(row=>row.type==='assessment'?dataFor(row).result:dataFor(row)).filter(score=>score?.weight>0);
  state.points=scores.reduce((n,r)=>n+(r.score==null?0:r.weight*r.score/100),0);
  state.graded=scores.reduce((n,r)=>n+(r.score==null?0:r.weight),0);
  state.total=scores.reduce((n,r)=>n+r.weight,0);
  const map=course.format==='MAP';
  if (map) state.graded=state.total=state.points=0;
  state.map=map;
  const remaining=Number((100-state.graded).toFixed(2));
  const summary=map?'The final exam counts for the whole module. Enter the percentage you want and the maximum marks on your exam.':
    state.graded?'Your recorded scores have earned '+Number(state.points.toFixed(2))+' percentage points toward the module. '+remaining+'% of the grade remains.':
    'No weighted results yet. Add a score and its weight under Assessments to include it here. Until then, the full 100% remains.';
  studentPanel().innerHTML='<p class="hint">'+escape(course.title)+' · '+escape(course.format)+'</p><h3>'+
    (map?'How many marks do I need?':'What average do I need on the remaining work?')+'</h3>'+
    '<p class="hint">'+summary+'</p>'+
    (remaining>0 && state.total<=100.00001?'<div class="student-pair">'+numberField('targetScore','My target (%)',80,0,100,.01,true)+
    (map?numberField('maxMarks','Exam out of (marks)',60,1,100000,1,true):numberField('expectedScore','If I average (%)',75,0,100,.01,true))+'</div>':'')+
    '<div id="forecast" aria-live="polite"></div><p class="hint">Try different numbers here. Your grades and GPA stay unchanged. Use your module’s grading rules for percentage thresholds.</p>';
  updateForecast();
}
function updateForecast(){
  const {points,graded,total,map}=studentState;
  const out=$('#forecast'),target=$('[name=targetScore]'),test=$(map?'[name=maxMarks]':'[name=expectedScore]');
  const remaining=100-graded;
  const pct=n=>Number(n.toFixed(2))+'%';
  if(total>100.00001){out.textContent='Assessment weights exceed 100%. Check the module first.';return;}
  if(!target){out.textContent='All work graded. Weighted result '+pct(points)+'.';return;}
  if (!target.checkValidity() || !test.checkValidity()){out.textContent=map?'Enter a target from 0 to 100 and a positive whole number of marks.':'Enter percentages from 0 to 100.';return;}
  const goal=target.valueAsNumber,trial=test.valueAsNumber;
  if(map){
    const marks=Math.ceil(goal*trial/100-1e-8);
    out.innerHTML='<strong>'+marks+' out of '+trial+' marks</strong>To reach '+pct(goal)+', aim for at least '+marks+' marks, rounded up to a whole mark.';
    return;
  }
  const need=Math.ceil((goal-points)*10000/remaining-1e-8)/100;
  const result=points+trial*remaining/100;
  out.innerHTML='<strong>'+(need<=0?'Target already reached':need>100?'Highest possible result · '+pct(points+remaining):'Aim for '+pct(need)+' on remaining work')+
    '</strong>If you average '+pct(trial)+' on the remaining '+pct(remaining)+', your module result will be '+pct(result)+'.';
}
function scheduleConflicts(){
  const groups=new Map(),warnings=[];
  const start=t=>Number(t.slice(0,2))*60+Number(t.slice(-2));
  const add=(date,title,from,to)=>{
    if (!groups.has(date)) groups.set(date,[]);
    groups.get(date).push({title,from,to});
  };
  const deadlines=new Map();
  for (const row of records) {
    if (!row.date || row.date<today || row.date>=shift(today,28)) continue;
    if (row.type==='study') add(row.date,row.title,start(row.time),start(row.time)+Number(dataFor(row).duration));
    if (['assessment','projectTask','assignment'].includes(row.type) && liveDeadlineStatus(row)!=='Done') {
      if (!deadlines.has(row.date)) deadlines.set(row.date,[]);
      deadlines.get(row.date).push(row.title);
      if (row.time) add(row.date,row.title,start(row.time),start(row.time)+1);
    }
  }
  for (let i=0;i<28;i++) {
    const date=shift(today,i);
    for(const row of classesOn(date)) add(date,(byId(row.parent)?.title || row.title)+' · '+row.format,start(row.time),start(row.end_time));
    const slots=groups.get(date) || [];
    slots.sort((a,b)=>a.from-b.from);
    for(let j=0;j<slots.length;j++) for(let k=j+1;k<slots.length && slots[k].from<slots[j].to;k++)
      warnings.push({date,title:slots[j].title+' / '+slots[k].title,detail:'Overlap at '+String(Math.floor(slots[k].from/60)).padStart(2,'0')+':'+String(slots[k].from%60).padStart(2,'0')});
    const same=deadlines.get(date) || [];
    if (same.length>1) warnings.push({date,title:same.join(' · '),detail:same.length+' deadlines or assessments'});
  }
  return warnings;
}
function scheduleNotice(){
  const count=scheduleConflicts().length;
  return count?'<button class="schedule-alert" data-student="schedule">'+deskIcon('Calendar')+'<span>'+count+
    (count===1?' schedule warning':' schedule warnings')+' · Next 4 weeks</span>'+deskIcon('chevron')+'</button>':'';
}
function showSchedule(){
  studentOpen('schedule','Schedule check');
  const rows=scheduleConflicts();
  studentPanel().innerHTML='<p class="hint">Your next 28 days in Berlin time. Checks classes, study blocks, timed deadlines and days with multiple deadlines or assessments.</p>'+
    '<div class="student-list">'+(rows.map(row=>'<button class="desk-link" data-schedule-date-jump="'+row.date+'"><strong>'+escape(shortDay(row.date)+' · '+row.detail)+
    '</strong><small>'+escape(row.title)+'</small></button>').join('') || '<p>No conflicts found.</p>')+'</div>';
}
function discussionButton(id){
  return '<button type="button" class="desk-link comment-button" data-comments="'+escape(id)+'">'+deskIcon('comments')+' Comments</button>';
}
async function discussion(id,options={}) {
  const state=studentState?.thread===id?studentState:studentOpen('thread','Comments');
  state.thread=id;
  const response=await api('/comments?id='+encodeURIComponent(id)+(options.comment?'&comment='+options.comment:''),options);
  if (state!==studentState) return;
  studentPanel().innerHTML='<h3>'+escape(response.title)+'</h3><p class="hint">'+
    escape(response.recipient?'Only you and '+response.recipient+' can read this thread.':'Only you and the owner can read this thread.')+'</p>'+
    '<div class="thread-list">'+(response.comments.map(row=>'<article><div><strong>'+escape(row.mine?'You':row.name || 'Friend')+'</strong><time>'+escape(historyStamp(row.posted))+'</time>'+
      (row.mine?'<button class="desk-link" data-remove-comment="'+row.id+'">Delete</button>':'')+'</div><p>'+escape(row.message)+'</p></article>').join('') ||
      '<p class="empty">No comments yet.</p>')+'</div>'+
    '<form id="comment-form"><label>New comment<textarea name="message" rows="3" maxlength="1600" required placeholder="Write a comment…"></textarea></label>'+
    '<div class="dialog-actions"><button type="button" class="desk-link" data-comments="'+id+'">Refresh</button><button type="submit" class="primary">Post comment</button></div></form>';
  const list=$('.thread-list');list.scrollTop=list.scrollHeight;
}
async function showTrash() {
  const state=studentOpen('trash','Recycle bin');
  const {items}=await api('/recycle');
  if (state!==studentState) return;
  studentPanel().innerHTML='<p class="hint">Restore items within 30 days. Restoring keeps sharing off. Diary entries and profile data are permanently deleted.</p>'+
    '<div class="student-list">'+(items.map(row=>'<div class="bin-row"><div><strong>'+escape(row.title)+'</strong><small>'+
      escape(label[row.kind] || row.kind)+' · Expires '+escape(shortDay(dateKey(new Date(row.expires*1000))))+'</small></div>'+
      '<button class="small" data-recover="'+row.id+'">Restore</button><button class="desk-link" data-erase="'+row.id+'" aria-label="Delete permanently" title="Delete permanently">'+deskIcon('trash')+'</button></div>').join('') ||
    '<p class="empty">Your recycle bin is empty.</p>')+'</div>';
}
const importExample='Module,Type,Title,Date,Day,Time,End,Location\r\nDatabases,Lecture,,,Monday,09:15,10:45,B.204\r\nDatabases,Assignment,Worksheet 1,2027-01-18,,12:00,,\r\nDatabases,Assessment,Test 1,2027-01-20,,10:00,,B.204';
function showSemesterImport(){
  studentOpen('import','Import semester');
  const choices=semesterChoices().filter(({term})=>modules().some(m=>m.parent===term.id));
  if (!choices.length) {
    studentPanel().innerHTML='<p>Add a semester and its modules in University before importing classes and deadlines.</p>';
    return;
  }
  studentPanel().innerHTML='<p class="hint">Import classes and deadlines into existing modules. Review every row before saving.</p>'+
    select('importTerm','Semester',filters.universitySemester,choices.map(({term,label})=>[term.id,label]))+
    '<label>CSV or iCalendar file<input type="file" id="semester-file" accept=".csv,.ics,text/csv,text/calendar"></label>'+
    '<p class="hint">Use a CSV with the template headers or an .ics calendar with one-time deadlines and weekly classes. Class times repeat for the semester in Berlin time.</p>'+
    '<button class="desk-link" data-csv-example>Download CSV template</button><div id="import-review"></div>';
}
const importWeekdays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
function csvSchedule(text) {
  const {headers,rows}=parseTableCSV(text);
  const fields=headers.map(h=>h.trim().toLowerCase());
  if (!fields.includes('type') || !/^\uFEFF?\s*"?module"?\s*[,;]/i.test(text)) throw Error('Start with the Module column and include Type. Use the template for the accepted headers.');
  return rows.map(([module,cells])=>{
    const get=key=>cells[fields.indexOf(key)]?.trim() || '';
    const kind=get('type').toLowerCase();
    const format=['Lecture','Seminar','Lab','Tutorial','Other'].find(name=>name.toLowerCase()===kind);
    const day=get('day').toLowerCase();
    const weekday=importWeekdays.findIndex(d=>d===day || d.slice(0,3)===day);
    const type=format?'class':['assessment','exam','test'].includes(kind)?'assessment':kind;
    return {module,title:get('title'),type,format,date:get('date'),weekday:weekday<0?'':String(weekday),time:get('time'),end_time:get('end'),location:get('location')};
  });
}
function calendarSchedule(text) {
  const events=text.replace(/\r?\n[ \t]/g,'').split('BEGIN:VEVENT').slice(1);
  const stamp=field=>{
    const match=field?.match(/^(?:;[^:]*)?:(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(?:\d\d)?(Z)?)?$/);
    if (!match || (/TZID=/i.test(field) && !/TZID=Europe\/Berlin(?:;|:)/i.test(field))) return null;
    const [,year,month,day,h,m,z]=match;
    const date=year+'-'+month+'-'+day,time=h?h+':'+m:'';
    if (!z) return {date,time};
    const instant=new Date(date+'T'+time+':00Z');
    return {date:dateKey(instant),time:berlinClock.format(instant)};
  };
  return events.map(event=>{
    const lines=event.split('END:VEVENT')[0].split(/\r?\n/);
    const field=key=>lines.find(line=>line.startsWith(key+':') || line.startsWith(key+';'))?.slice(key.length);
    const content=key=>(field(key) || '').replace(/^[^:]*:/,'').replace(/\\([,;])/g,'$1').trim();
    const title=content('SUMMARY'),rule=content('RRULE');
    const start=stamp(field('DTSTART')),end=stamp(field('DTEND'));
    if (!start || !title || content('STATUS')==='CANCELLED' || field('RECURRENCE-ID') || field('EXDATE') || field('RDATE'))
      return {title,error:'Missing details, unsupported timezone or calendar exception'};
    const row={title,module:title,location:content('LOCATION'),date:start.date,time:start.time};
    if (!rule) return {...row,type:/exam|test|quiz|prüfung|klausur/i.test(title)?'assessment':'assignment'};
    if (!/(^|;)FREQ=WEEKLY(;|$)/.test(rule) || /INTERVAL=(?!1(?:;|$))|BYDAY=[^;]*,|BYMONTH|BYSETPOS/.test(rule) || start.date!==end?.date)
      return {title,error:'Only simple weekly classes are supported'};
    const day=String(utc(start.date).getUTCDay());
    if (rule.includes('BYDAY=') && !rule.split(';').includes('BYDAY='+['SU','MO','TU','WE','TH','FR','SA'][day]))
      return {title,error:'Weekly day differs from start date'};
    const format=['Lecture','Lab','Tutorial','Seminar'].find(kind=>title.toLowerCase().includes(kind.toLowerCase())) || 'Other';
    return {...row,type:'class',weekday:day,format,end_time:end.time};
  });
}
async function previewSemesterFile(){
  const state=studentState;
  const file=$('#semester-file').files[0];
  const review=$('#import-review');
  review.replaceChildren();$('#student-error').textContent='';
  if (!file) return;
  if (file.size>1000000) throw Error('Choose a file smaller than 1 MB.');
  const text=await file.text();
  if (state!==studentState || file!==$('#semester-file').files[0]) return;
  const rows=/\.ics$/i.test(file.name)?calendarSchedule(text):csvSchedule(text);
  if (!rows.length || rows.length>250) throw Error('Choose a file with 1 to 250 entries.');
  state.rows=rows;
  const subjects=modules().filter(row=>row.parent===$('[name=importTerm]').value);
  const clock=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const list=rows.map((row,i)=>{
    const matches=subjects.filter(m=>[m.title,dataFor(m).code].some(s=>s && row.module?.toLowerCase().includes(s.toLowerCase())));
    const assigned=matches.length===1?matches[0].id:'';
    const weekly=row.type==='class';
    const valid=weekly?row.format && row.weekday && clock(row.time) && clock(row.end_time) && row.time<row.end_time:
      ['assignment','assessment'].includes(row.type) && row.title && /^\d{4}-\d\d-\d\d$/.test(row.date) &&
        Number.isFinite(utc(row.date).getTime()) && dateKey(utc(row.date))===row.date && (!row.time || clock(row.time));
    if (row.error || !valid) return '<p class="hint">Skipped '+escape(row.title || row.module)+' · '+escape(row.error || 'Check type, title, day, date or time')+'</p>';
    const when=weekly?weekLabel(row.weekday)+' · '+row.time+'–'+row.end_time:row.date+' '+row.time;
    return '<div class="import-item"><strong>'+escape(row.title || row.module)+'</strong><small>'+escape(when+' '+row.location)+'</small>'+
      '<div class="student-pair">'+select('course-'+i,'Module',assigned,[['','Skip row'],...subjects.map(m=>[m.id,m.title])])+
      (weekly?select('format-'+i,'Weekly class',row.format,['Lecture','Lab','Seminar','Tutorial','Other'].map(v=>[v,v])):
       select('type-'+i,'Type',row.type,[['assignment','Assignment'],['assessment','Assessment']]))+'</div></div>';
  }).join('');
  review.innerHTML='<p class="hint">Check the module for each item. Unmatched rows default to Skip. MAP assessments use “Final exam”. Existing matches are skipped.</p>'+
    '<div class="student-list">'+list+'</div><div class="dialog-actions"><button class="primary" data-save-import>Import selected</button></div>';
}
async function commitSemesterFile(){
  const state=studentState;
  const term=$('[name=importTerm]').value;
  const rows=state.rows.flatMap((row,i)=>{
    const parent=$('[name=course-'+i+']')?.value;
    if (!parent) return [];
    return [{...row,parent,type:$('[name=type-'+i+']')?.value || row.type,format:$('[name=format-'+i+']')?.value}];
  });
  if (!rows.length) throw Error('Select a module for at least one valid row.');
  const {added}=await api('/semester-import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({term,rows})});
  if (state===studentState) studentDialog().close();
  filters.universitySemester=term;
  await load();
  showSaveToast(added+' imported · '+(rows.length-added)+' skipped');
}
document.addEventListener('change',event=>{
  const field=event.target;
  if(field.name==='intake') for(const option of $('#fields [name=intakeYear]').options) option.textContent=intakeName(field.value,option.value).split(' ')[1];
  if(field.id==='semester-file' || field.name==='importTerm') previewSemesterFile().catch(studentProblem);
});
document.addEventListener('input',event=>{
  if (['targetScore','expectedScore','maxMarks'].includes(event.target.name)) updateForecast();
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if (form.id!=='comment-form') return;
  event.preventDefault();
  const button=form.querySelector('button[type=submit]');
  if (button.disabled) return;
  button.disabled=true;
  try {await discussion(studentState.thread,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:form.elements.message.value})});}
  catch(error){studentProblem(error);} finally {button.disabled=false;}
});
document.getElementById('student-dialog').addEventListener('close',()=>{
  studentState=null;
  studentPanel().replaceChildren();
});
document.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  if (!button) return;
  const data=button.dataset;
  if (button.id==='student-close') return studentDialog().close();
  if (data.simulate) return showSimulator(data.simulate);
  if (data.scheduleDateJump) {
    studentDialog().close();
    changeDeskScreen(()=>{view='Calendar';selected=data.scheduleDateJump;month=selected.slice(0,7);filters.calendarLayout='week';});
    return;
  }
  if ('csvExample' in data) {
    const link=document.createElement('a');
    link.download='semester-template.csv';
    link.href=URL.createObjectURL(new Blob([importExample],{type:'text/csv'}));
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    return;
  }
  if (data.student==='schedule') return showSchedule();
  if (data.student==='install') return showInstall();
  if (data.student==='import') return showSemesterImport();
  if ('promptInstall' in data && installPrompt) {
    await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;
    if (studentDialog().open) showInstall();
    return;
  }
  if (!(data.student==='trash' || data.recover || data.erase || data.comments || data.removeComment || 'saveImport' in data)) return;
  button.disabled=true;
  $('#student-error').textContent='';
  try {
    if (data.student==='trash') return await showTrash();
    if ('saveImport' in data) return await commitSemesterFile();
    if (data.comments) {
      const draft=$('#comment-form textarea')?.value;
      await discussion(data.comments);
      if (draft && $('#comment-form textarea')) $('#comment-form textarea').value=draft;
      return;
    }
    if (data.removeComment) {
      const draft=$('#comment-form textarea')?.value;
      await discussion(studentState.thread,{method:'DELETE',comment:data.removeComment});
      if (draft && $('#comment-form textarea')) $('#comment-form textarea').value=draft;
      return;
    }
    if (data.erase && !confirm('Permanently delete this item? This cannot be undone.')) return;
    const current=studentState;
    await api('/recycle?id='+(data.erase || data.recover),{method:data.erase?'DELETE':'PUT'});
    if (data.recover) {
      await load();
      if (customData) await loadCustomData();
      showSaveToast('Restored to your workspace.');
    }
    if (studentState===current) await showTrash();
  } catch(error){studentProblem(error);} finally {button.disabled=false;}
});
