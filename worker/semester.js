function semesterPeriod(title) {
  const match=typeof title==='string' && title.trim().match(/^(Summer|Winter)\s+(\d{4})(?:\s*\/\s*(\d{2}|\d{4}))?$/i);
  if (!match) return null;
  const winter=match[1].toLowerCase()==='winter';
  const year=Number(match[2]), next=String(year+1);
  if (year<1900 || year>9998 || (winter
    ? match[3]!==next && match[3]!==next.slice(-2)
    : match[3])) return null;
  return {
    title:winter?'Winter '+year+'/'+next.slice(-2):'Summer '+year,
    start:year+(winter?'-10-01':'-04-01'),
    end:winter?next+'-04-01':year+'-10-01'
  };
}
