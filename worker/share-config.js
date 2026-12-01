const shareGroups=[
  ['Notes',['note']],['Tables',['table']],['Projects',['project','projectTask']],
  ['University',['semester','module','assignment','assessment','class']],
  ['Personal tasks',['task']],['Study plan',['study','revision']],['Habits',['habit']]
];
const shareRecordKinds=shareGroups.flatMap(([,kinds])=>kinds).filter(kind=>kind!=='table');
const shareEditorKinds=new Set(['module','project','assignment','assessment','class','projectTask','task','note']);
