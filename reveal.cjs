const assert=require('node:assert/strict');
const read=require('./listing.js'),parse=require('./parser.js');
const path='/realestateandhomes-detail/Example_M1-1';
global.location={pathname:path,hostname:'www.realtor.com'};
async function run(mode){
  let now=100,shown=Infinity,clicks=0;
  Date.now=()=>now;
  global.setTimeout=(f,ms)=>{now+=ms;f()};
  const view={getClientRects:()=>[1],matches:()=>false,getAttribute:()=>null,
    compareDocumentPosition(o){return o.order>this.order?4:2}};
  const open=()=>now>=shown;
  const row={get innerText(){return 'Parcel Number:\n'+(open()?'207-32-137\nHide':'Show')}};
  const show={...view,order:2,parentElement:mode==='unrelated'?{innerText:'Monthly payment\nShow'}:row,
    get innerText(){return open()?'Hide':'Show'},click(){clicks++;if(mode!=='stuck')shown=now+700}};
  const stop={...view,order:3,innerText:'Similar homes'};
  // Same markup on a nearby home must never be clicked.
  const nearby={...view,order:4,innerText:'Show',parentElement:{innerText:'Parcel Number:\nShow'},click(){throw Error('Clicked nearby home')}};
  const all=q=>q.startsWith('h2')?[stop]:q.startsWith('button')?[show,nearby]:[];
  const main={...view,matches:q=>q.includes('main'),contains:()=>true,querySelectorAll:all,
    get innerText(){return 'Property details\nCounty: Navajo\n'+row.innerText+'\nSimilar homes\nParcel Number: 111111'}};
  const heading={...view,order:1,innerText:'Property details',parentElement:main,closest:q=>q==='main'?main:null};
  global.document={title:'',body:main,querySelector:q=>q==='main'?main:null,
    querySelectorAll:q=>q==='h1'?[{innerText:'1 Test Ln, Heber, AZ 85928'}]:[heading]};
  const result=await read(path,'realtor');
  assert.equal(clicks,mode==='unrelated'?0:1,mode);
  assert.deepEqual(parse(result.text),mode==='works'?['20732137']:[],mode);
  if(mode==='stuck')assert.equal(result.reason,'reveal');
}
(async()=>{for(const mode of ['works','stuck','unrelated'])await run(mode);
console.log('Parcel Show button, failed reveal, unrelated and nearby buttons passed')})();
