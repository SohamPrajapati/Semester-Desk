const habitDays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const habitMonday = date => shift(date,-((utc(date).getUTCDay()+6)%7));
let habitWeek;
let habitMinutes=new Map();
function habitSettings(record) {
  try { return JSON.parse(record.body); } catch { return null; }
}
function openHabitActions(record) {
  if(!record) return;
  $('#habit-actions-title').textContent=record.title;
  $('#habit-actions-edit').dataset.edit=record.id;
  $('#habit-actions-delete').dataset.deleteHabit=record.id;
  $('#habit-actions').showModal();
}
function habitTitle(record) {
  if (workspaceOffline?.limited) return '<strong class="offline-habit-name">'+escape(record.title)+'</strong>';
  return '<button type="button" class="habit-name" data-manage-habit="'+record.id+'" aria-label="Manage '+escape(record.title)+
    '"><strong>'+escape(record.title)+'</strong></button>';
}
async function incrementHabitMinutes(button) {
  const id=button.dataset.habitMinutes,date=button.dataset.date;
  button.disabled=true;
  try {
    const response=await api('/habit-minutes',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,date})});
    const key=occurrenceKey(id,date);
    habitMinutes.set(key,response.minutes);
    completions.add(key);
    render();
    document.querySelector('[data-habit-minutes="'+id+'"][data-date="'+date+'"]')?.focus({preventScroll:true});
    notice.textContent='';
  } catch(error) {notice.textContent=error.message;}
  finally {button.disabled=false;}
}
function habitCheck(record,date) {
  const key=occurrenceKey(record.id,date);
  if (habitSettings(record)?.tracking==='minutes') {
    const minutes=habitMinutes.get(key) || 0;
    if (workspaceOffline?.limited) return '<span class="habit-minute">'+minutes+' min</span>';
    return '<button type="button" class="small habit-minute" data-habit-minutes="'+record.id+'" data-date="'+date+
      '" aria-label="'+escape('Add 10 minutes to '+record.title+' on '+dayLabel(date)+', '+minutes+' minutes logged')+'">'+minutes+' min</button>';
  }
  if (workspaceOffline?.limited) return '<span class="habit-readonly" role="img" aria-label="'+(completions.has(key)?'Done':'Not done')+
    '">'+(completions.has(key)?'✓':'·')+'</span>';
  return '<input class="check" type="checkbox" data-check="'+record.id+'" data-date="'+date+'" aria-label="Check in for '+
    escape(record.title+' on '+dayLabel(date))+'"'+(completions.has(key)?' checked':'')+'>';
}
function habitsView() {
  const dates=habitDays.map((_,i)=>shift(habitWeek || habitMonday(today),i));
  const groups=new Map([['Personal',[]],['Study',[]]]);
  for (const record of records) {
    if (record.type!=='habit' || record.date>dates[6]) continue;
    const config=habitSettings(record);
    if (!config?.days) continue;
    let logged=0, possible=0;
    const cells=dates.map((date,i)=>{
      const done=completions.has(occurrenceKey(record.id,date));
      if (!done && (date<record.date || !config.days.includes(i))) return '<td><span aria-label="Not scheduled">—</span></td>';
      possible++;
      if (date>today) return '<td><span aria-label="Future date">·</span></td>';
      if (done) logged++;
      const control=habitCheck(record,date);
      return '<td class="habit-day-cell" data-logged="'+String(done)+'">'+
        (config.tracking==='minutes' || workspaceOffline?.limited?control:'<label class="habit-day-toggle">'+control+
          '<span aria-hidden="true">'+(done?'✓':'·')+'</span></label>')+'</td>';
    }).join('');
    const rows=groups.get(config.group);
    if (!rows) continue;
    const cadence=config.mode==='daily'?'Daily':config.mode==='flexible'?config.goal+' days a week':
      config.days.map(day=>habitDays[day]).join(', ');
    rows.push('<tr><th scope="row">'+habitTitle(record)+'<small>'+escape(cadence)+'</small></th>'+cells+
      '<td class="habit-count">'+logged+' / '+Math.min(config.goal || possible,possible)+'</td></tr>');
  }
  const shared=sharedRecords('habit').filter(item=>item.date<=dates[6]).map(item=>{
    const settings=habitSettings(item);
    const days=settings?.days || [];
    return '<tr><th scope="row"><button class="habit-name"'+receivedAction(item)+'>'+escape(item.title)+'</button>'+sharedSignature(item)+'</th>'+
      dates.map((date,i)=>'<td title="Schedule only">'+(date>=item.date && days.includes(i)?'●':'—')+'</td>').join('')+
      '<td class="habit-count">Private</td></tr>';
  });
  if (shared.length) groups.set('Shared schedules',shared);
  const rows=Array.from(groups,([group,items])=>items.length?'<tbody><tr class="habit-row-group"><th scope="rowgroup" colspan="9">'+
    escape(group)+'</th></tr>'+items.join('')+'</tbody>':'').join('');
  return '<section class="panel habit-panel"><div class="filters habit-week"><button class="small" data-habit-shift="-1">Previous week</button><strong>'+
    escape(dayLabel(dates[0])+' – '+dayLabel(dates[6]))+'</strong><button class="small" data-habit-shift="1">Next week</button>'+
    '<button class="small" data-habit-shift="0">This week</button></div>'+
    (rows?'<div class="table-wrap habit-table-wrap"><table class="schedule habit-grid" aria-label="Weekly habit history"><thead><tr><th scope="col">Habit</th>'+
      habitDays.map((day,i)=>'<th scope="col">'+day+'<small>'+Number(dates[i].slice(8))+'</small></th>').join('')+
      '<th scope="col">Days done</th></tr></thead>'+rows+'</table></div>':
      '<p class="empty">There are no habits scheduled in this week.</p>')+'</section>';
}
function habitCheckIns() {
  const index=(utc(today).getUTCDay()+6)%7;
  const rows=records.filter(record=>record.type==='habit' && record.date<=today && habitSettings(record)?.days?.includes(index));
  return '<section class="panel today-board">'+todayBoardHeading('Habit check-ins','Habits','data-view="Habits"','Habits')+
    ['Personal','Study'].map(group=>{
      const lines=rows.filter(record=>habitSettings(record).group===group).map(record=>{
        const config=habitSettings(record);
        const cadence=config.mode==='daily'?'Every day':config.mode==='flexible'?config.goal+' days per week':
          config.days.map(day=>habitDays[day]).join(', ');
        const text='<span class="today-row-text">'+habitTitle(record)+'<small>'+escape(cadence)+'</small></span>';
        const key=occurrenceKey(record.id,today);
        const minutes=habitMinutes.get(key) || 0;
        return '<div class="today-board-row today-habit-row">'+(config.tracking==='minutes'
          ?text+todayPill(minutes+' min',minutes?'done':'')+
            (workspaceOffline?.limited?'':'<button type="button" class="desk-link" data-habit-minutes="'+record.id+'" data-date="'+today+
            '" aria-label="Add 10 minutes to '+escape(record.title)+'">+10 min</button>')
          :habitCheck(record,today)+text)+'</div>';
      }).join('');
      return '<p class="today-group">'+group+'</p>'+(lines || '<p class="empty">No scheduled habits.</p>');
    }).join('')+'</section>';
}
function habitFields(record) {
  const config=habitSettings(record) || {group:'Personal',mode:'daily',goal:3,days:[]};
  return field('date','Start date',record.date || today,'date',true)+
    (record.id ? '<p class="hint">Tracking: '+(config.tracking==='minutes'?'Minutes':'Check off')+'</p>' :
    select('habitTracking','Tracking','check',[['check','Check off'],['minutes','Minutes (+10 per tap)']]))+
    select('habitGroup','Group',config.group,[['Personal','Personal'],['Study','Study']])+
    select('habitMode','Schedule',config.mode,[['daily','Every day'],['custom','Custom weekdays'],['flexible','Flexible weekly goal']])+
    '<fieldset id="habit-days"'+(config.mode==='custom'?'':' hidden disabled')+'><legend>Choose weekdays</legend><div class="habit-days">'+
    habitDays.map((day,i)=>'<label><input name="habitDay" type="checkbox" value="'+i+'"'+(config.days.includes(i)?' checked':'')+'>'+day+'</label>').join('')+
    '</div></fieldset><div id="habit-goal"'+(config.mode==='flexible'?'':' hidden')+'>'+
    '<label>Days per week<input name="habitGoal" type="number" min="1" max="7" value="'+Number(config.goal || 3)+'"></label></div>';
}
function habitPayload(payload,form) {
  const days=payload.habitMode==='custom' ? new FormData(form).getAll('habitDay').map(Number) : [0,1,2,3,4,5,6];
  if (!days.length) throw new Error('Select at least one weekday.');
  return JSON.stringify({tracking:payload.habitTracking || habitSettings(payload)?.tracking || 'check',group:payload.habitGroup,mode:payload.habitMode,days,goal:payload.habitMode==='flexible' ? Number(payload.habitGoal) : days.length});
}
