const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');const root=__dirname;
const oldKeys=['moy-gorod-v2:normal','moy-gorod-v2:normal:backup','moy-gorod-v2:test','moy-gorod-v2:test:backup','moy-gorod-v2:mode'];
assert.ok(!fs.readFileSync(path.join(root,'index.html'),'utf8').includes('Путь поселения'));
const storage=new Map([...oldKeys.map(k=>[k,'old progress']),['other-app:normal','untouched']]), listeners={},els=new Map(),document={getElementById(id){assert.notEqual(id,"steps","removed roadmap must not be referenced");if(!els.has(id))els.set(id,{textContent:'',innerHTML:'',hidden:false,disabled:false,style:{},classList:{toggle(){}},addEventListener(){},showModal(){this.open=true},close(){this.open=false},focus(){},getAttribute(k){return this[k]??null}});return els.get(id)},addEventListener(){}};
const makeContext=()=>vm.createContext({console,document,window:{addEventListener:(n,fn)=>listeners[n]=fn},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},Image:class {},setTimeout:()=>0,clearTimeout(){},confirm:()=>true,crypto:require('crypto').webcrypto});
const code=fs.readFileSync(path.join(root,'data.js'),'utf8')+fs.readFileSync(path.join(root,'app.js'),'utf8');let context=makeContext();const run=s=>vm.runInContext(s,context);run(code);const get=()=>JSON.parse(run('JSON.stringify(state)'));const ack=()=>run("if($('elderDialog').open)$('elderContinue').onclick()");const check=(x,msg)=>assert.ok(run(x),msg);const eq=(x,v,msg)=>assert.deepEqual(JSON.parse(run('JSON.stringify('+x+')')),v,msg);
assert.ok(oldKeys.every(k=>!storage.has(k)),'old pre-release data deleted');assert.equal(storage.get('other-app:normal'),'untouched');check("!('test' in actions) && typeof switchMode==='undefined' && typeof testPanel==='undefined'");eq('state.first',0);eq('state.second',0);eq('state.tasks',[]);eq('state.archive',[]);eq('state.log',[]);check("$('elderDialog').open",'intro');ack();check("state.seen.includes('L01_00')");eq('state.balances',{home:0,work:0,growth:0});
run("transact(s=>s.tasks.push({id:'a',name:'Обычная',category:'home',points:15,date:'',deadline:'',repeat:'none',anchorDay:24}))");run("completeTask('a','')");eq('state.balances.home',15);eq('state.archive.length',1);run("undoTask(state.archive[0].entryId)");eq('state.balances.home',0);eq('state.tasks.length',1);run('closeDlg()');
run("transact(s=>s.tasks.push({id:'r',name:'Ежедневная',category:'growth',points:30,date:today(),deadline:'',repeat:'daily',anchorDay:24}))");run("completeTask('r',today());completeTask('r',today())");eq('state.balances.growth',30);eq('state.archive.length',1);check("!eligible(state.tasks.find(t=>t.id==='r'))");run('closeDlg()');eq("addPeriod('2026-01-31','monthly',31)",'2026-02-28');eq("addPeriod('2026-02-28','monthly',31)",'2026-03-31');
check("!validTask({id:'x',name:'x',category:'home',points:3000,date:'',deadline:'',repeat:'none',anchorDay:1},'normal')");// A fresh JS context with the same storage simulates a browser reload.
const beforeReload=get();
els.clear();context=makeContext();run(code);
assert.deepEqual(get(),beforeReload,'release progress survives reload');
check("!$('elderDialog').open",'intro is not repeated');
console.log('PASS clean release start, old v2 keys deleted, other app preserved, normal save survives reload, no test actions');
for(const branch of ['church','tower']){
 run("saveCandidate(fresh(),{force:true});render()");ack();
 run("transact(s=>CATS.forEach(k=>s.balances[k]+=4000))");
 for(let i=1;i<=9;i++){const expected=run('nextFrame().id');run('finishBuild('+JSON.stringify(expected)+')');eq('state.first',i);run('finishBuild('+JSON.stringify(expected)+')');eq('state.first',i);if(i===9){eq('state.openedSecond',false);ack();eq('state.scene',2);eq('state.openedSecond',true);ack()}else ack()}
 for(let i=1;i<=17;i++){const expected=run('nextFrame().id');run('finishBuild('+JSON.stringify(expected)+','+JSON.stringify(i===17?branch:'')+')');eq('state.second',i);ack()}
 eq('state.branch',branch);eq('state.balances',{home:628,work:577,growth:625});eq('current().id','L02_17_'+branch.toUpperCase());check('!framePending()');run("goScene(1);goScene(2)");eq('current().id','L02_17_'+branch.toUpperCase());check("readState('normal').branch===state.branch");console.log('PASS full 26-stage branch '+branch+' and correct balance, double-build protection, transition lock, persistence');
}
check("(()=>{try{validate({...state,first:1.5},'normal');return false}catch(e){return true}})()");
check("(()=>{try{validate({...state,mode:'test'},'normal');return false}catch(e){return true}})()");
check("(()=>{try{validate({...state,mode:'test'},'test');return false}catch(e){return true}})()");
run("saveCandidate(fresh(),{force:true});render()");ack();eq('state.balances',{home:0,work:0,growth:0});
check("(()=>{try{validate({...state,openedSecond:true,scene:2},'normal');return false}catch(e){return true}})()");
console.log('PASS tasks, undo, repeat lock, monthly recurrence, invalid/cross-mode import rejected');
console.log('Frames:',run('FRAMES.length'),'price:',run('FRAMES.filter(f=>f.cost&&!f.id.endsWith("TOWER")).reduce((n,f)=>n+total(f.cost),0)'));
