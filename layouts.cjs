const assert=require('node:assert/strict');
const read=require(process.argv[2]||'./listing.js');
const parse=require('./parser.js');
const examples=[{"addr":"1870 Winter Pl, Heber, AZ 85928","rows":["Listing","Other Property Info","County: Navajo","Parcel Number: 207-32-137"]},{"addr":"Par 007G Canary Ln, Heber, AZ 85928","rows":["Listing","Other Property Info","County: Navajo","Parcel Number: 207-18-007 G"]},{"addr":"Sec 19 Sec 19 T15n, Heber, AZ 85928","rows":["Listing","Other Property Info","County: Navajo","Parcel Number: 111-18-019"]}];
examples.push({addr:'1 Test Rd, Macon, GA 31201',rows:['Other Property Info','Parcel Number: 061 B 094']});
examples.push({addr:'37 Big Buck Ln, Williford, AR 72482',rows:['Exterior','Roofing: Fiberglass']});
const path='/realestateandhomes-detail/Example_M92828-78758';
global.location={pathname:path,hostname:'www.realtor.com'};
async function simulate({addr,rows},mode){
 let now=100,clicked=0;
 Date.now=()=>now;
 global.setTimeout=(f,ms)=>{now+=ms;f()};
 const hasAPN=rows.some(s=>s.startsWith('Parcel Number'));
 const node={getClientRects:()=>[1],matches:()=>false,getAttribute:()=>null,compareDocumentPosition(other){return other.order>this.order?4:2}};
 const span={...node,get innerText(){return clicked?'Show less':'Show more'},closest:()=>btn,click(){clicked++}};
 const btn={...node,order:2,querySelector:()=>span,get innerText(){return span.innerText},click(){throw Error('Expected nested label click')}};
 const stop={...node,order:3,innerText:'Find out more about this property.'};
 const other={...node,order:4,innerText:'Show more',click(){throw Error('Unrelated button')}};
 const main={...node,matches:q=>q.includes('main'),contains:()=>true,
   get innerText(){return ['Property details','Home value',addr,'Property details','Exterior',...(clicked||!hasAPN?rows:[]),hasAPN?span.innerText:'',stop.innerText,'Similar homes','Parcel Number: 111111'].join('\n')},
   querySelectorAll:q=>q.startsWith('h2')?[stop]:q==='span.button-text'?(hasAPN?[span]:[]):hasAPN?[btn,other]:[other]};
 const heading={...node,order:1,innerText:'Property details',parentElement:main,closest:q=>q==='main'?main:null};
 global.document={title:addr,body:main,querySelector:q=>q==='main'?main:null,querySelectorAll:q=>q==='h1'?[{innerText:addr}]:[heading]};
 const result=await read(path,'realtor');
 const ids=parse(result.text);
 console.log(addr,ids,clicked,result.reason||'');
 if(!mode){
   assert.equal(clicked,hasAPN?1:0);
   assert.deepEqual(ids,hasAPN?[rows.at(-1).slice(15).replace(/[\s-]/g,'')]:[]);
   if(!hasAPN)assert.equal(result.reason,'missing');
 }
}
(async()=>{for(const example of examples)await simulate(example,process.argv[2]);})();
