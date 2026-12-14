// Signed-in members can discuss ideas without publishing workspace identities.
async function showIdeas(id=0,before=0){
  const state=studentOpen('ideas','Feedback & ideas');
  state.idea=id;
  const result=await api('/feedback?id='+id+(before?'&before='+before:''));
  if (state!==studentState) return;
  const {topic,posts,admin,more}=result;
  const card=(row,detail=false)=>'<article class="idea-card"><div class="section-head"><small>'+escape(row.mine?'You · '+row.author:row.author)+' · '+
    escape(new Date(row.posted*1000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))+'</small>'+
    (row.closed?'<span class="desk-chip">Resolved</span>':'')+'</div><p>'+escape(row.message)+'</p><div class="idea-actions">'+
    (detail || row.parent?'':'<button type="button" class="desk-link" data-topic="'+row.id+'">'+deskIcon('comments')+' Discuss · '+row.replies+'</button>')+
    (detail && admin?'<button class="desk-link" data-resolve="'+(row.closed?'0':'1')+'">'+(row.closed?'Reopen':'Mark resolved')+'</button>':'')+
    (row.mine || admin?'<button class="desk-link" data-remove-post="'+row.id+'" data-thread="'+!row.parent+'">Delete</button>':'')+'</div></article>';
  studentPanel().innerHTML='<div class="section-head"><button type="button" class="desk-link" data-topic="0">'+(id?'← All ideas':'Community board')+'</button>'+
    '<button class="desk-link" data-topic="'+id+'">Refresh</button></div>'+(topic?card(topic,true):'')+
    (topic?.closed?'':'<form id="idea-form"><label>'+(id?'Join the discussion':'Suggest an improvement')+'<textarea name="message" rows="2" required maxlength="1200" placeholder="'+(id?'Write a reply…':'What would make studying easier?')+'"></textarea></label>'+
      '<div class="section-head"><small>'+(document.body.hasAttribute('data-demo')?'Demo only. Saved in this browser.':'Visible to all members under a nickname or admin label. Leave out personal details.')+'</small>'+
      '<button class="primary">'+(id?'Reply':'Post idea')+'</button></div></form>')+
    '<h3>'+(id?'Replies':'Ideas')+' · newest first</h3>'+(posts.map(r=>card(r)).join('') || '<p class="empty">'+(id?'No replies yet.':'No ideas yet.')+'</p>')+
    (more?'<button class="small" data-earlier="'+posts.at(-1).id+'">Older posts</button>':'');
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
  if (d.earlier) showIdeas(studentState.idea,Number(d.earlier)).catch(studentProblem);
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
function drawLayout(){
  const {order,hidden}=studentState.layout;
  studentPanel().innerHTML='<p class="hint">Choose what appears. The first five positions start on the left on wide screens. On phones, boards follow this list. Empty boards may be skipped.</p>'+
    order.map((key,i)=>'<div class="layout-item"><label><input type="checkbox" value="'+key+'"'+(hidden.includes(key)?'':' checked')+'>'+dashboardNames[key]+'</label>'+
      [-1,1].map(step=>'<button class="small" type="button" aria-label="Move '+dashboardNames[key]+(step>0?' down':' up')+'" data-move-board="'+key+'" data-step="'+step+'"'+
        (!order[i+step]?' disabled':'')+'>'+(step>0?'↓':'↑')+'</button>').join('')+'</div>').join('')+
    '<div class="dialog-actions"><button class="desk-link" data-reset-layout>Reset to default</button><button class="primary" data-save-layout>Save layout</button></div>';
}
function examPrep(record) {
  const days=Math.round((utc(record.date)-utc(today))/86400000);
  const topics=record.grant?[]:records.filter(r=>r.type==='revision' && r.parent && r.parent===record.parent);
  const confident=topics.filter(row=>dataFor(row).confidence==='High').length;
  return [days>1?'In '+days+' days':'',topics.length?confident+'/'+topics.length+' topics at high confidence':''].filter(Boolean).join(' · ');
}
function studyTime(value){
  return [value>=60?Math.floor(value/60)+'h':'',value%60 || !value?value%60+'m':''].filter(Boolean).join(' ');
}
function showAnalytics(term=filters.universitySemester || selectedSemester(null) || 'all'){
  const state=studentOpen('analytics','Study analytics');
  state.term=term;
  const all=modules(),courses=all.filter(m=>term==='all' || m.parent===term);
  const earned=(items,scale)=>creditResults(items,scale).reduce((sum,m)=>sum+m.credits,0);
  const goal=dataFor(byId(workspaceAppearanceId)).creditsGoal;
  const degree=earned(all,'btu');
  const meter=(title,done,total,unit)=>'<div class="progress-summary"><div><strong>'+title+'</strong><span>'+done+' / '+total+' '+unit+'</span></div>'+
    '<progress aria-label="'+title+'" max="'+Math.max(total,1)+'" value="'+Math.min(total,done)+'"></progress><small>'+Math.max(0,total-done)+' '+unit+' remaining</small></div>';
  const terms=['btu','india'].map(scale=>{
    const group=courses.filter(m=>(dataFor(m).scale || 'btu')===scale);
    const total=creditResults(group,scale,false,true).reduce((sum,m)=>sum+m.credits,0);
    if (!total) return '';
    return meter(term==='all'?'All semesters':'Semester progress',earned(group,scale),total,scale==='btu'?'ECTS':'credits');
  }).join('');
  const blocks=records.filter(r=>r.type==='study');
  const breakdown=courses.map(m=>{
    const sessions=blocks.filter(r=>r.parent===m.id);
    const planned=sessions.reduce((sum,r)=>sum+(dataFor(r).duration || 0),0);
    const logged=sessions.filter(r=>r.date<=today && dataFor(r).actual>0);
    const actual=logged.reduce((sum,r)=>sum+dataFor(r).actual,0);
    const range=semesterPeriod(byId(m.parent)?.title);
    const grade=moduleGradeResult(m);
    const gap=range && range.start<=today && range.end>today && (grade.grade==null || grade.failed) && !logged.some(r=>r.date>=shift(today,-13));
    return {m,planned,actual,gap};
  });
  const max=Math.max(1,...breakdown.map(row=>row.actual));
  studentPanel().innerHTML=semesterPicker('analyticsSemester',term,'Semester','all')+
    '<section class="progress-group">'+(terms || '<p class="hint">Add credits and results to your modules to see progress.</p>')+
    (goal?meter('Degree · all semesters',degree,goal,'ECTS'):'')+
    '<small>Retakes count once. Enter a passing grade to earn credits.</small>'+
    '<details><summary>'+(goal?'Edit degree target':'Set a degree target')+'</summary><form id="goal-form">'+numberField('goal','Total degree ECTS',goal || '',1,1000,.5)+
    '<button class="small" data-goal-save>Save target</button></form></details></section>'+
    '<div class="section-head"><h3>Study by module</h3><strong>'+studyTime(breakdown.reduce((sum,r)=>sum+r.actual,0))+' logged</strong></div>'+
    '<p class="hint">Enter minutes studied in your calendar blocks. Planned time includes upcoming blocks.</p>'+
    breakdown.map(({m,planned,actual,gap})=>'<div class="course-time"><div><strong>'+escape(m.title)+'</strong><small>'+
      (term==='all'?escape(byId(m.parent)?.title)+' · ':'')+studyTime(actual)+' logged · '+studyTime(planned)+' planned</small>'+
      '<progress aria-label="Time relative to most studied module" max="'+max+'" value="'+actual+'"></progress>'+
      (gap?'<small class="attention">No time logged in 14 days</small>':'')+'</div><button class="small" data-plan-course="'+m.id+'">+ Block</button></div>').join('');
  workspaceOffline?.updateControls();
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
  if (e.target.name==='analyticsSemester') showAnalytics(e.target.value);
  if (e.target.closest('.layout-item')){
    studentState.layout.hidden=Array.from(studentPanel().querySelectorAll('input:not(:checked)'),el=>el.value);
  }
  if (e.target.closest('#weekly-form') && e.target.name==='dates') {
    studentState.choices.set(e.target.value,e.target.checked);
    renumberWeekly();
  }
});
document.addEventListener('input',e=>{
  if (e.target.closest('#weekly-form') && e.target.name!=='dates') previewWeekly();
});
document.addEventListener('submit',async e=>{
  if (!['weekly-form','goal-form'].includes(e.target.id)) return;
  e.preventDefault();
  const state=studentState,submit=e.target.querySelector('button');
  submit.disabled=true;
  try {
    if (e.target.id==='goal-form') {
      await saveAppearance(currentTheme(),{creditsGoal:Number(e.target.elements.goal.value) || null});
      if (state===studentState && studentDialog().open) showAnalytics(state.term);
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
  if ('analytics' in d) return showAnalytics();
  if (d.planCourse) {studentDialog().close();edit({type:'study',parent:d.planCourse,date:today});return;}
  if (d.weekly) return weeklyAssignments(d.weekly);
  if ('layoutToday' in d) return customizeToday();
  if ('resetLayout' in d) {studentState.layout=dashboardChoice(true);return drawLayout();}
  if (d.moveBoard) {
    const {order}=studentState.layout,index=order.indexOf(d.moveBoard),next=index+Number(d.step);
    [order[index],order[next]]=[order[next],order[index]];
    drawLayout();
    const same=$('[data-move-board="'+d.moveBoard+'"][data-step="'+d.step+'"]');
    (same.disabled?same.closest('.layout-item').querySelector('input'):same).focus();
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
