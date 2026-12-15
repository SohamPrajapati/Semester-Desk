const demoWorkspace='semester-desk-sample';
const demoStateKey='semester-desk-sample-v1';
const demoId=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

function sampleWorkspace(date) {
  const relative=n=>shift(date,n);
  const year=Number(date.slice(0,4)), monthNumber=Number(date.slice(5,7));
  const winter=n=>'Winter '+n+'/'+String(n+1).slice(-2);
  const semesterName=monthNumber<4?winter(year-1):monthNumber<10?'Summer '+year:winter(year);
  const previousName=monthNumber<4?'Summer '+(year-1):monthNumber<10?winter(year-1):'Summer '+year;
  const weekday=n=>String(utc(relative(n)).getUTCDay());
  const record=(id,type,title,extras={})=>({id:demoId(id),type,title,repeat:'none',...extras});
  const body=value=>JSON.stringify(value);
  const noteBody=(heading,paragraph,...checks)=>body([
    {tag:'h2',children:[heading]},
    {tag:'p',children:[paragraph]},
    ...(checks.length?[{tag:'ul',children:checks.map((item,index)=>({tag:'li',children:[
      {tag:'check',checked:index===0},item
    ]}))}]:[])
  ]);
  const moduleBody=(credits,code,grade=null)=>body({credits,code,grade,scale:'btu',include:true});
  const term=demoId(10), database=demoId(12), networks=demoId(13), design=demoId(14), project=demoId(41);
  const plan=demoId(45), test=demoId(46), resourceTable=demoId(70), researchTable=demoId(76);
  const morning=(Number(berlinClock.format(new Date()).slice(0,2))<8?'09:30':'12:30');
  const records=[
    {id:workspaceProfileId,type:'profile',title:'Profile',body:body({first:'Jordan',last:'Lee'})},
    {id:workspaceAppearanceId,type:'appearance',title:'Appearance',body:body({theme:'indigo',lightTheme:'indigo'})},
    record(10,'semester',semesterName),
    record(11,'semester',previousName),
    record(12,'module','Database Systems',{parent:term,format:'MCA',weekday:'4',time:'18:00',body:moduleBody(6,'CS204')}),
    record(13,'module','Computer Networks',{parent:term,format:'MAP',body:moduleBody(6,'CS216')}),
    record(14,'module','Interaction Design',{parent:term,format:'Seminar',body:body({credits:5,code:'UX201',scale:'btu',grade:null,include:false,outcome:'pass'})}),
    record(15,'module','Programming Foundations',{parent:demoId(11),format:'MAP',body:moduleBody(6,'CS101',1.7)}),
    record(20,'class','Database Systems',{parent:database,weekday:weekday(0),time:morning,end_time:morning==='09:30'?'11:00':'14:00',format:'Lecture',location:'Room C.12'}),
    record(21,'class','Computer Networks',{parent:networks,weekday:weekday(1),time:'10:00',end_time:'11:30',format:'Lab',location:'Lab 2'}),
    record(22,'class','Interaction Design',{parent:design,weekday:weekday(3),time:'14:30',end_time:'16:00',format:'Seminar',location:'Studio 4'}),
    record(30,'assignment','SQL joins worksheet',{parent:database,date,time:'18:00',body:body({estimate:40})}),
    record(31,'assignment','Usability test plan',{parent:design,date:relative(4),time:'17:00',body:body({estimate:75})}),
    record(32,'assignment','Subnetting practice',{parent:networks,date:relative(2),time:'20:00',body:body({estimate:50})}),
    record(33,'assessment','In-class quiz 1',{parent:database,date:relative(-1),time:'10:00',body:body({result:{kind:'weighted',score:null,weight:25}})}),
    record(34,'assessment','Final exam',{parent:networks,date:relative(1),time:'09:00',location:'Exam hall',body:body({result:{kind:'map',scale:'btu',grade:null}})}),
    record(35,'assessment','In-class quiz 2',{parent:database,date:relative(6),time:'11:30',body:body({result:{kind:'weighted',score:null,weight:25}})}),
    record(41,'project','Campus Room Finder',{parent:design,body:body({phases:[{id:plan,title:'Research and design'},{id:test,title:'Prototype and test'}]})}),
    record(42,'projectTask','Interview two students',{parent:project,format:'done',date:relative(-2),body:body({phase:plan,estimate:45})}),
    record(43,'projectTask','Build the search prototype',{parent:project,format:'doing',date:relative(2),body:body({phase:test,estimate:90})}),
    record(44,'projectTask','Write usability findings',{parent:project,format:'todo',date:relative(8),body:body({phase:test,estimate:45})}),
    record(50,'note','SQL revision notes',{parent:database,body:noteBody('Joins and indexes','Start with the expected rows. Then check the query plan before adding an index.','Compare inner and left joins','Run EXPLAIN on the slow query')}),
    record(51,'note','Room Finder research',{project_id:project,body:noteBody('Interview findings','Students want to see availability and accessibility in the search results.','Summarize common requests','Test the filters with a student')}),
    record(52,'diary','A quieter study routine',{date:relative(-1),body:noteBody('What worked','A short walk before studying helped me concentrate. Tomorrow I’ll start the lab report before lunch.')}),
    record(55,'task','Prepare for the database lab',{date,time:'16:00'}),
    record(56,'task','Plan tomorrow',{date,repeat:'daily'}),
    record(151,'study','Review packet diagrams',{parent:networks,date:relative(-1),time:'15:30',body:body({duration:55,actual:45})}),
    record(152,'revision','IP addressing',{parent:networks,date:relative(1),body:body({confidence:'High'})}),
    record(153,'revision','Subnet masks',{parent:networks,date:relative(1),body:body({confidence:'Medium'})}),
    record(57,'study','Practice subnetting',{parent:networks,date,time:'15:30',body:body({duration:35,reference:demoId(32)})}),
    record(58,'revision','Review SQL joins',{parent:database,date,body:body({confidence:'Low',reference:demoId(50)})}),
    record(59,'habit','Walk outside',{date:relative(-21),body:body({group:'Personal',mode:'daily',days:[0,1,2,3,4,5,6],goal:7,tracking:'minutes'})}),
    record(60,'habit','Review lecture notes',{date:relative(-21),body:body({group:'Study',mode:'daily',days:[0,1,2,3,4,5,6],goal:7,tracking:'check'})})
  ];
  const table={
    tables:[{id:resourceTable,title:'Study Resources'},{id:researchTable,title:'Room Finder Research'}],
    columns:[
      {id:demoId(71),table_id:resourceTable,title:'Link',kind:'url'},
      {id:demoId(72),table_id:resourceTable,title:'Topic',kind:'text'},
      {id:demoId(73),table_id:resourceTable,title:'Reviewed',kind:'checkbox'},
      {id:demoId(77),table_id:researchTable,title:'Project',kind:'project'},
      {id:demoId(78),table_id:researchTable,title:'Finding',kind:'text'}
    ],
    rows:[
      {id:demoId(74),table_id:resourceTable,title:'PostgreSQL tutorial'},
      {id:demoId(75),table_id:resourceTable,title:'MDN HTTP overview'},
      {id:demoId(79),table_id:researchTable,title:'Student interviews'}
    ],
    cells:[
      [74,71,'https://www.postgresql.org/docs/current/tutorial.html'],[74,72,'Databases'],[74,73,'true'],
      [75,71,'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview'],[75,72,'Networks']
    ].map(([row,column,value])=>({table_id:resourceTable,row_id:demoId(row),column_id:demoId(column),value})).concat([
      {table_id:researchTable,row_id:demoId(79),column_id:demoId(77),value:project},
      {table_id:researchTable,row_id:demoId(79),column_id:demoId(78),value:'Show accessibility and room availability together.'}
    ]),
    views:[]
  };
  return {
    records,table,listLayouts:{note:{order:[],pinned:[demoId(50)]}},
    completions:[
      {record_id:demoId(59),occurrence:relative(-1),minutes:20},
      {record_id:demoId(60),occurrence:relative(-1)}
    ],
    reminderMinutes:0
  };
}

function sampleShares() {
  const note=demoId(91), project=demoId(92), phase=demoId(94);
  const incoming=[
    {share_id:demoId(81),sender_id:demoId(83),sender_name:'Maya Chen',type:'note',title:'Exam review outline',permission:'viewer'},
    {share_id:demoId(85),sender_id:demoId(84),sender_name:'Alex Rivera',type:'note',title:demoData.sharedNote?.title || 'Lab planning',permission:'editor'},
    {share_id:demoId(82),sender_id:demoId(84),sender_name:'Alex Rivera',type:'project',title:'Accessibility Review',permission:'viewer'}
  ];
  const sharedProject=demoData.sharedProject || {
    root:{id:project,type:'project',title:incoming[2].title,body:JSON.stringify({phases:[{id:phase,title:'Audit'}]})},
    permission:'editor',details:true,
    items:[{id:demoId(93),parent:project,type:'projectTask',title:'Check keyboard navigation',format:'doing',body:JSON.stringify({phase,estimate:30})}]
  };
  const task=sharedProject.items[0];
  Object.assign(incoming[2],{root_id:project,permission:'editor',title:sharedProject.root.title,child_type:task.type,
    child_id:task.id,child_title:task.title,child_parent:project,child_format:task.format,date:task.date});
  incoming.push({share_id:demoId(87),sender_id:demoId(83),sender_name:'Maya Chen',type:'module',title:'Web Engineering',
    root_id:demoId(88),format:'MCA',permission:'viewer',child_id:demoId(89),child_type:'assignment',child_title:'Prototype hand-in',
    child_parent:demoId(88),date:shift(today,3),time:'15:00'});
  const incomingModule=incoming.at(-1);
  return {
    incoming,
    previews:{
      [demoId(85)]:demoData.sharedNote || {id:demoId(86),title:'Lab planning',body:JSON.stringify([{tag:'p',children:['Choose a dataset and review our lab results together.']}]),permission:'editor'},
      [demoId(81)]:{id:note,title:incoming[0].title,body:JSON.stringify([{tag:'p',children:['Review the core vocabulary, then solve one past-paper question without notes.']}]),permission:'viewer'},
      [demoId(82)]:sharedProject,
      [demoId(87)]:{root:{id:demoId(88),type:'module',title:incomingModule.title,format:'MCA'},
        items:[{id:demoId(89),type:'assignment',title:incomingModule.child_title,parent:demoId(88),date:incomingModule.date,time:'15:00'}],
        details:true,permission:'viewer'}
    }
  };
}
