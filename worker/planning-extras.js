const workspaceProfileId='00000000-0000-4000-8000-000000000001';
const workspaceAppearanceId='00000000-0000-4000-8000-000000000002';
const gradeSteps=['1.0','1.3','1.7','2.0','2.3','2.7','3.0','3.3','3.7','4.0','5.0'];
const dataFor = record => {
  try { return JSON.parse(record?.body) || {}; } catch { return {}; }
};
const estimatedTypes=['assignment','projectTask'];
const linkedModuleFields = record => select('parent','Module',record.parent || '',optionsFor(modules(),'No module'));
const numberField=(name,title,value,min,max,step=1,required=false)=>'<label>'+title+'<input name="'+name+'" type="number" min="'+min+'" max="'+max+
  '" step="'+step+'" value="'+escape(value)+'"'+(required?' required':'')+'></label>';
const planMinutes = minutes => (minutes>=60?Math.floor(minutes/60)+' h ':'')+(minutes%60||minutes===0?minutes%60+' min':'').trim();
let focusEnd=0,focusRemaining=0,focusOriginal=0,focusRecord;
function focusText(){
  const remaining=focusEnd ? Math.max(0,Math.ceil((focusEnd-Date.now())/1000)) : focusRemaining;
  if (focusEnd && remaining===0){focusEnd=0;focusRemaining=0;}
  $('#focus-time').textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
  $('#focus-toggle').textContent=focusEnd?'Pause':remaining>0&&remaining<focusOriginal?'Resume':'Start';
  return remaining;
}
function showFocus(record){
  if(focusRecord!==record.id){
    focusRecord=record.id;
    focusOriginal=Math.max(1,Number(dataFor(record).duration)||25)*60;
    focusEnd=0;focusRemaining=focusOriginal;
  }
  $('#focus-shortcut').hidden=false;
  $('#focus-title').textContent=record.title;
  focusText();
  $('#focus-dialog').showModal();
}
function focusAction(id){
  if(id==='focus-close') $('#focus-dialog').close();
  if(id==='focus-reset'){focusEnd=0;focusRemaining=focusOriginal;}
  if(id==='focus-toggle'){
    const remains=focusText();
    if(focusEnd){focusEnd=0;focusRemaining=remains;}
    else focusEnd=Date.now()+(remains||focusOriginal)*1000;
  }
  if($('#focus-dialog').open) focusText();
}
function weeklyWorkload(date){
  const start=habitMonday(date),end=shift(start,6);
  const due=records.filter(r=>estimatedTypes.includes(r.type)&&r.date>=start&&r.date<=end&&liveDeadlineStatus(r)!=='Done');
  const planned=Array.from({length:7},(_,offset)=>shift(start,offset)).flatMap(day=>itemsOn(day))
    .filter(record=>record.type==='study').reduce((sum,record)=>sum+(dataFor(record).duration||0),0);
  const estimated=due.reduce((sum,r)=>sum+(liveEstimate(r)??0),0);
  const missing=due.filter(r=>liveEstimate(r)===null).length;
  const difference=estimated-planned;
  const coverage=!due.length?'No assignments or project tasks due':missing===due.length?'Add estimates to compare your workload':difference===0?'Scheduled time covers the estimates':planMinutes(Math.abs(difference)).trim()+(difference>0?' short against estimates':' extra against estimates');
  return '<section class="panel"><div class="section-head"><h2>Weekly workload</h2>'+
    (difference>0?'<button type="button" class="desk-link" data-new="study">Plan study time</button>':'')+
    '</div><p class="hint">'+escape(dayLabel(start)+' – '+dayLabel(end))+
    '</p><p><strong>'+escape(planMinutes(estimated).trim())+'</strong> estimated · <strong>'+escape(planMinutes(planned).trim())+
    '</strong> scheduled for study · '+escape(coverage)+'</p>'+(missing?'<p class="hint">'+missing+' deadlines have no work estimate.</p>':'')+'</section>';
}
function revisionView(){
  const reviews=records.filter(r=>r.type==='revision').concat(sharedRecords('revision')).sort((a,b)=>a.date.localeCompare(b.date));
  return '<section class="panel"><h2>Revision queue</h2>'+(reviews.length?
    reviews.map(record=>record.grant?receivedRow(record):'<div class="row"><div class="row-info"><strong>'+escape(record.title)+'</strong><small>'+
      escape([byId(record.parent)?.title,byId(dataFor(record).reference)?.title,dayLabel(record.date),dataFor(record).confidence+' confidence'].filter(Boolean).join(' · '))+
      '</small></div>'+editButton(record)+'</div>').join(''):'<p class="empty">Add a topic and choose when to review it.</p>')+'</section>';
}
function btuGradeField(name,title,value) {
  return select(name,title,value==null?'':Number(value).toFixed(1),
    [['','No numeric grade / pass-fail'],...gradeSteps.map(step=>[step,step+(step==='5.0'?' · fail':'')])]);
}
function gradeResult(grade,failed,scale) {
  return {grade,failed:failed===true || (scale==='btu' && grade===5)};
}
function betterGrade(left,right,scale) {
  if (left.failed!==right.failed) return !left.failed;
  if (left.grade==null) return false;
  return right.grade==null || (scale==='btu'?left.grade<right.grade:left.grade>right.grade);
}
const passOnly=format=>format==='Lab' || format==='Seminar';
function moduleGradeResult(module) {
  const settings=dataFor(module);
  if (passOnly(module.format)) return {grade:null,failed:settings.outcome==='fail',passed:settings.outcome==='pass'};
  const scale=settings.scale || 'btu';
  const reported=gradeResult(settings.grade ?? null,settings.failed,scale);
  if (module?.format!=='MAP') return reported;
  const exams=records.filter(record=>record.type==='assessment' && record.parent===module.id)
    .map(record=>dataFor(record).result)
    .filter(result=>result?.kind==='map' && result.scale===scale)
    .map(result=>gradeResult(result.grade,result.failed,scale));
  return [reported,...exams].filter(result=>result.grade!=null || result.failed)
    .reduce((best,item)=>!best || betterGrade(item,best,scale)?item:best,null) ?? reported;
}
function failedGradeField(name,checked) {
  return '<label class="optional-grades"><input type="checkbox" name="'+name+'"'+(checked?' checked':'')+'> Failed</label>';
}
function gradeOptions(record){
  const result=dataFor(record);
  const india=result.scale==='india';
  return '<label>Module code (optional)<input name="moduleCode" maxlength="40" value="'+escape(result.code)+'" placeholder="e.g. CS210"></label>'+
    numberField('credits','Credits',result.credits??'',0,180,.5)+
    select('format','Module type',record.format || 'MAP',[['MAP','MAP · Final exam'],['MCA','MCA · Tests'],['Lab','Laboratory · Pass / fail'],['Seminar','Seminar · Pass / fail'],['Other','Other']])+
    '<div id="module-outcome">'+select('outcome','Result',result.outcome || 'pending',[['pending','Pending'],['pass','Pass'],['fail','Fail']])+
    '<small>BTU · Earn credits on pass · Excluded from GPA</small></div><div id="graded-module">'+
    select('gradeScale','Grading system',result.scale||'btu',[['btu','BTU Cottbus'],['india','India · 10-point']])+
    '<div id="module-reported-grade">'+
    '<div id="module-btu-grade"'+(india?' hidden':'')+'>'+
    btuGradeField('gradeBTU','Reported module grade',india?null:result.grade)+'</div>'+
    '<div id="module-india-grade"'+(india?'':' hidden')+'>'+
    numberField('gradeIndia','Reported grade points',india?(result.grade??''):'',0,10,.01)+'</div></div>'+
    failedGradeField('moduleFailed',result.failed)+

    '<label class="optional-grades"><input name="includeGrade" type="checkbox" aria-describedby="grade-average-help"'+
    (result.include===false?'':' checked')+'>Count in grade averages</label>'+
    '<p id="grade-average-help" class="hint">Only passing grades with credits count toward GPA.</p></div>';
}
function assessmentFormat(record) {
  return record.assessmentFormat || byId(record.parent)?.format || 'Other';
}
function assessmentGradeFields(record) {
  const saved=dataFor(record).result;
  const format=assessmentFormat(record);
  if (passOnly(format)) return '';
  if (format==='MAP') {
    const scale=dataFor(byId(record.parent)).scale || 'btu';
    const grade=saved?.kind==='map' && saved.scale===scale ? saved.grade : null;
    return '<fieldset class="assessment-result"><legend>Final exam result</legend>'+
      (scale==='india'?numberField('examPoints','Grade points (out of 10)',grade??'',0,10,.01):
        btuGradeField('examGrade','BTU grade',grade))+failedGradeField('examFailed',saved?.failed)+
      '<p class="hint">You can save the date now and enter the result later.</p></fieldset>';
  }
  const score=saved?.kind==='weighted'?saved:{};
  return '<fieldset class="assessment-result"><legend>Result and weight</legend>'+
    '<div class="assessment-fields">'+numberField('score','Score (%)',score.score??'',0,100,.01)+
      numberField('weight','Module weight (%)',score.weight??'',.01,100,.01)+'</div>'+
    '<p class="hint">Enter the score and its share of the module result when available.</p></fieldset>';
}
function assessmentCaption(record) {
  if (passOnly(assessmentFormat(record))) return '';
  const result=dataFor(record).result;
  if (result?.kind==='map' && result.grade!=null) return result.scale==='india'
    ? result.grade+' / 10':'Grade '+Number(result.grade).toFixed(1);
  if (result?.kind==='weighted') return [
    result.score!=null?result.score+'% earned':'',
    result.weight!=null?result.weight+'% module weight':''
  ].filter(Boolean).join(' · ');
  return '';
}
function creditResults(items,scale,forAverage=false,includePlanned=false) {
  const best=new Map();
  const names=new Map();
  const normalized=value=>value?.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase() || '';
  for (const module of items) {
    const settings=dataFor(module);
    const code=normalized(settings.code);
    if (!code || (settings.scale || 'btu')!==scale) continue;
    const name=normalized(module.title);
    const known=names.get(name);
    names.set(name,known===undefined || known===code?code:null);
  }
  for (const module of items) {
    const settings=dataFor(module);
    if ((settings.scale || 'btu')!==scale || (forAverage && settings.include===false) || !(settings.credits>0)) continue;
    const result={...moduleGradeResult(module),credits:settings.credits,
      term:semesterPeriod(byId(module.parent)?.title)?.start || ''};
    if (forAverage && passOnly(module.format)) continue;
    if (!includePlanned && (result.failed || result.grade==null && !result.passed)) continue;
    const name=normalized(module.title);
    const code=normalized(settings.code) || names.get(name);
    const key=code?'code:'+code:'name:'+name;
    const previous=best.get(key);
    if (!previous || betterGrade(result,previous,scale) || (result.grade===previous.grade && result.term>previous.term))
      best.set(key,result);
  }
  return [...best.values()];
}
function gradeAverage(items,scale) {
  const results=creditResults(items,scale,true);
  const credits=results.reduce((sum,result)=>sum+Math.round(result.credits*2),0);
  if (!credits) return '';
  const factor=scale==='btu'?10:100;
  const points=results.reduce((sum,result)=>sum+Math.round(result.grade*factor)*Math.round(result.credits*2),0);
  return ((scale==='btu'?Math.ceil(points/credits):Math.round(points/credits))/factor).toFixed(scale==='btu'?1:2);
}
function gradeMetrics(subjects,overall=false) {
  const scales=new Set(subjects.map(module=>dataFor(module).scale || 'btu'));
  const grades=[];
  const prefix=overall?'Overall':'Semester';
  if (!scales.size || scales.has('btu')) grades.push([prefix+' GPA (BTU)',gradeAverage(subjects,'btu') || '—']);
  if (scales.has('india')) grades.push([prefix+(overall?' CGPA (India)':' GPA (India)'),gradeAverage(subjects,'india') || '—']);
  return grades;
}
function moduleAssessmentSummary(module,assessments,legacy){
  const {grade,failed,passed}=moduleGradeResult(module);
  if (passOnly(module.format)) return '<div class="outcome-strip"><span>BTU · Pass / fail</span><button class="small" data-module-settings="'+module.id+'">'+(passed?'Passed':failed?'Failed':'Set result')+'</button></div>';
  const reported=grade==null?(failed?'<p class="assessment-summary">Failed</p>':''):'<p class="assessment-summary">Module grade <strong>'+
    escape(dataFor(module).scale==='india'?grade+' / 10':Number(grade).toFixed(1))+'</strong>'+(failed?' · Failed':'')+'</p>';
  if (module.format==='MAP') return reported;
  const scores=[...assessments.map(record=>dataFor(record).result).filter(result=>result?.kind==='weighted'),
    ...legacy.map(dataFor)];
  const weight=scores.reduce((sum,score)=>sum+(score.weight || 0),0);
  const complete=scores.filter(score=>score.weight!=null && score.score!=null);
  const graded=complete.reduce((sum,score)=>sum+score.weight,0);
  const points=complete.reduce((sum,score)=>sum+score.weight*score.score,0);
  if (weight>100.00001) return reported+'<p class="assessment-summary">Assessment weights total '+Number(weight.toFixed(2))+'%. Check that they add up to 100%.</p>';
  return reported+(graded?'<p class="assessment-summary"><strong>'+Number((points/graded).toFixed(2))+'%</strong> weighted score · '+
    Number(graded.toFixed(2))+'% of the module graded</p>':'');
}
const appearanceDialog=()=>$('#appearance-dialog');
function currentTheme(){ return dataFor(byId(workspaceAppearanceId)).theme || 'system'; }
const themePairs={'aurora-light':'aurora-dark','meridian-light':'meridian-dark'};
const lightThemes=['indigo','forest',...Object.keys(themePairs)];
const pairedLightTheme=theme=>Object.keys(themePairs).find(light=>themePairs[light]===theme);
const isDarkTheme=theme=>(theme==='night' || theme==='solstice' || Boolean(pairedLightTheme(theme))) ||
  (theme==='system' && matchMedia('(prefers-color-scheme: dark)').matches);
let preferredLightTheme='indigo';
function applyTheme(){
  const theme=currentTheme();
  const savedLight=dataFor(byId(workspaceAppearanceId)).lightTheme;
  if (pairedLightTheme(theme)) preferredLightTheme=pairedLightTheme(theme);
  else if (lightThemes.includes(theme)) preferredLightTheme=theme;
  else preferredLightTheme=lightThemes.includes(savedLight)?savedLight:'indigo';
  document.documentElement.dataset.theme=theme;
  document.documentElement.dataset.accent=dataFor(byId(workspaceAppearanceId)).accent || 'default';
  const dark=isDarkTheme(theme);
  const button=$('#theme-shortcut');
  const action=dark?'Switch to light theme':'Switch to dark theme';
  button.innerHTML=deskIcon(dark?'Today':'moon');
  button.setAttribute('aria-label',action);
  button.title=action;
  if (!button.hasAttribute('data-sync-disabled')) button.disabled=!ready;
}
async function saveAppearance(theme,changes={}) {
  const lightTheme=pairedLightTheme(theme) || (lightThemes.includes(theme)?theme:preferredLightTheme);
  const setting={id:workspaceAppearanceId,type:'appearance',title:'Appearance',body:JSON.stringify({...dataFor(byId(workspaceAppearanceId)),theme,lightTheme,...changes})};
  await api('/record',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(setting)});
  records=records.filter(record=>record.id!==workspaceAppearanceId).concat(setting);
  applyTheme();
}
function openAppearance(){
  const dialog=appearanceDialog();
  const root=document.documentElement;
  const active=currentTheme();
  const themes=[['system','System'],['indigo','Indigo'],['forest','Forest'],['night','Night'],['aurora-light','Aurora Light'],['aurora-dark','Aurora Dark'],['meridian-light','Meridian Light'],['meridian-dark','Meridian Dark'],['solstice','Solstice']];
  const currentAccent=root.dataset.accent || 'default';
  root.dataset.accent='default';
  const styles=getComputedStyle(root);
  // Sample the actual theme tokens synchronously before the next paint.
  $('#theme-gallery').innerHTML=themes.map(([key,title])=>{
    root.dataset.theme=key;
    const tokens='color-scheme:'+styles.colorScheme+';'+['paper','canvas','green','highlight','ink','line'].map(name=>'--tile-'+name+':'+styles.getPropertyValue('--'+name)).join(';');
    return '<label class="theme-tile"><input type="radio" name="theme" value="'+key+'"'+(active===key?' checked':'')+'>'+
      '<span class="theme-mini" aria-hidden="true" style="'+tokens+'"><i></i><b>Aa</b><em></em></span>'+
      '<span>'+title+'</span></label>';
  }).join('');
  root.dataset.theme=active;
  root.dataset.accent=currentAccent;
  $('#accent-gallery').innerHTML=['default','lagoon','rose','iris','gold','blue'].map(key=>
    '<label data-accent="'+key+'"><input type="radio" name="accent" value="'+key+'"'+(key===currentAccent?' checked':'')+'><span></span>'+key+'</label>').join('');
  dialog.querySelector('form').onchange=e=>{if(['theme','accent'].includes(e.target.name)) root.dataset[e.target.name]=e.target.value;};
  dialog.onclose=()=>applyTheme();
  dialog.querySelector('input:checked').autofocus=true;
  $('#appearance-error').textContent='';
  dialog.showModal();
}
function updateAvatar(){
  const profile=dataFor(byId(workspaceProfileId));
  const names=[profile.first,profile.last].filter(Boolean);
  const initials=names.map(name=>Array.from(name.normalize())[0].toLocaleUpperCase()).join('');
  document.querySelectorAll('.desk-avatar').forEach(avatar=>{
    if (profile.avatar) {
      const image=new Image();
      image.src=profile.avatar;
      image.alt='';
      avatar.replaceChildren(image);
    } else if(initials) avatar.textContent=initials;
    else avatar.innerHTML=deskIcon('account');
  });
  document.querySelectorAll('.profile-name').forEach(name=>name.textContent=names.join(' ') || 'Profile');
}
async function profileAvatar(form,record) {
  const file=form.elements.avatarFile.files[0];
  if (!file) return form.elements.removeAvatar?.checked?'':dataFor(record).avatar || '';
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>12*1024*1024)
    throw Error('Choose a JPEG, PNG or WebP image under 12 MB.');
  const source=URL.createObjectURL(file);
  const photo=new Image();
  photo.src=source;
  try {
    await photo.decode().catch(()=>{throw Error('This photo could not be opened.');});
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=160;
    const {naturalWidth:width,naturalHeight:height}=photo;
    const size=Math.min(width,height);
    const context=canvas.getContext('2d',{alpha:false});
    context.fillStyle='#ffffff';
    context.fillRect(0,0,160,160);
    context.drawImage(photo,(width-size)/2,(height-size)/2,size,size,0,0,160,160);
    return canvas.toDataURL('image/jpeg',.78);
  } finally {URL.revokeObjectURL(source);}
}
function phaseField(phase) {
  return '<div class="phase-field"><input aria-label="Phase name" maxlength="100" data-phase-id="'+escape(phase.id)+
    '" value="'+escape(phase.title)+'" required><button type="button" class="small" data-remove-phase-field>Remove</button></div>';
}
function extraFields(record){
  const data=dataFor(record);
  if(record.type==='module') return gradeOptions(record);
  if(record.type==='profile') return membershipLine()+'<div class="profile-photo-field"><span class="desk-avatar" aria-hidden="true"></span>'+
    '<div><label>Profile photo<input type="file" name="avatarFile" accept="image/jpeg,image/png,image/webp"></label>'+
    (data.avatar?'<label><input type="checkbox" name="removeAvatar"> Remove current photo</label>':'')+'</div></div>'+
    field('first','First name',data.first,'text',true)+field('last','Last name',data.last)+
    (accountEmail?'<div class="profile-email"><small>Email address</small><strong>'+escape(accountEmail)+
      '</strong><a href="/account">Change email</a></div>':'');
  const reference=(type,title,choices)=>select('reference',title,data.reference || '',optionsFor(records.filter(item=>choices.includes(item.type)),'No linked '+type));
  if(record.type==='study') return linkedModuleFields(record)+select('reference','Related deadline',data.reference || '',optionsFor(records.filter(item=>['assignment','assessment','projectTask'].includes(item.type)&&(!record.parent||item.parent===record.parent)),'No linked deadline'))+field('date','First study date',record.date||selected,'date',true)+
    field('time','Start time (Berlin)',record.time||'15:00','time',true)+numberField('duration','Planned minutes',data.duration??45,5,720,1,true)+
    '<fieldset class="study-repeat"><legend>Repeat this block</legend><label class="study-repeat-toggle"><input type="checkbox" name="repeatStudy"'+(data.days?.length?' checked':'')+'> Weekly on selected days</label><div class="study-days">'+weekdays.map(([day,name])=>'<label><input type="checkbox" name="studyDay" value="'+day+'"'+(data.days?.includes(Number(day))?' checked':'')+'>'+name.slice(0,3)+'</label>').join('')+'</div>'+field('until','Repeat until (optional)',data.until||'','date')+'</fieldset>'+
    numberField('actual','Minutes studied (optional)',data.actual??'',0,1440)+'<p class="hint">The block appears on Calendar and Today. Log minutes after studying to update Analytics.</p>';
  if(record.type==='revision') return linkedModuleFields(record)+reference('note','Linked note',['note'])+field('date','Next review',record.date||today,'date',true)+
    select('confidence','Confidence',data.confidence||'Low',['Low','Medium','High'].map(item=>[item,item]));
  if(record.type==='gradeComponent') return numberField('score','Score earned (%)',data.score??'',0,100,.01,true)+
    numberField('weight','Share of final score (%)',data.weight??'',.01,100,.01,true);
  if(record.type==='project') {
    const phases=projectPhases(record);
    return '<fieldset class="phase-editor"><legend>Phases</legend><p class="hint">Group related tasks. Removing a phase moves its tasks to Unassigned.</p>'+
      '<div id="phase-fields">'+phases.map(phaseField).join('')+'</div><button type="button" class="small" data-add-phase-field'+
      (phases.length>=30?' disabled':'')+'>+ Add phase</button></fieldset>';
  }
  if(record.type==='projectTask') return select('phase','Phase',record.phase || data.phase || '',
    [['','Unassigned'],...projectPhases(record.sharedProject || byId(record.parent)).map(({id,title})=>[id,title])])+
    numberField('estimate','Work estimate (minutes)',data.estimate??'',0,10080);
  if(estimatedTypes.includes(record.type)) return numberField('estimate','Work estimate (minutes)',data.estimate??'',0,10080);
  return '';
}
function extraPayload(payload,form){
  const number=value=>value==='' || value==null ? null : Number(value);
  const type=payload.type;
  if(type==='profile') return JSON.stringify({first:payload.first,last:payload.last,avatar:payload.avatar});
  if(type==='study') { const days=payload.repeatStudy==='on'?form.querySelectorAll('[name=studyDay]:checked'):[]; const selectedDays=Array.from(days,input=>Number(input.value)); if(payload.repeatStudy==='on'&&!selectedDays.length)throw Error('Choose at least one weekday.'); if(payload.repeatStudy==='on'&&payload.until&&payload.until<payload.date)throw Error('Choose a repeat end date on or after the first study date.'); return JSON.stringify({duration:Number(payload.duration),actual:number(payload.actual),reference:payload.reference||null,...(selectedDays.length?{days:selectedDays}:{}),...(payload.until?{until:payload.until}:{})}); }
  if(type==='revision') return JSON.stringify({confidence:payload.confidence,reference:payload.reference || null});
  if(type==='gradeComponent') return JSON.stringify({score:Number(payload.score),weight:Number(payload.weight)});
  if(type==='assessment') {
    const format=assessmentFormat(payload);
    if(passOnly(format)) return JSON.stringify({estimate:null,result:null});
    const scale=dataFor(byId(payload.parent)).scale || 'btu';
    const result=format==='MAP'?{kind:'map',scale,grade:number(scale==='india'?payload.examPoints:payload.examGrade),...(payload.examFailed==='on'?{failed:true}:{})}
      : {kind:'weighted',score:number(payload.score),weight:number(payload.weight)};
    return JSON.stringify({estimate:dataFor(payload).estimate ?? null,result});
  }
  if(type==='module' && passOnly(payload.format)) return JSON.stringify({credits:number(payload.credits),scale:'btu',grade:null,include:false,
    outcome:payload.outcome || 'pending',code:payload.moduleCode?.trim() || ''});
  if(type==='module') return JSON.stringify({credits:number(payload.credits),scale:payload.gradeScale,
    grade:number(payload.gradeScale==='india'?payload.gradeIndia:payload.gradeBTU),include:payload.includeGrade==='on',
    ...(payload.moduleFailed==='on'?{failed:true}:{}),code:payload.moduleCode?.trim() || ''});
  if(type==='project') {
    const phases=Array.from(form.querySelectorAll('[data-phase-id]'),input=>({id:input.dataset.phaseId,title:input.value.trim()}));
    if (phases.some(phase=>!phase.title)) throw Error('Enter a name for every phase.');
    if (new Set(phases.map(phase=>phase.title.toLowerCase())).size!==phases.length) throw Error('Give each phase a different name.');
    return JSON.stringify({phases});
  }
  if(type==='projectTask') return JSON.stringify({estimate:number(payload.estimate),phase:payload.phase || null});
  if(estimatedTypes.includes(type)) return JSON.stringify({estimate:number(payload.estimate)});
  return payload.body;
}
