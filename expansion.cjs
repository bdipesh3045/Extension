const assert=require('node:assert/strict'), read=require('./listing.js'),parse=require('./parser.js');
global.location={hostname:'www.zillow.com',pathname:'/homedetails/test'};
async function check(mode){
  let clock=100, clicks=0, reveal=Infinity;
  Date.now=()=>clock;
  global.setTimeout=(cb,ms)=>{clock+=ms;cb()};
  const control={innerText:mode==='open'?'Show less':'Show more',getClientRects:()=>[1],
    matches:()=>false,closest:()=>null,getAttribute:()=>null,
    click(){clicks++;reveal=clock+900;this.innerText='Show less'}};
  const footer={querySelectorAll:()=>[control]};
  const root={querySelector:q=>q.includes('wrapper-footer')&&clock>=500&&mode!=='missing'?footer:null,
    querySelectorAll:q=>q.startsWith('button')?[control]:[],
    get innerText(){return clock>=reveal||mode==='open'?'Parcel number: 061 B 094\nZoning: R1':''}};
  global.document={querySelector:q=>q==='main'?root:null};
  const result=await read(location.pathname);
  assert.equal(clicks,mode==='closed'?1:0);
  assert.deepEqual(parse(result.text),mode==='missing'?[]:['061B094']);
}
(async()=>{for(const mode of ['closed','open','missing'])await check(mode);
console.log('Delayed expansion, already open and missing footer passed')})();
