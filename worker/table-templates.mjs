const customTemplates={
  resources:{
    title:'Study Resources',
    columns:[['Link','url'],['Module','module'],['Notes','text']],
    rows:[],views:[]
  },
  revision:{
    title:'Exam Revision Tracker',
    columns:[['Module','module'],['Review date','date'],['Estimated minutes','number'],['Studied','checkbox'],['Notes','text']],
    rows:[['Review lecture material',['','','30','','']],['Practise past questions',['','','45','','']]],
    views:[['Still to study',3,'false'],['Completed',3,'true']]
  },
  assignments:{
    title:'Assignment Checklist',
    columns:[['Module','module'],['Deadline','date'],['Submitted','checkbox'],['Next action','text']],
    rows:[['Review the instructions',['','','','']],['Prepare a first draft',['','','','']]],
    views:[['To submit',2,'false'],['Submitted',2,'true']]
  }
};

async function fillNewTable(db,owner,input) {
  const template=Object.hasOwn(customTemplates,input.template)?customTemplates[input.template]:null;
  const title=(typeof input.title==='string'?input.title.trim():'') || template?.title;
  if (!title || title.length>180) return fail('Enter a table name up to 180 characters.');
  const columns=template?.columns || (Array.isArray(input.headers)?input.headers.map(name=>[name,'text']):null);
  const rows=template?.rows || input.rows;
  if (!Array.isArray(columns) || columns.length>30 || !columns.every(([name])=>typeof name==='string' && name.trim() && name.length<=180)
      || !Array.isArray(rows) || rows.length>500) return fail('Use up to 30 data columns and 500 rows.');
  if (!rows.every(row=>Array.isArray(row) && typeof row[0]==='string' && row[0].trim() && row[0].length<=180
    && Array.isArray(row[1]) && row[1].length===columns.length && row[1].every(cell=>typeof cell==='string' && cell.length<=4000))) {
    return fail('Row names must fit 180 characters and cells must fit 4,000 characters.');
  }
  const size=new TextEncoder().encode(JSON.stringify(rows)).length;
  if (size>600000) return fail('This CSV is too large to import at once.',413);
  if (await db.prepare('SELECT 1 FROM custom_tables WHERE owner=? AND id=?').bind(owner,input.id).first()) return json({id:input.id});
  const schema=columns.map(([name,kind])=>({id:crypto.randomUUID(),title:name.trim(),kind:kind==='url'?'text':kind,isUrl:Number(kind==='url')}));
  const records=rows.map(([name,values])=>({id:crypto.randomUUID(),title:name.trim(),values}));
  const cells=records.flatMap(row=>row.values.flatMap((value,index)=>value===''?[]:[{row:row.id,column:schema[index].id,value}]));
  const cellData=JSON.stringify(cells);
  if (new TextEncoder().encode(cellData).length>1800000) return fail('This CSV is too dense to import at once.',413);
  const views=(template?.views ?? []).map(([name,index,check])=>({id:crypto.randomUUID(),title:name,
    options:JSON.stringify({query:'',sort:'',order:'asc',filter:schema[index].id+':'+check})}));
  await db.batch([
    db.prepare('INSERT INTO custom_tables(owner,id,title) VALUES (?,?,?)').bind(owner,input.id,title),
    db.prepare(`INSERT INTO custom_columns(owner,table_id,id,title,kind,is_url)
      SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.title'),json_extract(value,'$.kind'),json_extract(value,'$.isUrl') FROM json_each(?)`)
      .bind(owner,input.id,JSON.stringify(schema)),
    db.prepare(`INSERT INTO custom_rows(owner,table_id,id,title)
      SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.title') FROM json_each(?)`)
      .bind(owner,input.id,JSON.stringify(records.map(({id,title})=>({id,title})))),
    db.prepare(`INSERT INTO custom_cells(owner,table_id,row_id,column_id,value)
      SELECT ?,?,json_extract(value,'$.row'),json_extract(value,'$.column'),json_extract(value,'$.value') FROM json_each(?)`)
      .bind(owner,input.id,cellData),
    db.prepare(`INSERT INTO custom_views(owner,table_id,id,title,options)
      SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.title'),json_extract(value,'$.options') FROM json_each(?)`)
      .bind(owner,input.id,JSON.stringify(views))
  ]);
  return json({id:input.id});
}
