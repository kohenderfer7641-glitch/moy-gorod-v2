/* Moy Gorod — optional online visits. Only the public city snapshot leaves the device. */
(() => {
 'use strict';
 const SUPABASE_URL='https://zyxknrdlfrioswwcxujc.supabase.co';
 const PUBLIC_KEY='sb_publishable_NWUS-gduPXKp42JpaOBcvw_3z4yA7_6';
 const PREFIX='moy-gorod-v2-release:visits:', AUTH=PREFIX+'auth', PROFILE=PREFIX+'profile', FRIENDS=PREFIX+'friends';
 const codeOK=c=>typeof c==='string'&&/^[a-f0-9]{32}$/i.test(c);
 const nameOK=n=>typeof n==='string'&&n.trim().length>0&&n.trim().length<=40;
 const citySnapshot=s=>({first:s.first,second:s.second,openedSecond:s.openedSecond,branch:s.branch});
 const sameCity=(a,b)=>!!a&&!!b&&a.first===b.first&&a.second===b.second&&a.openedSecond===b.openedSecond&&a.branch===b.branch;
 const validCity=c=>c&&Number.isInteger(c.first)&&c.first>=0&&c.first<=9&&Number.isInteger(c.second)&&c.second>=0&&c.second<=17&&typeof c.openedSecond==='boolean'&&(!c.openedSecond||c.first===9)&&(c.openedSecond||c.second===0)&&(c.second===17?['church','tower'].includes(c.branch):c.branch==='');
 const validScore=n=>n===null||Number.isSafeInteger(n)&&n>=0;
 const shareSnapshot=s=>({...citySnapshot(s),name:s.profile?.name||own?.name||'',earnedPoints:own?.earnedPoints!=null?earnedPoints(s):null});
 const same=(a,b)=>sameCity(a,b)&&(!a.pointsSupported||(a.name===b.name&&a.earnedPoints===b.earnedPoints));
 const snapshotPayload=s=>({p_first:s.first,p_second:s.second,p_opened:s.openedSecond,p_branch:s.branch});
 function load(k,fallback=null){try{const raw=localStorage.getItem(k);return raw?JSON.parse(raw):fallback}catch(_){return fallback}}
 function store(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){throw Error('Не удалось сохранить данные режима гостей в браузере.')}}
 function cleanGuest(c){if(!validCity(c)||!nameOK(c.name)||!Number.isFinite(Date.parse(c.updatedAt)))throw Error('Сервер вернул некорректное состояние города.');const score=c.earnedPoints??null;if(!validScore(score))throw Error('Некорректное количество очков.');return {...citySnapshot(c),name:c.name.trim(),updatedAt:c.updatedAt,earnedPoints:score}}
 function cleanOwner(c){if(c===null)return null;const p=cleanGuest(c);if(!codeOK(c.code)||typeof c.enabled!=='boolean'||!Number.isSafeInteger(c.version)||c.version<1)throw Error('Сервер вернул некорректные настройки города.');return {...p,code:c.code.toLowerCase(),enabled:c.enabled,version:c.version,pointsSupported:c.pointsSupported===true}}
 let own=null,friends=[],view='list',guest=null,guestCode='',guestScene=1,authFlight=null,queue=Promise.resolve(),syncTimer=null,syncError='',foregroundBusy=false,viewEpoch=0,fgTicket=0;
 try{const p=load(PROFILE);if(p)own=cleanOwner(p)}catch(_){}
 try{const f=load(FRIENDS,[]);if(Array.isArray(f))friends=f.filter(x=>x&&codeOK(x.code)&&nameOK(x.name)).slice(0,100).map(x=>({code:x.code.toLowerCase(),name:x.name.trim()}))}catch(_){}
 window.mgVisitOwnerName=()=>own?.name||'';renderPlayerName();
 const dialog=$('visitsDialog'),body=$('visitBody'),status=$('visitStatus');
 function msg(text,kind='info'){status.textContent=text;status.hidden=!text;status.className='visit-status '+kind}
 function clearMessage(){msg('')}
 function niceError(e){
  const m=String(e?.message||'').slice(0,300);
  if(e?.name==='AbortError'||e instanceof TypeError)return 'Не удалось связаться с облаком. Проверь интернет и повтори.';
  if(/anonymous.*(disabled|not enabled)|anonymous_provider_disabled/i.test(m))return 'В Supabase нужно включить Anonymous Sign-Ins.';
  if(/PGRST202|schema cache|could not find the function/i.test(m))return 'База городов ещё не настроена: выполни SQL-скрипт в Supabase.';
  if(/refresh token|invalid_grant|session_not_found/i.test(m))return 'Сеанс владельца недоступен. Не создавай новый код автоматически.';
  if(/rate limit|too many|429/i.test(m))return 'Слишком много запросов. Попробуй немного позже.';
  return m||'Не удалось выполнить действие.';
 }
 async function request(path,data,token){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
  try{
   const headers={'apikey':PUBLIC_KEY,'Content-Type':'application/json','Accept':'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   const res=await fetch(SUPABASE_URL+path,{method:'POST',headers,body:JSON.stringify(data),signal:ctl.signal,cache:'no-store',credentials:'omit',redirect:'error'});
   const raw=await res.text();let result=null;
   if(raw)try{result=JSON.parse(raw)}catch(_){if(!res.ok)throw Error('Ошибка облака: '+res.status);throw Error('Неверный ответ облака.')}
   if(!res.ok){const error=new Error(result?.message||result?.msg||result?.error_description||result?.error||('Ошибка облака: '+res.status));error.status=res.status;error.code=result?.code;throw error}
   return result;
  }finally{clearTimeout(timer)}
 }
 function saveSession(r){
  if(!r||typeof r.access_token!=='string'||typeof r.refresh_token!=='string'||!Number.isFinite(Number(r.expires_in))||Number(r.expires_in)<=0)throw Error('Не удалось создать облачный сеанс.');
  const s={access_token:r.access_token,refresh_token:r.refresh_token,expires_at:Math.floor(Date.now()/1000)+Number(r.expires_in)};
  store(AUTH,s);return s;
 }
 function sessionOK(s){return s&&typeof s.access_token==='string'&&typeof s.refresh_token==='string'&&Number.isFinite(s.expires_at)}
 // Re-read shared storage under a browser lock before refreshing; never auto-create a different owner.
 async function auth(create=false,forceToken=null){
  if(authFlight)return authFlight;
  const job=async()=>{
   const saved=load(AUTH);
   if(sessionOK(saved)){
    if(saved.expires_at>Math.floor(Date.now()/1000)+60&&(!forceToken||forceToken!==saved.access_token))return saved.access_token;
    return saveSession(await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:saved.refresh_token})).access_token;
   }
   if(!create||own)throw Error('Сеанс владельца отсутствует. Старое поселение нельзя перезаписать новым аккаунтом.');
   return saveSession(await request('/auth/v1/signup',{data:{},gotrue_meta_security:{}})).access_token;
  };
  authFlight=(async()=>{if(typeof navigator!=='undefined'&&navigator.locks?.request)return navigator.locks.request(PREFIX+'session',job);return job()})().finally(()=>{authFlight=null});
  return authFlight;
 }
 async function rpc(fn,data={},owner=false,create=false){
  if(!owner)return request('/rest/v1/rpc/'+fn,data);
  let token=await auth(create);
  try{return await request('/rest/v1/rpc/'+fn,data,token)}
  catch(e){if(e.status!==401)throw e;token=await auth(false,token);return request('/rest/v1/rpc/'+fn,data,token)}
 }
 function ownerProfile(result){const p=cleanOwner(result);if(!p)throw Error('Облачный профиль не найден.');store(PROFILE,p);own=p;renderPlayerName();return p}
 function enqueue(job){const next=queue.then(job,job);queue=next.catch(()=>{});return next}
 function readProfile(){return enqueue(async()=>{if(!own&&!sessionOK(load(AUTH)))return null;const result=await rpc('mg_my_city',{},true);if(result===null){if(own)throw Error('Профиль владельца не найден. Не создавай новый аккаунт вместо старого.');return null}return ownerProfile(result)})}
 async function publishOnce(){
  if(!own?.enabled||stale||same(own,shareSnapshot(state)))return;
  // Serialize publisher requests; server checks an independent profile version, never game task revisions.
  await enqueue(async()=>{
   if(!own?.enabled||stale||same(own,shareSnapshot(state)))return;
   for(let i=0;i<2;i++){
    const snapshot=shareSnapshot(state),modern=own.pointsSupported;
    const p=ownerProfile(await rpc(modern?'mg_publish_city_v2':'mg_publish_city',{p_version:own.version,...snapshotPayload(snapshot),...(modern?{p_name:snapshot.name,p_points:snapshot.earnedPoints}:{})},true));
    if(!p.enabled||same(p,snapshot)){syncError='';return}
   }
   throw Error('Город изменён в другой вкладке. Открой «В гости» и повтори обновление.');
  });
 }
 function schedulePublish(){
  if(!own?.enabled||stale||same(own,shareSnapshot(state)))return;
  clearTimeout(syncTimer);syncTimer=setTimeout(()=>publishOnce().then(()=>{syncError='';if(dialog.open&&view==='list')updateOwnPanel()}).catch(e=>{syncError=niceError(e);if(dialog.open&&view==='list')updateOwnPanel()}),300);
 }
 window.mgVisitStateChanged=schedulePublish;
 window.addEventListener('online',schedulePublish);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')schedulePublish()});
 window.addEventListener('storage',e=>{
  if(e.key===PROFILE){try{own=cleanOwner(load(PROFILE));renderPlayerName();if(dialog.open&&view==='list')updateOwnPanel()}catch(_){}}
  if(e.key===FRIENDS){try{const f=load(FRIENDS,[]);if(Array.isArray(f))friends=f.filter(x=>x&&codeOK(x.code)&&nameOK(x.name)).slice(0,100);if(dialog.open&&view==='list')renderFriends()}catch(_){}}
 });
 function baseLink(code){const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('release','212');url.searchParams.set('visit',code);return url.toString()}
 function parseCode(raw){const text=String(raw||'').trim();if(codeOK(text))return text.toLowerCase();try{const u=new URL(text);const code=invitationCode(u);if(code)return code}catch(_){}return ''}
 function addFriend(code,name){if(!codeOK(code)||!nameOK(name))return;const next=friends.map(x=>({...x})),found=next.find(x=>x.code===code);if(found){found.name=name}else{if(next.length>=100)throw Error('Список друзей заполнен (100).');next.push({code,name})}store(FRIENDS,next);friends=next}
 function removeFriend(code){friends=friends.filter(x=>x.code!==code);store(FRIENDS,friends)}
 function updateOwnPanel(){
  const target=$('visitOwn');if(!target)return;
  // Keep the text being edited when a background city publish finishes.
  const input=$('visitName'),draft=input&&document.activeElement===input?input.value:null;
  const active=own?.enabled;
  target.innerHTML='<div class="visit-card-head"><h3>Моё поселение</h3><span class="visit-pill '+(active?'visit-on':'')+'">'+(active?'Посещения разрешены':'Посещения выключены')+'</span></div>'+
   '<p class="visit-muted">Публикуются имя, этапы и внешний вид города. Личные дела, календарь и остатки ресурсов всегда скрыты.</p>'+
   '<label class="field">Имя для друзей<input id="visitName" maxlength="40" placeholder="Например, Александр" value="'+E(draft??(playerName()||own?.name||''))+'" autocomplete="off"></label>'+
   (active?'<label class="visit-invite-label" for="visitCode">Код приглашения</label><div class="visit-invite-row"><input class="visit-invite-field" id="visitCode" readonly value="'+E(own.code)+'"><button data-v-action="copy-code">Копировать код</button></div><label class="visit-invite-label" for="visitLink">Персональная ссылка</label><div class="visit-invite-row"><input class="visit-invite-field" id="visitLink" readonly value="'+E(baseLink(own.code))+'"><button data-v-action="copy">Копировать ссылку</button></div>'+
   '<div class="visit-score"><div class="visit-card-head"><h3>Заработанные очки</h3><span class="visit-pill '+(own.earnedPoints!==null?'visit-on':'')+'">'+(own.earnedPoints!==null?'Видны гостям':'Скрыты')+'</span></div><strong>'+fmt(earnedPoints(state))+'</strong><p class="visit-muted">Общий итог за выполненные задачи. Траты на строительство и обмен не уменьшают этот показатель; отменённое выполнение вычитается.</p>'+
   (own.pointsSupported?'<button data-v-action="'+(own.earnedPoints!==null?'hide-score':'show-score')+'">'+(own.earnedPoints!==null?'Скрыть очки от гостей':'Показывать мои очки гостям')+'</button>':'<p class="visit-muted">Показ очков станет доступен после обновления базы Supabase.</p>')+'</div><div class="visit-actions"><button data-v-action="enable">Сохранить имя</button><button data-v-action="sync">Обновить мой город</button><button data-v-action="rotate">Сменить код</button><button class="danger" data-v-action="disable">Запретить посещения</button></div><div class="visit-muted">Обновлено: '+E(new Date(own.updatedAt).toLocaleString('ru-RU'))+'</div>':'<button class="primary wide" data-v-action="enable">Разрешить посещения</button>')+
   (syncError?'<p class="visit-status error">'+E(syncError)+'</p>':'');
 }
 function renderFriends(){
  const target=$('visitFriends');if(!target)return;
  target.innerHTML=friends.length?friends.map(f=>'<div class="visit-friend"><span class="visit-avatar">♜</span><button class="visit-friend-name" data-v-action="view" data-code="'+E(f.code)+'"><strong>'+E(f.name)+'</strong><span>Посетить город →</span></button><button class="quiet visit-remove" data-v-action="remove" data-code="'+E(f.code)+'" aria-label="Удалить из друзей">×</button></div>').join(''):'<p class="visit-empty">Пока нет друзей. Добавь код или ссылку приглашения.</p>';
 }
 function renderList(){
  view='list';
  body.innerHTML='<div class="visit-list-layout"><section id="visitOwn" class="visit-card"></section><section class="visit-card"><div class="visit-card-head"><h3>Друзья</h3><span class="visit-pill">'+friends.length+'</span></div><form id="visitAddForm" class="visit-add"><label class="field">Код или ссылка друга<input id="visitInput" placeholder="Вставь код приглашения" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="512" required></label><button class="primary" type="submit">＋ Добавить</button></form><div id="visitFriends" class="visit-friends"></div></section></div>';
  updateOwnPanel();renderFriends();
  $('visitAddForm').onsubmit=e=>{e.preventDefault();const code=parseCode($('visitInput').value);if(!code){msg('Вставь полный код или ссылку друга.','error');return}runForeground(()=>fetchGuest(code,true))};
 }
 function renderGuest(){
  if(!guest)return;
  view='guest';
  const g=guest;const location=guestScene===2&&g.openedSecond?2:1,step=location===1?g.first:g.second;
  const frame=location===1?first[step]:(step===17&&g.branch==='tower'?tower:second[step]);
  const saved=friends.some(f=>f.code===guestCode);
  body.innerHTML='<div class="visit-guest"><div class="visit-guest-nav"><button data-v-action="list">‹ Друзья</button><button data-v-action="refresh">↻ Обновить</button>'+(!saved&&guestCode!==own?.code?'<button class="primary" data-v-action="add-current">＋ В друзья</button>':'')+'</div><section class="visit-card visit-scene"><div class="visit-card-head"><div><h3>'+E(g.name)+'</h3><span class="visit-muted">Гостевой просмотр</span></div><span class="visit-pill">Локация '+location+' · '+step+' / '+(location===1?9:17)+'</span></div>'+(g.earnedPoints!==null?'<div class="visit-guest-score"><span>Заработано за выполненные задачи</span><strong>'+fmt(g.earnedPoints)+' очков</strong></div>':'')+'<img class="visit-panorama" alt="'+E(frame.name)+'" src="'+E(frame.img)+'"><div class="visit-scene-footer"><div class="visit-actions"><button data-v-action="scene1" class="'+(location===1?'on':'')+'">🌳 Локация 1</button><button data-v-action="scene2" class="'+(location===2?'on':'')+'" '+(g.openedSecond?'':'disabled')+'>🏰 Локация 2</button></div><span class="visit-muted">Обновлено: '+E(new Date(g.updatedAt).toLocaleString('ru-RU'))+'</span></div></section><p class="visit-muted">Ты находишься в гостях. Управление постройками и личные дела недоступны.</p></div>';
 }
 async function fetchGuest(code,add=false,keepScene=false){
  if(!codeOK(code))throw Error('Некорректный код.');
  const epoch=viewEpoch,result=await rpc('mg_get_city',{p_code:code});
  if(epoch!==viewEpoch||!dialog.open)return;
  if(result===null){if(view==='guest'){guest=null;renderList()}throw Error('Поселение недоступно. Возможно, посещения выключены или код изменился.')}
  const p=cleanGuest(result);
  if(add&&code===own?.code)throw Error('Это код твоего поселения.');
  if(add||friends.some(x=>x.code===code))addFriend(code,p.name);
  guest=p;guestCode=code;guestScene=keepScene&&p.openedSecond?guestScene:(p.openedSecond?2:1);renderGuest();clearMessage();
 }
 function runForeground(job){
  if(foregroundBusy)return;
  foregroundBusy=true;msg('Обновляю данные…');
  const epoch=viewEpoch,ticket=++fgTicket;
  Promise.resolve().then(job).catch(e=>{if(epoch===viewEpoch&&dialog.open)msg(niceError(e),'error')}).finally(()=>{if(ticket===fgTicket)foregroundBusy=false});
 }
 async function enable(){
  if(stale)throw Error('Сначала обнови вкладку, чтобы не опубликовать старые данные.');
  const name=String($('visitName').value||'').trim();if(!nameOK(name))throw Error('Укажи имя от 1 до 40 символов.');
  const epoch=viewEpoch;
  if(state.profile?.name!==name&&!transact(s=>{s.profile={...(s.profile||defaultProfile()),name}}))throw Error('Не удалось сохранить имя.');
  renderPlayerName();
  await enqueue(async()=>ownerProfile(await rpc('mg_enable_city',{p_name:name,...snapshotPayload(citySnapshot(state))},true,true)));
  syncError='';if(epoch===viewEpoch&&dialog.open&&view==='list'){updateOwnPanel();msg('Посещения разрешены. Поделись ссылкой с друзьями.','ok')}schedulePublish();
 }
 async function disable(){
  if(!own?.enabled)return;
  const epoch=viewEpoch;await enqueue(async()=>{const p=ownerProfile(await rpc('mg_disable_city',{},true));if(p.enabled)throw Error('Не удалось подтвердить отключение.')});
  syncError='';if(epoch===viewEpoch&&dialog.open&&view==='list'){updateOwnPanel();msg('Посещения отключены. Старые ссылки не открывают город.','ok')}
 }
 async function rotate(){
  if(!own||!confirm('Сменить код? Старые приглашения перестанут работать.')){clearMessage();return}
  const before=own.code,epoch=viewEpoch;await enqueue(async()=>ownerProfile(await rpc('mg_rotate_city_code',{},true)));
  if(own.code===before)throw Error('Код не изменился. Обнови настройки.');
  if(epoch===viewEpoch&&dialog.open&&view==='list'){updateOwnPanel();msg('Новый код создан. Отправь друзьям новую ссылку.','ok')}
 }
 function copy(kind='link'){
  if(!own?.enabled){msg('Сначала разреши посещения.','error');return}
  const text=kind==='code'?own.code:baseLink(own.code),input=$(kind==='code'?'visitCode':'visitLink');
  const ok=()=>msg(kind==='code'?'Код приглашения скопирован.':'Персональная ссылка скопирована.','ok');
  const select=()=>{try{input.focus({preventScroll:true});input.select();input.setSelectionRange(0,text.length)}catch(_){}msg('Поле выделено. Нажми «Копировать» в меню выделения.','info')};
  try{
   if(navigator.clipboard?.writeText){navigator.clipboard.writeText(text).then(ok,select);return}
   input.focus();input.select();input.setSelectionRange(0,text.length);
   if(document.execCommand?.('copy'))ok();else select();
  }catch(_){select()}
 }
 async function setScore(show){
  if(!own?.enabled||!own.pointsSupported)throw Error('Сначала разреши посещения и обнови базу.');
  if(show&&stale)throw Error('Сначала обнови вкладку, чтобы не опубликовать старые данные.');
  const epoch=viewEpoch;
  await enqueue(async()=>{const p=ownerProfile(await rpc('mg_set_points_visibility',{p_show:show,p_points:show?earnedPoints(state):null},true));if((p.earnedPoints!==null)!==show)throw Error('Сервер не подтвердил изменение доступа.')});
  if(epoch===viewEpoch&&dialog.open&&view==='list'){updateOwnPanel();msg(show?'Общий итог теперь виден гостям.':'Очки больше не видны гостям.','ok')}
  schedulePublish();
 }
 async function manualSync(){
  await readProfile();await publishOnce();syncError='';if(dialog.open&&view==='list'){updateOwnPanel();msg(own?.enabled?'Город актуален.':'Посещения выключены.','ok')}
 }
 function openVisits(code=''){
  if($('elderDialog').open)return;
  closeDlg();viewEpoch++;foregroundBusy=false;renderList();clearMessage();
  if(!dialog.open)dialog.showModal();
  if(code){runForeground(()=>fetchGuest(code));return}
  if(own||sessionOK(load(AUTH)))runForeground(async()=>{const epoch=viewEpoch;await readProfile();await publishOnce();if(epoch===viewEpoch&&dialog.open&&view==='list'){syncError='';updateOwnPanel();clearMessage()}});
 }
 actions.visits=()=>openVisits();
 dialog.addEventListener('click',e=>{
  const b=e.target.closest('button[data-v-action]');if(!b||b.disabled)return;
  const a=b.dataset.vAction,code=b.dataset.code;
  if(a==='close'){dialog.close();return}
  if(a==='list'){viewEpoch++;foregroundBusy=false;renderList();clearMessage();return}
  if(a==='scene1'||a==='scene2'){guestScene=a==='scene2'?2:1;renderGuest();return}
  if(a==='remove'){try{removeFriend(code);renderFriends();msg('Друг удалён из списка.')}catch(err){msg(niceError(err),'error')}return}
  if(a==='add-current'){try{addFriend(guestCode,guest.name);renderGuest();msg('Друг добавлен.','ok')}catch(err){msg(niceError(err),'error')}return}
  if(a==='view')runForeground(()=>fetchGuest(code));
  else if(a==='refresh')runForeground(()=>fetchGuest(guestCode,false,true));
  else if(a==='enable')runForeground(enable);
  else if(a==='disable')runForeground(disable);
  else if(a==='rotate')runForeground(rotate);
  else if(a==='copy'||a==='copy-code')copy(a==='copy-code'?'code':'link');
  else if(a==='show-score'||a==='hide-score')runForeground(()=>setScore(a==='show-score'));
  else if(a==='sync')runForeground(manualSync);
 });
 dialog.addEventListener('close',()=>{viewEpoch++;foregroundBusy=false;view='list';guest=null;clearMessage();pendingVisit=false;maybeElder()});
 // Visiting a shared link does not alter the local city's progress or acknowledge the elder's story.
 const incoming=invitationCode();
 if(incoming){const code=incoming;pendingVisit=false;try{const u=new URL(location.href);u.searchParams.delete('visit');u.hash='';history.replaceState(null,'',u.pathname+u.search)}catch(_){}openVisits(code)}
 else if(own?.enabled&&!own.pointsSupported){readProfile().then(schedulePublish).catch(e=>{syncError=niceError(e)})}
 else schedulePublish();
})();
