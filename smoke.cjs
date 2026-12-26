const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const nodes={},opened=[],session={},local={};
function node(){return {value:'',children:[],append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},focus(){}}}
const el=q=>nodes[q]??=node();
const store=obj=>({get:async()=>obj,set:async v=>Object.assign(obj,v),remove:async k=>delete obj[k]});
const chrome={runtime:{onMessage:{addListener(){}}},storage:{local:store(local),session:store(session)},
 tabs:{query:async()=>[{id:1,url:'https://www.zillow.com/homedetails/test/1_zpid/'}],create:({url})=>opened.push(url)},
 scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}};
const runInPage=chrome.scripting.executeScript;
const document={createElement:node,querySelector:el};
nodes['[role=dialog] h1']={innerText:'Heber, AZ 85928',closest:()=>null};
nodes.main={querySelectorAll:()=>[{innerText:'Navajo County'}],innerText:'Parcel 1: 201-27-009A, Parcel 2: 201-27-002B, Parcel 3: 201-27-009B\nParcel number: 20127009A\nSimilar homes\nParcel number: 123456789'};
let copied;
const navigator={clipboard:{writeText:async t=>copied=t}};
(async()=>{
 const openPopup=()=>vm.runInNewContext(fs.readFileSync(__dirname+'/popup.js','utf8'),{signedIn:Promise.resolve(),document,chrome,crypto:require("node:crypto"),confirm:()=>true,readListing:async(path,site)=>site==="realtor"?({address:'Canary Ln, Heber, AZ 85928',text:'County: Navajo\nParcel Number: 207-18-007 G'}):({address:nodes["[role=dialog] h1"].innerText,crumbs:"Navajo County",text:nodes.main.innerText.split("Similar homes")[0]}),location:{search:''},URL,navigator,listingCounty:require("./state.js").county,listingState:require("./state.js"),parcelIds:require('./parser.js')});
 await openPopup();
 assert.equal(el('#rows').children.length,3);
 assert.equal(el('#rows').children[0].children[1].ariaLabel,'Copy 20127009A');
 assert.equal(el('#dock').hidden,false);assert.equal(el('#searchBox').open,false);assert.equal(el('#edit').open,false);
 assert.equal(el("#name").textContent,"Arizona");
 assert.equal(el("#path").textContent,"/us/az/navajo");
 await el("#copyState").onclick();assert.equal(copied,"/us/az/navajo");
 assert.equal(el('#county').textContent,'Navajo County');
 await el('#copy').onclick();
 assert.equal(copied,'20127009A\n20127002B\n20127009B');
 const forgetFirst=()=>el('#rows').children[0].children[2].onclick();
 await forgetFirst();
 await openPopup();
 assert.equal(el('#rows').children.length,2);
 await el('#copy').onclick();
 assert.equal(copied,'20127002B\n20127009B');
 await forgetFirst();
 assert.equal(el('#copy').hidden,true);
 await forgetFirst();
 await openPopup();
 assert.equal(session.record.ids.length,0);
 assert.equal(el('#rows').children.length,0);
 await el('#clear').onclick();
 await openPopup();
 assert.equal(el('#rows').children.length,3);
 const search=()=>el('#search').onsubmit({preventDefault(){}});
 search();
 assert.equal(opened.shift(),'https://www.zillow.com/homes/Heber%2C-AZ-85928_rb/');
 el('#address').value='https://zillow.com.example.org/';search();
 assert.equal(opened.length,0);
 // A listing whose page shows neither state nor county.
 chrome.scripting.executeScript=async()=>[{result:{address:'',text:'Parcel number: 12345',crumbs:''}}];
 await openPopup();
 assert.equal(el("#copyState").hidden,true);assert.equal(el("#path").textContent,"");
 assert.equal(el('#county').textContent,'County unknown');
 el('#countyInput').value='Navajo';
 await el('#applyCounty').onclick();
 assert.equal(el('#county').textContent,'Navajo County');
 await el('#clear').onclick();assert.equal(session.record,undefined);
 chrome.scripting.executeScript=runInPage;
 chrome.tabs.query=async()=>[{id:2,url:'https://www.realtor.com/realestateandhomes-detail/Test_M99911-12467'}];
 await openPopup();
 assert.equal(el('#site').textContent,'Realtor.com');
 assert.equal(session.record.ids[0],'20718007G');
 assert.equal(el('#path').textContent,'/us/az/navajo');
 await el('#rows').children[0].children[1].onclick();
 assert.equal(copied,'20718007G');
 el('#countyInput').value='Apache';
 await el('#applyCounty').onclick();
 await el('#retry').onclick();
 assert.equal(el('#path').textContent,'/us/az/apache');
 assert.equal(el('#rows').children.length,1);

 el('#search').onsubmit({preventDefault(){},submitter:{id:'realtor'}});
 assert.ok(opened.shift().startsWith('https://www.realtor.com/realestateandhomes-search/'));
 el('#address').value='https://realtor.com.example.org/';search();assert.equal(opened.length,0);
 chrome.tabs.query=async()=>[{id:3,url:'https://www.realtor.com/realestateandhomes-detail/37-Big-Buck-Ln_Williford_AR_72482_M92828-78758?property_id=9282878758'}];
 chrome.scripting.executeScript=async()=>[{result:{address:'37 Big Buck Ln, Williford, AR 72482',text:'',reason:'missing'}}];
 await openPopup();
 assert.equal(el('#fallback').hidden,false);
 assert.match(el('#hint').textContent,/No parcel number.*save this listing by address/);
 assert.equal(el('#retry').hidden,false);assert.equal(el('#edit').open,true,'A missing county is asked for');
 el('#lookup').onclick();
 assert.match(new URL(opened.shift()).searchParams.get('q'),/37 Big Buck Ln/);
 el('#countyInput').value='Sharp';
 await el('#applyCounty').onclick();
 assert.equal(el('#path').textContent,'/us/ar/sharp');
 el('#manualId').value='109-00048-000';
 await el('#addId').onclick();
 await el('#retry').onclick();
 assert.equal(session.record.ids[0],'109-00048-000');
 assert.equal(el('#path').textContent,'/us/ar/sharp');
 await el('#rows').children[0].children[1].onclick();
 assert.equal(copied,'109-00048-000');
 console.log('Missing APN, manual entry, county path and retry passed');
 const html=fs.readFileSync(__dirname+'/popup.html','utf8');
 assert.match(html,/<button id="saveProperty" disabled>Save<\/button>/);
 for(const removed of ['Find parcel to save','Open address in DreamBuilds','Paste listing text','DreamBuilds settings'])
  assert.ok(!html.includes(removed));
 assert.match(html,/Build your dream build with <strong>DreamBuilds PRO<\/strong>/);
 assert.equal(html.split('href="https://dreambuilds-ai-frontend-theta.vercel.app/pricing" target="_blank" rel="noopener noreferrer"').length,3);
 // Every element the scripts look up must still exist in the popup.
 for(const file of ['popup.js','popup-auth.js'])
  for(const [,id] of fs.readFileSync(__dirname+'/'+file,'utf8').matchAll(/(?:\$|querySelector)\(['"]#(\w+)['"]\)/g))
   assert.ok(html.includes(`id="${id}"`),`${file} needs #${id}`);
 chrome.tabs.query=async()=>[{id:4,url:'https://example.com/'}];
 await el('#clear').onclick();el('#dock').hidden=true;
 await openPopup();
 assert.equal(el('#dock').hidden,true,'No Save without a listing');assert.equal(el('#searchBox').open,true);
 console.log('Mock listing, copy, single Save button, search, host check and clear passed');
})();
