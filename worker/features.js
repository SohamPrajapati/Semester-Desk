// Signed-in members can discuss ideas without publishing workspace identities.
async function showIdeas(id=0,before=0,filter='all'){
  const state=studentOpen('ideas','Feedback & ideas');
  state.idea=id;state.filter=filter;
  const result=await api('/feedback?id='+id+'&filter='+filter+(before?'&before='+before:''));
  if (state!==studentState) return;
  const {topic,posts,admin,more}=result;
  const card=(row,detail=false)=>{
    const author=row.mine?'You':row.author;
    const date=new Date(row.posted*1000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
    const reply=!!row.parent;
    return '<article class="idea-card'+(detail?' featured':'')+(reply?' reply':'')+'"><div class="idea-meta">'+
      '<span class="idea-avatar" aria-hidden="true">'+(row.author==='Site admin'?deskIcon('account'):escape(row.author.slice(-2)))+'</span>'+
      '<div><strong>'+escape(author)+'</strong><small>'+escape(date)+'</small></div>'+
      (reply?'':'<span class="idea-status" data-closed="'+Boolean(row.closed)+'">'+(row.closed?'Resolved':'Open')+'</span>')+'</div>'+
      '<p>'+escape(row.message)+'</p><div class="idea-actions">'+
      (detail || reply?'':'<button type="button" class="desk-link" data-topic="'+row.id+'">'+deskIcon('comments')+(row.replies?row.replies+(row.replies===1?' reply':' replies'):row.closed?'View idea':'Start discussion')+'</button>')+
      (detail && admin?'<button class="desk-link" data-resolve="'+(row.closed?'0':'1')+'">'+deskIcon('check')+(row.closed?'Reopen':'Mark resolved')+'</button>':'')+
      (row.mine || admin?'<button class="desk-link" title="Delete '+(reply?'reply':'idea')+'" aria-label="Delete '+(reply?'reply':'idea')+'" data-remove-post="'+row.id+'" data-thread="'+!reply+'">'+deskIcon('trash')+'</button>':'')+'</div></article>';
  };
  const composer='<form id="idea-form"'+(!id?' hidden':'')+'><label>'+(id?'Join the discussion':'Your idea')+
    '<textarea name="message" rows="3" required maxlength="1200" placeholder="'+(id?'Write a reply…':'What would make studying easier?')+'"></textarea></label>'+
    '<div class="section-head"><small>'+(document.body.hasAttribute('data-demo')?'Demo · Saved on this device':'Shared with all members · '+(admin?'Site admin':'Nickname'))+'</small>'+
    '<button class="primary">'+(id?'Reply':'Post idea')+'</button></div></form>';
  const filters=['all','open','resolved','mine'].map(key=>'<button data-idea-filter="'+key+'" aria-pressed="'+(key===filter)+'">'+key+'</button>').join('');
  studentPanel().innerHTML=(id?'<div class="section-head"><button class="desk-link" data-topic="0">← All ideas</button><button class="desk-link" data-topic="'+id+'">Refresh</button></div>'+card(topic,true):
    '<div class="community-banner"><span class="card-icon">'+deskIcon('comments')+'</span><div><h3>Community board</h3><small>Ideas from Semester Desk members</small></div>'+
    '<button type="button" class="primary" data-compose-idea aria-expanded="false">+ New idea</button></div>')+
    (topic?.closed?'':composer)+(id?'<h3>Replies</h3>':'<div class="idea-tabs">'+filters+'<button data-idea-refresh aria-label="Refresh ideas" title="Refresh ideas">'+deskIcon('refresh')+'</button></div>')+
    '<div class="idea-feed">'+(posts.map(r=>card(r)).join('') || '<p class="empty">'+(id?'No replies yet.':'No ideas here yet.')+'</p>')+'</div>'+
    (more?'<button class="small" data-earlier="'+posts.at(-1).id+'">Older posts</button>':'')+
    (before?'<button class="desk-link" data-idea-refresh>Newest first</button>':'');
}
async function changeIdea(button,method,id,payload) {
  const state=studentState;
  button.disabled=true;
  try {
    await api('/feedback?id='+id,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if (studentState===state && studentDialog().open) await showIdeas(method==='DELETE' && id===state.idea?0:state.idea);
    showSaveToast(method==='DELETE'?'Removed.':method==='PUT'?'Status updated.':'Posted.');
  } catch(e){studentProblem(e);button.disabled=false;}
}
document.addEventListener('submit',e=>{
  if (e.target.id!=='idea-form') return;
  e.preventDefault();
  const message=e.target.elements.message.value.trim();
  if (!message) return studentProblem('Write a message first.');
  changeIdea(e.target.querySelector('button'),'POST',studentState.idea,{message});
});
document.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if (!button || button.disabled) return;
  const d=button.dataset;
  if ('ideas' in d || d.topic) showIdeas(Number(d.topic || 0)).catch(studentProblem);
  if ('composeIdea' in d) {
    const form=$('#idea-form');
    form.hidden=!form.hidden;button.textContent=form.hidden?'+ New idea':'Cancel';
    button.setAttribute('aria-expanded',String(!form.hidden));
    if(!form.hidden) form.elements.message.focus();
  }
  if (d.ideaFilter || 'ideaRefresh' in d || d.earlier) showIdeas(studentState.idea,Number(d.earlier || 0),d.ideaFilter || studentState.filter).catch(studentProblem);
  if (d.resolve) changeIdea(button,'PUT',studentState.idea,{closed:d.resolve==='1'});
  if (d.removePost && confirm(d.thread==='true'?'Delete this idea and all its replies?':'Delete this reply?')) changeIdea(button,'DELETE',Number(d.removePost));
});

const dashboardNames={schedule:'Schedule',assessments:'Exams & tests',due:'Due today',assignments:'Upcoming assignments',overdue:'Overdue',week:'This week',revision:'Revision',habits:'Habit check-ins',project:'Projects'};
function dashboardChoice(reset=false) {
  const saved=!reset && dataFor(byId(workspaceAppearanceId)).layout;
  return {order:[...(saved?.order || Object.keys(dashboardNames))],hidden:[...(saved?.hidden || [])]};
}
function dashboardPanels(panels){
  const {order,hidden}=dashboardChoice();
  const shown=order.filter(key=>panels[key] && !hidden.includes(key));
  const split=shown.filter(key=>order.indexOf(key)<5).length;
  const left=split && split<shown.length?split:Math.ceil(shown.length/2);
  if (shown.length===1) return '<div class="today-grid preview-boards" style="grid-template-columns:1fr"><div>'+panels[shown[0]]+'</div></div>';
  const stack=keys=>'<div>'+keys.map(key=>panels[key]).join('')+'</div>';
  if (!shown.length) return '<section class="panel"><p class="empty">No visible boards have updates. Use Layout to show more.</p></section>';
  return '<div class="today-grid preview-boards">'+stack(shown.slice(0,left))+stack(shown.slice(left))+'</div>';
}
function customizeToday(){
  const state=studentOpen('layout','Customize Today');
  state.layout=dashboardChoice();
  drawLayout();
}
const boardIcons={schedule:'Timetable',assessments:'University',due:'Deadlines',assignments:'Notes',overdue:'clock',week:'Calendar',revision:'Revision',habits:'Habits',project:'Projects'};
function drawLayout(focusKey){
  const {order,hidden}=studentState.layout;
  studentPanel().innerHTML='<div class="board-key"><span>Drag or tap a handle to move</span><strong>'+(order.length-hidden.length)+' visible</strong></div>'+
    '<div class="layout-items">'+order.map((key,i)=>{
      const name=dashboardNames[key],visible=!hidden.includes(key);
      return '<div class="layout-item" data-board="'+key+'">'+
        '<button type="button" class="board-grip" data-grip="'+key+'" title="Move '+name+'" aria-label="Move '+name+'" aria-expanded="false">'+deskIcon('grip')+'</button>'+
        '<span class="board-name">'+deskIcon(boardIcons[key])+name+'</span>'+
        '<button class="board-switch" role="switch" aria-label="Show '+name+'" aria-checked="'+visible+'" data-board-toggle="'+key+'"></button></div>';
    }).join('')+'</div><div class="dialog-actions"><button class="desk-link" data-reset-layout>Reset to default</button><button class="primary" data-save-layout>Save layout</button></div>';
  if(focusKey) studentPanel().querySelector('[data-grip="'+focusKey+'"]')?.focus();
}
function movePanel(key,index){
  const order=studentState.layout.order;
  order.splice(order.indexOf(key),1);
  order.splice(Math.max(0,Math.min(index,order.length)),0,key);
  drawLayout(key);
}
let boardDrag;
function boardDropIndex(rows,drag){
  // The lifted row follows the pointer, so only compare stationary neighbours.
  return rows.filter(row=>row!==drag.row && drag.y>=row.getBoundingClientRect().top+row.offsetHeight/2).length;
}
function aimBoard(){
  const drag=boardDrag;
  if (!drag?.active || !drag.row.isConnected) return;
  const dialog=studentDialog(),box=dialog.getBoundingClientRect();
  const edge=drag.y-box.top<45?-9:box.bottom-drag.y<50?9:0;
  if (edge) dialog.scrollTop+=edge;
  const rows=Array.from(studentPanel().querySelectorAll('[data-board]'));
  drag.index=boardDropIndex(rows,drag);
  for (const [i,row] of rows.entries()){
    if (i===drag.index && row!==drag.row) row.dataset.landing=i<drag.from?'before':'after';
    else delete row.dataset.landing;
  }
  drag.row.style.transform='translateY('+(drag.y-drag.start+dialog.scrollTop-drag.scroll)+'px)';
  drag.raf=requestAnimationFrame(aimBoard);
}
studentDialog().addEventListener('pointerdown',e=>{
  const grip=e.target.closest('[data-grip]');
  if (!grip || e.button!==0 || !e.isPrimary || boardDrag) return;
  const key=grip.dataset.grip,from=studentState.layout.order.indexOf(key);
  boardDrag={grip,row:grip.closest('[data-board]'),key,from,index:from,start:e.clientY,y:e.clientY,scroll:studentDialog().scrollTop,pointer:e.pointerId};
  if (e.pointerType==='mouse') grip.setPointerCapture(e.pointerId);
});
studentDialog().addEventListener('pointermove',e=>{
  const d=boardDrag;
  if (!d || e.pointerId!==d.pointer) return;
  d.y=e.clientY;
  if (!d.active && Math.abs(d.y-d.start)>5) {
    d.active=true;
    d.row.classList.add('lifting');
    aimBoard();
  }
});
function finishPanelMove(e){
  const d=boardDrag;
  if (!d || (e.pointerId!=null && e.pointerId!==d.pointer)) return;
  boardDrag=null;
  cancelAnimationFrame(d.raf);
  if (!d.active || studentState?.kind!=='layout') return;
  if (e.type==='pointerup') {
    d.y=e.clientY;
    movePanel(d.key,boardDropIndex(Array.from(studentPanel().querySelectorAll('[data-board]')),d));
  }
  else drawLayout();
}
for (const name of ['pointerup','pointercancel','lostpointercapture','close']) studentDialog().addEventListener(name,finishPanelMove);
studentDialog().addEventListener('keydown',e=>{
  const key=e.target.closest('[data-grip]')?.dataset.grip;
  if(key && ['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();
    movePanel(key,studentState.layout.order.indexOf(key)+(e.key==='ArrowDown'?1:-1));
  }
});
function boardDestination(button){
  const key=button.dataset.grip,open=button.getAttribute('aria-expanded')==='true';
  studentPanel().querySelector('.move-options')?.remove();
  studentPanel().querySelector('[data-grip][aria-expanded=true]')?.setAttribute('aria-expanded','false');
  if (open) return;
  button.setAttribute('aria-expanded','true');
  const order=studentState.layout.order;
  const options=order.map((id,i)=>'<button type="button" data-place="'+i+'" data-key="'+key+'"'+(id===key?' disabled':'')+'>'+(i+1)+'</button>').join('');
  button.closest('[data-board]').insertAdjacentHTML('afterend','<section class="move-options"><small>Move to position</small><div>'+options+'</div></section>');
  studentPanel().querySelector('.move-options').scrollIntoView({block:'nearest'});
}
function examPrep(record) {
  const days=Math.round((utc(record.date)-utc(today))/86400000);
  return days>1?'In '+days+' days':'';
}
function studyTime(value){
  return [value>=60?Math.floor(value/60)+'h':'',value%60 || !value?value%60+'m':''].filter(Boolean).join(' ');
}
// Gregorian Easter Sunday, used for the moveable Brandenburg public holidays.
function publicHoliday(date) {
  const y=Number(date.slice(0,4)),a=y%19,b=Math.floor(y/100),c=y%100,
    h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30,
    l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7,
    base=h+l-7*Math.floor((a+11*h+22*l)/451)+114;
  const easter=y+'-'+String(Math.floor(base/31)).padStart(2,'0')+'-'+String(1+base%31).padStart(2,'0');
  return ['01-01','05-01','10-03','10-31','12-25','12-26'].includes(date.slice(5)) ||
    [-2,0,1,39,49,50].some(offset=>date===shift(easter,offset));
}
function weeklyAssignments(id){
  const course=byId(id),period=semesterPeriod(byId(course.parent)?.title);
  const state=studentOpen('weekly','Weekly assignments');
  if (!period) return studentProblem('Set a summer or winter semester before creating a series.');
  const from=today>=period.start && today<period.end?today:period.start;
  const end=shift(period.end,-1);
  state.course=course;
  state.period=period;
  state.choices=new Map();
  const dateField=(name,title,value)=>'<label>'+title+'<input type="date" name="'+name+'" required min="'+period.start+'" max="'+end+'" value="'+value+'"></label>';
  studentPanel().innerHTML='<p class="hint">'+escape(course.title)+' · '+escape(period.title)+'</p><form id="weekly-form">'+
    '<label>Assignment name<input name="series" required maxlength="170" value="Assignment"></label>'+
    '<div class="student-pair">'+select('day','Due every',course.weekday || '5',weekdays)+'<label>Berlin time<input name="due" required type="time" value="'+escape(course.time || '18:00')+'"></label>'+
    dateField('start','From',from)+dateField('end','Until',end)+'</div>'+
    '<p class="hint">Brandenburg public holidays start unchecked. Untick other breaks before saving. Matching dates and times in this series are skipped.</p>'+
    '<div id="series-list" class="student-list"></div><button class="primary" id="series-save">Create assignments</button></form>';
  previewWeekly();
}
function previewWeekly(){
  const form=$('#weekly-form'),data=new FormData(form);
  const from=data.get('start'),end=data.get('end'),base=data.get('series').trim(),time=data.get('due');
  const {period,course}=studentState;
  const rows=[];
  if (from && end && from>=period.start && end<period.end && from<=end) {
    for(let date=shift(from,(Number(data.get('day'))-utc(from).getUTCDay()+7)%7);date<=end && rows.length<28;date=shift(date,7)) {
      const match=records.some(r=>r.type==='assignment' && r.parent===course.id && r.date===date && r.time===time &&
        r.title.replace(/ \d+$/,'').toLowerCase()===base.toLowerCase());
      rows.push({date,match,holiday:publicHoliday(date)});
    }
  }
  $('#series-list').innerHTML=rows.map(({date,match,holiday})=>'<label class="series-date"><input type="checkbox" name="dates" value="'+date+'"'+
    (match?' disabled':(studentState.choices.get(date) ?? !holiday)?' checked':'')+'>'+escape(dayLabel(date))+(match?' · Already scheduled':holiday?' · Holiday':'')+'</label>').join('') ||
    '<p class="hint">Choose a range within this semester that includes the selected weekday.</p>';
  renumberWeekly();
}
function renumberWeekly(){
  const form=$('#weekly-form'),data=new FormData(form),course=studentState.course;
  const base=data.get('series').trim();
  const used=new Set(records.filter(r=>r.parent===course.id && r.type==='assignment').map(r=>r.title.toLowerCase()));
  let i=0;
  studentState.series=data.getAll('dates').map(date=>{
    while(used.has((base+' '+(++i)).toLowerCase())) {}
    return {type:'assignment',title:base+' '+i,date,time:data.get('due'),parent:course.id};
  });
  const count=studentState.series.length;
  $('#series-save').textContent='Create '+count+' assignment'+(count===1?'':'s');
  $('#series-save').disabled=!count || !base;
}
document.addEventListener('change',e=>{
  if (e.target.closest('#weekly-form') && e.target.name==='dates') {
    studentState.choices.set(e.target.value,e.target.checked);
    renumberWeekly();
  }
});
document.addEventListener('input',e=>{
  if (e.target.closest('#weekly-form') && e.target.name!=='dates') previewWeekly();
});
document.addEventListener('submit',async e=>{
  if(e.target.id==='academic-break-form'){
    e.preventDefault();
    const data=new FormData(e.target),annual=data.has('annual');
    if(!annual&&data.get('end')<data.get('start'))return studentProblem(new Error('Choose an end date on or after the start date.'));
    const breaks=[...(dataFor(byId(workspaceAppearanceId)).breaks||[])],editing=Number.isInteger(studentState?.editBreak)?studentState.editBreak:-1;
    const item={title:data.get('title').trim(),start:data.get('start'),end:data.get('end'),...(annual?{annual:true}:{})};
    if(editing>=0)breaks[editing]=item;else breaks.push(item);
    try{await saveAppearance(currentTheme(),{breaks});studentDialog().close();render();showSaveToast(editing>=0?'Academic break updated.':'Academic break saved.')}catch(error){studentProblem(error)}
    return;
  }
  if (!['weekly-form','goal-form'].includes(e.target.id)) return;
  e.preventDefault();
  const state=studentState,submit=e.target.querySelector('button');
  submit.disabled=true;
  try {
    if (e.target.id==='goal-form') {
      await saveAppearance(currentTheme(),{creditsGoal:Number(e.target.elements.goal.value) || null});
      if (state===studentState && studentDialog().open) studentDialog().close();
      if (view==='Analytics') render();
      showSaveToast('Target updated.');
    } else {
      const term=state.course.parent,rows=state.series;
      if (!rows.length) return;
      const {added}=await api('/semester-import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({term,rows})});
      if (studentState===state) studentDialog().close();
      await load();
      if ($('#module-details').open && openModuleId===state.course.id) moduleDetails(state.course.id);
      showSaveToast(added+' assignments created.');
    }
  } catch(error){studentProblem(error);}
  finally {submit.disabled=false;}
});
document.addEventListener('click',async e=>{
  const button=e.target.closest('button');
  if (!button || button.disabled) return;
  const d=button.dataset;
  if ('textStyle' in d) button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'));
  if ('degreeTarget' in d) return editDegreeGoal();
  if ('calendarBreaks' in d) return manageAcademicBreaks();
  if ('editBreak' in d) return manageAcademicBreaks(Number(d.editBreak));
  if ('cancelBreakEdit' in d) return manageAcademicBreaks();
  if ('removeBreak' in d) { const breaks=[...(dataFor(byId(workspaceAppearanceId)).breaks||[])]; breaks.splice(Number(d.removeBreak),1); saveAppearance(currentTheme(),{breaks}).then(()=>{manageAcademicBreaks();showSaveToast('Break removed.')}).catch(studentProblem); return; }
  if (d.planCourse) {edit({type:'study',parent:d.planCourse,date:today});return;}
  if (d.weekly) return weeklyAssignments(d.weekly);
  if ('layoutToday' in d) return customizeToday();
  if ('resetLayout' in d) {studentState.layout=dashboardChoice(true);return drawLayout();}
  if (d.grip) return boardDestination(button);
  if ('place' in d) return movePanel(d.key,Number(d.place));
  if (d.boardToggle) {
    const {hidden,order}=studentState.layout,key=d.boardToggle;
    if(hidden.includes(key)) hidden.splice(hidden.indexOf(key),1);
    else if (hidden.length===order.length-1) return studentProblem('Keep at least one board visible.');
    else hidden.push(key);
    $('#student-error').textContent='';
    button.setAttribute('aria-checked',String(!hidden.includes(key)));
    studentPanel().querySelector('.board-key strong').textContent=(order.length-hidden.length)+' visible';
  }
  if ('saveLayout' in d) {
    const state=studentState;
    if (state.layout.hidden.length===state.layout.order.length) return studentProblem('Keep at least one board visible.');
    button.disabled=true;
    try {
      await saveAppearance(currentTheme(),{layout:state.layout});
      if (state===studentState) studentDialog().close();
      render();showSaveToast('Layout saved.');
    } catch(error){studentProblem(error);button.disabled=false;}
  }
});

function updateGradingControls() {
  const format=$('#fields [name=format]')?.value;
  const simple=passOnly(format);
  const graded=$('#graded-module'),status=$('#module-outcome');
  if (!graded || !status) return;
  graded.hidden=simple;
  status.hidden=!simple;
  for (const control of graded.querySelectorAll('input,select')) control.disabled=simple;
  status.querySelector('select').disabled=!simple;
  if (!simple) {
    const india=$('#fields [name=gradeScale]').value==='india';
    $('#module-btu-grade select').disabled=india;
    $('#module-india-grade input').disabled=!india;
  }
}
function styleDeskEditor(record){
  const root=$('#fields');
  const icons={semester:'University',module:'University',assessment:'Calendar',class:'Timetable',note:'Notes',diary:'Diary',profile:'account',study:'clock',gradeComponent:'University'};
  $('#form-symbol').innerHTML=deskIcon(icons[record.type] || shareIcon(record.type));
  editor.dataset.kind=record.type;
  // Retain original controls, validation and event listeners when grouping related fields.
  const group=(names,legend='')=>{
    const rows=names.map(name=>Array.from(root.children).find(child=>child.querySelector('[name="'+name+'"]'))).filter(Boolean);
    if (!rows.length) return;
    const block=document.createElement(legend?'fieldset':'div');
    block.className='form-pair';
    if (legend) block.innerHTML='<legend>'+legend+'</legend>';
    rows[0].before(block);
    for(const row of new Set(rows)) block.append(row);
  };
  if(record.type==='module' && $('#graded-module')){
    group(['moduleCode','credits']);
    group(['weekday','time'],'Weekly assignments');
    updateGradingControls();
  }
  if(record.type==='class'){
    group(['format','weekday']);
    group(['time','end_time'],'Berlin time');
  }
  if(['study','assignment','assessment','task'].includes(record.type)) group(['date','time']);
  if(record.type==='study') group(['duration','actual']);
  if(record.type==='profile') group(['first','last']);
  if(record.type==='revision') group(['date','confidence']);
  if(record.type==='projectTask') group(['date','format']);
}
