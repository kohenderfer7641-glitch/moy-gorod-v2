const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const source=['data.js','app.js','visits.js'].map(x=>fs.readFileSync(path.join(__dirname,x),'utf8')).join('\n');
const records=new Map(),calls=[];let seq=0,offline=false,copied='',legacy=false;
const id=()=>String(++seq).padStart(32,'0');
const publicFields=r=>Object.fromEntries(['name','first','second','openedSecond','branch','updatedAt','earnedPoints'].map(k=>[k,r[k]]));
const response=(value,status=200)=>({ok:status<300,status,text:async()=>JSON.stringify(value)});
async function fetchMock(url,options){
 if(offline)throw new TypeError('offline');
 const p=new URL(url).pathname.split('/').pop(),d=JSON.parse(options.body),token=options.headers.Authorization?.slice(7);
 calls.push({p,d,token});assert.ok(options.headers.apikey.startsWith('sb_publishable_'));
 if(p==='signup')return response({access_token:'owner-'+id(),refresh_token:'refresh',expires_in:3600});
 if(p==='mg_get_city'){assert.deepEqual(Object.keys(d),['p_code']);assert.equal(token,undefined);const row=[...records.values()].find(x=>x.code===d.p_code&&x.enabled);return response(row?publicFields(row):null)}
 if(!token)return response({message:'unauthorized'},401);
 let r=records.get(token);
 if(p==='mg_my_city')return response(r||null);
 if(p==='mg_enable_city'||p==='mg_publish_city'||p==='mg_publish_city_v2'){
  assert.deepEqual(Object.keys(d).sort(),[p==='mg_enable_city'?'p_name':'p_version','p_first','p_second','p_opened','p_branch',...(p==='mg_publish_city_v2'?['p_name','p_points']:[])].sort());
  if(p!=='mg_enable_city'&&(!r?.enabled||r.version!==d.p_version))return response(r||null);
  r={name:d.p_name??r.name,code:r?.code||id(),enabled:true,version:(r?.version||0)+1,first:d.p_first,second:d.p_second,openedSecond:d.p_opened,branch:d.p_branch,updatedAt:new Date().toISOString(),...(legacy?{}:{pointsSupported:true,earnedPoints:p==='mg_publish_city'?null:r?.earnedPoints!=null?(d.p_points??r.earnedPoints):null})};
 }else if(p==='mg_set_points_visibility'){assert.deepEqual(Object.keys(d).sort(),['p_points','p_show']);assert.ok(r.enabled);r={...r,earnedPoints:d.p_show?d.p_points:null,version:r.version+1}}
 else if(p==='mg_disable_city'){r={...r,enabled:false,earnedPoints:null,version:r.version+1}}
 else if(p==='mg_rotate_city_code'){r={...r,code:id(),version:r.version+1}}
 else throw Error('Unexpected request '+p);
 records.set(token,r);return response(r);
}
function browser(storage=new Map(),link='https://example.test/moy-gorod-v2/'){
 const els=new Map(),winEvents={},docEvents={};
 const el=id=>{if(!els.has(id)){const events={};els.set(id,{textContent:'',innerHTML:'',value:'',hidden:false,disabled:false,style:{},classList:{toggle(){}},addEventListener(n,f){(events[n]??=[]).push(f)},dispatch(n,e={}){for(const f of events[n]||[])f(e)},showModal(){this.open=true},close(){this.open=false;this.dispatch('close')},focus(){},getAttribute(k){return this[k]??null}})}return els.get(id)};
 const add=(m,n,f)=>(m[n]??=[]).push(f);
 const ctx=vm.createContext({console,document:{getElementById:el,addEventListener:(n,f)=>add(docEvents,n,f),activeElement:null,visibilityState:'visible'},window:{addEventListener:(n,f)=>add(winEvents,n,f)},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},Image:class {},URL,location:new URL(link),history:{replaceState(){}},navigator:{locks:{request:(k,f)=>f()},clipboard:{writeText:async s=>{copied=s}}},fetch:fetchMock,AbortController,TypeError,setTimeout:(...args)=>{const t=setTimeout(...args);t.unref();return t},clearTimeout,confirm:()=>true,crypto:require('crypto').webcrypto});
 const run=s=>vm.runInContext(s,ctx);run(source);
 return {el,run,storage,state:()=>JSON.parse(run('JSON.stringify(state)')),ack:()=>run("if($('elderDialog').open)$('elderContinue').onclick()"),open:()=>run('actions.visits()'),click:(a,code)=>el('visitsDialog').dispatch('click',{target:{closest:()=>({dataset:{vAction:a,code},disabled:false})}}),event:n=>(winEvents[n]||[]).forEach(f=>f())};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,label){for(let i=0;i<100;i++){if(f())return;await wait(15)}throw Error('Timed out: '+label)}
(async()=>{
 const A=browser(),B=browser();A.ack();B.ack();A.open();await wait(30);assert.equal(calls.length,0);
 A.el('visitName').value='Александр';A.click('enable');await until(()=>records.size===1,'enable');
 await until(()=>A.el('visitStatus').textContent.includes('Посещения разрешены'),'owner UI');
 let code=[...records.values()][0].code;
 A.click('copy');await until(()=>copied.includes('visit='+code),'copy link');
 const invitation=copied;A.click('copy-code');await until(()=>copied===code,'copy plain code');
 B.open();B.el('visitInput').value=invitation;B.el('visitAddForm').onsubmit({preventDefault(){}});
 await until(()=>B.el('visitBody').innerHTML.includes('L01_00.webp'),'guest initial');
 assert.ok(!B.el('visitBody').innerHTML.includes('visit-guest-score'));assert.equal(A.el('playerSubtitle').textContent,'Старейшина Александр');assert.equal(B.state().first,0);assert.equal(records.size,1);assert.ok([...B.storage.keys()].some(x=>x.endsWith(':friends')));
 const guestBefore=B.state();A.click('close');A.run("transact(s=>{s.first=1})");await until(()=>[...records.values()][0].first===1,'autopublish');
 B.click('refresh');await until(()=>B.el('visitBody').innerHTML.includes('L01_01.webp'),'refresh');
 assert.deepEqual(B.state(),guestBefore);
 const requests=calls.length;A.run("transact(s=>{s.balances.home+=15;s.tasks.push({id:'secret',name:'Private task',category:'home',points:15,date:'',deadline:'',repeat:'none',anchorDay:1})})");await wait(400);assert.equal(calls.length,requests);
 offline=true;A.run("transact(s=>{s.first=2})");await wait(400);assert.equal(A.state().first,2);assert.equal([...records.values()][0].first,1);
 offline=false;A.event('online');await until(()=>[...records.values()][0].first===2,'retry online');
 A.run("transact(s=>{s.first=9;s.openedSecond=true;s.second=17;s.branch='church';s.seen.push('L01_09')})");
 await until(()=>[...records.values()][0].branch==='church','church publish');
 B.click('refresh');await until(()=>B.el('visitBody').innerHTML.includes('Локация 1 · 9 / 9'),'fortress refresh');B.click('scene2');assert.ok(B.el('visitBody').innerHTML.includes(B.run("second[17].img")));
 A.run("transact(s=>{s.branch='tower'})");await until(()=>[...records.values()][0].branch==='tower','tower publish');
 B.click('refresh');await until(()=>B.el('visitBody').innerHTML.includes(B.run('tower.img')),'tower guest');
 const C=browser(new Map(),invitation);await until(()=>C.el('visitBody').innerHTML.includes(C.run('tower.img')),'direct link');assert.equal(C.state().first,0);assert.ok(!C.el('elderDialog').open);C.click('close');assert.ok(C.el('elderDialog').open);
 A.open();await until(()=>A.el('visitStatus').hidden,'read profile');
 // Explicitly consent, then earn points while sharing: only total is sent.
 A.click('show-score');await until(()=>[...records.values()][0].earnedPoints===0,'score sharing');
 await until(()=>A.el('visitStatus').textContent.includes('виден гостям'),'consent confirmed');
 A.run("completeTask('secret','')");
 await until(()=>[...records.values()][0].earnedPoints===15,'score auto-publish');
 B.click('refresh');await until(()=>B.el('visitBody').innerHTML.includes('15 очков'),'visible guest total');
 A.run("undoTask(state.archive[0].entryId)");await until(()=>[...records.values()][0].earnedPoints===0,'undo score');
 A.run("transact(s=>{s.profile.name='Велимир';s.profile.labels.home='Здоровье'})");
 await until(()=>[...records.values()][0].name==='Велимир','name auto-publish');
 A.click('hide-score');await until(()=>[...records.values()][0].earnedPoints===null,'hide score');await until(()=>A.el('visitStatus').textContent.includes('не видны'),'hide confirmed');
 B.click('refresh');await until(()=>!B.el('visitBody').innerHTML.includes('visit-guest-score'),'hidden guest total');
 const afterHide=calls.length;A.run("completeTask('secret','')");await wait(400);assert.equal(calls.length,afterHide,'private earnings not synced');
 A.click('disable');await until(()=>![...records.values()][0].enabled,'disable');B.click('refresh');await until(()=>B.el('visitStatus').textContent.includes('недоступно'),'guest blocked');
 A.el('visitName').value='Александр';A.click('enable');await until(()=>[...records.values()][0].enabled,'re-enable');await until(()=>A.el('visitStatus').textContent.includes('Посещения разрешены'),'ready');
 A.click('rotate');await until(()=>[...records.values()][0].code!==code,'rotate');B.click('view',code);await until(()=>B.el('visitStatus').textContent.includes('недоступно'),'old code blocked');
 assert.equal(records.size,1);assert.ok(!JSON.stringify(calls).includes('Private task'));assert.ok(!JSON.stringify(calls).includes('Здоровье'));assert.ok(!JSON.stringify(calls).includes('balances'));
 const D=browser(new Map(),invitation.replace('&visit=','#visit='));await until(()=>D.el('visitStatus').textContent.includes('недоступно'),'historical hash parsed');
 legacy=true;const L=browser();L.ack();L.open();L.el('visitName').value='Legacy';L.click('enable');await until(()=>records.size===2,'legacy enable');await until(()=>L.el('visitOwn').innerHTML.includes('после обновления базы'),'legacy migration notice');L.click('close');L.run("transact(s=>{s.first=1})");await until(()=>[...records.values()].find(x=>x.name==='Legacy').first===1,'legacy publish');
 console.log('PASS visits: copy code/query link/legacy links, score consent and revocation, private label/name handling, legacy backend, opt-in, read-only invite, fresh fetch, friend list, direct link, both branches, offline local progress and retry, no private task/balance uploads, disable and rotation');
})().catch(e=>{console.error(e);process.exitCode=1});
