const richTags = new Set(['p','div','br','h2','h3','strong','b','em','i','u','ol','ul','li','span','font']);
const richColors = ['#192a24','#22533f','#9a351f','#244d92','#803c83'];
const richHighlights = ['#fff0a6','#d6eddb','#f8dce9','#d9e8ff'];
const richSizes = ['small','medium','large','x-large'];
const rgb = hex => 'rgb('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
function allowedColor(value,colors) {
  return colors.find(color=>color===value || rgb(color)===value);
}
function richNode(node,depth=0) {
  if (depth>32) return node.textContent || '';
  if (node.nodeType===3) return node.textContent;
  const tag=node.localName;
  if (['script','style','iframe','object'].includes(tag)) return '';
  if (tag==='input') return node.type==='checkbox' ? {tag:'check',checked:node.checked} : '';
  if (tag==='span' && node.classList.contains('note-check')) {
    const input=node.querySelector('input[type=checkbox]');
    return input?{tag:'check',checked:input.checked}:'';
  }
  const children=Array.from(node.childNodes).flatMap(child=>
    tag==='li' && child.nodeType===1 && child.classList.contains('note-task-text')
      ? Array.from(child.childNodes,item=>richNode(item,depth+1)) : [richNode(child,depth+1)]);
  if (!richTags.has(tag)) return {tag:'span',children};
  const style=node.style;
  const color=allowedColor(style.color || node.getAttribute('color'),richColors) || allowedColor(node.dataset.richColor,richColors);
  const background=allowedColor(style.backgroundColor,richHighlights);
  const size=richSizes.includes(style.fontSize) ? style.fontSize : richSizes[Number(node.getAttribute('size'))-2];
  let result={tag:tag==='font'?'span':tag,children,color,background,size};
  for (const [applied,wrapper] of [[style.fontWeight==='bold'||Number(style.fontWeight)>=700,'strong'],
    [style.fontStyle==='italic','em'],[style.textDecorationLine.includes('underline'),'u']]) {
    if (applied) result={tag:wrapper,children:[result]};
  }
  return result;
}
function richCheckbox(checked=false) {
  return '<span class="note-check" contenteditable="false"><input type="checkbox" aria-label="Checklist item"'+
    (checked?' checked':'')+'><button type="button" class="check-grip" aria-label="Reorder checklist item" '+
    'title="Drag to reorder, or focus and use the arrow keys">'+deskIcon('grip')+'</button></span>';
}
function richChecklistItem(checked,text,attributes='') {
  return '<li class="note-task"'+attributes+'>'+richCheckbox(checked)+
    '<div class="note-task-text">'+(text || '<br>')+'</div></li>';
}
function checklistChildren(children) {
  const ordered=[],completed=[];
  for (const child of children) {
    const box=child?.tag==='li' && Array.isArray(child.children) && child.children.find(node=>node?.tag==='check');
    if (!box) ordered.push(...completed.splice(0));
    (box?.checked===true?completed:ordered).push(child);
  }
  return ordered.concat(completed);
}
function richHTML(node,depth=0) {
  if (typeof node==='string') return escape(node);
  if (!node || typeof node!=='object' || depth>40) return '';
  if (node.tag==='check') return richCheckbox(node.checked===true);
  const tag=richTags.has(node.tag) ? node.tag : 'span';
  if (tag==='br') return '<br>';
  const style=[
    richColors.includes(node.color) && 'color:var(--note-color-'+richColors.indexOf(node.color)+')',
    richHighlights.includes(node.background) && 'background-color:'+node.background,
    richSizes.includes(node.size) && 'font-size:'+node.size
  ].filter(Boolean).join(';');
  const children=Array.isArray(node.children)?node.children:[];
  const color=richColors.includes(node.color)?' data-rich-color="'+node.color+'"':'';
  const attributes=color+(style?' style="'+style+'"':'');
  const check=tag==='li' && children.find(child=>child?.tag==='check');
  const ordered=tag==='ol' || tag==='ul'?checklistChildren(children):children;
  const inner=ordered.filter(child=>child!==check).map(child=>richHTML(child,depth+1)).join('');
  return check?richChecklistItem(check.checked===true,inner,attributes):'<'+tag+attributes+'>'+inner+'</'+tag+'>';
}
function readRich(body) {
  try { const nodes=JSON.parse(body || '[]'); return Array.isArray(nodes)?nodes:[]; }
  catch { return []; }
}
function richText(node,depth=0) {
  if (typeof node==='string') return node;
  if (depth>40 || !Array.isArray(node?.children)) return '';
  return node.children.map(child=>richText(child,depth+1)).join(' ');
}
function editorMarkup(body,id='rich-body') {
  const commands=[['bold','Bold','<strong>B</strong>'],['italic','Italic','<em>I</em>'],
    ['underline','Underline','<u>U</u>'],['insertUnorderedList','Bullets',deskIcon('bullets')],
    ['insertOrderedList','Numbered list',deskIcon('numbered')],['checklist','Checklist',deskIcon('Deadlines')]];
  const inline=id!=='rich-body';
  const option=(name,title,items)=>select(name,title,'',[['','Choose '+title.toLowerCase()],...items]);
  return '<div class="rich-toolbar"><div class="rich-commands" role="group" aria-label="Text formatting">'
    +commands.map(([key,title,symbol])=>'<button class="small" type="button" data-command="'+key+'"'+
      (inline?' aria-label="'+title+'" title="'+title+'"><span aria-hidden="true">'+symbol+'</span>':'> '+title)+'</button>').join('')
    +(id==='note-body'?'<button type="button" class="small" data-text-style aria-expanded="false" title="Text style, size, colour and highlight">Aa</button>':'')
    +'</div><div class="rich-options" role="group" aria-label="Text appearance">'
    +option('richBlock','Style',[['p','Normal text'],['h2','Heading'],['h3','Subheading']])
    +option('richSize','Size',[['2','Small'],['3','Normal'],['4','Large'],['5','Extra large']])
    +option('richColor','Text color',richColors.map((c,i)=>[c,['Default','Green','Red','Blue','Purple'][i]]))
    +option('richHighlight','Highlight',[...richHighlights.map((c,i)=>[c,['Yellow','Green','Pink','Blue'][i]]),['transparent','Clear highlight']])
    +'</div></div><div id="'+id+'" class="rich-body" contenteditable="true" role="textbox" aria-label="'+
  (id==='note-body'?'Note content':'Entry content')+'" aria-multiline="true">'+readRich(body).map(node=>richHTML(node)).join('')+'</div>';
}
const richSelections=new WeakMap();
function activeRichEditor() {
  return $('#editor[open] .rich-body') || editorForm()?.querySelector('.rich-body');
}
function saveRichSelection(editor) {
  const selection=window.getSelection();
  if (editor && selection?.rangeCount && editor.contains(selection.anchorNode) && editor.contains(selection.focusNode)) {
    richSelections.set(editor,selection.getRangeAt(0).cloneRange());
    const toolbar=editor.previousElementSibling;
    for (const button of toolbar.querySelectorAll('[data-command]:not([data-command=checklist])')) {
      button.setAttribute('aria-pressed',String(document.queryCommandState(button.dataset.command)));
    }
  }
}
function setRichCaret(element,atEnd=false) {
  const selection=window.getSelection();
  if (!element || !selection) return;
  const caret=new Range();
  caret.selectNodeContents(element);
  caret.collapse(!atEnd);
  selection.removeAllRanges();
  selection.addRange(caret);
}
function applyRichCommand(command,value) {
  const editor=activeRichEditor();
  if (!editor) return;
  const range=richSelections.get(editor);
  editor.focus({preventScroll:true});
  if (range && editor.contains(range.startContainer) && editor.contains(range.endContainer)) {
    const selection=window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
  if (command==='checklist') {
    const selection=window.getSelection();
    const selected=selection?.rangeCount && !selection.isCollapsed
      ? Array.from(selection.getRangeAt(0).cloneContents().childNodes,node=>richHTML(richNode(node))).join('') : '';
    const marker=crypto.randomUUID();
    document.execCommand('insertHTML',false,'<ul>'+richChecklistItem(false,selected,' data-checklist-caret="'+marker+'"')+'</ul>');
    const inserted=editor.querySelector('[data-checklist-caret="'+marker+'"]');
    if (inserted) {
      inserted.removeAttribute('data-checklist-caret');
      setRichCaret(inserted.querySelector('.note-task-text'),Boolean(selected));
    } else if (selection?.rangeCount) selection.collapseToEnd();
  } else {
    document.execCommand(command,false,command==='formatBlock'?'<'+value+'>':value);
  }
  saveRichSelection(editor);
  if (editor.id!=='rich-body') captureDocumentDraft();
}
function continueChecklist(event) {
  const editor=event.target.closest('.rich-body');
  const selection=window.getSelection();
  if (!editor || !selection?.rangeCount || event.isComposing) return;
  const range=selection.getRangeAt(0);
  const container=range.startContainer;
  const item=(container.nodeType===1?container:container.parentElement).closest('li.note-task');
  const text=item?.querySelector(':scope > .note-task-text');
  if (!text || !item.contains(range.endContainer) || !editor.contains(item)) return;

  event.preventDefault();
  const list=item.parentElement;
  const sibling=item.nextElementSibling;
  if (!text.textContent.trim() && !sibling) {
    const paragraph=document.createElement('p');
    paragraph.append(document.createElement('br'));
    list.after(paragraph);
    item.remove();
    if (!list.childElementCount) list.remove();
    setRichCaret(paragraph);
  } else {
    const contents=new Range();
    contents.selectNodeContents(text);
    const clamp=(node,offset)=>{
      const position=contents.comparePoint(node,offset);
      return position<0?[contents.startContainer,contents.startOffset]:
        position>0?[contents.endContainer,contents.endOffset]:[node,offset];
    };
    const start=clamp(range.startContainer,range.startOffset);
    const end=clamp(range.endContainer,range.endOffset);
    range.setStart(...start);
    range.setEnd(...end);

    const head=contents.cloneRange(),tail=contents.cloneRange();
    head.setEnd(...start);
    tail.setStart(...end);
    const left=head.cloneContents(),right=tail.cloneContents();
    const count=list.childElementCount;

    // Use the browser's list split so Enter participates in native undo and redo.
    document.execCommand('insertParagraph');
    if (list.childElementCount>count) {
      const inserted=item.nextElementSibling===sibling?item.previousElementSibling:item.nextElementSibling;
      inserted.classList.add('note-task');
      if (!inserted.querySelector(':scope > .note-check')) inserted.insertAdjacentHTML('afterbegin',richCheckbox());
      const anchor=selection.anchorNode;
      const active=anchor?.nodeType===1?anchor:anchor?.parentElement;
      if (!active?.closest('.note-task-text') || !selection.isCollapsed)
        setRichCaret((item.nextElementSibling===inserted?inserted:item).querySelector('.note-task-text'));
    } else {
      text.replaceChildren(left.childNodes.length?left:document.createElement('br'));
      item.insertAdjacentHTML('afterend',richChecklistItem(false,''));
      const next=item.nextElementSibling.querySelector('.note-task-text');
      if (right.childNodes.length) next.replaceChildren(right);
      setRichCaret(next);
    }
  }
  const anchor=selection.anchorNode;
  const active=(anchor?.nodeType===1?anchor:anchor?.parentElement)?.closest('li.note-task');
  if (active && list.contains(active)) {
    const box=checklistBox(active);
    if (box) box.checked=false;
    orderChecklist(active);
  }
  saveRichSelection(editor);
  if (editor.id!=='rich-body') captureDocumentDraft();
}
function checklistRun(row) {
  let first=row;
  while (first.previousElementSibling?.matches('li.note-task')) first=first.previousElementSibling;
  const rows=[];
  for (let item=first;item?.matches('li.note-task');item=item.nextElementSibling) rows.push(item);
  return rows;
}
function checklistBox(row) {
  return row.querySelector(':scope > .note-check > input');
}
function orderChecklist(row) {
  const rows=checklistRun(row);
  const end=rows.at(-1).nextSibling;
  const checked=rows.filter(item=>checklistBox(item)?.checked);
  // Only move the completed suffix when the list is out of order.
  if (checked.some((item,index)=>item!==rows[rows.length-checked.length+index])) {
    for (const item of checked) row.parentNode.insertBefore(item,end);
  }
}
document.addEventListener('change',event=>{
  if (!event.target.matches('.rich-body .note-check > input')) return;
  const row=event.target.closest('li.note-task');
  if (!row) return;
  const focused=document.activeElement===event.target;
  if (event.target.checked) {
    const firstDone=checklistRun(row).find(item=>item!==row && checklistBox(item)?.checked);
    if (firstDone) firstDone.before(row);
  }
  orderChecklist(row);
  if (focused) event.target.focus({preventScroll:true});
});
function moveChecklistRow(row,target,after) {
  if (!target || row===target || !checklistRun(row).includes(target) ||
      checklistBox(row).checked!==checklistBox(target).checked) return;
  if (after) target.after(row);
  else target.before(row);
  row.closest('.rich-body').dispatchEvent(new Event('input',{bubbles:true}));
}
document.addEventListener('keydown',event=>{
  if (!event.target.matches('.rich-body .check-grip') || !['ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const row=event.target.closest('li.note-task'),down=event.key==='ArrowDown';
  moveChecklistRow(row,down?row.nextElementSibling:row.previousElementSibling,down);
  event.target.focus({preventScroll:true});
});
document.addEventListener('pointerdown',event=>{
  const grip=event.target.closest('.rich-body .check-grip');
  if (!grip || event.button!==0 || !event.isPrimary) return;
  const row=grip.closest('li.note-task');
  if (!row) return;
  event.preventDefault();
  const id=event.pointerId;
  grip.setPointerCapture(id);
  let target,after;
  function clear(){target?.removeAttribute('data-check-drop');target=null;}
  function track(e){
    if (e.pointerId!==id) return;
    clear();
    const next=document.elementFromPoint(e.clientX,e.clientY)?.closest('li.note-task');
    if (!next || next===row || !checklistRun(row).includes(next) || checklistBox(next).checked!==checklistBox(row).checked) return;
    const rect=next.getBoundingClientRect();
    target=next;
    after=e.clientY>=rect.top+rect.height/2;
    target.dataset.checkDrop=after?'after':'before';
  }
  function finish(e){
    if (e.pointerId!==id) return;
    grip.removeEventListener('pointermove',track);
    grip.removeEventListener('pointerup',finish);
    grip.removeEventListener('lostpointercapture',finish);
    if (e.type==='pointerup'){
      track(e);
      const destination=target;
      clear();
      moveChecklistRow(row,destination,after);
    } else clear();
  }
  grip.addEventListener('pointermove',track);
  grip.addEventListener('pointerup',finish);
  grip.addEventListener('lostpointercapture',finish);
});
document.addEventListener('beforeinput',event=>{
  if (event.inputType==='insertParagraph' && event.cancelable) continueChecklist(event);
});
document.addEventListener('keydown',event=>{
  if (event.key==='Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) continueChecklist(event);
});
document.addEventListener('selectionchange',()=>saveRichSelection(activeRichEditor()));
document.addEventListener('pointerdown',event=>{
  if (event.target.closest('.rich-toolbar')) saveRichSelection(activeRichEditor());
});
document.addEventListener('mousedown',event=>{
  if (event.target.closest('.rich-toolbar [data-command]')) event.preventDefault();
});
const richSelectCommands={richBlock:'formatBlock',richSize:'fontSize',richColor:'foreColor',richHighlight:'hiliteColor'};
document.addEventListener('change',event=>{
  const input=event.target;
  if (!input.closest('.rich-toolbar') || !Object.hasOwn(richSelectCommands,input.name) || !input.value) return;
  applyRichCommand(richSelectCommands[input.name],input.value);
  input.selectedIndex=0;
});
document.addEventListener('paste',event=>{
  if (!event.target.closest('.rich-body')) return;
  event.preventDefault();
  document.execCommand('insertText',false,event.clipboardData.getData('text/plain'));
});
document.addEventListener('drop',event=>{
  if (event.target.closest('.rich-body')) event.preventDefault();
});
