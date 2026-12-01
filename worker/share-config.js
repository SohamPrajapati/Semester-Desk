const shareGroups=[
  ['Notes',['note']],['Tables',['table']],['Projects',['project','projectTask']],
  ['University',['semester','module','assignment','assessment','class']],
  ['Personal tasks',['task']],['Study plan',['study','revision']],['Habits',['habit']]
];
const shareRecordKinds=shareGroups.flatMap(([,kinds])=>kinds).filter(kind=>kind!=='table');
const shareEditorKinds=new Set(['module','project','assignment','assessment','class','projectTask','task','note']);
const shareBundleTypes=new Set(['semester','module','project']);
const academicCopySections=[
  ['modules','Module details',['module']],
  ['deadlines','Assignments and assessments',['assignment','assessment']],
  ['classes','Timetable',['class']],
  ['projects','Projects and tasks',['project','projectTask']],
  ['notes','Linked notes',['note']],
  ['study','Study and revision',['study','revision']]
];
const academicCopySection=type=>academicCopySections.find(([, , types])=>types.includes(type))?.[0];
