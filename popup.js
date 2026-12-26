const $=selector=>document.querySelector(selector);
const say=message=>$('output').textContent=message;
const field=$('#address');
const zillow=u=>u.protocol==='https:' && ['www.zillow.com','zillow.com'].includes(u.hostname);
const realtor=u=>u.protocol==='https:' && ['www.realtor.com','realtor.com'].includes(u.hostname);
function appOrigin(){
  const u=new URL($('#origin').value.trim());
  if(u.protocol!=='https:' && !(u.protocol==='http:' && ['localhost','127.0.0.1'].includes(u.hostname))) throw Error();
  return u.origin;
}
async function copy(value){
  try{await navigator.clipboard.writeText(value);say('Copied to clipboard.');}
  catch{say('Select the value and copy it manually.');}
}
let saving=false;
const reasons={
  reveal:'Clicked Show beside the parcel number, but no number appeared. Click it on the page, then retry.',
  section:'Could not locate Property details. Scroll to that section and retry.',
  toggle:'Could not confirm expansion. Click Show more under Property details, then retry.',
  empty:'Property details opened, but no labeled parcel number was found.',
  missing:'No parcel number or unique Show more button found in Property details. Check the section or look up the parcel separately.'
};
$('#lookup').onclick=()=>{
  const q=field.value.trim();
  if(!q||/^https?:/i.test(q))return say('Enter the property address first.');
  const url=new URL('https://www.google.com/search');
  url.searchParams.set('q',q+' county assessor parcel number APN');
  chrome.tabs.create({url:url.href});
};
function show(record,previous=false){
  const {address,ids,state=listingState(address)}=record;
  $("#state").hidden=false;
  $("#name").textContent=state?.name||"State unknown";
  const path=state?state.path+(record.county?'/'+record.county.slug:''):'';
  $('#county').textContent=record.county?.name||'County unknown';
  $('#path').textContent=path;
  $('#countyInput').value=record.county?.name||'';
  $('#countyEdit').open=false;
  $('#applyCounty').onclick=async()=>{
    const value=$('#countyInput').value.trim();
    const county=listingCounty('County: '+value,state);
    if(value&&!county)return say('Enter a county name, such as Navajo.');
    const next={...record,county,manualCounty:true,reviewed:true};
    await chrome.storage.session.set({record:next});
    show(next,previous);
    say('County updated for this listing.');
  };
  $("#copyState").hidden=!state;
  $("#copyState").onclick=state?()=>copy(path):null;
  $('#site').textContent=record.source?(realtor(new URL(record.source))?'Realtor.com':'Zillow'):'';
  $('#title').textContent=address||'Listing text';
  $('#hint').textContent=(previous?'Last saved listing · ':'')+(ids.length?
    ids.length+' possible parcel ID'+(ids.length===1?'':'s')+'. Check against the listing and county records.':
    'No labeled IDs found. Expand the property details, then reopen or paste the text below.');
  if(!ids.length&&record.reason)$('#hint').textContent=reasons[record.reason];
  $('#fallback').hidden=ids.length>0;
  $('#manualId').value='';
  $('#addId').onclick=async()=>{
    const value=$('#manualId').value.trim();
    if(!/^[a-z0-9][a-z0-9 ./-]*$/i.test(value)||value.replace(/\D/g,'').length<3)
      return say('Enter a single parcel ID with at least three digits.');
    if(field.value.trim()!==record.address)return say('Use the address shown above or start a new search.');
    const next={...record,ids:[value],manualId:true,reviewed:true,forgotten:false,reason:null};
    await chrome.storage.session.set({record:next});
    show(next);
    say('Manually entered ID saved for this browser session.');
  };
  if(record.manualId&&ids.length)$('#hint').textContent='Manually entered parcel ID. Check it against the county record.';
  if(record.forgotten && !ids.length) $('#hint').textContent='All IDs forgotten. Use Forget listing to reset before scanning again.';
  $('#rows').replaceChildren();
  for(const id of ids){
    const row=document.createElement('div'),button=document.createElement('button');
    button.textContent='Copy';
    button.onclick=()=>copy(id);
    button.title='Copy '+id;
    const forget=document.createElement('button');
    forget.textContent='Forget';
    forget.title='Forget '+id+' in this browser only';
    forget.onclick=async()=>{
      if(saving)return;
      saving=true;
      try{
        const next={...record,ids:ids.filter(value=>value!==id),manualId:false,forgotten:true,reviewed:true};
        await chrome.storage.session.set({record:next});
        show(next,previous);
        say('Parcel ID removed from this browser session.');
      }catch{say('Could not forget this ID. Try again.');}
      finally{saving=false;}
    };
    row.append(id,button,forget);
    $('#rows').append(row);
  }
  $('#copy').hidden=ids.length<2;
  $('#copy').onclick=()=>copy(ids.join('\n'));
  $('#clear').hidden=false;
  $("#localNote").hidden=!ids.length;
}
async function capture(address,text,source='',crumbs='',prior=null,reason=null){
  const record={address,source,reason,ids:parcelIds(text),state:listingState(address,text)};
  record.county=listingCounty(text+'\n'+crumbs,record.state);
  if(prior?.manualCounty){record.county=prior.county;record.manualCounty=true;}
  if(prior?.manualId&&prior.ids.length&&!record.ids.length){record.ids=prior.ids;record.manualId=true;record.reviewed=true;}
  field.value=address;
  await chrome.storage.session.set({record});
  show(record);
}
$('#clear').onclick=async()=>{
  await chrome.storage.session.remove('record');
  location.href='popup.html?clear';
};
$('#parse').onclick=()=>capture(field.value.trim(),$('textarea').value);
$('#search').onsubmit=e=>{
  e.preventDefault();
  const q=field.value.trim();
  if(!q) return say('Enter an address.');
  let url;
  if(/^https?:\/\//i.test(q)){
    try{const u=new URL(q);if(!zillow(u)&&!realtor(u))throw Error();url=u.href;}
    catch{return say('Use a Zillow or Realtor.com HTTPS link or type a street address.');}
  }else if(e.submitter?.id==='realtor'){
    url='https://www.realtor.com/realestateandhomes-search/'+encodeURIComponent(q.replace(/,\s*/g,'_').replace(/\s+/g,'-'));
  }else url='https://www.zillow.com/homes/'+encodeURIComponent(q.replace(/\s+/g,'-'))+'_rb/';
  chrome.tabs.create({url});
};
$('#save').onclick=async()=>{
  try{const origin=appOrigin();await chrome.storage.local.set({origin});$('#origin').value=origin;say('App URL saved.');}
  catch{say('Use HTTPS or a local development URL.');}
};
$('#find').onclick=()=>{
  const q=field.value.trim();
  if(!q||/^https?:/i.test(q))return say('Enter a property address first.');
  try{
    const u=new URL('/find',appOrigin());
    u.searchParams.set('mode','advanced');u.searchParams.set('q',q);
    chrome.tabs.create({url:u.href});
  }catch{$('details:last-of-type').open=true;$('#origin').focus();say('Set your DreamBuilds app URL first.');}
};
let running=false,activeScan;
chrome.runtime.onMessage.addListener((event,sender)=>{
  if(activeScan&&event.scanId===activeScan.id&&sender.tab?.id===activeScan.tab)
    $('#title').textContent=event.message;
});
async function scan(retry=false){
  if(running||saving)return;
  running=true;
  $('#retry').disabled=true;
  $('#parse').disabled=true;
  say('');
  try{
    if(!retry)$('#origin').value=(await chrome.storage.local.get('origin')).origin||'';
    if(location.search&&!retry)return;
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    const u=new URL(tab.url||'about:blank');
    const isRealtor=realtor(u)&&u.pathname.startsWith('/realestateandhomes-detail/');
    const {record}=await chrome.storage.session.get('record');
    if(!isRealtor&&!(zillow(u)&&u.pathname.startsWith('/homedetails/'))){
      if(record){field.value=record.address;show(record,true);}
      return;
    }
    const source=u.origin+u.pathname;
    const prior=record?.source===source?record:null;
    $('#retry').hidden=false;
    if(prior?.reviewed&&!retry&&(prior.forgotten||prior.manualId||!prior.manualCounty)){
      field.value=prior.address;
      show(prior,true);
      say(prior.manualId?'Saved manual entry. Retry to check the listing again.':'Retry scan will read the listing again, including forgotten IDs.');
      return;
    }
    if(retry&&prior?.forgotten&&!confirm('Scan this listing again? Previously forgotten IDs may reappear.'))return;
    for(const id of ['state','copy','clear','localNote','fallback'])$('#'+id).hidden=true;
    $('#rows').replaceChildren();
    $('#site').textContent=isRealtor?'Realtor.com':'Zillow';
    $('#title').textContent=isRealtor?'Locating Property details…':'Locating Facts & features…';
    $('#hint').textContent='Keep this popup open while the listing loads.';
    activeScan={id:crypto.randomUUID(),tab:tab.id};
    const [{result}]=await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:readListing,args:[u.pathname,isRealtor?'realtor':'zillow',activeScan.id]
    });
    if(!result)throw Error('No result');
    if(result.address||parcelIds(result.text).length){
      await capture(result.address,result.text,source,result.crumbs,prior,result.reason);
    }else{
      $('#title').textContent='No property details found';
      $('#hint').textContent='Scroll to the property details and retry, or paste listing text below.';
    }
  }catch{
    $('#title').textContent='Could not read this tab';
    $('#hint').textContent='Open a property listing and retry, or paste the details below.';
    $('#retry').hidden=false;
  }finally{
    running=false;activeScan=null;
    $('#retry').disabled=false;
    $('#parse').disabled=false;
  }
}
$('#retry').onclick=()=>scan(true);
signedIn.then(()=>scan());
