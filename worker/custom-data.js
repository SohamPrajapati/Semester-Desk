const customColumnKinds=[
  ['text','Text'],['url','URL'],['number','Number'],['date','Date'],['checkbox','Checkbox'],
  ['module','University module'],['project','Project'],['table','Row in another table']
];
let customData;
let customLoad;
let customError='';
let currentTable='';
let tableItem;
const tableViews=new Map();
const tableCollator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});

let tableDisplayScope='';
function readTableDisplay(key) {
  if (!tableDisplayScope) return null;
  try {return JSON.parse(localStorage.getItem(tableDisplayScope+key));}
  catch {return null;}
}
function writeTableDisplay(key,value) {
  if (!tableDisplayScope) return;
  try {
    if (value===null) localStorage.removeItem(tableDisplayScope+key);
    else localStorage.setItem(tableDisplayScope+key,JSON.stringify(value));
  } catch { /* Display choices still work for this visit if storage is unavailable. */ }
}
function initializeTableDisplay(workspace) {
  const scope=workspace?'semester-desk-table-display-v1:'+encodeURIComponent(workspace)+'/':'';
  if (scope===tableDisplayScope) return;
  tableDisplayScope=scope;
  tableViews.clear();
  const selected=readTableDisplay('selected');
  currentTable=typeof selected==='string'?selected:'';
  restoreDeadlineColumns(readTableDisplay('deadlines'));
}
function selectCustomTable(id) {
  if (currentTable===id) return;
  currentTable=id;
  writeTableDisplay('selected',id);
}
function tableDisplayOptions(saved) {
  const text=(value,limit)=>typeof value==='string'?value.slice(0,limit):'';
  const filters=saved?.columnFilters;
  return {
    query:text(saved?.query,250),sort:text(saved?.sort,36),order:saved?.order==='desc'?'desc':'asc',
    filter:text(saved?.filter,80),viewId:text(saved?.viewId,36),
    columnFilters:filters && typeof filters==='object' && !Array.isArray(filters)
      ?Object.fromEntries(Object.entries(filters).filter(([id,value])=>id.length===36 && typeof value==='string' && value.length<=180)):{},
    hiddenColumns:Array.isArray(saved?.hiddenColumns)?saved.hiddenColumns.filter(id=>typeof id==='string' && id.length===36):[]
  };
}
function rememberTableDisplay(id) {
  writeTableDisplay('table/'+id,customTableOptions(id));
}
function selectCustomTableView(id,saved) {
  const hiddenColumns=customTableOptions(id).hiddenColumns;
  tableViews.set(id,tableDisplayOptions({...saved?.options,viewId:saved?.id,hiddenColumns}));
  rememberTableDisplay(id);
}
function customFilterOptions(columns) {
  return columns.flatMap(column=>{
    if (column.kind==='checkbox') return [
      [column.id+':true',column.title+' checked'],[column.id+':false',column.title+' unchecked']
    ];
    if (!['table','module','project'].includes(column.kind)) return [];
    const linked=column.kind==='module'?modules():column.kind==='project'?projects():
      customData.rows.filter(row=>row.table_id===column.target_table);
    return [...linked].sort((a,b)=>tableCollator.compare(a.title,b.title))
      .map(item=>[column.id+':'+item.id,column.title+' · '+item.title]);
  });
}
function customTableView() {
  if (!customData && workspaceOffline?.limited) return '<section class="panel"><p class="offline-unavailable">No tables are saved on this device. Reconnect to open them.</p></section>';
  if (!customData) return '<section class="panel">'+(customError
    ? '<p class="error">'+escape(customError)+'</p><button class="small" data-custom-retry>Retry</button>'
    : '<p class="pending">Loading tables…</p>')+'</section>';
  const utilities='<div class="table-utilities"><button class="small" data-table-create="template">Use template</button><button class="small" data-table-create="csv">Import CSV</button></div>';
  const received=sharedLookup('table',currentTable) || (!customData.tables.length && sharedRecords('table')[0]);
  if (received) {selectCustomTable(received.id);return receivedTable(received);}
  if (!customData.tables.length) return '<section class="panel">'+(workspaceOffline?.limited?'':utilities)+
    '<p class="empty">'+(workspaceOffline?.limited?'No saved tables.':'Create a blank table, start with a template, or import a spreadsheet.')+'</p></section>';
  const selected=customData.tables.find(item=>item.id===currentTable) ?? customData.tables[0];
  if (shareData || !currentTable.startsWith('s-')) selectCustomTable(selected.id);
  const columns=customData.columns.filter(column=>column.table_id===selected.id);
  const saved=customData.views.filter(item=>item.table_id===selected.id);
  const viewOptions=customTableOptions(selected.id);
  const existingColumns=new Set(columns.map(column=>column.id));
  const filters=customFilterOptions(columns);
  const previous=JSON.stringify(viewOptions);
  if (viewOptions.viewId && !saved.some(item=>item.id===viewOptions.viewId)) viewOptions.viewId='';
  if (viewOptions.sort && viewOptions.sort!=='title' && !existingColumns.has(viewOptions.sort)) viewOptions.sort='';
  // Keep a linked filter when the record is temporarily omitted from an offline snapshot.
  if (!workspaceOffline?.limited && viewOptions.filter && !filters.some(([value])=>value===viewOptions.filter)) viewOptions.filter='';
  viewOptions.columnFilters=Object.fromEntries(Object.entries(viewOptions.columnFilters).filter(([id])=>existingColumns.has(id)));
  viewOptions.hiddenColumns=viewOptions.hiddenColumns.filter(id=>existingColumns.has(id));
  if (JSON.stringify(viewOptions)!==previous) rememberTableDisplay(selected.id);
  const activeOptions=Boolean(viewOptions.filter || viewOptions.sort || Object.keys(viewOptions.columnFilters || {}).length);
  return '<section class="panel table-main"><div class="table-title-row"><h2>'+deskIcon('Tables')+
    '<span>'+escape(selected.title)+'</span></h2><div class="table-actions"><button class="primary" data-custom-new="row" data-table="'+selected.id+'">Add row</button>'+
    '<details class="table-menu"><summary class="small" aria-label="Table actions">'+deskIcon('ellipsis')+'</summary>'+
      '<div class="table-menu-panel">'+utilities+
      '<button class="small" data-custom-new="column" data-table="'+selected.id+'">Add column</button>'+
      '<button class="small" data-share-table="'+selected.id+'">Share table</button>'+
      '<button class="small" data-custom-export>Export CSV</button>'+
      '<button class="small" data-custom-edit="table" data-id="'+selected.id+'">Rename table</button>'+
      '<button class="small table-delete" data-custom-delete-table="'+selected.id+'">Delete table</button></div></details></div></div>'+
    '<p class="hint table-help">Each row is one item. Select a cell to edit it.</p>'+
    '<div class="table-select-row">'+select('customTable','Table',selected.id,tableChoices())+
      select('customSavedView','Saved view',viewOptions.viewId || '',[['','All rows'],...saved.map(item=>[item.id,item.title])])+
      '<div class="table-view-actions"><button class="small" data-custom-new="view" data-table="'+selected.id+'">Save as view</button>'+
      (viewOptions.viewId?'<button class="small" data-custom-edit="view" data-id="'+viewOptions.viewId+'">Manage view</button>':'')+'</div></div>'+
    '<div class="table-search-row"><label class="desk-search">'+deskIcon('search')+
      '<span class="screen-reader">Search rows</span><input type="search" maxlength="250" id="custom-search" placeholder="Search rows" value="'+escape(viewOptions.query)+'"></label>'+
      '<button class="small table-options" type="button" data-toggle-table-filters aria-haspopup="dialog">'+
        deskIcon('filter')+' Filters'+(activeOptions?' <span class="desk-chip">Active</span>':'')+'</button></div>'+
    '<div class="table-columns"><button type="button" class="desk-link" data-table-column-visibility aria-haspopup="dialog">Columns</button></div>'+
    '<div id="custom-grid">'+customGrid(selected)+'</div></section>';
}
function customTableOptions(id) {
  if (!tableViews.has(id)) tableViews.set(id,tableDisplayOptions(readTableDisplay('table/'+id)));
  return tableViews.get(id);
}
function customValue(column,value) {
  if (column.kind==='checkbox') return value==='true'?'Yes':'No';
  if (!value) return '';
  if (column.kind==='module' || column.kind==='project') return byId(value)?.title ?? '';
  if (column.kind==='table') return customData.rows.find(row=>row.table_id===column.target_table && row.id===value)?.title ?? '';
  return value;
}
function tableColumnMatch(column,actual,expected) {
  if (column.kind==='checkbox') return (actual==='true')===(expected==='true');
  if (column.kind==='number') return actual!=null && actual!=='' && Number(actual)===Number(expected);
  if (['text','url'].includes(column.kind)) return Boolean(actual?.toLocaleLowerCase().includes(expected.toLocaleLowerCase()));
  return actual===expected;
}
function customRows(tableId) {
  const options=customTableOptions(tableId);
  const columns=customData.columns.filter(column=>column.table_id===tableId);
  const rows=arrangedList(customData.rows.filter(row=>row.table_id===tableId),'table:'+tableId);
  const byCell=new Map(customData.cells.filter(cell=>cell.table_id===tableId).map(cell=>[cell.row_id+'/'+cell.column_id,cell.value]));
  const value=(row,column)=>customValue(column,byCell.get(row.id+'/'+column.id));
  const query=options.query.trim().toLocaleLowerCase();
  const [field,expected]=options.filter.split(':');
  const column=columns.find(item=>item.id===field);
  const matches=row=>{
    if (!column) return true;
    const raw=byCell.get(row.id+'/'+field);
    return column.kind==='checkbox'?(raw==='true')===(expected==='true'):raw===expected;
  };
  const columnFilters=Object.entries(options.columnFilters || {}).map(([id,search])=>
    ({column:columns.find(item=>item.id===id),search})).filter(item=>item.column);
  const visible=rows.filter(row=>matches(row) && columnFilters.every(({column,search})=>
    tableColumnMatch(column,byCell.get(row.id+'/'+column.id),search)) && (!query || [row.title,...columns.map(column=>value(row,column))].some(text=>text.toLocaleLowerCase().includes(query))));
  const sortColumn=columns.find(column=>column.id===options.sort);
  if (options.sort==='title' || sortColumn) {
    visible.sort((a,b)=>{
      const left=sortColumn?value(a,sortColumn):a.title, right=sortColumn?value(b,sortColumn):b.title;
      if (left==='' || right==='') return Number(left==='')-Number(right==='');
      const compare=sortColumn?.kind==='number'?Number(left)-Number(right):tableCollator.compare(left,right);
      return options.order==='desc'?-compare:compare;
    });
  }
  return {columns,rows,visible,byCell,value};
}
function customGrid(selected) {
  const {columns:allColumns,rows,visible,byCell}=customRows(selected.id);
  const {hiddenColumns,columnFilters:conditions,sort}=customTableOptions(selected.id);
  const hidden=new Set(hiddenColumns);
  const columns=allColumns.filter(column=>!hidden.has(column.id));
  const empty=!rows.length?'Add a row to start using this table.':!visible.length?'No rows match this view.':'';
  const result=empty?'<p class="empty">'+empty+'</p>':'<p class="table-result-count">'+
    (visible.length===rows.length?rows.length:visible.length+' of '+rows.length)+(rows.length===1?' row':' rows')+'</p>';
  const header=(name,index)=>{
    const column=columns[index-1];
    if (!column) return escape(name);
    return '<div class="table-column-header"><span title="'+escape(name)+'">'+escape(name)+'</span><button type="button" class="small" data-table-column="'+
      column.id+'" aria-haspopup="dialog" aria-label="Options for '+escape(name)+'"'+
      (conditions[column.id]?' data-filtered="true"':'')+'>'+deskIcon('ellipsis')+'</button></div>';
  };
  const rowAction=workspaceOffline?.limited?[]:['Row actions'];
  const manualOrder=Boolean(rowAction.length && !sort && visible.length>1);
  const orderHint=sort && rowAction.length && rows.length>1?'<p class="hint table-order-hint">To drag rows, choose Row order in Filters.</p>':'';
  return result+orderHint+table(['Name',...columns.map(column=>column.title),...rowAction],visible.map(row=>[
    manualOrder?'<div class="table-row-title">'+listMoveHandle(row)+inlineTableCell(row,null,row.title)+'</div>':inlineTableCell(row,null,row.title),
    ...columns.map(column=>inlineTableCell(row,column,byCell.get(row.id+'/'+column.id))),
    ...(rowAction.length?['<button class="small" data-custom-edit="row" data-id="'+row.id+'" data-table="'+selected.id+
      '" aria-label="Row settings for '+escape(row.title)+'">Settings</button>']:[])
  ]),selected.title,header,visible.map(row=>row.id),manualOrder?'table:'+selected.id:'');
}
let tableDisplay;
function openTableDisplay(mode,id) {
  const table=customData?.tables.find(item=>item.id===currentTable);
  if (!table) return;
  const columns=customData.columns.filter(column=>column.table_id===table.id);
  const column=columns.find(item=>item.id===id);
  if (mode==='column' && !column) return;
  const options=customTableOptions(table.id);
  const dialog=$('#table-display');
  tableDisplay={mode,tableId:table.id,columnId:id};
  $('#table-display-title').textContent=mode==='filters'?'Table filters':mode==='columns'?'Table columns':'Filter '+column.title;
  $('#table-display-error').textContent='';
  $('#table-display-reset').hidden=mode==='columns';
  $('#table-display-reset').textContent=mode==='column'?'Clear this filter':'Clear filters';
  if (mode==='columns') {
    const hidden=new Set(options.hiddenColumns);
    $('#table-display-fields').innerHTML='<p class="hint">Name is always visible.</p><div class="deadline-columns">'+
      columns.map(item=>'<label><input type="checkbox" name="visible" value="'+item.id+'"'+(!hidden.has(item.id)?' checked':'')+'>'+
        escape(item.title)+'</label>').join('')+'</div>';
  } else if (mode==='column') {
    const value=options.columnFilters?.[column.id] || '';
    const choices=customFilterOptions([column]).map(([key,label])=>[key.slice(column.id.length+1),label]);
    const input=choices.length || ['module','project','table'].includes(column.kind)?
      select('columnFilter','Match',value,[['','Any value'],...choices]):
      field('columnFilter',['number','date'].includes(column.kind)?'Equals':'Contains',value,
        column.kind==='date'?'date':column.kind==='number'?'number':'text');
    $('#table-display-fields').innerHTML=input.replace('type="number"','type="number" step="any"')+'<button type="button" class="small" id="table-edit-column">'+deskIcon('pencil')+' Edit column</button>';
  } else {
    const matches=customFilterOptions(columns);
    $('#table-display-fields').innerHTML=
      (matches.length?select('customFilter','Match',options.filter,[['','All rows'],...matches]):'')+
      select('customSort','Sort by',options.sort,[['','Row order'],['title','Name'],...columns.map(item=>[item.id,item.title])])+
      select('customOrder','Order',options.order,[['asc','Ascending'],['desc','Descending']])+
      '<p class="hint">Use the menu beside a column name to filter that column.</p>';
  }
  dialog.showModal();
  workspaceOffline?.updateControls();
}
function closeTableDisplay() {$('#table-display').close();}
$('#table-display-cancel').onclick=closeTableDisplay;
$('#table-display').addEventListener('click',event=>{
  if (event.target.closest('#table-edit-column')) {
    closeTableDisplay();
    editCustomItem('column',tableDisplay.tableId,tableDisplay.columnId);
  }
});
function saveTableDisplay(reset=false,fields=null) {
  if (!tableDisplay || tableDisplay.tableId!==currentTable) return;
  const {mode,columnId}=tableDisplay;
  const options=customTableOptions(currentTable);
  if (mode==='columns') {
    if (!fields) return;
    const visible=new Set(fields.getAll('visible'));
    const ids=customData.columns.filter(column=>column.table_id===currentTable).map(column=>column.id);
    options.hiddenColumns=ids.filter(id=>!visible.has(id));
  } else if (mode==='column') {
    const key=columnId;
    const value=reset?'':String(fields.get('columnFilter') || '').trim().slice(0,180);
    const updated={...options.columnFilters};
    if (value) updated[key]=value;
    else delete updated[key];
    options.columnFilters=updated;
    if (options.filter.startsWith(key+':')) options.filter='';
  } else if (reset) {
    Object.assign(options,tableDisplayOptions({hiddenColumns:options.hiddenColumns}));
  } else {
    options.filter=String(fields.get('customFilter') || '');
    options.sort=String(fields.get('customSort') || '');
    options.order=String(fields.get('customOrder') || 'asc');
    const duplicate=options.filter.split(':')[0];
    if (duplicate && options.columnFilters?.[duplicate]) {
      options.columnFilters={...options.columnFilters};
      delete options.columnFilters[duplicate];
    }
  }
  if (mode==='column' || (mode==='filters' && !reset)) options.viewId='';
  rememberTableDisplay(currentTable);
  closeTableDisplay();
  render();
  const trigger=mode==='column'?'[data-table-column="'+columnId+'"]':
    mode==='columns'?'[data-table-column-visibility]':'[data-toggle-table-filters]';
  $(trigger)?.focus();
  if (mode==='columns') showSaveToast('Columns updated.');
}
$('#table-display form').addEventListener('submit',event=>{
  event.preventDefault();
  saveTableDisplay(false,new FormData(event.target));
});
$('#table-display-reset').onclick=()=>saveTableDisplay(true);
function csvTableField(value,numeric=false) {
  const text=numeric && value!=='' ? String(Number(value)) : value;
  const safe=!numeric && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? "'"+text : text;
  return '"'+safe.replaceAll('"','""')+'"';
}
function tableCSV(tableId) {
  const {columns,visible,value}=customRows(tableId);
  const headings=['Name',...columns.map(column=>column.title)].map(title=>csvTableField(title));
  const rows=visible.map(row=>[csvTableField(row.title),...columns.map(column=>csvTableField(value(row,column),column.kind==='number'))]);
  return '\uFEFF'+[headings,...rows].map(fields=>fields.join(',')).join('\r\n')+'\r\n';
}
function exportCustomTable() {
  const selected=customData.tables.find(item=>item.id===currentTable);
  if (!selected) return;
  const file=URL.createObjectURL(new Blob([tableCSV(selected.id)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=file;
  link.download=(selected.title.replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,80) || 'semester-desk-table')+'.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(file),10000);
}
function customCell(column,value) {
  if (column.kind==='checkbox') return value==='true'?'Yes':'No';
  if (!value) return '—';
  if (column.kind==='module') {
    const module=byId(value);
    return module ? '<button class="small custom-link" data-jump-module="'+module.id+'">'+escape(module.title)+'</button>' : '—';
  }
  if (column.kind==='project') {
    const project=byId(value);
    return project ? '<button class="small custom-link" data-jump-project="'+project.id+'">'+escape(project.title)+'</button>' : '—';
  }
  if (column.kind==='table') {
    const row=customData.rows.find(item=>item.id===value && item.table_id===column.target_table);
    return row ? '<button class="small custom-link" data-custom-jump="'+row.table_id+'" data-id="'+row.id+'">'+escape(row.title)+'</button>' : '—';
  }
  return escape(value);
}
async function loadCustomData() {
  if (workspaceOffline?.limited) {
    customData=workspaceOffline.savedTables || customData;
    if (view==='Tables' || (view==='Projects' && projectDetail)) render();
    return;
  }
  if (customLoad) return customLoad;
  customLoad=(async()=>{
    try {
      customData=await api('/custom-data');
      if (shareData) shareData.tables=customData.tables;
      customError='';
    } catch (error) {
      customError=error.message;
      if (view==='Tables') notice.textContent=customError;
    }
    if (view==='Tables' || (view==='Projects' && projectDetail)) render();
    if (view==='Tables' && linkedTableRow) {
      document.getElementById('table-row-'+linkedTableRow)?.scrollIntoView({block:'nearest'});
      linkedTableRow='';
    }
  })();
  try {await customLoad;}
  finally {customLoad=null;}
}
function customField(column,value='') {
  const name='value-'+column.id;
  const title=escape(column.title);
  if (column.kind==='checkbox') {
    return '<label class="custom-check"><input type="checkbox" name="'+name+'" value="true"'+(value==='true'?' checked':'')+'>'+title+'</label>';
  }
  if (column.kind==='url') return field(name,title,value,'url');
  if (column.kind==='number') {
    return '<label>'+title+'<input type="number" step="any" name="'+name+'" value="'+escape(value)+'"></label>';
  }
  if (column.kind==='text') {
    return '<label>'+title+'<textarea name="'+name+'" maxlength="4000" rows="2">'+escape(value)+'</textarea></label>';
  }
  if (column.kind==='date') return field(name,title,value,'date');
  const options=column.kind==='module'?modules():column.kind==='project'?projects():customData.rows.filter(row=>row.table_id===column.target_table);
  return select(name,title,value,optionsFor(options,'No link'));
}

function editCustomItem(entity,tableId,id) {
  const record=id ? customData?.[entity==='table'?'tables':entity==='column'?'columns':entity==='view'?'views':'rows']
    .find(item=>item.id===id && (entity==='table' || item.table_id===tableId)) : null;
  if (id && !record) return;
  tableItem={entity,id:id || crypto.randomUUID(),table_id:tableId,editing:Boolean(record)};
  const dialog=$('#custom-editor');
  $('#custom-form-title').textContent=(record?'Edit ':'Add ')+entity;
  $('#custom-error').textContent='';
  $('#custom-remove').hidden=!record;
  let fields=field('title','Name',record?.title,'text',true);
  if (entity==='column') {
    const targets=customData.tables.filter(item=>item.id!==tableId);
    fields+=record?(['text','url'].includes(record.kind)?select('kind','Column type',record.kind,[['text','Text'],['url','URL']]):
      '<p class="hint">'+escape(customColumnKinds.find(([key])=>key===record.kind)?.[1])+'</p>')
      : select('kind','Column type','text',targets.length?customColumnKinds:customColumnKinds.filter(([type])=>type!=='table'))
        +'<div id="custom-column-target" hidden>'+select('target_table','Related table','',optionsFor(targets,'Choose a table'))+'</div>';
  }
  if (entity==='row') {
    const values=new Map(customData.cells.filter(cell=>cell.table_id===tableId && cell.row_id===id).map(cell=>[cell.column_id,cell.value]));
    fields+=customData.columns.filter(column=>column.table_id===tableId).map(column=>customField(column,values.get(column.id))).join('');
  }
  $('#custom-fields').innerHTML=fields;
  dialog.showModal();
}

$('#custom-editor').addEventListener('change',event=>{
  if (event.target.name!=='kind') return;
  const target=$('#custom-column-target');
  if (!target) return;
  target.hidden=event.target.value!=='table';
  target.querySelector('select').required=!target.hidden;
});
$('#custom-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.submitter;
  const fields=Object.fromEntries(new FormData(event.target));
  const payload={...tableItem,...fields};
  if (payload.entity==='view') {
    const {query,sort,order,filter,columnFilters}=customTableOptions(payload.table_id);
    payload.options={query,sort,order,filter,...(columnFilters && Object.keys(columnFilters).length?{columnFilters}:{})};
  }
  if (payload.entity==='row') payload.values=Object.fromEntries(Object.entries(fields).filter(([key])=>key.startsWith('value-')).map(([key,value])=>[key.slice(6),value]));
  button.disabled=true;
  $('#custom-remove').disabled=true;
  try {
    await api('/custom-data',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if (payload.entity==='table') selectCustomTable(payload.id);
    if (payload.entity==='view') {
      customTableOptions(payload.table_id).viewId=payload.id;
      rememberTableDisplay(payload.table_id);
    }
    $('#custom-editor').close();
    await loadCustomData();
    showSaveToast({table:'Table',column:'Column',row:'Row',view:'View'}[payload.entity]+(payload.editing?' saved.':' added.'));
  } catch (error) {
    $('#custom-error').textContent=error.message;
  } finally {
    button.disabled=false;
    $('#custom-remove').disabled=false;
  }
});
let customDeletion;
function confirmCustomDeletion(item=tableItem) {
  if (!item?.editing) return;
  customDeletion={...item};
  const name={table:'table',column:'column',row:'row',view:'saved view'}[item.entity];
  $('#custom-delete-title').textContent='Delete '+name+'?';
  $('#custom-delete-copy').textContent={
    table:'This also deletes the table’s rows, columns, and saved views.',
    column:'This deletes the column and its values.',
    row:'Links to this row will be cleared.',
    view:'The table and its rows will stay available.'
  }[item.entity];
  $('#custom-delete-copy').textContent+=' Restore it from the recycle bin within 30 days.';
  $('#custom-delete-error').textContent='';
  $('#custom-delete-dialog').showModal();
}
$('#custom-delete-cancel').onclick=()=>$('#custom-delete-dialog').close();
$('#custom-delete-dialog form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (!customDeletion || workspaceOffline?.limited) return;
  const {entity,id,table_id}=customDeletion;
  const button=event.submitter;
  if (button.disabled) return;
  button.disabled=true;
  try {
    const query=new URLSearchParams({entity,id});
    if (table_id) query.set('table_id',table_id);
    await api('/custom-data?'+query,{method:'DELETE'});
    if (entity==='view' && customTableOptions(table_id).viewId===id) selectCustomTableView(table_id);
    if (entity==='table') {
      tableViews.delete(id);
      writeTableDisplay('table/'+id,null);
      if (currentTable===id) selectCustomTable('');
    }
    showSaveToast('Moved to recycle bin.');
    $('#custom-delete-dialog').close();
    if ($('#custom-editor').open) $('#custom-editor').close();
    await loadCustomData();
  } catch (error) {
    $('#custom-delete-error').textContent=error.message;
  } finally {button.disabled=false;}
});
