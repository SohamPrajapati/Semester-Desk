// Derive all insights from the member's own workspace, including offline snapshots.
function editDegreeGoal(){
  studentOpen('degree','Degree target');
  studentPanel().innerHTML='<form id="goal-form">'+numberField('goal','Total degree ECTS',dataFor(byId(workspaceAppearanceId)).creditsGoal || '',1,1000,.5)+
    '<button class="primary" data-goal-save>Save target</button></form><small>All semesters · Clear the value to remove your target.</small>';
}
const insightPercent=(value,total)=>total?Math.min(100,Math.round(100*value/total)):0;
function completedCourse(course) {
  const result=moduleGradeResult(course);
  return result.passed || (!result.failed && result.grade!=null);
}
function creditSum(courses,scale,planned=false){
  return creditResults(courses,scale,false,planned).reduce((sum,m)=>sum+m.credits,0);
}
function insightRing(value,total,unit,caption,tone=''){
  const percent=insightPercent(value,total);
  return '<div class="credit-visual '+tone+'"><div class="insight-ring" style="--pct:'+percent+'%" aria-hidden="true"><b>'+(total?percent+'%':'—')+'</b></div>'+
    '<div><small>'+caption+'</small><strong>'+value+(total?' / '+total:'')+' '+unit+'</strong>'+
    '<small>'+(total?Math.max(0,total-value)+' left':'No target')+'</small></div></div>';
}
function insightMetric(icon,caption,main,detail,style=''){
  return '<div class="insight-metric '+style+'"><span>'+deskIcon(icon)+caption+'</span><strong>'+escape(main)+'</strong><small>'+escape(detail)+'</small></div>';
}
function comingWeek(items){
  const days=Array.from({length:7},(_,i)=>{
    const date=shift(today,i),onDay=items.filter(r=>r.date===date);
    const exams=onDay.filter(r=>r.type==='assessment').length;
    return {date,exams,due:onDay.length-exams,total:onDay.length};
  });
  const peak=Math.max(1,...days.map(d=>d.total));
  const bars=days.map(({date,exams,due,total},i)=>{
    const hint=dayLabel(date)+' · '+due+' assignments · '+exams+' assessments';
    return '<button class="day-load" data-open-date="'+date+'" title="'+escape(hint)+'" aria-label="'+escape(hint)+'">'+
      '<span class="load-track"><b>'+total+'</b><i style="height:'+insightPercent(exams,peak)*.76+'%"></i><i style="height:'+insightPercent(due,peak)*.76+'%"></i></span>'+
      '<small>'+(i?utc(date).toLocaleDateString('en-GB',{weekday:'short',timeZone:'UTC'}):'Today')+'</small><strong>'+Number(date.slice(8))+'</strong></button>';
  }).join('');
  return '<section class="panel load-card"><div class="section-head"><h2>Next 7 days</h2><button class="desk-link" data-view="Calendar">Calendar</button></div>'+
    '<div class="insight-legend"><span>Open assignments</span><span>Assessments</span></div><div class="week-chart">'+bars+'</div></section>';
}
function nextActions(owned,term){
  const list=owned.filter(r=>(r.type==='assignment' && liveDeadlineStatus(r)!=='Done') ||
    (r.type==='assessment' && (r.date>=today || pastAssessmentState(r)==='grade-needed')))
    .sort((a,b)=>a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'));
  const line=r=>{
    const past=r.date<today,grade=past && r.type==='assessment';
    const due=grade?'Add grade':past?'Overdue':r.date===today?'Today':r.date===shift(today,1)?'Tomorrow':shortDay(r.date);
    const action=grade?'data-add-grade="'+r.id+'"':'data-jump-module="'+r.parent+'" data-module-item="'+r.id+'"';
    return '<button class="insight-action" '+action+'><span class="card-icon">'+deskIcon(r.type==='assignment'?'Deadlines':'University')+'</span>'+
      '<span><strong>'+escape(r.title)+'</strong><small>'+escape(byId(r.parent)?.title)+'</small></span><em class="'+(past?'late':'')+'">'+due+'</em></button>';
  };
  return '<section class="panel"><div class="section-head"><h2>Needs attention</h2><button class="desk-link" data-insight-deadlines="'+escape(term)+'">Deadlines</button></div>'+
    (list.length?list.slice(0,4).map(line).join(''):'<p class="empty">No outstanding deadlines</p>')+'</section>';
}
function timeBreakdown(courses,blocks,all){
  const rows=courses.map(m=>{
    const sessions=blocks.filter(r=>r.parent===m.id);
    const logged=sessions.filter(r=>r.date<=today && dataFor(r).actual!=null);
    const actual=logged.reduce((sum,r)=>sum+dataFor(r).actual,0);
    const planned=sessions.reduce((sum,r)=>sum+(dataFor(r).duration || 0),0);
    const period=semesterPeriod(byId(m.parent)?.title);
    const active=period && period.start<=today && today<period.end && !completedCourse(m);
    const stale=active && sessions.some(r=>r.date<=shift(today,-14)) && !logged.some(r=>r.date>=shift(today,-13) && dataFor(r).actual>0);
    return {m,logged,actual,planned,stale};
  }).sort((a,b)=>b.actual-a.actual || b.planned-a.planned);
  const max=Math.max(1,...rows.flatMap(r=>[r.planned,r.actual]));
  return '<section class="panel time-board"><div class="section-head"><h2>Study time by module</h2><div class="insight-legend"><span>Logged</span><span>Planned</span></div></div>'+
    rows.map(({m,logged,actual,planned,stale})=>'<div class="time-line"><button class="desk-link" data-module-details="'+m.id+'">'+escape(m.title)+
      (all?'<small>'+escape(byId(m.parent)?.title)+'</small>':'')+'</button>'+
      '<div class="paired-bars"><span style="width:'+insightPercent(actual,max)+'%"></span><span style="width:'+insightPercent(planned,max)+'%"></span></div>'+
      '<div class="time-totals"><strong>'+(logged.length?studyTime(actual):'No log')+'</strong><small>'+(planned?studyTime(planned)+' planned':'No blocks')+'</small>'+
      (stale?'<small class="attention">No log in 14 days</small>':'')+'</div>'+
      '<button class="small" data-plan-course="'+m.id+'" aria-label="Plan study block for '+escape(m.title)+'">+ Block</button></div>').join('')+'</section>';
}
function semesterComparison(terms,courses){
  if (terms.length<2) return '';
  const row=({term,label})=>{
    const group=courses.filter(m=>m.parent===term.id);
    const grades=gradeMetrics(group).map(([name,value])=>value==='—'?'':name.replace('Semester ','')+' '+value).filter(Boolean);
    return '<button class="compare-term" data-choose-term="'+term.id+'"><strong>'+escape(label)+'</strong><span>'+
      group.filter(completedCourse).length+' / '+group.length+' modules</span><small>'+escape(grades.join(' · ') || 'No GPA')+'</small>'+deskIcon('chevron')+'</button>';
  };
  return '<section class="panel semester-compare"><h2>Semester comparison</h2>'+terms.map(row).join('')+'</section>';
}
function analyticsView(){
  const terms=semesterChoices();
  if (!terms.length) return '<section class="panel empty"><h2>Study analytics</h2><p>Add your semester and modules to see progress.</p><button class="small" data-view="University">Open University</button></section>';
  const all=filters.universitySemester==='all';
  const term=all?'all':terms.find(t=>t.term.id===filters.universitySemester)?.term.id || selectedSemester(null);
  const courses=modules().filter(m=>all || m.parent===term);
  const uniqueCourses=new Map();
  for (const module of courses) {
    const settings=dataFor(module);
    const key=(settings.code || module.title).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
    const current=uniqueCourses.get(key);
    if (!current || betterGrade(moduleGradeResult(module),moduleGradeResult(current),settings.scale || 'btu')) uniqueCourses.set(key,module);
  }
  const passedCourses=[...uniqueCourses.values()].filter(completedCourse);
  const ids=new Set(courses.map(m=>m.id));
  const owned=records.filter(r=>ids.has(r.parent));
  const assignments=owned.filter(r=>r.type==='assignment');
  const done=assignments.filter(r=>liveDeadlineStatus(r)==='Done').length;
  const late=assignments.filter(r=>liveDeadlineStatus(r)==='Overdue').length;
  const blocks=owned.filter(r=>r.type==='study');
  const logged=blocks.filter(r=>r.date<=today && dataFor(r).actual!=null);
  const minutes=logged.reduce((sum,r)=>sum+dataFor(r).actual,0);
  const grade=gradeMetrics(courses,all);
  const goal=dataFor(byId(workspaceAppearanceId)).creditsGoal;
  const header='<div class="insight-heading"><div><button class="desk-link" data-view="University">'+deskIcon('University')+' University</button><h1>Study analytics</h1></div>'+
    semesterPicker('universitySemester',term,'Semester','all')+'</div>';
  if (!courses.length) return header+'<section class="panel empty"><p>No modules in this semester</p><button class="small" data-view="University">Open University</button></section>';
  const metrics=grade.map(([caption,value])=>insightMetric('University',caption,value,value==='—'?'No graded credits':'Weighted by credits')).join('')+
    insightMetric('check','Modules passed',passedCourses.length+' / '+uniqueCourses.size,passedCourses.filter(m=>passOnly(m.format)).length+' pass / fail','sea')+
    insightMetric('Deadlines','Assignments',done+' / '+assignments.length,late?late+' overdue':(assignments.length-done)+' remaining','sun')+
    insightMetric('clock','Study time',logged.length?studyTime(minutes):'—',logged.length+' of '+blocks.length+' blocks logged','iris');
  const rings=['btu','india'].map(scale=>!courses.some(m=>(dataFor(m).scale || 'btu')===scale)?'':
    insightRing(creditSum(courses,scale),creditSum(courses,scale,true),scale==='btu'?'ECTS':'credits',all?'All semesters':'This semester')).join('');
  const degree=modules().some(m=>dataFor(m).scale!=='india')?'<div class="degree-block">'+
    insightRing(creditSum(modules(),'btu'),goal,'ECTS','Degree · All semesters','sea')+
    '<button class="desk-link" data-degree-target>'+deskIcon('pencil')+(goal?'Edit target':'Set target')+'</button></div>':'';
  return header+'<div class="insights"><div class="insight-metrics">'+metrics+'</div><div class="insight-grid"><section class="panel credits-card"><h2>Credits earned</h2>'+
    rings+degree+'</section>'+comingWeek([...assignments.filter(r=>liveDeadlineStatus(r)!=='Done'),...owned.filter(r=>r.type==='assessment')])+
    nextActions(owned,term)+'</div>'+timeBreakdown(courses,blocks,all)+(all?semesterComparison(terms,courses):'')+'</div>';
}
document.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button || button.disabled) return;
  if(button.dataset.chooseTerm){
    filters.universitySemester=button.dataset.chooseTerm;render();window.scrollTo(0,0);
  }
  if(button.dataset.insightDeadlines){
    filters.deadlineSemester=button.dataset.insightDeadlines==='all'?'':button.dataset.insightDeadlines;
    for(const key of Object.keys(deadlineOptions)) delete deadlineOptions[key];
    deadlineLayout='table';navigateWorkspace('Deadlines');
  }
});
