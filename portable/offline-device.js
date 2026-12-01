const offlineDevice=(()=>{
  const key='semester-desk-offline-tasks-v1';
  const types=new Set(['task','assignment','projectTask','note']);
  const fields=['title','date','repeat','time','format'];
  let running;

  function read() {
    try {
      const state=JSON.parse(localStorage.getItem(key));
      return Array.isArray(state?.queue) && Array.isArray(state?.tasks) && Array.isArray(state?.checked) ? state : null;
    } catch {return null;}
  }
  function write(value) {
    if (!value) localStorage.removeItem(key);
    else {
      const serialized=JSON.stringify(value);
      if (serialized===localStorage.getItem(key)) return;
      try {localStorage.setItem(key,serialized);}
      catch(error) {
        if (error.name!=='QuotaExceededError' || !value.customData) throw error;
        localStorage.setItem(key,JSON.stringify({...value,customData:null}));
      }
    }
  }
  function taskFields(task,type=task?.type) {
    if (type==='note') return noteRecordFields(task);
    return {
      title:task.title.trim(),date:task.date || null,
      repeat:type==='task'?task.repeat || 'none':'none',
      time:type==='projectTask'?null:task.time || null,
      format:type==='projectTask'?task.format || 'todo':null
    };
  }
  function applyChanges(state) {
    const tasks=new Map(state.tasks.map(task=>[task.id,{...task}]));
    const checked=new Map(state.checked.map(row=>[row.record_id+'/'+row.occurrence,row]));
    for (const entry of state.queue) {
      if (entry.kind==='task' || entry.kind==='note') tasks.set(entry.id,{...tasks.get(entry.id),id:entry.id,type:entry.type || 'task',...entry.next});
      else {
        const occurrence=entry.id+'/'+entry.date;
        if (entry.done) checked.set(occurrence,checked.get(occurrence) || {record_id:entry.id,occurrence:entry.date});
        else checked.delete(occurrence);
      }
    }
    return {tasks,checked};
  }
  function rebase(entry,current,preferLocal=false) {
    if (!['task','note'].includes(entry.kind) || !entry.base || !current || current.type!==(entry.type || 'task')) return null;
    const base=taskFields(current);
    const keys=entry.kind==='note'?['title','body','parent','project_id']:fields;
    const changed=keys.filter(field=>(entry.base[field] ?? null)!==(entry.next[field] ?? null));
    if (!preferLocal && changed.some(field=>base[field]!==entry.base[field] && base[field]!==entry.next[field])) return null;
    const next={...base};
    for (const field of changed) next[field]=entry.next[field];
    // Two independent edits can still combine into an invalid schedule.
    if (entry.kind==='task' && !next.date && (current.type==='assignment' || next.repeat!=='none' || next.time)) return null;
    return {...entry,base,next};
  }
  async function getSnapshot(note) {
    const response=await fetch('/api/offline-tasks'+(note?'?note='+encodeURIComponent(note):''),{cache:'no-store',signal:AbortSignal.timeout?.(8000)});
    if (response.status===401 || response.status===403) return null;
    if (!response.ok) throw Error('Could not reach Semester Desk.');
    return response.json();
  }
  async function synchronize(workspace) {
    const result={applied:0,blocked:false,failed:false};
    try {
      const server=await getSnapshot();
      if (!server || server.workspace!==workspace) return {...result,blocked:true};
      const saved=read();
      const same=saved?.workspace===server.workspace;
      if (saved && !same && saved.queue.length) return {...result,mismatch:true};
      write({...server,queue:same?saved.queue:[],conflict:same?saved.conflict:null});
      const rebased=new Set();
      let state;
      while ((state=read())?.workspace===server.workspace && state.queue.length && !state.conflict) {
        const entry=state.queue[0];
        const response=await fetch('/api/offline-tasks',{method:'PUT',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...entry,workspace:state.workspace}),signal:AbortSignal.timeout?.(8000)});
        if (response.status===401 || response.status===403) return {...result,blocked:true};
        if (response.status===409) {
          const latest=await getSnapshot(entry.kind==='note'?entry.id:null);
          const current=read();
          if (!latest || latest.workspace!==server.workspace) return {...result,blocked:true};
          if (current?.workspace!==server.workspace || !current.queue.some(item=>item.changeId===entry.changeId)) return result;
          const updated=!rebased.has(entry.changeId) && rebase(entry,latest.tasks.find(task=>task.id===entry.id));
          if (updated) {
            rebased.add(entry.changeId);
            write({...latest,queue:current.queue.map(item=>item.changeId===entry.changeId?updated:item),conflict:null});
            continue;
          }
          write({...latest,queue:current.queue,conflict:entry.changeId});
          return result;
        }
        if (!response.ok) return {...result,failed:true};
        result.applied++;
        const current=read();
        if (current?.workspace!==server.workspace || !current.queue.some(item=>item.changeId===entry.changeId)) return result;
        const projected=applyChanges({...current,queue:[entry]});
        write({...current,tasks:[...projected.tasks.values()],checked:[...projected.checked.values()],
          queue:current.queue.filter(item=>item.changeId!==entry.changeId)});
      }
    } catch {
      return {...result,failed:true};
    }
    return result;
  }
  function sync(workspace) {
    running ||= (navigator.locks ? navigator.locks.request(key,()=>synchronize(workspace)) : synchronize(workspace))
      .finally(()=>running=undefined);
    return running;
  }
  return {key,read,write,applyChanges,taskFields,types,rebase,sync};
})();
