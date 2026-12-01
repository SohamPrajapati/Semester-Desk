function orderListByLayout(items,layout) {
  if (!layout) return items;
  const pinned=new Set(layout.pinned);
  const position=new Map(layout.order.map((id,index)=>[id,index]));
  return [...items].sort((a,b)=>Number(pinned.has(b.id))-Number(pinned.has(a.id)) ||
    (position.get(a.id) ?? layout.order.length)-(position.get(b.id) ?? layout.order.length));
}
