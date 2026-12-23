'use strict';
(() => {
const $ = id => document.getElementById(id);

const HOST='shaharsolutions.com';
const kinds={landing:'דף נחיתה',site:'אתר',app:'מערכת',game:'משחק'};
// SiteOps v1 only stores landing, site and app. Keep a game tag in the
// server-side display name until the API advertises native game support.
// URLs, aliases and access flags are never used to store type information.
const gameTag='🎮\u202f';
function readSite(site){
 if(site.kind==='app' && site.name.startsWith(gameTag)){
   return {...site,kind:'game',name:site.name.slice(gameTag.length)};
 }
 return site;
}
function writeSite(site){
 if(site.kind!=='game' || data.kinds?.includes('game'))return site;
 if([...site.name].length>88)throw Error('שם משחק יכול להכיל עד 88 תווים. יש לקצר את השם ולשמור שוב.');
 return {...site,kind:'app',name:gameTag+site.name};
}
const actionText={created:'אתר נוסף לניהול',edited:'פרטי האתר עודכנו',enabled:'הגישה הופעלה',paused:'הגישה הושהתה',removed:'אתר הוסר מהניהול'};
const states={all:'הכול',live:'פעילים',paused:'מושהים',waiting:'ממתינים לחיבור'};
const labels={live:'פעיל',paused:'מושהה',waiting:'ממתין לחיבור'};
const brands={
 '/razboilers':['Sun','orange'],'/ali-bali':['ShoppingBag','pink'],'/cheerscrm':['Wine','purple'],'/codeclub':['CodeXml','blue'],
 '/zamirdogs':['PawPrint','green'],'/pop':['Zap','steel'],'/roam':['Gamepad2','steel'],'/centra':['Layers','sky'],
 '/shutaf':['MessagesSquare','blue'],'/aniti':['Sparkles','pink'],'/more':['BookOpen','blue'],'/baderech':['Globe','green'],
 '/finance':['ChartColumn','green'],'/kehilat-or-365':['School','blue']
};
const safe = s=>String(s).replace(/[<>&"']/g, c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const icon = n=>`<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.ICON_PATHS[n]||''}</svg>`;
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
let data={sites:[],audit:[]}, csrf='', filter='all', sort=0, page=1, moreFor=null, toastTimer, lastRequest=0;
const size=10;
const state=s=>!s.enabled?'paused':s.connected?'live':'waiting';
const path=s=>s.routes[0].path;
const url=s=>'https://'+HOST+path(s);
const href=url;
const tile=(name,color)=>`<span class="tile ${color}">${icon(name)}</span>`;
const brand=s=>s.kind==='game'?tile('Gamepad2','steel'):tile(...(brands[path(s)]||({site:['Globe','green'],app:['Blocks','purple'],landing:['PanelTop','blue']})[s.kind]));
const date=s=>new Date(s).toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Jerusalem'});
const nameBlock=(s,text)=>`<div class="name">${brand(s)}<div><strong dir="auto" title="${safe(s.name)}">${safe(s.name)}</strong><small>${safe(text)}</small></div></div>`;
const button=(act,label,ico)=>`<button type="button" data-act="${act}">${icon(ico)}${label}</button>`;
function toast(msg){
  clearTimeout(toastTimer);$('toast').innerHTML=icon('CircleCheck')+'<span>'+safe(msg)+'</span>';$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3300);
}
async function request(endpoint,body,method=body?'POST':'GET'){
  const options={method,cache:'no-store',redirect:'error',credentials:'same-origin',headers:{'Accept':'application/json'}};
  if(csrf)options.headers['X-CSRF-Token']=csrf;
  if(body){options.headers['Content-Type']='application/json';options.body=JSON.stringify(body)}
  let res;try{res=await fetch('/control/api/'+endpoint,options)}catch{throw Error('אין חיבור לשרת. בדקו את החיבור ונסו שוב.')}
  let obj;try{obj=await res.json()}catch{throw Error('שרת הניהול לא החזיר תשובה תקינה.')}
  if(!res.ok){
    if(res.status===401 && endpoint!=='login')signedOut();
    const err=Error(obj.error||'לא ניתן להשלים את הפעולה.');err.status=res.status;throw err;
  }
  return obj;
}
function signedOut(ready=true){
 $('waiting').hidden=ready;$('credentials').hidden=!ready;
  csrf='';data={sites:[],audit:[]};lastRequest++;closeMenus();$('dialog').close();
  $('shell').hidden=true;$('signin').hidden=false;$('loading').hidden=true;
  $('events').replaceChildren();$('rows').replaceChildren();$('login-error').textContent='';$('password').value='';$('password').focus();
}
function nav(){
  const activity=location.hash==='#activity';
  $('sites').hidden=activity;$('activity').hidden=!activity;
  $('heading').textContent=activity?'יומן פעילות':'ניהול אתרים';
  document.title=$('heading').textContent+' | Shahar Solutions';
  for(const id of ['sites','activity']){
    const a=$('nav-'+id); if(activity===(id==='activity'))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  closeMenus();
}
document.querySelector('a.brand').onclick=e=>{e.preventDefault();$('nav-sites').click()};
for(const id of ['sites','activity']) $('nav-'+id).onclick=e=>{e.preventDefault();history.pushState(null,'','#'+id);nav();window.scrollTo(0,0)};
window.addEventListener('popstate',nav);
async function refresh(announce=false){
 const rid=++lastRequest;
 try{
   const update=await request('dashboard');
   if(rid!==lastRequest || !csrf)return;
   data={...update,sites:update.sites.map(readSite)};$('shell').hidden=false;$('signin').hidden=true;$('loading').hidden=true;
   $('notice').hidden=update.verified;
   if(!update.verified)$('notice').textContent='החיבור ל־Vercel טרם אומת. יש לרענן את הרשימה לפני השהיית גישה.';
   render();if(announce)toast('הרשימה עודכנה');
 }catch(e){
   if(e.status===401)return;
   if($('shell').hidden){signedOut();$('login-error').textContent=e.message;return}
   const box=$('notice');box.hidden=false;box.innerHTML=safe(e.message)+' <button type="button">לנסות שוב</button>';box.querySelector('button').onclick=()=>refresh();
 }
}
function render(){
 const counts={all:data.sites.length,live:0,paused:0,waiting:0};
 data.sites.forEach(s=>counts[state(s)]++);
 if(!counts.waiting && filter==='waiting')filter='all';
 $('filters').innerHTML=Object.entries(states).filter(([k])=>k!=='waiting'||counts.waiting)
 .map(([k,label])=>`<button type="button" class="filter" data-filter="${k}" aria-pressed="${k===filter}">${label} <b>${counts[k]}</b></button>`).join('');
 const q=$('search').value.trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/$/,'');
 let items=data.sites.filter(s=>(filter==='all'||filter===state(s))&&(!q||s.name.toLowerCase().includes(q)||s.routes.some(r=>(HOST+r.path).includes(q))));
 if(sort)items.sort((a,b)=>sort*a.name.localeCompare(b.name,'he',{numeric:true}));
 $('sort').innerHTML='שם האתר '+icon(!sort?'ArrowDownUp':sort===1?'ArrowUp':'ArrowDown');
 $('name-head').setAttribute('aria-sort',!sort?'none':sort===1?'ascending':'descending');
 const np=Math.max(1,Math.ceil(items.length/size));page=Math.min(np,Math.max(1,page));
 const batch=items.slice((page-1)*size,page*size);
 $('rows').innerHTML=batch.map(s=>{
   const st=state(s); const extra=s.routes.length-1;
   return `<div class="row" role="row" data-id="${s.id}">
   <div role="cell">${nameBlock(s,kinds[s.kind]+(extra?' · +'+extra+' נתיבים':''))}</div>
   <div role="cell" class="address"><button class="copy icon" data-act="copy" title="העתקת כתובת" aria-label="העתקת כתובת ${safe(s.name)}">${icon('Copy')}</button>
   <a dir="ltr" href="${safe(href(s))}" title="${safe(url(s))}" rel="noopener noreferrer" target="_blank"><span class="host">${HOST}</span>${safe(path(s))}</a></div>
   <div role="cell" class="status-cell"><span class="pill ${st}">${labels[st]}</span></div>
   <div role="cell" class="center">${st==='waiting'?'<button class="connect" data-act="routes">חיבור</button>':`<button class="switch" role="switch" aria-checked="${s.enabled}" aria-label="גישה לאתר ${safe(s.name)}" title="${s.enabled?'השהיית גישה':'הפעלת גישה'}" data-act="toggle"><i></i></button>`}</div>
   <div role="cell" class="more-cell"><button class="more icon" data-act="more" aria-label="פעולות עבור ${safe(s.name)}" aria-expanded="false" aria-controls="menu">${icon('Ellipsis')}</button></div></div>`;
 }).join('');
 $('empty').hidden=!!items.length;
 if(!items.length){
  $('empty').innerHTML=icon('Search')+'<strong>'+(data.sites.length?'לא נמצאו אתרים מתאימים':'הרשימה ריקה')+'</strong>'+(data.sites.length?'<button class="textbtn">ניקוי הסינון</button>':'');
  const reset=$('empty').querySelector('button');if(reset)reset.onclick=()=>{filter='all';$('search').value='';render()};
 }
 $('count').textContent=items.length?'מציג '+((page-1)*size+1)+(batch.length>1?'–'+Math.min(page*size,items.length):'')+' מתוך '+items.length+' אתרים':'0 אתרים';
 $('pager').innerHTML=np>1?`<button data-page="-1" class="icon" aria-label="הקודם" ${page===1?'disabled':''}>${icon('ChevronRight')}</button><span>${page} / ${np}</span><button data-page="1" class="icon" aria-label="הבא" ${page===np?'disabled':''}>${icon('ChevronLeft')}</button>`:'';
 $('events').innerHTML=data.audit.map(e=>`<article class="event">${tile(...({created:['Plus','blue'],paused:['Pause','orange'],enabled:['Power','green'],edited:['Pencil','purple'],removed:['X','red']}[e.action]||['History','steel']))}<div><bdi>${safe(e.site)}</bdi><small>${safe(actionText[e.action]||e.action)}</small></div><time datetime="${safe(e.at)}">${date(e.at)}</time></article>`).join('')||'<div class="empty">'+icon('History')+'<strong>עדיין אין פעולות להצגה</strong>שינויים בגישה ובפרטי האתרים יופיעו כאן.</div>';
}
function closeMenus(){
 $('menu').hidden=true;$('user-menu').hidden=true;$('account').setAttribute('aria-expanded','false');
 if(moreFor)moreFor.setAttribute('aria-expanded','false');moreFor=null;
}
function more(s,target){
 const same=target===moreFor;closeMenus();if(same)return;
 moreFor=target;target.setAttribute('aria-expanded','true');
 const m=$('menu');
 m.innerHTML=`<a href="${safe(href(s))}" target="_blank" rel="noopener noreferrer">${icon('ExternalLink')}${'פתיחת האתר'}</a>`+
 button('copy','העתקת כתובת','Copy')+button('edit','עריכת פרטים','Pencil')+button('routes','פרטי חיבור','Link2')+
 (s.enabled?'<hr>'+button('remove','הסרה מהניהול','X'):'');
 m.hidden=false;const b=target.getBoundingClientRect();
 m.style.left=Math.max(10,Math.min(b.left,innerWidth-m.offsetWidth-14))+'px';
 m.style.top=Math.max(8,b.bottom+m.offsetHeight+10>innerHeight?b.top-m.offsetHeight-4:b.bottom+4)+'px';
 m.onclick=e=>{const act=e.target.closest('button')?.dataset.act;closeMenus();target.focus();if(act)action(s,act)};
 if(target.matches(':focus-visible'))m.querySelector('a,button').focus();
}
function modal(title,content,submitTitle,onsubmit,warning=false){
 closeMenus();$('toast').hidden=true;
 const d=$('dialog');
 d.innerHTML=`<form id="modalForm" class="dialog-body"><div class="item-line"><h2 id="dialog-title">${safe(title)}</h2><button type="button" aria-label="סגירה" class="icon" data-close>${icon('X')}</button></div>${content}<p class="error" id="err" role="alert"></p>
 <div class="form-actions"><button class="btn secondary" type="button" data-close>${submitTitle?'ביטול':'סגירה'}</button>${submitTitle?`<button class="btn ${warning?'danger':'primary'}" type="submit">${safe(submitTitle)}</button>`:''}</div></form>`;
 d.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>d.close());
 d.onclick=e=>{if(e.target===d){let r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}};
 $('modalForm').onsubmit=async e=>{
    e.preventDefault();if(!onsubmit)return;
    const form=e.currentTarget;const go=form.querySelector('[type=submit]');if(go.disabled)return;
    go.disabled=true;$('err').textContent='';
    try{
      const msg=await onsubmit(form);
      if(d.contains(form))d.close();
      await refresh();if(msg)toast(msg);
    }catch(error){if(d.contains(form))$('err').textContent=error.message;if(error.status===409)await refresh()}
    finally{go.disabled=false}
 };
 if(!d.open)d.showModal();
}
function changeAccess(s){
 const pause=s.enabled;
 const scope=s.routes.map(r=>`<div class="url-row"><bdi dir="ltr">${safe(r.path)}</bdi></div>`).join('');
 const body=`<div class="box">${nameBlock(s,HOST+path(s))}</div>
 <p>${pause?'מבקרים בקישור ובכל עמודי המשנה יראו הודעת אי־זמינות. הקבצים והנתונים יישמרו. השינוי יתעדכן בתוך כמה שניות. כתובות חיצוניות אינן כלולות.':'הקישור וכל עמודי המשנה ייפתחו מחדש לפי הרשאות האתר המקוריות.'}</p>${s.routes.length>1?'<div class="box">'+scope+'</div>':''}`;
 modal(pause?'להשהות את הגישה לאתר?':'להפעיל מחדש את הגישה?',body,pause?'השהיית גישה':'הפעלת גישה',async()=>{
  const result=await request('sites/'+s.id+'/toggle',{version:s.version,enabled:!s.enabled});
  if(!result.connected) return 'השינוי נשמר. יש לרענן כדי לאמת את החיבור';
  return (pause?'הגישה הושהתה':'הגישה הופעלה')+' · '+s.name;
 },pause);
}
function cleanRoute(input){
 let p=input.trim().replace(/^https?:\/\/shaharsolutions\.com(?=\/|$)/i,'').replace(/^shaharsolutions\.com(?=\/|$)/i,'');
 if(!p.startsWith('/'))p='/'+p;return p.replace(/\/+$/,'');
}
function edit(s=null){
 const frozen=s&&!s.enabled;
 const extra=s?s.routes.slice(1).map(r=>r.path).join('\n'):'';
 modal(s?'עריכת אתר':'הוספת אתר',`
 <label for="siteName">שם האתר</label><input id="siteName" required maxlength="90" placeholder="שם הפרויקט" value="${s?safe(s.name):''}">
 <label for="sitePath">כתובת האתר</label><input id="sitePath" dir="ltr" required maxlength="240" placeholder="shaharsolutions.com/project" value="${s?safe(url(s)):''}" ${frozen?'readonly':''}>
 <small class="hint">נתיב ב־shaharsolutions.com כולל את כל עמודי המשנה שלו.</small>
 <label for="kind">סוג האתר</label><div class="select"><select id="kind">${Object.entries(kinds).map(([k,label])=>`<option value="${k}" ${s?.kind===k?'selected':''}>${label}</option>`).join('')}</select><span class="chev">${icon('ChevronDown')}</span></div>
 <label for="aliases">נתיבים נוספים <span class="hint-inline">(לא חובה)</span></label>
 <textarea id="aliases" dir="ltr" rows="2" placeholder="/project-api" ${frozen?'readonly':''}>${safe(extra)}</textarea>
 <small class="hint">${frozen?'כדי לערוך נתיבים יש להפעיל את הגישה תחילה.':'כל נתיב בשורה נפרדת. כל הנתיבים ישתנו יחד.'}</small>
 ${!s?'<p class="hint">'+'יש להזין נתיב שפורסם. ההוספה מאפשרת לנהל את הגישה לקישור קיים.'+'</p>':''}`,
 s?'שמירת שינויים':'הוספת אתר',async()=>{
  const obj={name:$('siteName').value.trim(),kind:$('kind').value,paths:[$('sitePath').value,...$('aliases').value.split(/\n/).filter(r=>r.trim())].map(cleanRoute)};
  if(s)obj.version=s.version;
  await request(s?'sites/'+s.id:'sites',writeSite(obj),s?'PATCH':'POST');
  if(!s){$('search').value='';filter='all';sort=0;page=Math.ceil((data.sites.length+1)/size)}
  return s?'השינויים נשמרו':'האתר נוסף לרשימה';
 });
 $('siteName').focus();
}
function routes(s){
 const content=s.routes.map(r=>`<div class="url-row"><bdi dir="ltr">${safe(r.path)}</bdi><small>${r.seen?'בדיקה אחרונה '+date(r.seen):'ממתין לאימות'}</small></div>`).join('');
 modal('פרטי חיבור',nameBlock(s,kinds[s.kind])+'<div class="box">'+content+'</div><p>האימות בודק ש־Vercel קיבל את מצב הגישה משרת הניהול. הוא אינו בודק את תוכן האתר.</p>'+(s.connected?'':'<p>החיבור לשרת טרם אומת. יש לרענן את הרשימה לאחר מספר שניות.</p>'));
}
function action(s,act,b){
 if(!s)return;
 if(act==='toggle')changeAccess(s);
 if(act==='edit')edit(s);
 if(act==='routes')routes(s);
 if(act==='more')more(s,b);
 if(act==='remove')modal('להסיר את האתר מהניהול?',`<div class="box">${nameBlock(s,HOST+path(s))}</div><p>האתר יימחק מהרשימה בלבד. הקישור הציבורי יישאר פתוח לפי ההרשאות הקיימות.</p>`,'הסרה מהניהול',async()=>{
   await request('sites/'+s.id+'/remove',{version:s.version});return 'האתר הוסר מהניהול';
 },true);
 if(act==='copy')copy(url(s));
}
async function copy(str){
 try{await navigator.clipboard.writeText(str);toast('כתובת האתר הועתקה')}
 catch{modal('העתקת כתובת',`<input id="manualCopy" readonly dir="ltr" aria-label="כתובת האתר" value="${safe(str)}">`);$('manualCopy').select()}
}
$('user-menu').innerHTML=button('host','פתיחת האתר הראשי','Globe')+'<hr>'+button('logout','יציאה מהחשבון','LogOut');
$('account').onclick=()=>{
 const open=$('user-menu').hidden;closeMenus();$('user-menu').hidden=!open;$('account').setAttribute('aria-expanded',String(open));
};
$('user-menu').onclick=async e=>{
 const act=e.target.closest('button')?.dataset.act;closeMenus();

 if(act==='host')window.open('https://'+HOST+'/','_blank','noopener,noreferrer');
 if(act==='logout'){try{await request('logout',{});signedOut()}catch(err){if(csrf)modal('היציאה נכשלה','<p>'+safe(err.message)+'</p>')}}
};
$('new').onclick=()=>edit();
$('filters').onclick=e=>{const b=e.target.closest('button');if(!b)return;filter=b.dataset.filter;page=1;render();$('filters').querySelector('[aria-pressed=true]').focus({preventScroll:true})};
$('search').oninput=()=>{page=1;render()};
$('sort').onclick=()=>{sort=sort===0?1:sort===1?-1:0;page=1;render()};
$('pager').onclick=e=>{const b=e.target.closest('button');if(!b)return;page+=Number(b.dataset.page);render();$('sites').scrollIntoView({block:'start'})};
$('refresh').onclick=$('refresh-log').onclick=()=>refresh(true);
$('rows').onclick=e=>{const b=e.target.closest('[data-act]');if(!b)return;action(data.sites.find(s=>s.id===Number(b.closest('[data-id]').dataset.id)),b.dataset.act,b)};
document.addEventListener('click',e=>{if(!e.target.closest('.more,.account,.dropdown'))closeMenus()});
document.addEventListener('keydown',e=>{
 if($('dialog').open||$('shell').hidden)return;
 if(e.key==='Escape'){const target=moreFor||(!$('user-menu').hidden?$('account'):null);closeMenus();if(target)target.focus()}
 if(e.key==='/'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.target.tagName!=='INPUT'&&!$('sites').hidden){e.preventDefault();$('search').focus()}
});
function searchHint(){
 $('search').placeholder=innerWidth<=380?'חיפוש אתר':'חיפוש אתר או כתובת';
}
searchHint();window.addEventListener('resize',searchHint);
window.addEventListener('resize',closeMenus);window.addEventListener('scroll',closeMenus,{passive:true});
$('reveal').onclick=()=>{const hidden=$('password').type==='password';$('password').type=hidden?'text':'password';$('reveal').innerHTML=icon(hidden?'EyeOff':'Eye');$('reveal').setAttribute('aria-label',hidden?'הסתרת הסיסמה':'הצגת הסיסמה')};
$('login').onsubmit=async e=>{
 e.preventDefault();const submit=$('login').querySelector('[type="submit"]');submit.disabled=true;
 try{csrf=(await request('login',{password:$('password').value})).csrf;$('password').value='';await refresh()}
 catch(err){$('login-error').textContent=err.message}finally{submit.disabled=false}
};
async function init(){
 nav();
 try{csrf=(await request('session')).csrf;await refresh()}
 catch(e){signedOut(e.status===401)}
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('retry').onclick=()=>location.reload();
init();
})();
