const $=selector=>document.querySelector(selector);
const say=message=>$('output').textContent=message;
const field=$('#address');
const zillow=u=>u.protocol==='https:' && ['www.zillow.com','zillow.com'].includes(u.hostname);
const realtor=u=>u.protocol==='https:' && ['www.realtor.com','realtor.com'].includes(u.hostname);
async function copy(value){
  try{await navigator.clipboard.writeText(value);say('Copied to clipboard.');}
  catch{say('Select the value and copy it manually.');}
}
let saving=false,onListing=false;
const reasons={
  reveal:'Clicked Show beside the parcel number, but no number appeared. Click it on the page, then scan again.',
  section:'Could not locate Property details. Scroll to that section and scan again.',
  toggle:'Could not confirm expansion. Click Show more under Property details, then scan again.',
  empty:'Property details opened, but no labeled parcel number was found.',
  missing:'No parcel number found on this page.'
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
  $('#listing').className='';
  $('#dock').hidden=false;
  $("#state").hidden=false;
  $("#name").textContent=state?.name||"State unknown";
  const path=state?state.path+(record.county?'/'+record.county.slug:''):'';
  $('#county').textContent=record.county?.name||'County unknown';
  $('#path').textContent=path;
  $('#countyInput').value=record.county?.name||'';
  // A missing county is the one detail worth asking for directly.
  $('#edit').hidden=false;
  $('#edit').open=!record.county;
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
  $('#hint').textContent=(previous?'Last viewed listing. ':'')+(ids.length?
    ids.length+' parcel ID'+(ids.length===1?'':'s')+' found. Check against county records.':
    'No parcel ID found.');
  if(!ids.length&&record.reason)$('#hint').textContent=reasons[record.reason];
  if(!ids.length&&address)$('#hint').textContent+=' You can still save this listing by address.';
  $('#retry').hidden=!onListing||ids.length>0;
  $('#rescan').hidden=!onListing||!ids.length;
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
  if(record.forgotten && !ids.length) $('#hint').textContent='All IDs removed. Use Forget listing to reset, or save by address.';
  $('#rows').replaceChildren();
  for(const id of ids){
    const row=document.createElement('div'),button=document.createElement('button');
    button.className='icon copy';
    button.ariaLabel='Copy '+id;
    button.onclick=()=>copy(id);
    button.title='Copy '+id;
    const forget=document.createElement('button');
    forget.className='icon remove';
    forget.ariaLabel='Remove '+id;
    forget.title='Remove '+id+' from this browser only';
    forget.onclick=async()=>{
      if(saving)return;
      saving=true;
      try{
        const next={...record,ids:ids.filter(value=>value!==id),manualId:false,forgotten:true,reviewed:true};
        await chrome.storage.session.set({record:next});
        show(next,previous);
        say('Parcel ID removed from this browser session.');
      }catch{say('Could not remove this ID. Try again.');}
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
let running=false,activeScan;
chrome.runtime.onMessage.addListener((event,sender)=>{
  if(activeScan&&event.scanId===activeScan.id&&sender.tab?.id===activeScan.tab)
    $('#hint').textContent=event.message;
});
async function scan(retry=false){
  if(running||saving)return;
  running=true;
  $('#retry').disabled=true;
  say('');
  try{
    if(location.search&&!retry)return;
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    const u=new URL(tab.url||'about:blank');
    const isRealtor=realtor(u)&&u.pathname.startsWith('/realestateandhomes-detail/');
    onListing=isRealtor||(zillow(u)&&u.pathname.startsWith('/homedetails/'));
    $('#searchBox').open=!onListing;
    const {record}=await chrome.storage.session.get('record');
    if(!onListing){
      if(record){field.value=record.address;show(record,true);}
      return;
    }
    const source=u.origin+u.pathname;
    const prior=record?.source===source?record:null;
    if(prior?.reviewed&&!retry&&(prior.forgotten||prior.manualId||!prior.manualCounty)){
      field.value=prior.address;
      show(prior,true);
      say(prior.manualId?'Using your manual entry. Scan again to read the listing.':'Showing your edited listing. Scan again to restore removed IDs.');
      return;
    }
    if(retry&&prior?.forgotten&&!confirm('Scan this listing again? Removed IDs may reappear.'))return;
    for(const id of ['state','edit','retry','fallback','dock'])$('#'+id).hidden=true;
    $('#rows').replaceChildren();
    $('#site').textContent=isRealtor?'Realtor.com':'Zillow';
    $('#listing').className='scanning';
    $('#title').textContent='Reading this listing';
    $('#hint').textContent='Keep this popup open for a moment.';
    activeScan={id:crypto.randomUUID(),tab:tab.id};
    const [{result}]=await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:readListing,args:[u.pathname,isRealtor?'realtor':'zillow',activeScan.id]
    });
    if(!result)throw Error('No result');
    if(result.address||parcelIds(result.text).length){
      await capture(result.address,result.text,source,result.crumbs,prior,result.reason);
    }else{
      $('#title').textContent='No property details found';
      $('#hint').textContent='Scroll to the property details, then scan again.';
      $('#retry').hidden=false;
    }
  }catch{
    $('#title').textContent='Could not read this tab';
    $('#hint').textContent='Open a property listing, then scan again.';
    $('#retry').hidden=false;
  }finally{
    running=false;activeScan=null;
    $('#listing').className='';
    $('#retry').disabled=false;
  }
}
$('#retry').onclick=$('#rescan').onclick=()=>scan(true);
signedIn.then(()=>scan());
