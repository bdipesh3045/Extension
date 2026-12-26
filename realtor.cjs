const assert=require('node:assert/strict');
const read=require('./listing.js'),parse=require('./parser.js'),state=require('./state.js');
global.location={hostname:'www.realtor.com',pathname:'/realestateandhomes-detail/Test_M99911-12467'};
async function run(mode){
  let clock=100,clicks=0,shown=mode==='open'?0:Infinity,watchers=0,mutations=0;
  Date.now=()=>clock;
  global.setTimeout=(f,ms)=>{clock+=ms;f()};
  global.MutationObserver=class {
    constructor(fn){this.fn=fn;}
    observe(){watchers++;this.live=true;if(!mutations++){this.fn();}}
    disconnect(){if(this.live)watchers--;this.live=false;}
  };
  const view={getClientRects:()=>[1],matches:()=>false,getAttribute:()=>null,
    compareDocumentPosition(other){return other.order>this.order?4:2}};
  const span={...view,get innerText(){return clock>=shown?'Show less':'Show more'},closest:()=>button};
  const button={...view,order:2,innerText:'Show more ▾',querySelector:()=>span,
    getAttribute:k=>k!=='aria-expanded'?null:mode==='aria'?'true':['retry','stuck'].includes(mode)?'false':null,
    click(){
      clicks++;
      if(mode==='retry'&&clicks===1||mode==='stuck')return;
      shown=clock+(mode==='slow'?4200:700);
    }};
  const other={...view,order:4,innerText:'Show more',click(){throw Error('Clicked similar homes')}};
  // Live layout: the listing description has its own Show more above the facts.
  const prose={...view,order:1.5,innerText:'Show more',closest:q=>q.split(',').includes('p')?{}:null,click(){throw Error('Clicked description')}};
  const end={...view,order:3,innerText:'Similar homes'};
  const section={...view,contains:b=>b===button,
    querySelectorAll(q){
      if(q.startsWith('h2'))return [button,end,other];
      if(q==='span.button-text')return mode==='missing'?[]:[span];
      return mode==='missing'?[other]:mode==='description'?[prose,button,other]:[button,other];
    },
    get innerText(){return 'Property details\nListing\nOther Property Info\nCounty: Navajo\nMLS ID: 234455\n'+
      (clock>=shown?'Parcel Number:\n207-18-007 G\nParcel Number: 207-32-137\n':'')+
      (mode==='missing'?'':span.innerText+'\n')+'Similar homes\nParcel Number: 000-111-222'}};
  const heading={...view,order:1,innerText:'Property details',parentElement:section};
  global.document={title:'Test',querySelectorAll:q=>q==='h1'?[{innerText:'Test Ln, Heber, AZ 85928'}]:clock>=400?[heading]:[]};
  const result=await read(location.pathname,'realtor');
  assert.equal(clicks,({open:0,missing:0,aria:0,retry:2,stuck:2})[mode]??1,mode);
  assert.equal(state(result.address).path,'/us/az');
  assert.equal(state.county(result.text).slug,'navajo');
  assert.deepEqual(parse(result.text),['missing','stuck','aria'].includes(mode)?[]:['20718007G','20732137'],mode);
  assert.equal(watchers,0);assert.ok(mutations>0);
}
(async()=>{
 for(const mode of ['open','closed','missing','aria','retry','slow','stuck','description'])await run(mode);
 await assert.rejects(read('/different','realtor'));
 assert.deepEqual(parse('Parcel Number: 207-18-007 G\nAPN: 20718007G'),['20718007G']);
 console.log('Realtor nested label, observer cleanup, slow loads, retries, open/closed, missing, nearby exclusions and navigation passed');
})();
