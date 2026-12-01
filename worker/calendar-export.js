const berlinCalendarTimezone = [
  'BEGIN:VTIMEZONE','TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT','DTSTART:19960331T020000','TZOFFSETFROM:+0100','TZOFFSETTO:+0200',
  'TZNAME:CEST','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU','END:DAYLIGHT',
  'BEGIN:STANDARD','DTSTART:19961027T030000','TZOFFSETFROM:+0200','TZOFFSETTO:+0100',
  'TZNAME:CET','RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU','END:STANDARD',
  'END:VTIMEZONE'
];

function calendarText(value) {
  return String(value).replaceAll('\\','\\\\').replace(/\r\n|\r|\n/g,'\\n')
    .replaceAll(',','\\,').replaceAll(';','\\;');
}

function foldCalendarLine(line) {
  const encoder=new TextEncoder();
  const parts=[];
  let section='',size=0;
  for (const character of line) {
    const bytes=encoder.encode(character).length;
    if (size+bytes>75) {
      parts.push(section);
      section=' ';
      size=1;
    }
    section+=character;
    size+=bytes;
  }
  parts.push(section);
  return parts.join('\r\n');
}

function calendarStamp(instant) {
  return instant.toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
}

function monthCalendarFile(monthKey, generatedAt=new Date(), alarmMinutes=0) {
  const start=monthKey+'-01';
  const next=utc(start);
  next.setUTCMonth(next.getUTCMonth()+1);
  const end=next.toISOString().slice(0,10);
  const stamp=calendarStamp(generatedAt);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Semester Desk//Schedule Export//EN','CALSCALE:GREGORIAN'];
  const events=[];
  for (let date=start;date<end;date=shift(date,1)) {
    for (const record of itemsOn(date)) {
      const day=date.replaceAll('-','');
      const timed=Boolean(record.time);
      const startLine=timed ? 'DTSTART;TZID=Europe/Berlin:'+day+'T'+record.time.replace(':','')+'00' : 'DTSTART;VALUE=DATE:'+day;
      const recurring = record.repeat==='daily' || record.repeat==='weekly';
      const uid=record.id+(recurring?'-'+day:'')+'@semester-desk';
      const kind=label[record.type];
      const linked=byId(record.parent)?.title;
      events.push(
        'BEGIN:VEVENT','UID:'+calendarText(uid),'DTSTAMP:'+stamp,startLine,
        'SUMMARY:'+calendarText(record.title),
        'DESCRIPTION:'+calendarText(linked ? kind+' · '+linked : kind)
      );
      if (record.type==='study' && dataFor(record).duration) events.push('DURATION:PT'+dataFor(record).duration+'M');
      if (record.location) events.push('LOCATION:'+calendarText(record.location));
      if (alarmMinutes && isReminderItem(record)) {
        const trigger=timed ? 'TRIGGER:-PT'+alarmMinutes+'M'
          : 'TRIGGER;VALUE=DATE-TIME:'+calendarStamp(new Date(reminderAt(record,date,alarmMinutes)));
        events.push('BEGIN:VALARM',trigger,'ACTION:DISPLAY','DESCRIPTION:'+calendarText(record.title),'END:VALARM');
      }
      events.push('END:VEVENT');
    }
  }
  return [...lines,...berlinCalendarTimezone,...events,'END:VCALENDAR'].map(foldCalendarLine).join('\r\n')+'\r\n';
}

function exportCalendarMonth(monthKey, alarmMinutes) {
  const url=URL.createObjectURL(new Blob([monthCalendarFile(monthKey,new Date(),alarmMinutes)],{type:'text/calendar;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='semester-desk-'+monthKey+'.ics';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
