// Canonical names are shared by the client, the preference API and backup validation.
// "Mod" follows the device when the same account switches between Mac and PC.
const shortcutCatalog=[
  ['workspace','Workspace',[
    ['guide','Keyboard shortcuts','?'],
    ['search','Search workspace','Mod+K'],
    ['quick','Quick add','Q'],
    ['settings','Account & settings',','],
    ['inbox','Notifications','I'],
    ['theme','Switch light / dark theme','L'],['appearance','Choose a theme','G L'],
    ['sync','Sync status','Y'],
    ['trash','Recycle bin','G X'],
    ['timer','Open active focus timer','G F'],
    ['find','Search this page','/','Notes, Tables, Deadlines or Sharing'],
    ['create','Use the page’s Add button','A','When an Add button is available']
  ]],
  ['go','Go to',[
    ['Today','Today','G T'],['tasks','All personal tasks','G A'],
    ['Calendar','Calendar','G C'],['Timetable','Timetable','G W'],
    ['Deadlines','Deadlines','G D'],['Habits','Habits','G H'],
    ['Revision','Revision','G R'],['University','University','G U'],['Analytics','Study analytics',''],
    ['Projects','Projects','G P'],['Notes','Notes','G N'],
    ['Tables','Tables','G B'],['Diary','Private diary','G J'],['Sharing','Sharing','G S']
  ]],
  ['new','Create',[
    ['task','Personal task','N T'],['assignment','Assignment','N A','Requires a module'],
    ['study','Study block','N S'],['note','Note','N N'],
    ['project','Project','N P'],['projectTask','Project task','N K','In an open project'],
    ['semester','Semester','N E'],['module','Module','N M','Requires a semester'],
    ['class','Class','N C','Requires a module'],['assessment','Assessment or exam','N X','In an open module'],
    ['habit','Habit','N H'],['revision','Review topic','N R'],
    ['table','Table','N B','In Tables'],['diary','Diary entry','N J','In your unlocked diary']
  ]],
  ['plan','Plan & university',[
    ['previous','Previous period or entry','J','Calendar, Habits, Notes or Diary'],
    ['next','Next period or entry','K','Calendar, Habits, Notes or Diary'],
    ['current','Today or current week','T','Calendar or Habits'],
    ['month','Month view','M','Calendar'],['week','Week view or grid','W','Calendar or Timetable'],
    ['agenda','Agenda view','V A','Calendar or Timetable'],['check','Schedule check','V S','Calendar or Timetable'],
    ['upcoming','Upcoming deadlines','V U','Deadlines'],['deadlineTable','Deadline table','V D','Deadlines'],
    ['filters','Filters','F','Deadlines or Tables'],['columns','Choose columns','C','Deadlines or Tables'],
    ['import','Import semester','V I','University'],['simulate','Grade simulator','V G','In an open module']
  ]],
  ['work','Projects, library & sharing',[
    ['phases','Phases','V P','In an open project'],['board','Board','V B','In an open project'],
    ['tableView','Project table','V T','In an open project'],['timeline','Timeline','V L','In an open project'],
    ['row','Add row','R','In an editable table'],['column','Add column','N L','In an editable table'],
    ['savedView','Save as view','V V','In an editable table'],
    ['write','Focus editor','E','Editable note or diary entry'],
    ['pin','Pin or unpin','P','Selected note or diary entry'],['history','Version history','V H','Your open note'],
    ['comments','Comments','V C','In an opened shared item'],
    ['received','Shared with me','1','Sharing'],['compose','Share items','2','Sharing'],
    ['sent','Sent','3','Sharing'],['activity','Activity','4','Sharing']
  ]],
  ['editor','Writing & forms',[
    ['save','Save note or entry','Mod+S','While editing a note or diary entry'],
    ['submit','Save form','Mod+Enter','In the item editor'],
    ['bold','Bold','Mod+B'],['italic','Italic','Mod+I'],['underline','Underline','Mod+U'],
    ['insertOrderedList','Numbered list','Mod+Shift+7'],['insertUnorderedList','Bullet list','Mod+Shift+8'],
    ['checklist','Checklist','Mod+Shift+9'],['heading','Heading','Mod+Shift+1'],
    ['subheading','Subheading','Mod+Shift+2'],['normal','Normal text','Mod+Shift+0']
  ]]
].flatMap(([group,section,rows])=>rows.map(([id,label,keys,hint])=>({id,label,keys,hint,group,section})));
const shortcutDefaults=Object.fromEntries(shortcutCatalog.map(item=>[item.id,item.keys]));
const shortcutUsesText=keys=>Boolean(keys && !/^(Mod|Alt)\+/.test(keys));
function shortcutProblem(id,keys,bindings) {
  if (!keys) return '';
  if (!/^(?:[A-Z0-9][ ][A-Z0-9]|[?,/]|(?:(?:Mod|Alt)\+)?(?:Shift\+)?[A-Z0-9]|(?:Mod|Alt)\+(?:Shift\+)?Enter)$/.test(keys))
    return 'Choose a letter, number or supported key combination.';
  if (shortcutUsesText(keys) && shortcutCatalog.find(item=>item.id===id)?.group==='editor')
    return 'Use Ctrl, Command or Alt with a key while writing.';
  if (/^Mod\+(?:[0-9ACDEFGHJLNOPQRTVWXZY]|Shift\+[ABCDGHJMNOPQRTVWXZY])$/.test(keys) ||
      /^Alt\+(?:Shift\+)?(?:[DF]|Enter)$/.test(keys))
    return 'That combination is reserved by the browser or system.';
  const conflict=shortcutCatalog.find(item=>{
    if (item.id===id) return false;
    const other=bindings[item.id] ?? item.keys;
    return other && (other===keys || other.startsWith(keys+' ') || keys.startsWith(other+' '));
  });
  return conflict?'Already used by “'+conflict.label+'”. Change that shortcut first.':'';
}
function validShortcutPreferences(data){
  if (!data || typeof data.letters!=='boolean' || !data.bindings || typeof data.bindings!=='object' || Array.isArray(data.bindings)) return false;
  return Object.entries(data.bindings).every(([id,keys])=>Object.hasOwn(shortcutDefaults,id) &&
    typeof keys==='string' && keys.length<=16 && !shortcutProblem(id,keys,data.bindings));
}
