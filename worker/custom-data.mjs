const customKinds=['text','url','number','date','checkbox','module','project','table'];
const customEntities={table:'custom_tables',column:'custom_columns',row:'custom_rows',view:'custom_views'};
const customKindSQL="CASE WHEN is_url=1 THEN 'url' ELSE kind END AS kind";
const customId=value=>typeof value==='string' && idPattern.test(value);

async function readCustomData(db,owner,tableId='') {
  const scope=column=>tableId?' AND '+column+'=?':'';
  const params=tableId?[owner,tableId]:[owner];
  const [tables,columns,rows,cells,views]=await db.batch([
    db.prepare('SELECT id,title FROM custom_tables WHERE owner=?'+scope('id')+' ORDER BY rowid').bind(...params),
    db.prepare('SELECT id,table_id,title,'+customKindSQL+',target_table FROM custom_columns WHERE owner=?'+scope('table_id')+' ORDER BY rowid').bind(...params),
    db.prepare('SELECT id,table_id,title FROM custom_rows WHERE owner=?'+scope('table_id')+' ORDER BY rowid').bind(...params),
    db.prepare('SELECT table_id,row_id,column_id,value FROM custom_cells WHERE owner=?'+scope('table_id')).bind(...params),
    db.prepare('SELECT id,table_id,title,options FROM custom_views WHERE owner=?'+scope('table_id')+' ORDER BY rowid').bind(...params)
  ]);
  return {tables:tables.results,columns:columns.results,rows:rows.results,cells:cells.results,views:views.results.map(row=>({...row,options:JSON.parse(row.options)}))};
}

async function deleteCustomData(db,owner,entity,id,tableId) {
  const table=customEntities[entity];
  if (entity==='table') {
    const blocker=await db.prepare('SELECT 1 FROM custom_columns WHERE owner=? AND target_table=? LIMIT 1').bind(owner,id).first();
    if (blocker) return fail('Remove the relation columns in other tables that link to this one first.',409);
  }
  const select=entity==='table' ? db.prepare('DELETE FROM custom_tables WHERE owner=? AND id=?').bind(owner,id)
    : db.prepare(`DELETE FROM ${table} WHERE owner=? AND table_id=? AND id=?`).bind(owner,tableId,id);
  const result=(await db.batch([...recycleSnapshot(db,owner,id,entity,tableId),select])).at(-1);
  return result.meta.changes ? json({ok:true}) : fail('This item is no longer available.',404);
}

async function saveCustomData(db,owner,input) {
  const {entity,id,table_id:tableId,editing}=input;
  const title=typeof input.title==='string'?input.title.trim():'';
  if (!title || title.length>180 || typeof editing!=='boolean') return fail('Enter a name up to 180 characters.');
  if (entity==='table') {
    const result=await db.prepare(`INSERT INTO custom_tables(owner,id,title)
      SELECT ?,?,? WHERE (?=0 OR EXISTS (SELECT 1 FROM custom_tables WHERE owner=? AND id=?))
      ON CONFLICT(owner,id) DO UPDATE SET title=excluded.title`).bind(owner,id,title,editing?1:0,owner,id).run();
    return result.meta.changes ? json({ok:true}) : fail('This table is no longer available.',409);
  }
  const parent=await db.prepare('SELECT 1 FROM custom_tables WHERE owner=? AND id=?').bind(owner,tableId).first();
  if (!parent) return fail('This table is no longer available.',409);
  if (entity==='view') {
    if (!input.options || typeof input.options.query!=='string' || input.options.query.length>250
      || !['asc','desc'].includes(input.options.order)) return fail('Choose valid view settings.');
    const {query,sort,order,filter,columnFilters={}}=input.options;
    const columns=await db.prepare('SELECT id,'+customKindSQL+' FROM custom_columns WHERE owner=? AND table_id=?').bind(owner,tableId).all();
    if (sort!=='' && sort!=='title' && !columns.results.some(column=>column.id===sort)) return fail('Choose a column in this table.');
    const tokens=typeof filter==='string'?filter.split(':'):[];
    const [field,expected]=tokens;
    const column=columns.results.find(item=>item.id===field);
    if (filter!=='' && (tokens.length!==2 || !(column?.kind==='checkbox'?['true','false'].includes(expected):
      ['module','project','table'].includes(column?.kind) && customId(expected))))
      return fail('Choose a valid filter in this table.');
    if (!columnFilters || typeof columnFilters!=='object' || Array.isArray(columnFilters) ||
      !Object.entries(columnFilters).every(([key,value])=>{
        const field=columns.results.find(column=>column.id===key);
        if (!field || typeof value!=='string' || !value || value.length>180) return false;
        if (field.kind==='checkbox') return ['true','false'].includes(value);
        if (field.kind==='number') return Number.isFinite(Number(value)) && Boolean(value.trim());
        if (field.kind==='date') return validDate(value);
        if (['module','project','table'].includes(field.kind)) return customId(value);
        return true;
      })) return fail('Choose valid column filters.');
    const result=await db.prepare(`INSERT INTO custom_views(owner,table_id,id,title,options)
      SELECT ?,?,?,?,? WHERE (?=0 OR EXISTS (SELECT 1 FROM custom_views WHERE owner=? AND table_id=? AND id=?))
      ON CONFLICT(owner,table_id,id) DO UPDATE SET title=excluded.title,options=excluded.options`)
      .bind(owner,tableId,id,title,JSON.stringify({query,sort,order,filter,...(Object.keys(columnFilters).length?{columnFilters}:{})}),editing?1:0,owner,tableId,id).run();
    return result.meta.changes ? json({ok:true}) : fail('This view no longer exists.',409);
  }
  if (entity==='column') {
    if (editing) {
      const old=await db.prepare('SELECT kind,is_url FROM custom_columns WHERE owner=? AND table_id=? AND id=?')
        .bind(owner,tableId,id).first();
      if (!old) return fail('This column no longer exists.',409);
      const convert=old.kind==='text' && ['text','url'].includes(input.kind);
      const isUrl=convert?Number(input.kind==='url'):old.is_url;
      if (isUrl && !old.is_url) {
        const values=await db.prepare('SELECT value FROM custom_cells WHERE owner=? AND table_id=? AND column_id=?')
          .bind(owner,tableId,id).all();
        if (values.results.some(({value})=>!resourceURL(value)))
          return fail('Replace existing values with complete http:// or https:// links first.');
      }
      const result=await db.prepare('UPDATE custom_columns SET title=?,is_url=? WHERE owner=? AND table_id=? AND id=?')
        .bind(title,isUrl,owner,tableId,id).run();
      return result.meta.changes ? json({ok:true}) : fail('This column no longer exists.',409);
    }
    const {kind}=input;
    if (!customKinds.includes(kind)) return fail('Choose a valid column type.');
    const target=kind==='table'?input.target_table:null;
    if (kind==='table' && (!customId(target) || target===tableId ||
        !await db.prepare('SELECT 1 FROM custom_tables WHERE owner=? AND id=?').bind(owner,target).first())) {
      return fail('Choose another table for this relation.');
    }
    await db.prepare('INSERT INTO custom_columns(owner,table_id,id,title,kind,target_table,is_url) VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,table_id,id) DO NOTHING')
      .bind(owner,tableId,id,title,kind==='url'?'text':kind,target,Number(kind==='url')).run();
    return json({ok:true});
  }
  return await saveCustomRow(db,owner,tableId,id,title,editing,input.values);
}

async function saveCustomRow(db,owner,tableId,id,title,editing,values) {
  if (!values || typeof values!=='object' || Array.isArray(values)) return fail('Invalid row values.');
  const [schema,linkedRecords,linkedRows]=await db.batch([
    db.prepare('SELECT id,'+customKindSQL+',target_table FROM custom_columns WHERE owner=? AND table_id=?').bind(owner,tableId),
    db.prepare("SELECT id,type FROM records WHERE owner=? AND type IN ('module','project')").bind(owner),
    db.prepare('SELECT id,table_id FROM custom_rows WHERE owner=?').bind(owner)
  ]);
  const recordKinds=new Map(linkedRecords.results.map(row=>[row.id,row.type]));
  const rowIds=new Set(linkedRows.results.map(row=>row.table_id+'/'+row.id));
  const fields=new Map(schema.results.map(column=>[column.id,column]));
  const normalized=[];
  for (const [columnId,value] of Object.entries(values)) {
    const column=fields.get(columnId);
    if (!column) return fail('The table columns changed. Reload it before saving.',409);
    if (value==='') continue;
    const cell=customCellData(column,value);
    if (!cell) return fail(column.kind==='url'?'Enter a full http:// or https:// link.':'Enter a valid value for this column.');
    if (cell.row && !rowIds.has(cell.table+'/'+cell.row)) return fail('The linked row is unavailable.',409);
    if (cell.record && recordKinds.get(cell.record)!==column.kind) return fail('The linked module or project is unavailable.',409);
    normalized.push(cell);
  }
  const [updated]=await db.batch([
    db.prepare(`INSERT INTO custom_rows(owner,table_id,id,title)
      SELECT ?,?,?,? WHERE (?=0 OR EXISTS (SELECT 1 FROM custom_rows WHERE owner=? AND table_id=? AND id=?))
      ON CONFLICT(owner,table_id,id) DO UPDATE SET title=excluded.title`).bind(owner,tableId,id,title,editing?1:0,owner,tableId,id),
    db.prepare('DELETE FROM custom_cells WHERE owner=? AND table_id=? AND row_id=?').bind(owner,tableId,id),
    db.prepare(`INSERT INTO custom_cells(owner,table_id,row_id,column_id,value,linked_table,linked_row,linked_record)
      SELECT ?,?,?,json_extract(cell.value,'$.column'),json_extract(cell.value,'$.value'),json_extract(cell.value,'$.table'),
        json_extract(cell.value,'$.row'),json_extract(cell.value,'$.record')
      FROM json_each(?) cell WHERE EXISTS (SELECT 1 FROM custom_rows WHERE owner=? AND table_id=? AND id=?)`)
      .bind(owner,tableId,id,JSON.stringify(normalized),owner,tableId,id)
  ]);
  return updated.meta.changes ? json({ok:true}) : fail('This row no longer exists.',409);
}

function customCellData(column,value) {
  if (typeof value!=='string' || value.length>4000) return null;
  if (column.kind==='url' && !resourceURL(value)) return null;
  if (column.kind==='number' && (!value.trim() || !Number.isFinite(Number(value)))) return null;
  if (column.kind==='date' && !validDate(value)) return null;
  if (column.kind==='checkbox' && value!=='true') return null;
  const cell={column:column.id,value,table:null,row:null,record:null};
  if (column.kind==='table') {cell.table=column.target_table;cell.row=value;}
  if (['module','project'].includes(column.kind)) cell.record=value;
  return cell;
}
async function editCustomCell(db,owner,input) {
  const {id,table_id:tableId,column,base,value}=input;
  if (typeof value!=='string' || typeof base!=='string' || base.length>4000) return fail('Invalid cell value.');
  if (column==='title') {
    const title=value.trim();
    if (!title || title.length>180) return fail('Enter a name up to 180 characters.');
    const result=await db.prepare('UPDATE custom_rows SET title=? WHERE owner=? AND table_id=? AND id=? AND (title=? OR title=?)')
      .bind(title,owner,tableId,id,base,title).run();
    return result.meta.changes ? json({ok:true}) : fail('This cell changed elsewhere. Reload the table and try again.',409);
  }
  if (!customId(column)) return fail('Invalid column.');
  const schema=await db.prepare('SELECT id,'+customKindSQL+',target_table FROM custom_columns WHERE owner=? AND table_id=? AND id=?').bind(owner,tableId,column).first();
  if (!schema) return fail('This column no longer exists.',409);
  if (value==='') {
    const result=await db.prepare('DELETE FROM custom_cells WHERE owner=? AND table_id=? AND row_id=? AND column_id=? AND value=?')
      .bind(owner,tableId,id,column,base).run();
    if (result.meta.changes) return json({ok:true});
    const current=await db.prepare('SELECT value FROM custom_cells WHERE owner=? AND table_id=? AND row_id=? AND column_id=?').bind(owner,tableId,id,column).first();
    return current ? fail('This cell changed elsewhere. Reload the table and try again.',409) : json({ok:true});
  }
  const cell=customCellData(schema,value);
  if (!cell) return fail('Enter a valid value for this column.');
  if (cell.record && !await db.prepare('SELECT 1 FROM records WHERE owner=? AND id=? AND type=?').bind(owner,cell.record,schema.kind).first()) return fail('The linked item is unavailable.',409);
  const result=await db.prepare(`INSERT INTO custom_cells(owner,table_id,row_id,column_id,value,linked_table,linked_row,linked_record)
    SELECT ?,?,?,?,?,?,?,? WHERE ?='' OR EXISTS (
      SELECT 1 FROM custom_cells WHERE owner=? AND table_id=? AND row_id=? AND column_id=? AND (value=? OR value=?))
    ON CONFLICT(owner,table_id,row_id,column_id) DO UPDATE SET value=excluded.value,linked_table=excluded.linked_table,
      linked_row=excluded.linked_row,linked_record=excluded.linked_record
    WHERE custom_cells.value=? OR custom_cells.value=excluded.value`)
    .bind(owner,tableId,id,column,value,cell.table,cell.row,cell.record,base,owner,tableId,id,column,base,value,base).run();
  return result.meta.changes ? json({ok:true}) : fail('This cell changed elsewhere. Reload the table and try again.',409);
}
async function customDataAPI(request,url,db,owner) {
  if (request.method==='GET') return json(await readCustomData(db,owner));
  if (!['PUT','DELETE'].includes(request.method)) return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const input=request.method==='PUT' ? await request.json().catch(()=>null) : Object.fromEntries(url.searchParams);
  if (!input || !(Object.hasOwn(customEntities,input.entity) || (request.method==='PUT' && ['cell','new-table'].includes(input.entity))) || !customId(input.id)
      || (!['table','new-table'].includes(input.entity) && !customId(input.table_id))) return fail('Choose a valid table item.');
  try {
    if (request.method==='DELETE') return await deleteCustomData(db,owner,input.entity,input.id,input.table_id);
    if (input.entity==='cell') return await editCustomCell(db,owner,input);
    if (input.entity==='new-table') return await fillNewTable(db,owner,input);
    return await saveCustomData(db,owner,input);
  } catch (error) {
    if (/foreign key constraint failed/i.test(error.message)) return fail('A linked table, column, or row changed. Reload and try again.',409);
    throw error;
  }
}
