function resourceURL(value) {
  if (typeof value!=='string' || value.length>4000) return null;
  try {
    const url=new URL(value.trim());
    return ['https:','http:'].includes(url.protocol) && !url.username && !url.password && url.href.length<=4000?url:null;
  } catch {return null;}
}
