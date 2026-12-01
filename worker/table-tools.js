let inlineEdit;
const activeCellWrites=new Set();
function inlineTableCell(row,column,value='') {
  const id=column?.id || 'title';
  const attrs=' data-inline-table="'+row.table_id+'" data-inline-row="'+row.id+'" data-inline-column="'+id+'"';
  const name=escape((column?.title || 'Name')+' for '+row.title);
  if (column?.kind==='checkbox' && workspaceOffline?.limited) return value==='true'?'Yes':'No';
  if (column?.kind==='checkbox') return '<input class="cell-checkbox" type="checkbox"'+attrs+(value==='true'?' checked':'')+' aria-label="'+name+'">';
  const plain=typeof value==='string'?value.trim():'';
  const candidate=/^www\./i.test(plain)?'https://'+plain:plain;
  const url=['url','text'].includes(column?.kind) && /^https?:\/\//i.test(candidate)?resourceURL(candidate):null;
  if (url) {
    const link='<a href="'+escape(url.href)+'" target="_blank" rel="noopener noreferrer" title="'+escape(url.href)+'">'+escape(url.hostname)+
      ' ↗<span class="screen-reader"> (opens in a new tab)</span></a>';
    if (workspaceOffline?.limited) return '<span class="url-cell">'+link+'</span>';
    return '<span class="cell-relation url-cell">'+link+'<button type="button" class="cell-edit cell-change"'+attrs+
      ' aria-label="Edit '+name+'">'+deskIcon('pencil')+'</button></span>';
  }
  const relation=column && ['table','module','project'].includes(column.kind);
  if (workspaceOffline?.limited) return relation && value?customCell(column,value):escape(value || '—');
  const editor='<button class="cell-edit'+(relation && value?' cell-change':'')+'"'+attrs
    +' aria-label="Edit '+name+'">'+(relation&&value?'Change':escape(value || '—'))+'</button>';
  return relation && value ? '<div class="cell-relation">'+customCell(column,value)+editor+'</div>' : editor;
}
async function writeInlineCell(control,value,base) {
  const {inlineTable,inlineRow,inlineColumn}=control.dataset;
  const key=inlineTable+'/'+inlineRow+'/'+inlineColumn;
  if (value===base || activeCellWrites.has(key)) return value===base;
  activeCellWrites.add(key);
  try {
    await api('/custom-data',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      entity:'cell',id:inlineRow,table_id:inlineTable,column:inlineColumn,base,value
    })});
    if (inlineColumn==='title') {
      const row=customData.rows.find(row=>row.id===inlineRow && row.table_id===inlineTable);
      if (row) row.title=value.trim();
    } else {
      customData.cells=customData.cells.filter(cell=>cell.table_id!==inlineTable || cell.row_id!==inlineRow || cell.column_id!==inlineColumn);
      if (value) customData.cells.push({table_id:inlineTable,row_id:inlineRow,column_id:inlineColumn,value});
    }
    notice.textContent='';
    return true;
  } catch (error) {
    notice.textContent=error.message;
    return false;
  } finally { activeCellWrites.delete(key); }
}
function refreshCustomGrid() {
  const selected=customData?.tables.find(item=>item.id===currentTable);
  if (view==='Tables' && selected && $('#custom-grid')) $('#custom-grid').innerHTML=customGrid(selected);
}
function restoreCellFocus({inlineTable,inlineRow,inlineColumn}) {
  document.querySelector('[data-inline-table="'+inlineTable+'"][data-inline-row="'+inlineRow+'"][data-inline-column="'+inlineColumn+'"]')?.focus();
}
function openInlineCell(button) {
  if (inlineEdit?.isConnected) return;
  const {inlineTable,inlineRow,inlineColumn}=button.dataset;
  const row=customData.rows.find(item=>item.id===inlineRow && item.table_id===inlineTable);
  const column=customData.columns.find(item=>item.id===inlineColumn && item.table_id===inlineTable);
  if (!row || (!column && inlineColumn!=='title')) return;
  const value=column ? customData.cells.find(cell=>cell.table_id===inlineTable && cell.row_id===inlineRow && cell.column_id===inlineColumn)?.value || '' : row.title;
  const form=document.createElement('form');
  form.className='cell-editor';
  form.innerHTML=(column?customField(column,value):field('title','Name',value,'text',true))
    +'<div class="cell-actions"><button class="small primary">Save</button><button type="button" class="small">Cancel</button></div>';
  inlineEdit=form;
  button.closest('td').replaceChildren(form);
  form.querySelector('input,textarea,select').focus();
  const cancel=()=>{inlineEdit=null;refreshCustomGrid();restoreCellFocus(button.dataset);};
  form.querySelector('button[type="button"]').onclick=cancel;
  form.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();cancel();}});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const save=form.querySelector('button');
    if (save.disabled) return;
    save.disabled=true;
    const next=new FormData(form).get(column?'value-'+column.id:'title');
    const ok=await writeInlineCell(button,next,value);
    save.disabled=false;
    if (ok) {
      cancel();
      if (next!==value) showSaveToast('Cell saved.');
    }
  });
}
function parseTableCSV(text) {
  text=text.replace(/^\uFEFF/,'');
  let quoted=false, delimiters={',':0,';':0};
  for (const char of text) {
    if (char==='"') quoted=!quoted;
    if (!quoted && (char==='\n' || char==='\r')) break;
    if (!quoted && Object.hasOwn(delimiters,char)) delimiters[char]++;
  }
  const separator=delimiters[';']>delimiters[',']?';':',';
  const lines=[];
  let row=[], value='', inQuotes=false, closed=false;
  const push=()=>{row.push(value);value='';closed=false;};
  const end=()=>{push();if(row.some(cell=>cell!==''))lines.push(row);row=[];};
  for (let i=0;i<text.length;i++) {
    const c=text[i];
    if (inQuotes) {
      if (c==='"') {
        if(text[i+1]==='"') {value+='"';i++;}
        else {inQuotes=false;closed=true;}
      } else value+=c;
    } else if(c===separator) push();
    else if(c==='\r' || c==='\n') {
      end();if(c==='\r' && text[i+1]==='\n') i++;
    } else {
      if (closed) throw Error('Unexpected text after a quoted cell.');
      if(c==='"' && value==='') inQuotes=true;
      else value+=c;
    }
  }
  if(inQuotes) throw Error('The CSV has an unclosed quoted cell.');
  end();
  if (!lines.length) throw Error('The CSV is empty.');
  const [header,...items]=lines;
  if (header.length>31 || items.length>500 || items.some(item=>item.length>header.length)) throw Error('Use up to 31 columns and 500 rows, with a header for each column.');
  return {
    headers:header.slice(1).map((name,index)=>name.trim() || 'Column '+(index+2)),
    rows:items.map((item,index)=>[item[0].trim() || 'Row '+(index+1),header.slice(1).map((_,column)=>item[column+1] || '')])
  };
}
function openTableCreation(mode) {
  const form=$('#table-create-form');
  form.reset();
  form.dataset.mode=mode;
  form.dataset.id=crypto.randomUUID();
  $('#table-create-title').textContent=mode==='csv'?'Import CSV':'Create from a template';
  $('#template-choice').hidden=mode==='csv';
  $('#csv-choice').hidden=mode!=='csv';
  $('#table-file').required=mode==='csv';
  $('#table-create-error').textContent='';
  $('#table-create-dialog').showModal();
}
$('#table-create-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target, button=event.submitter;
  if (button.disabled) return;
  button.disabled=true;
  $('#table-create-error').textContent='';
  try {
    let payload={id:form.dataset.id,entity:'new-table'};
    if (form.dataset.mode==='csv') {
      const file=$('#table-file').files[0];
      if (!file || file.size>600000) throw Error('Choose a CSV file up to 600 KB.');
      payload={...payload,title:form.elements.title.value.trim() || file.name.replace(/\.csv$/i,'').slice(0,180),...parseTableCSV(await file.text())};
    } else {
      payload={...payload,template:form.elements.template.value,title:form.elements.title.value};
    }
    const result=await api('/custom-data',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    selectCustomTable(result.id);
    $('#table-create-dialog').close();
    await loadCustomData();
    showSaveToast(form.dataset.mode==='csv'?'Table imported.':'Table created.');
  } catch (error) { $('#table-create-error').textContent=error.message; }
  finally {button.disabled=false;}
});

document.addEventListener('click',event=>{
  const form=inlineEdit;
  if (form?.isConnected && !form.contains(event.target)) setTimeout(()=>{
    if (inlineEdit===form && form.isConnected && !form.querySelector('button').disabled)
      form.querySelector('button[type=button]')?.click();
  },0);
},true);
