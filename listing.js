// Chrome serializes this function into the active tab. All helpers stay inside.
async function readListing(expectedPath,site='zillow',scanId){
  const realtor=site==='realtor';
  const clean=s=>(s||'').replace(/\s+/g,' ').trim();
  const visible=e=>e.getClientRects().length>0;
  const label=b=>clean(b.querySelector?.('span.button-text')?.innerText||b.innerText||b.getAttribute('aria-label'));
  const clickable='button,[role="button"],summary,a[href="#"],a:not([href])';
  const valid=b=>visible(b)&&!b.matches(':disabled,[aria-disabled="true"],[aria-busy="true"],a[href]:not([href="#"])');
  const toggle=b=>/^(?:show|view|see) (?:more|all|less)(?: property)?(?: details| features| facts (?:&|and) features)?$/i.test(label(b));
  const boundary=/^(?:find out more about this property|property history|home value|similar (?:homes|listings)|nearby homes|contact agent|neighborhood & schools|environmental risk|homes for you|recommended homes|other homes)\b/i;
  const progress=message=>{
    if(scanId)chrome.runtime.sendMessage({scanId,message}).catch(()=>{});
  };
  function controls(scope,heading,bounded){
    if(!scope)return null;
    const buttons=new Set();
    const end=bounded&&Array.from(scope.querySelectorAll('h2,h3,h4,[role="heading"],button'))
      .find(e=>visible(e)&&boundary.test(clean(e.innerText))&&(heading.compareDocumentPosition(e)&4));
    if(bounded&&!end)return null;
    // The listing description has its own Show more, which never reveals facts.
    const prose=b=>b.closest?.('p,[data-testid*="romance"]');
    const inside=b=>!prose(b)&&(!heading||((heading.compareDocumentPosition(b)&4)&&(!end||(b.compareDocumentPosition(end)&4))));
    for(const span of scope.querySelectorAll('span.button-text')){
      const b=span.closest?.(clickable);
      if(b&&scope.contains(b)&&visible(span)&&valid(b)&&inside(b)&&toggle(b))buttons.add(b);
    }
    const all=Array.from(scope.querySelectorAll(clickable)).filter(b=>valid(b)&&inside(b));
    for(const b of all)if(toggle(b))buttons.add(b);
    if(!buttons.size){
      for(const b of all){
        const id=b.getAttribute('aria-controls');
        if(b.getAttribute('aria-expanded')==='false'&&id&&/property[-_ ]?details|facts[-_ ]?and[-_ ]?features/i.test(id))buttons.add(b);
      }
    }
    return buttons.size===1?[...buttons][0]:null;
  }
  // Some listings hide just the parcel value behind its own Show button.
  function parcelReveal(scope,heading){
    if(!scope||!heading)return null;
    const names=/^(?:show|view|see|reveal)(?: (?:parcel|apn|tax id)(?: (?:numbers?|no\.?|id|#))?)?$/i;
    const parcel=/\b(?:parcel (?:numbers?|no\b|ids?|#)|apn|tax id)/i;
    const inRow=b=>{
      if(parcel.test(label(b)))return true;
      for(let e=b.parentElement,depth=0;e&&depth<3;e=e.parentElement,depth++){
        const row=clean(e.innerText);
        if(row.length>120)return false;
        if(parcel.test(row))return true;
      }
      return false;
    };
    const end=Array.from(scope.querySelectorAll('h2,h3,h4,[role="heading"],button'))
      .find(e=>visible(e)&&boundary.test(clean(e.innerText))&&(heading.compareDocumentPosition(e)&4));
    return Array.from(scope.querySelectorAll(clickable)).find(b=>names.test(label(b))&&valid(b)&&!revealed.has(b)&&
      (heading.compareDocumentPosition(b)&4)&&(!end||(b.compareDocumentPosition(end)&4))&&inRow(b))||null;
  }
  function readRealtor(){
    const address=Array.from(document.querySelectorAll('h1')).map(h=>clean(h.innerText))
      .find(s=>/\b[A-Z]{2}\s+\d{5}\b/i.test(s))||
      clean(document.title.split('|')[0]).match(/^.+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?$/i)?.[0]||'';
    const heading=Array.from(document.querySelectorAll('h2,h3,h4,[role="heading"],[data-testid*="property-detail"] h5,section > header,div[class*="title"],span[class*="title"]'))
      .find(h=>visible(h)&&!h.closest?.('button,nav,[role="tab"]')&&/^property details$/i.test(clean(h.innerText)));
    let section=heading?.parentElement||document.querySelector?.('[data-testid="property-details"],#property-details');
    let text='',button;
    for(let depth=0;section&&depth<9;depth++,section=section.parentElement){
      if(section.matches('body,main,html'))break;
      const lines=section.innerText.split('\n');
      const start=lines.findIndex(s=>/^property details$/i.test(clean(s)));
      if(start<0&&heading)continue;
      const body=lines.slice(start+1);
      const cutoff=body.findIndex(s=>boundary.test(clean(s)));
      const bounded=cutoff>=0;
      text=(bounded?body.slice(0,cutoff):body).join('\n').slice(0,100000);
      button=(!bounded||heading)?controls(section,heading,bounded):null;
      if(button||bounded)break;
    }
    // Some layouts put the heading, content and footer in separate siblings.
    // Use document order when there is no shared section below <main>.
    const base=heading?.closest?.('main')||document.querySelector?.('main')||document.body;
    let located=!!heading||!!section;
    if(base){
      const lines=base.innerText.split('\n').map(clean);
      const starts=lines.map((s,i)=>/^property details$/i.test(s)?i:-1).filter(i=>i>=0);
      const start=starts.at(-1);
      if(start!==undefined){
        const body=lines.slice(start+1);
        const end=body.findIndex(s=>boundary.test(s));
        const block=body.slice(0,end<0?body.length:end);
        const hasFacts=block.some(s=>/^(?:interior|exterior|listing|land info|other property info|community|property features|parcel number|county|apn)\b/i.test(s));
        if(hasFacts||heading){
          located=true;
          if(!button&&heading&&end>=0&&block.some(s=>/^(?:show|view|see) (more|less|all)\b/i.test(s)))
            button=controls(base,heading,true);
          if(hasFacts&&block.length&&block.join('\n').length>text.length)text=block.join('\n').slice(0,100000);
        }
      }
    }
    // Preserve separate label/value cells and line breaks from list layouts.
    text=text.replace(/^(?:[•*]\s*)?(county(?: name)?|county\/parish|parish|parcel (?:numbers?|id)|apn|tax id|pin)[ \t]*:?[ \t]*(?:\n|[\t]+)[ \t]*:?[ \t]*(?=[A-Za-z0-9])/gim,'$1: ');
    const rows=text.replace(/\u00a0/g,' ').replace(/(county(?: name)?|parish|parcel (?:number|id)|apn)\s*:\s*\n\s*/gi,'$1: ')
      .split('\n').map(s=>s.trim().replace(/^[•*]\s*/,''))
      .filter(s=>/^(?:county(?: name)?|county\/parish|parish|(?:assessor['’]?s? |tax )?parcel(?:\s*(?:numbers?|ids?|#|no\.?))?|apn|tax id|pin)\s*[:#]/i.test(s));
    return {address,text:rows.join('\n'),crumbs:'',button,located,reveal:parcelReveal(base,heading)};
  }
  function readZillow(){
    const title=document.querySelector('[role=dialog] h1')||document.querySelector('h1');
    const root=title?.closest('[role=dialog]')||document.querySelector('main')||document.body;
    const footer=root.querySelector('[data-testid="facts-and-features-wrapper-footer"]');
    const scope=footer||root.querySelector('[data-testid="facts-and-features-wrapper"]')||
      Array.from(root.querySelectorAll('h2,h3,[role="heading"]')).find(h=>/^facts\s*(?:&|and)\s*features$/i.test(clean(h.innerText)))?.closest('section');
    const text=root.innerText.split(/\n(?:Similar homes|Nearby homes|More homes like this|Homes for you)\s*\n/i)[0].slice(0,150000);
    const crumbs=Array.from(root.querySelectorAll('a[href*="-county-"],a[href*="-parish-"],[aria-label*="breadcrumb" i] a'))
      .map(a=>a.innerText?.trim()).filter(t=>t&&/ (County|Parish)$/i.test(t)).join('\n');
    return {address:clean(title?.innerText),text,crumbs,button:scope!==root?controls(scope):null};
  }
  function waitForChange(){
    return new Promise(resolve=>{
      let observer,timer;
      function finish(){observer?.disconnect();clearTimeout(timer);resolve();}
      if(typeof MutationObserver!=='undefined'){
        observer=new MutationObserver(()=>{
          observer.disconnect();
          clearTimeout(timer);
          timer=setTimeout(finish,75);
        });
        observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-expanded','hidden']});
      }
      timer=setTimeout(finish,200);
    });
  }
  const start=Date.now(),revealed=new Set();
  let lastButton=null,attempts=0,first=null,last=0,expanded=false,previous='',changed=start;
  for(;;){
    if(location.pathname!==expectedPath||![site+'.com','www.'+site+'.com'].includes(location.hostname))throw Error('Listing changed');
    const {button,reveal,...data}=realtor?readRealtor():readZillow();
    const now=Date.now();
    const ready=/\b(?:parcel\s*(?:numbers?|ids?|#|no\.?)|apn|tax id|pin)\s*[:#-]?\s*(?:[a-z]?\d{0,4}[a-z]?[ \t]+(?:-[ \t]+)?){0,5}[a-z0-9./-]*\d{3}/i.test(data.text);
    if(previous!==data.text){previous=data.text;changed=now;}
    const open=button&&(/\bless\b/i.test(label(button))||button.getAttribute('aria-expanded')==='true'||button.matches('details[open] > summary'));
    if(open&&!expanded){expanded=true;first??=now;progress('Looking for parcel numbers…');}
    // A slow render can keep the old label visible after a successful click.
    // Only retry if the control confirms collapse or was replaced during hydration.
    const collapsed=button&&(button.getAttribute('aria-expanded')==='false'||button!==lastButton);
    if(button&&!expanded&&attempts<2&&(!attempts||(!ready&&collapsed&&now-last>=2000))){
      progress(attempts?'Retrying expansion…':'Expanding property information…');
      first??=now;last=now;lastButton=button;attempts++;
      const target=button.querySelector?.('span.button-text');
      // A click on the nested label bubbles to the enclosing button too.
      if(target?.click&&visible(target))target.click();
      else button.click();
    }
    if(reveal&&revealed.size<5){
      progress('Showing parcel number…');
      revealed.add(reveal);
      first=changed=now;
      reveal.click();
    }
    if(ready&&data.address&&now-changed>=400&&now-(first??start)>=500)return data;
    if(now-(first??start)>=(first===null?4500:5500)){
      if(realtor)data.reason=!data.located?'section':revealed.size?'reveal':expanded?'empty':attempts?'toggle':'missing';
      return data;
    }
    await waitForChange();
  }
}
if(typeof module!=='undefined')module.exports=readListing;
