function parcelIds(text) {
  const found = new Map();
  const label = /\b(?:assessor['’]?s?\s+parcel|tax\s+parcel|parcels?\b|tax\b|apns?\b|pin\b)(?:[ \t]*(?:numbers?\b|nos?\.?(?=\s|:)|ids?\b|#)|[ \t]+\d{1,2}(?=\s*:)|(?<=apns?)|(?<=pin)|(?<=parcels)(?=:)|(?<=parcel)(?=:))[\s:#–-]*/gi;
  const part=String.raw`(?:[A-Za-z0-9]*\d[A-Za-z0-9]*|[A-Za-z]|[A-Z]{2}(?=[ \t]+[A-Za-z0-9]*\d))(?:[-./][A-Za-z0-9]+)*`;
  const spaced=new RegExp(String.raw`^${part}(?:[ \t]+(?:-[ \t]+)?${part}){1,7}(?=[ \t]*(?:$|[\n\r,;)&]|\.(?:\s|$)|(?:and|[Pp]arcels?|PARCELS?|APNs?|[Tt]ax|PIN)\b))`);
  const clean = text.replace(/\u00a0/g,' ').replace(/[‑–]/g,'-');
  for(const m of clean.matchAll(label)){
    let tail = clean.slice(m.index+m[0].length,m.index+m[0].length+500);
    while(tail){
      let token = tail.match(/^[a-z0-9]+(?:[-./][a-z0-9]+)*(?=$|[\s,;)&.]|\/\s)/i)?.[0];
      // Some counties space out one ID, such as 061 B 094. Join only when the
      // whole run ends cleanly, so "123-45-678 5 acres" keeps just the ID.
      const run=tail.match(spaced)?.[0];
      if(run){
        const [head,...others]=run.split(/[ \t]+/);
        const isFullId=s=>s.replace(/\D/g,'').length>=6;
        if(!(isFullId(head)&&others.some(isFullId)))token=run;
      }
      if(!token || token.length>40 || token.replace(/\D/g,'').length<3 ) break;
      const compact=token.replace(/[-\s]/g,'');
      const key=compact.replace(/\./g,'').toUpperCase();
      if(!found.has(key)) found.set(key,compact);
      const rest=tail.slice(token.length);
      const join=rest.match(/^\s*(?:,|;|&|\band\b)\s*#?\s*/i);
      if(!join) break;
      tail=rest.slice(join[0].length);
    }
  }
  return [...found.values()];
}
if(typeof module!=='undefined') module.exports=parcelIds;
