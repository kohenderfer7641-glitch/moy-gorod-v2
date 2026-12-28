const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');const root=__dirname;
const oldKeys=['moy-gorod-v2:normal','moy-gorod-v2:normal:backup','moy-gorod-v2:test','moy-gorod-v2:test:backup','moy-gorod-v2:mode'];
assert.ok(!fs.readFileSync(path.join(root,'index.html'),'utf8').includes('Путь поселения'));
const pageHtml=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(pageHtml,/<nav class="topnav"><button data-action="tasks">[^<]+<\/button><button data-action="calendar">[^<]+<\/button>/);
assert.equal((pageHtml.match(/data-action="calendar"/g)||[]).length,1,'calendar button is in top navigation only');

const storage=new Map([...oldKeys.map(k=>[k,'old progress']),['other-app:normal','untouched']]), listeners={},docListeners={},els=new Map(),document={getElementById(id){assert.notEqual(id,"steps","removed roadmap must not be referenced");if(!els.has(id))els.set(id,{textContent:'',innerHTML:'',hidden:false,disabled:false,style:{},classList:{toggle(){}},addEventListener(){},showModal(){this.open=true},close(){this.open=false},focus(){},getAttribute(k){return this[k]??null}});return els.get(id)},addEventListener(n,fn){docListeners[n]=fn}};
const makeContext=()=>vm.createContext({console,document,window:{addEventListener:(n,fn)=>listeners[n]=fn},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},Image:class {},FormData:class{constructor(t){this.values=t.values}get(k){return this.values[k]??null}},setTimeout:()=>0,clearTimeout(){},confirm:()=>true,crypto:require('crypto').webcrypto});
const code=fs.readFileSync(path.join(root,'data.js'),'utf8')+fs.readFileSync(path.join(root,'app.js'),'utf8');let context=makeContext();const run=s=>vm.runInContext(s,context);run(code);const get=()=>JSON.parse(run('JSON.stringify(state)'));const ack=()=>run("if($('elderDialog').open)$('elderContinue').onclick()");const check=(x,msg)=>assert.ok(run(x),msg);const eq=(x,v,msg)=>assert.deepEqual(JSON.parse(run('JSON.stringify('+x+')')),v,msg);
assert.ok(oldKeys.every(k=>!storage.has(k)),'old pre-release data deleted');assert.equal(storage.get('other-app:normal'),'untouched');check("!('test' in actions) && typeof switchMode==='undefined' && typeof testPanel==='undefined'");eq('state.first',0);eq('state.second',0);eq('state.tasks',[]);eq('state.archive',[]);eq('state.log',[]);check("$('elderDialog').open",'intro');check("$('elderText').textContent.startsWith(current().narr)&&$('elderText').textContent.includes('Настройки игры')&&$('elderText').textContent.includes('имя старейшины')&&$('elderPlan').hidden",'intro preserves story and includes personalization tip');ack();check("state.seen.includes('L01_00')");eq('state.balances',{home:0,work:0,growth:0});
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

// Calendar and task editor integration in a simulated DOM, with the actual submit/click handlers.
const click=data=>docListeners.click({target:{closest:()=>({dataset:data,disabled:false,hasAttribute:k=>Object.keys(data).some(key=>'data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())===k)})}});
const submit=values=>run("$('taskForm').onsubmit({preventDefault(){},target:{values:"+JSON.stringify(values)+"}})");
const td=run('today()'),tm=run('calShift(today(),1)');
const taskValues=(name,time='',date=td,repeat='none',category='home')=>({name,time,date,repeat,category,deadline:'',points:'15'});
click({action:'calendar'});
check("$('calendarDialog').open");check("!$('dialog').open");
eq('calSelected',td);
check("$('calBody').innerHTML.includes('cal-grid')");
click({calNew:td});
check("$('dlgBody').innerHTML.includes('name=\"time\"')");
check("$('dlgBody').innerHTML.includes('value=\"'+today()+'\"')");
submit(taskValues('Вечер','18:30'));eq('state.tasks[0].time','18:30');check("$('calendarDialog').open&&!$('dialog').open");
click({calNew:td});submit(taskValues('Утро','09:15',td,'none','work'));
click({calNew:td});submit(taskValues('Без времени','',td,'none','growth'));
eq('calendarRows(today(),today())[today()].map(x=>x.task.name)',['Утро','Вечер','Без времени']);
const eventId=run("state.tasks.find(t=>t.name==='Утро').id");
click({complete:eventId,occ:td});
eq('state.balances.work',15);eq('state.archive[0].time','09:15');check("$('calBody').innerHTML.includes('Выполнено')");
click({complete:eventId,occ:td});eq('state.balances.work',15);
click({undo:run("state.archive[0].entryId")});
eq('state.balances.work',0);eq("state.tasks.find(t=>t.name==='Утро').time",'09:15');
click({edit:eventId});submit(taskValues('Утро','11:00',tm,'none','work'));
eq('calSelected',tm);eq("state.tasks.find(t=>t.name==='Утро').time",'11:00');
click({calView:'week'});check("$('calBody').innerHTML.includes('cal-week-layout')");
click({calView:'day'});check("$('calBody').innerHTML.includes('Утро')");
click({calToday:''});eq('calSelected',td);
click({calNew:td});submit(taskValues('Повтор','07:20',td,'daily'));
eq("calendarRows(calShift(today(),1),calShift(today(),1))[calShift(today(),1)].find(x=>x.task.name==='Повтор').kind",'preview');
click({calShift:'1'});check("$('calBody').innerHTML.includes('Будущий повтор')");
const rid=run("state.tasks.find(t=>t.name==='Повтор').id");
click({complete:rid,occ:tm});eq('state.balances.home',0);
click({calToday:''});click({complete:rid,occ:td});
eq('state.balances.home',15);eq("state.tasks.find(t=>t.name==='Повтор').date",tm);eq("state.tasks.find(t=>t.name==='Повтор').time",'07:20');
click({calView:'undated'});click({calNew:''});submit(taskValues('Без даты','',''));
eq("calUndated().map(x=>x.task.name)",['Без даты']);
click({calNew:''});submit(taskValues('Неверное время','25:90',''));
check("$('dialog').open");eq('state.tasks.length',5);run('closeDlg()');
click({calClose:''});check("!$('calendarDialog').open");
const calendarSaved=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),calendarSaved,'calendar progress and times survive reload');
check("validTask({id:'old',name:'Старая задача',category:'home',points:5,date:'',deadline:'',repeat:'none',anchorDay:1},'normal')");
check("!validTime('24:00') && !validTime('8:00') && validTime('08:00') && validTime(undefined)");
eq("calMonthShift('2026-01-31',1)",'2026-02-28');eq("calMonday('2026-12-27')",'2026-12-21');
console.log('PASS calendar: create/edit/date/time sort, complete/undo, projected repeat/no duplicate points, undated, navigation, backwards-compatible saving');

console.log('PASS tasks, undo, repeat lock, monthly recurrence, invalid/cross-mode import rejected');
console.log('Frames:',run('FRAMES.length'),'price:',run('FRAMES.filter(f=>f.cost&&!f.id.endsWith("TOWER")).reduce((n,f)=>n+total(f.cost),0)'));

// Profile preferences are presentation only, validated, escaped and persistent.
const prior=get();
run('actions.settings()');
check("$('dlgBody').innerHTML.includes('Имя старейшины')");
run("$('settingsForm').onsubmit({preventDefault(){},target:{values:{name:'Александр',home:'Здоровье & семья',work:'Практика',growth:'<творчество>'}}})");
eq('state.profile.name','Александр');eq('state.profile.labels.home','Здоровье & семья');eq('state.profile.labels.growth','<творчество>');
eq('state.balances',prior.balances);eq('state.tasks',prior.tasks);eq('state.archive',prior.archive);eq('state.log',prior.log);eq('state.first',prior.first);eq('state.second',prior.second);
check("$('playerSubtitle').textContent==='Старейшина Александр'");
check("$('balances').innerHTML.includes('Здоровье &amp; семья') && $('balances').innerHTML.includes('&lt;творчество&gt;') && !$('balances').innerHTML.includes('<творчество>')");
check("opts('growth').includes('value=\"growth\" selected') && opts('growth').includes('&lt;творчество&gt;')");
run('actions.settings()');
run("$('settingsForm').onsubmit({preventDefault(){},target:{values:{name:'Александр',home:'Один',work:'один',growth:'Три'}}})");
eq('state.profile.labels.home','Здоровье & семья');
run('closeDlg();actions.calendar()');
check("$('calControls').innerHTML.includes('Практика')");
check("earnedPoints(state)===state.archive.reduce((s,a)=>s+a.points,0)");
run("calClose();actions.catalog()");
check("$('dlgBody').innerHTML.includes('Здоровье &amp; семья')");
run('closeDlg()');
const profSaved=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),profSaved);eq('catLabel("work")','Практика');
check("!(()=>{try{validate({...state,profile:{name:'x',labels:{home:'x',work:'x',growth:'z'}}},mode);return true}catch(_){return false}})()");
console.log('PASS profile settings: escaped custom labels in all views, name in header, validation, no economy changes, reload persistence');

// Overview, private subcategories, and archive grouped by actual local month.
const old207=get();
click({cat:'growth'});
eq('panelKind','category');check("$('categoryDialog').open && !$('dialog').open && $('categoryTitle').textContent.includes('<творчество>')");
click({subAdd:'growth'});
run("$('subForm').onsubmit({preventDefault(){},target:{values:{name:'Физическое'}}})");
const group=run("subgroups('growth')[0].id");
eq("subgroups('growth')[0].name",'Физическое');
check("$('categoryBody').innerHTML.includes('Физическое')");
click({subAdd:'growth'});run("$('subForm').onsubmit({preventDefault(){},target:{values:{name:'физическое'}}})");
eq("subgroups('growth').length",1);run("$('cancelSub').onclick()");
click({subNew:group});check("$('dlgBody').innerHTML.includes('value=\"'+subgroups('growth')[0].id+'\" selected')");
submit({...taskValues('Тренировка','08:00',td,'none','growth'),subcategory:group});
eq('panelKind','category');const groupTask=run("state.tasks.find(t=>t.name==='Тренировка').id");
eq("state.tasks.find(t=>t.name==='Тренировка').subcategory",group);
check("$('taskOverview').innerHTML.includes('Тренировка') && !$('taskOverview').innerHTML.includes('Физическое')");
eq('state.balances',old207.balances);
click({subEdit:group});run("$('subForm').onsubmit({preventDefault(){},target:{values:{name:'Спорт & здоровье'}}})");
eq("subgroups('growth')[0].id",group);
check("$('categoryBody').innerHTML.includes('Спорт &amp; здоровье')");
click({edit:groupTask});check("$('dlgBody').innerHTML.includes('Спорт &amp; здоровье')");run("$('cancelTask').onclick()");eq('panelKind','category');
click({complete:groupTask,occ:td});eq('panelKind','category');eq("state.archive.find(t=>t.id==='"+groupTask+"').subcategory",group);
eq('state.balances.growth',old207.balances.growth+15);
click({categoryArchive:'growth'});eq('taskView','archive');check("$('dlgBody').innerHTML.includes('archive-month') && $('dlgBody').innerHTML.includes('Тренировка') && !$('dlgBody').innerHTML.includes('Спорт &amp; здоровье')");
click({undo:run("state.archive.find(t=>t.id==='"+groupTask+"').entryId")});
eq('state.balances.growth',old207.balances.growth);eq("state.tasks.find(t=>t.id==='"+groupTask+"').subcategory",group);
click({cat:'growth'});click({subDelete:group});eq("subgroups('growth').length",0);check("!state.tasks.find(t=>t.id==='"+groupTask+"').subcategory");
click({subAdd:'growth'});run("$('subForm').onsubmit({preventDefault(){},target:{values:{name:'Эмоциональное'}}})");
const group2=run("subgroups('growth')[0].id");
click({edit:groupTask});submit({...taskValues('Тренировка','08:00',td,'none','growth'),subcategory:group2});
eq("state.tasks.find(t=>t.id==='"+groupTask+"').subcategory",group2);
click({edit:groupTask});submit({...taskValues('Тренировка','08:00',td,'none','home'),subcategory:group2});
check("!state.tasks.find(t=>t.id==='"+groupTask+"').subcategory");eq("state.tasks.find(t=>t.id==='"+groupTask+"').category",'home');
click({subNew:group2});submit({...taskValues('Дневник','','','none','growth'),subcategory:group2});
const journal=run("state.tasks.find(t=>t.name==='Дневник').id");click({complete:journal,occ:''});click({subDelete:group2});
check("!state.archive.find(t=>t.id==='"+journal+"').subcategory");
run("categoryClose()");click({undo:run("state.archive.find(t=>t.id==='"+journal+"').entryId")});check("!state.tasks.find(t=>t.id==='"+journal+"').subcategory");
check("!$('dialog').open",'overview completion/undo not opening a modal');
const fixture=()=>run("transact(s=>{for(const [id,k,p,at] of [['jan','home',15,'2025-01-31'],['feb','work',30,'2025-02-01'],['feb2','growth',5,'2025-02-28']])s.archive.push({id,entryId:id,name:'История '+id,category:k,points:p,date:'2024-12-01',deadline:'',repeat:'none',anchorDay:1,nextDate:null,completedAt:new Date(at+'T12:00:00').toISOString()})})");fixture();
eq("archiveMonths().find(m=>m.key==='2025-02').points",{home:0,work:30,growth:5});
eq("archiveMonths().find(m=>m.key==='2025-01').points",{home:15,work:0,growth:0});
check("!archiveMonths().some(m=>m.key==='2024-12')");click({action:'list'});eq('taskView','archive');
check("$('dlgBody').innerHTML.includes('Февраль 2025') && $('dlgBody').innerHTML.includes('Январь 2025')");
click({filter:'growth'});check("$('dlgBody').innerHTML.includes('Февраль 2025') && $('dlgBody').innerHTML.includes('30') && !$('dlgBody').innerHTML.includes('<b>История feb</b>')");
run("closeDlg()");const updated=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),updated,'subcategory and archive save survives reload');
check("(()=>{try{validate({...state,subcategories:{home:[{id:'one',name:'X'},{id:'two',name:'x'}]}},mode);return false}catch(_){return true}})()");
console.log('PASS overview, category navigation, subcategory management/unique names, assignment/transfer, completion/undo/deletion, archive month boundaries and totals, reload');

// Full-screen category and flexible repeat: explicit dates, independent times and weekly pattern.
run("closeDlg();categoryClose()");
click({cat:'growth'});check("$('categoryDialog').open&&!$('dialog').open");check("$('categoryBody').innerHTML.includes('category-tabs')");
click({action:'new'});check("$('categoryDialog').open&&$('dialog').open");
run("$('taskRepeat').onchange({target:{value:'custom'}})");
check("!$('scheduleEditor').hidden && $('regularDates').hidden");
const older=run("calShift(today(),-2)"),future=run("calShift(today(),2)"),nextMonth=run("calMonthShift(calMonthStart(today()),2)");
click({scheduleDay:older});click({scheduleDay:td});click({scheduleShift:'1'});click({scheduleDay:nextMonth});click({scheduleDay:future});
run("$('scheduleCommon').oninput({target:{value:'08:30'}})");click({scheduleApply:''});
docListeners.input({target:{dataset:{scheduleTime:td},value:'18:45'}});
docListeners.input({target:{dataset:{scheduleTime:older},value:''}});
eq("editorSchedule.dates.get('"+td+"')",'18:45');check("$('scheduleDates').innerHTML.includes('schedule-date-row')");
const priorCustom=get();
submit({...taskValues('Сложный график','','','custom','growth'),repeat:'custom'});
check("$('categoryDialog').open&&!$('dialog').open");const cid=run("state.tasks.find(t=>t.name==='Сложный график').id");
const cdate=()=>run("JSON.stringify(state.tasks.find(t=>t.id==='"+cid+"')?.schedule||[])");
const dates=[older,td,future,nextMonth].sort();
assert.deepEqual(JSON.parse(cdate()).map(x=>x.date),dates);
eq('state.balances',priorCustom.balances);
run("categoryClose()");click({action:'calendar'});
for(const d of dates){const rows=JSON.parse(run("JSON.stringify(calendarRows('"+d+"','"+d+"')['"+d+"']||[])"));assert.ok(rows.some(x=>x.task.id===cid&&x.kind==='active'&&x.task.date===d));}
check("calRow(calendarRows('"+td+"','"+td+"')['"+td+"'].find(r=>r.task.id==='"+cid+"')).includes('18:45')");
click({complete:cid,occ:future});eq('state.balances.growth',priorCustom.balances.growth);
click({complete:cid,occ:td});eq('state.balances.growth',priorCustom.balances.growth+15);check("state.tasks.find(t=>t.id==='"+cid+"').schedule.some(x=>x.date==='"+older+"')");
click({complete:cid,occ:td});eq('state.balances.growth',priorCustom.balances.growth+15);
eq("state.archive.find(a=>a.id==='"+cid+"').time",'18:45');
click({complete:cid,occ:older});eq('state.balances.growth',priorCustom.balances.growth+30);
click({undo:run("state.archive.find(a=>a.id==='"+cid+"'&&a.date==='"+td+"').entryId")});
eq('state.balances.growth',priorCustom.balances.growth+15);check("state.tasks.find(t=>t.id==='"+cid+"').schedule.some(x=>x.date==='"+td+"'&&x.time==='18:45')");
click({edit:cid});check("$('scheduleCalendar').innerHTML.includes('schedule-grid')");eq("editorSchedule.done.has('"+older+"')",true);click({scheduleDay:older});eq("editorSchedule.dates.has('"+older+"')",false);
click({scheduleDay:future});check("!editorSchedule.dates.has('"+future+"')");submit({...taskValues('Сложный график','','','custom','growth'),repeat:'custom'});check("!state.tasks.find(t=>t.id==='"+cid+"').schedule.some(x=>x.date==='"+future+"')");
click({calClose:''});
// Last-date completion, undo even after no active series and validation of duplicate schedules.
click({action:'new'});run("$('taskRepeat').onchange({target:{value:'custom'}})");click({scheduleDay:td});
submit({...taskValues('Единственная дата','','','custom','home'),repeat:'custom'});
const solo=run("state.tasks.find(t=>t.name==='Единственная дата').id");click({complete:solo,occ:td});check("!state.tasks.some(t=>t.id==='"+solo+"')");
click({undo:run("state.archive.find(a=>a.id==='"+solo+"').entryId")});eq("state.tasks.find(t=>t.id==='"+solo+"').schedule.length",1);
check("!validSchedule([{date:today(),time:''},{date:today(),time:'08:00'}])");
check("!validSchedule([{date:today(),time:'25:00'}])");
// Pattern Mon/Wed/Sat, start on a day outside the pattern, projected dates.
click({cat:'home'});click({action:'new'});run("$('taskRepeat').onchange({target:{value:'selectedWeekdays'}});editorSchedule.weekdays.clear();renderWeekdayButtons()");
click({weekday:'0'});click({weekday:'2'});click({weekday:'5'});
submit({...taskValues('Три дня недели','07:15','2025-01-07','selectedWeekdays','home'),repeat:'selectedWeekdays'});
const wid=run("state.tasks.find(t=>t.name==='Три дня недели').id");
eq("state.tasks.find(t=>t.id==='"+wid+"').date",'2025-01-08');
eq("state.tasks.find(t=>t.id==='"+wid+"').weekdaysSelected",[0,2,5]);
eq("addPeriod('2025-01-08','selectedWeekdays',8,[0,2,5])",'2025-01-11');
eq("addPeriod('2025-01-11','selectedWeekdays',8,[0,2,5])",'2025-01-13');
const beforeWeek=get();click({complete:wid,occ:'2025-01-08'});
eq('state.balances.home',beforeWeek.balances.home+15);check("(()=>{const t=state.tasks.find(t=>t.id==='"+wid+"');return t.date>today()&&t.weekdaysSelected.includes(weekIndex(t.date))&&t.time==='07:15'})()");
click({undo:run("state.archive.find(a=>a.id==='"+wid+"').entryId")});eq("state.tasks.find(t=>t.id==='"+wid+"').date",'2025-01-08');eq('state.balances.home',beforeWeek.balances.home);
click({categoryClose:''});check("!$('categoryDialog').open");
const customSaved=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),customSaved,'flexible schedules survive reload');
console.log('PASS full-screen category navigation, custom dates across months, common/individual/optional time, independent completion/undo, future lock, repeat validation and selected weekdays, reload');

// Visible schedule in both category lists and all calendar modes.
// Isolate fixtures; actual player saves are never touched by this harness.
run("categoryClose();calClose();closeDlg();saveCandidate(fresh(),{force:true});render()");ack();
const scheduleFixture=[
 {id:'late_time',name:'Вечерняя задача',time:'19:30'},
 {id:'no_time',name:'Без времени',time:''},
 {id:'morning2',name:'Вторая утренняя',time:'08:45'},
 {id:'midnight',name:'Полночь',time:'00:00'},
 {id:'morning1',name:'Первая утренняя',time:'08:10'},
 {id:'before',name:'Задача прошлого дня',date:run('calShift(today(),-1)'),time:'23:55'},
 {id:'after',name:'Задача завтрашнего дня',date:run('calShift(today(),1)'),time:'06:00'},
 {id:'undated',name:'Задача без даты',date:'',time:''},
 {id:'deadline',name:'Только срок',date:'',deadline:td,time:''}
].map(x=>({date:td,deadline:'',category:'home',points:15,repeat:'none',anchorDay:1,...x}));
run('transact(s=>{s.tasks='+JSON.stringify(scheduleFixture)+'});render(false)');
click({cat:'home'});
check("$('categoryDialog').open&&!$('dialog').open");
const categoryHtml=run("$('categoryBody').innerHTML");
for(const v of ['category-date-heading','Сегодня','Завтра','Без даты','category-time-divider','>00:00</span>','>08:10</span>','>08:45</span>','>19:30</span>'])assert.ok(categoryHtml.includes(v),v);
const ordered=['Задача прошлого дня','Полночь','Первая утренняя','Вторая утренняя','Вечерняя задача','Без времени','Только срок','Задача завтрашнего дня','Задача без даты'];
// Names in category markup occur in accessible control labels before the visible title.
for(let i=1;i<ordered.length;i++){if(ordered[i]==='Без времени'||ordered[i-1]==='Без времени')continue;assert.ok(categoryHtml.indexOf(ordered[i-1])<categoryHtml.indexOf(ordered[i]),ordered[i])}
check("taskSort({date:today(),time:'00:00',name:'а'},{date:today(),time:'',name:'б'})<0");
run('categoryClose();actions.calendar()');
eq("calendarAgendaGroups(calendarRows(today(),today())[today()]).map(g=>g.key)",['00:00','08:00','19:00','untimed','due']);
eq("calendarAgendaGroups(calendarRows(today(),today())[today()]).find(g=>g.key==='08:00').rows.map(r=>r.task.time)",['08:10','08:45']);
const monthHtml=run("$('calBody').innerHTML");
check("$('calBody').innerHTML.includes('cal-cell-times') && $('calBody').innerHTML.includes('cal-cell-overflow')");
assert.ok(monthHtml.includes('>00:00</span>')&&monthHtml.includes('>08:10</span>')&&monthHtml.includes('title="08:10 Первая утренняя"'));
click({calView:'day'});
check("$('calBody').innerHTML.includes('cal-hour-label') && $('calBody').innerHTML.includes('08:00</h4>') && $('calBody').innerHTML.includes('>08:45</span>') && $('calBody').innerHTML.includes('>Сроки</h4>')");
click({calView:'week'});check("$('calBody').innerHTML.includes('cal-hour-label') && $('calBody').innerHTML.includes('>08:45</span>')");
click({complete:'morning1',occ:td});eq('state.balances.home',15);eq("calendarAgendaGroups(calendarRows(today(),today())[today()]).map(g=>g.key)",['00:00','08:00','19:00','untimed','due','done']);
check("$('calBody').innerHTML.includes('>Выполнено</h4>')");
click({undo:run("state.archive.find(a=>a.id==='morning1').entryId")});eq('state.balances.home',0);
const multi=[
 {date:td,time:'09:05'},
 {date:run('calShift(today(),1)'),time:'17:20'},
 {date:run('calShift(today(),2)'),time:''}
];
run("transact(s=>s.tasks.push(setSchedule({id:'expanded-series',name:'Гибкий график',category:'home',points:15,repeat:'custom',deadline:'',anchorDay:1},"+JSON.stringify(multi)+")))");
run('calClose()');click({cat:'home'});
check("$('categoryBody').innerHTML.includes('Остальные даты (2)') && $('categoryBody').innerHTML.includes('17:20') && $('categoryBody').innerHTML.includes('09:05')");
click({categoryClose:''});click({action:'calendar'});click({calDate:multi[1].date});check("$('calBody').innerHTML.includes('17:20')");
console.log('PASS date grouping, midnight and minute ordering, timed month cells, occupied-hour day/week agenda, untimed/deadline/completed sections, individual manual dates, completion/undo');

// Accountability: opt-in, calendar-day grace, actual deductions, nonnegative
// balances, same-day idempotency, repeat preservation and monthly reporting.
run("calClose();closeDlg();categoryClose();if($('elderDialog').open)$('elderContinue').onclick();saveCandidate(fresh(),{force:true});render()");ack();
check("!penaltyStart(state) && greetingEnabled(state)");
const pDay='2026-03-20',old='2026-03-01';
const pFixture=[
 {id:'old',name:'Старое дело',category:'home',points:30,date:old,time:'09:15',deadline:'2026-03-03'},
 {id:'boundary',name:'Ровно семь дней',category:'work',points:15,date:'2026-03-13',time:'00:05'},
 {id:'six',name:'Шесть дней',category:'growth',points:5,date:'2026-03-14'},
 {id:'empty',name:'Нулевой баланс',category:'home',points:5,date:'2026-03-02'},
 {id:'none',name:'Без даты',category:'home',points:30,date:''},
 {id:'deadlineonly',name:'Только срок',category:'home',points:30,date:'',deadline:old},
 {id:'daily',name:'Ежедневная',category:'home',points:30,date:old,repeat:'daily'},
 {id:'monthly',name:'Ежемесячная',category:'work',points:30,date:old,repeat:'monthly'},
 {id:'custom',name:'Личные даты',category:'growth',points:30,date:old,repeat:'custom',schedule:[{date:old,time:''},{date:'2026-04-04',time:'09:15'}]},
 {id:'weekly',name:'Выбранный понедельник',category:'growth',points:30,date:'2026-03-02',repeat:'selectedWeekdays',weekdaysSelected:[0]}
].map(x=>({date:old,deadline:'',category:'home',points:15,time:'',repeat:'none',anchorDay:1,...x}));
run('transact(s=>{s.tasks='+JSON.stringify(pFixture)+';s.balances={home:12,work:50,growth:50}})');
eq('processPenalties("'+pDay+'")',null);
run("transact(s=>s.penaltySince='2026-03-13')");
eq('processPenalties("2026-03-19")',null,'seven day grace after activation');
eq('processPenalties("'+pDay+'")',{count:3,charged:27});
eq('state.balances',{home:0,work:35,growth:50});
eq("state.tasks.find(t=>t.id==='old').date",pDay);
eq("state.tasks.find(t=>t.id==='old').deadline",'2026-03-22');
eq("state.tasks.find(t=>t.id==='old').time",'09:15');
eq("state.tasks.find(t=>t.id==='boundary').time",'00:05');
eq("state.penaltyHistory.map(p=>p.charged)",[12,0,15]);
eq('state.archive.length',0);eq('earnedPoints(state)',0);
eq('processPenalties("'+pDay+'")',null);
eq("state.tasks.filter(t=>t.repeat!=='none')",pFixture.filter(t=>t.repeat!=='none'));
eq("state.tasks.find(t=>t.id==='six').date",'2026-03-14');
eq("state.tasks.find(t=>t.id==='none').date",'');
eq("state.tasks.find(t=>t.id==='deadlineonly').deadline",old);
eq("archiveMonths().find(m=>m.key==='2026-03').deducted",{home:12,work:15,growth:0});
eq("archiveMonths().find(m=>m.key==='2026-03').points",{home:0,work:0,growth:0});
run("taskTab='all';search='';");
check("archiveHtml().includes('Штрафы и переносы')&&archiveHtml().includes('−12')&&archiveHtml().includes('Нулевой баланс')");
run("transact(s=>{s.penaltySince='';s.balances.home=100})");
eq('processPenalties("2026-06-01")',null);
run("transact(s=>s.penaltySince='2026-06-01')");
eq('processPenalties("2026-06-07")',null);
eq('processPenalties("2026-06-08")',{count:4,charged:55});
eq("state.tasks.find(t=>t.id==='old').date",'2026-06-08');
eq('processPenalties("2026-06-08")',null);
// Reset to the same calendar date manually: no second charge for same task/day.
run("transact(s=>{s.tasks.find(t=>t.id==='old').date='2026-03-01'})");
eq('processPenalties("2026-06-08")',null);
check("!validPenalties({...state,penaltyHistory:[{...state.penaltyHistory[0],charged:31}]})");
check("!validPenalties({...state,penaltyHistory:[state.penaltyHistory[0],state.penaltyHistory[0]]})");
check("!validPenalties({...state,penaltySince:'2026-02-31'})");
run("transact(s=>{s.penaltySince='';s.dailyGreeting=true;s.tasks=[]})");
const savedPen=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),savedPen);
console.log('PASS accountability opt-in, seven local calendar days, capped/zero deductions, deadlines/time, no backdated or stacked penalties, preserved repeat series, month history and persistence');

// Greeting on first foreground visit of each day; scenario keeps its own seen flags.
// The initial story already covers the first day for a new player.
run("transact(s=>{s.tasks=[{id:'p',name:'Сегодня',category:'home',points:15,date:today(),time:'08:15',deadline:'',repeat:'none',anchorDay:1},{id:'l',name:'Просрочено',category:'work',points:5,date:calShift(today(),-1),deadline:'',repeat:'none',anchorDay:1},{id:'u',name:'Без даты',category:'growth',points:30,date:'',deadline:'',repeat:'none',anchorDay:1}];s.profile={name:'Александр',labels:{...LABEL}};s.dailyGreeting=true});dailySeen='';localStorage.setItem(DAILY_KEY,calShift(today(),-1));");
eq('dailySummary().planned',1);eq('dailySummary().late',1);eq('dailySummary().points',15);
const elderBefore=get().seen;
run('maybeElder()');check("activeElder==='daily'&&$('elderDialog').open&&!$('elderPlan').hidden");
check("$('elderText').textContent.includes('Александр')&&$('elderText').textContent.includes('Сегодня запланировано дел: 1')&&$('elderText').textContent.includes('Просроченных: 1')");
run("$('elderPlan').onclick()");
check("$('calendarDialog').open&&!$('elderDialog').open&&calSelected===today()&&calView==='day'");
run('calClose();maybeElder()');check("!$('elderDialog').open");eq('state.seen',elderBefore);
const dailySaved=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),dailySaved);check("!$('elderDialog').open",'same day reload does not greet twice');
run("transact(s=>s.dailyGreeting=false);dailySeen='';localStorage.setItem(DAILY_KEY,calShift(today(),-1));maybeElder()");check("!$('elderDialog').open");
run('actions.settings()');check("$('dlgBody').innerHTML.includes('Режим ответственности') && $('dlgBody').innerHTML.includes('Ежедневное приветствие')");
run("$('settingsForm').onsubmit({preventDefault(){},target:{values:{name:'Александр',home:'Дом',work:'Работа',growth:'Развитие',penalties:'on',dailyGreeting:'on'}}})");
eq('state.penaltySince',td);eq('state.dailyGreeting',true);check("activeElder==='daily'");run("$('elderContinue').onclick()");check("!$('elderDialog').open");
console.log('PASS once-daily Elder, day plan navigation, optional switch, scenario progress unaffected, settings persistence');
// Foreground maintenance actually uses current local day and persists once,
// including after switching away for several weeks. Simulate a focus event.
run("transact(s=>{s.tasks=[{id:'focus-late',name:'Давно не сделано',category:'work',date:calShift(today(),-30),time:'18:30',deadline:'',repeat:'none',points:30,anchorDay:1}];s.penaltySince=calShift(today(),-30);s.dailyGreeting=false;s.balances.work=10})");
listeners.focus();eq("state.tasks[0].date",td);eq("state.tasks[0].time",'18:30');eq("state.balances.work",0);eq("state.penaltyHistory.filter(p=>p.taskId==='focus-late').length",1);
listeners.focus();eq("state.penaltyHistory.filter(p=>p.taskId==='focus-late').length",1);
const persistedFocus=get();els.clear();context=makeContext();run(code);assert.deepEqual(get(),persistedFocus);
console.log('PASS foreground auto-maintenance after long absence and reload without double charge');
