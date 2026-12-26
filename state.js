const states = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|District of Columbia'.split('|');
const codes = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' ');
function listingState(address='',text=''){
  function parse(line){
    line=line.trim().replace(/\s+/g,' ').toUpperCase();
    const zip=/[ ,]+\d{5}(?:-\d{4})?$/;
    const hasZip=zip.test(line);
    const place=line.replace(zip,'').trim().replace(/,$/,"").trim();
    const part=place.split(',').pop().trim();
    const code=hasZip ? place.split(' ').pop() : part;
    let i=codes.indexOf(code);
    if(i<0)i=states.findIndex(name=>name.toUpperCase()===part);
    if(i<0)return null;
    return {name:states[i],path:'/us/'+codes[i].toLowerCase()};
  }
  if(/^https?:\/\//i.test(address)){
    const slug=address.match(/^https:\/\/(?:www\.)?zillow\.com\/homedetails\/([^/?#]+)/i);
    address=slug?slug[1].replace(/(\d{5})-\d{4}$/,'$1').replaceAll('-',' '):'';
  }
  const direct=parse(address);
  if(direct)return direct;
  for(const line of text.split('\n').slice(0,10)){
    if(/^\s*state\s*:/i.test(line)||/,\s*[A-Za-z ]+[, ]+\s*\d{5}(-\d{4})?\s*$/.test(line)){
      const result=parse(line.replace(/^\s*state\s*:/i,''));
      if(result)return result;
    }
  }
  return null;
}
if(typeof module!=='undefined')module.exports=listingState;

function listingCounty(text,state){
  const matches=new Map();
  for(const raw of text.split(/\n|›|»| > /)){
    const line=raw.trim();
    const label=/^(?:county(?: name)?|parish|county\/parish)\s*:\s*/i;
    if(!label.test(line)&&!/\s(?:County|Parish)$/i.test(line))continue;
    const name=line.replace(label,'').replace(/\s+(County|Parish)$/i,'').trim().replace(/\s+/g,' ');
    if(!/^[A-Za-z][A-Za-z.'’ -]{0,48}$/.test(name)||name.split(' ').length>5||
       /^(?:unknown|none|null|not available|unincorporated|other|county|parish)$/i.test(name))continue;
    const slug=name.toLowerCase().replace(/[.'’]/g,'').replace(/ +/g,'-');
    const suffix=state?.path==='/us/la'||/ Parish$/i.test(line)?'Parish':'County';
    matches.set(slug,{name:name+' '+suffix,slug});
  }
  return matches.size===1?[...matches.values()][0]:null;
}
if(typeof module!=='undefined')module.exports.county=listingCounty;
