let listLayouts={};
let listLayoutSaving=false;
let listLayoutRevision=0;
let listDrag=null;

function initializeListLayouts(layouts) {
  listLayouts=layouts ?? readTableDisplay('list-layouts') ?? {};
  if (layouts) writeTableDisplay('list-layouts',layouts);
}
function arrangedList(items,key) {
  return orderListByLayout(items,listLayouts[key]);
}
function listMoveHandle(item) {
  return '<button type="button" class="list-handle" data-list-handle aria-label="Move '+escape(item.title)+
    '" title="Drag or press the Up and Down arrow keys to move">'+deskIcon('grip')+'</button>';
}
async function saveListLayout(input,control) {
  if (listLayoutSaving || workspaceOffline?.limited) return;
  const {key,id}=input;
  const scope=tableDisplayScope;
  if (key==='note' || key==='diary') {
    const entries=key==='note'?filteredNotes():arrangedList(diaryEntries.filter(entry=>!entry.unreadable),'diary');
    activeDocumentId=selectedDocument(entries)?.id || '';
  }
  listLayoutSaving=true;
  listLayoutRevision++;
  control.setAttribute('aria-busy','true');
  try {
    const {layout}=await api('/list-layout',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
    if (tableDisplayScope!==scope) return;
    listLayouts={...listLayouts,[key]:layout};
    writeTableDisplay('list-layouts',listLayouts);
    notice.textContent='';
    if ((key==='note' && view==='Notes') || (key==='diary' && view==='Diary') || (view==='Tables' && key==='table:'+currentTable)) {
      render();
      const item=$('[data-order-item="'+id+'"]');
      item?.querySelector(control.matches('[data-list-pin]')?'[data-list-pin]':'[data-list-handle]')
        ?.focus({preventScroll:true});
    }
  } catch (error) {
    if (tableDisplayScope===scope) notice.textContent=error.message;
  } finally {
    listLayoutSaving=false;
    listLayoutRevision++;
    control.removeAttribute('aria-busy');
  }
}
function orderItem(handle) {
  const row=handle.closest('[data-order-item]');
  const container=row?.closest('[data-order-scope]');
  if (!container) return null;
  return {row,container,key:container.dataset.orderScope,id:row.dataset.orderItem};
}
function moveListItem(source,target,side) {
  if (target && target!==source.row && target.dataset.orderGroup===source.row.dataset.orderGroup) {
    saveListLayout({key:source.key,id:source.id,target:target.dataset.orderItem,side},source.handle);
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-list-pin]');
  if (!button) return;
  const source=orderItem(button);
  if (source) saveListLayout({key:source.key,id:source.id,pin:button.getAttribute('aria-pressed')!=='true'},button);
});
document.addEventListener('keydown',event=>{
  const handle=event.target.closest?.('[data-list-handle]');
  if (!handle || !['ArrowUp','ArrowDown'].includes(event.key)) return;
  const source=orderItem(handle);
  if (!source) return;
  event.preventDefault();
  const up=event.key==='ArrowUp';
  moveListItem({...source,handle},up?source.row.previousElementSibling:source.row.nextElementSibling,up?'before':'after');
});
function updateListDrop(drag) {
  const hit=document.elementFromPoint(drag.x,drag.y)?.closest('[data-order-item]');
  const target=hit && hit!==drag.row && drag.container.contains(hit) &&
    hit.dataset.orderGroup===drag.row.dataset.orderGroup?hit:null;
  if (drag.target!==target) drag.target?.removeAttribute('data-drop-side');
  drag.target=target;
  if (target) {
    const box=target.getBoundingClientRect();
    drag.side=drag.y<box.top+box.height/2?'before':'after';
    target.dataset.dropSide=drag.side;
  }
}
function scrollListDrag(drag) {
  if (listDrag!==drag) return;
  const delta=drag.y<48?-14:drag.y>window.innerHeight-64?14:0;
  if (delta) {
    window.scrollBy(0,delta);
    updateListDrop(drag);
  }
  requestAnimationFrame(()=>scrollListDrag(drag));
}
document.addEventListener('pointerdown',event=>{
  const handle=event.target.closest('[data-list-handle]');
  if (!handle || !event.isPrimary || event.button!==0 || listLayoutSaving || workspaceOffline?.limited) return;
  const source=orderItem(handle);
  if (!source) return;
  listDrag={...source,handle,pointer:event.pointerId,startX:event.clientX,startY:event.clientY};
  handle.setPointerCapture(event.pointerId);
});
document.addEventListener('pointermove',event=>{
  const drag=listDrag;
  if (!drag || drag.pointer!==event.pointerId) return;
  drag.x=event.clientX;
  drag.y=event.clientY;
  if (!drag.started) {
    if (Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<6) return;
    drag.started=true;
    drag.row.dataset.dragging='';
    scrollListDrag(drag);
  }
  updateListDrop(drag);
});
function endListDrag(event) {
  const drag=listDrag;
  if (!drag || drag.pointer!==event.pointerId) return;
  listDrag=null;
  drag.row.removeAttribute('data-dragging');
  drag.target?.removeAttribute('data-drop-side');
  if (event.type==='pointerup' && drag.started) moveListItem(drag,drag.target,drag.side);
}
document.addEventListener('pointerup',endListDrag);
document.addEventListener('pointercancel',endListDrag);
document.addEventListener('lostpointercapture',endListDrag);
