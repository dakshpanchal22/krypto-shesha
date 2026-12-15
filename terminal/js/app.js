// KRYPTO SHESHA terminal shell: command line, function keys, router, tape, clocks.
import { subscribe, get, health, errorOf } from './core/feeds.js';
import { fmtPrice, fmtPct, cls, esc, lsGet, lsSet, normalizeSymbol } from './core/util.js';

const SCREENS={
  help:'./screens/help.js', mkt:'./screens/mkt.js', des:'./screens/des.js', gp:'./screens/gp.js',
  book:'./screens/book.js', deriv:'./screens/deriv.js', opt:'./screens/opt.js', news:'./screens/news.js',
  scrn:'./screens/scrn.js', watch:'./screens/watch.js', defi:'./screens/defi.js', macro:'./screens/macro.js'
};
const TITLES={help:'HELP',mkt:'MARKETS — SPOT MONITOR',des:'SECURITY DESCRIPTION',gp:'GRAPH',
  book:'ORDER BOOK & TAPE',deriv:'DERIVATIVES',opt:'OPTIONS — DERIBIT',news:'NEWS WIRES',
  scrn:'SCREENER',watch:'WATCHLIST',defi:'DEFI — CHAIN TVL',macro:'MACRO & SENTIMENT'};
const FKEYS=[['F1','HELP','help'],['F2','MKT','mkt'],['F3','DES','des'],['F4','GP','gp'],['F5','BOOK','book'],
  ['F6','DERIV','deriv'],['F7','OPT','opt'],['F8','NEWS','news'],['F9','SCRN','scrn'],['F10','WATCH','watch'],
  ['F11','DEFI','defi'],['F12','MACRO','macro']];
const ALIASES={
  HELP:'help',H:'help','?':'help',
  MKT:'mkt',M:'mkt',MARKETS:'mkt',MARKET:'mkt',TOP:'mkt',
  DES:'des',D:'des',Q:'des',DESC:'des',
  GP:'gp',G:'gp',CHART:'gp',C:'gp',GRAPH:'gp',
  BOOK:'book',OB:'book',DEPTH:'book',BK:'book',
  DERIV:'deriv',DERIVS:'deriv',FUND:'deriv',FUNDING:'deriv',PERP:'deriv',PERPS:'deriv',
  OPT:'opt',OPTIONS:'opt',OPTION:'opt',
  NEWS:'news',N:'news',WIRES:'news',
  SCRN:'scrn',SCREEN:'scrn',SCREENER:'scrn',SCR:'scrn',
  WATCH:'watch',W:'watch',LIST:'watch',WATCHLIST:'watch',
  DEFI:'defi',TVL:'defi',
  MACRO:'macro',SENT:'macro',SENTIMENT:'macro',GLOBAL:'macro'
};

const VERSION=new URL(import.meta.url).searchParams.get('v')||'1';
const $=s=>document.querySelector(s);
const stage=$('#stage'), cmdEl=$('#cmd'), sugEl=$('#sug'), fkeysEl=$('#fkeys'), tapeEl=$('#tape'),
      scrTitle=$('#scr-title'), scrMeta=$('#scr-meta'), led=$('#led'), feedState=$('#feed-state');
let current=null, currentId='', mountToken=0, history=[], histIdx=-1;

/* ---------- boot ---------- */
const bootEl=$('#boot');
function finishBoot(){
  if(!bootEl||bootEl.classList.contains('gone')) return;
  bootEl.classList.add('gone');
  $('#app').hidden=false;
  setTimeout(()=>bootEl.remove(),600);
}
const bootStatus=$('#boot-status');
const bootOff=subscribe('spot',d=>{ if(d&&d.length){ bootStatus.textContent='MARKET DATA LIVE'; setTimeout(finishBoot,220); } });
setTimeout(()=>{ if(bootEl&&!bootEl.classList.contains('gone')){ bootStatus.textContent='SLOW CONNECTION — ENTERING ANYWAY'; finishBoot(); } },6000);
['click','keydown'].forEach(ev=>document.addEventListener(ev,()=>{ if(bootEl&&!bootEl.classList.contains('gone')) finishBoot(); },{once:true}));

/* ---------- clocks ---------- */
function tickClock(){
  const now=new Date();
  const ist=new Date(now.getTime()+(330+now.getTimezoneOffset())*60000);
  $('#clk-ist').textContent=ist.toTimeString().slice(0,8)+' IST';
  $('#clk-utc').textContent=now.toISOString().slice(11,19)+' UTC';
}
setInterval(tickClock,1000); tickClock();

/* ---------- tape ---------- */
subscribe('spot',rows=>{
  if(!rows||!rows.length) return;
  const top=[...rows].sort((a,b)=>b.vol-a.vol).slice(0,16);
  const html=top.map(r=>`<span class="tape-item"><b>${esc(r.sym)}</b><span class="px">${fmtPrice(r.last)}</span><span class="${cls(r.chg)}">${fmtPct(r.chg)}</span></span>`).join('');
  tapeEl.innerHTML=html+html;
});

/* ---------- feed health ---------- */
setInterval(()=>{
  const h=health();
  const spotErr=errorOf('spot');
  if(h.ok>0&&(!spotErr)){ led.className='led on'; feedState.textContent='LIVE'; }
  else if(h.ok>0){ led.className='led'; feedState.textContent='DEGRADED'; }
  else { led.className='led off'; feedState.textContent='OFFLINE'; }
},2000);

/* ---------- function keys ---------- */
fkeysEl.innerHTML=FKEYS.map(([k,n,id])=>`<button class="fk" data-id="${id}"><span class="k">${k}</span><span class="n">${n}</span></button>`).join('');
fkeysEl.querySelectorAll('.fk').forEach(b=>b.onclick=()=>navigate(b.dataset.id));

/* ---------- router ---------- */
function setMeta(text){ scrMeta.textContent=text||''; }

export async function navigate(id,params={},{fromHash=false}={}){
  id=(id||'mkt').toLowerCase();
  if(!SCREENS[id]) id='mkt';
  const token=++mountToken;
  if(current&&current.destroy){ try{ current.destroy(); }catch(e){} }
  current=null; currentId=id;
  stage.innerHTML=''; stage.removeAttribute('style');
  scrTitle.textContent=TITLES[id]||id.toUpperCase();
  setMeta('');
  fkeysEl.querySelectorAll('.fk').forEach(b=>b.classList.toggle('on',b.dataset.id===id));
  document.title=`${(TITLES[id]||id).toUpperCase()} · KRYPTO SHESHA`;
  if(!fromHash){
    const h=params.sym?`#${id}/${params.sym}`:`#${id}`;
    if(location.hash!==h) history.replaceState(null,'',h);
  }
  try{
    const mod=await import(`${SCREENS[id]}?v=${VERSION}`);
    if(token!==mountToken) return;
    current=mod.default.mount(stage,{params,nav:navigate,meta:setMeta});
    if(current&&current.onKey) stage.dataset.keyed='1';
  }catch(e){
    console.error(e);
    stage.innerHTML=`<div class="empty err">screen failed to load: ${esc(e.message)}</div>`;
  }
}

/* ---------- command line ---------- */
function parseCommand(raw){
  const parts=String(raw||'').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if(!parts.length) return null;
  if(parts[parts.length-1]==='GO') parts.pop();
  if(!parts.length) return null;
  if(['ADD','DEL','REMOVE','RM'].includes(parts[0])){
    return {action:parts[0], sym:normalizeSymbol(parts[1]||'')};
  }
  const m=parts.map(p=>ALIASES[p]);
  if(m[0]) return {screen:m[0], sym:parts[1]?normalizeSymbol(parts[1]):undefined};
  if(m[1]) return {screen:m[1], sym:normalizeSymbol(parts[0])};
  return {screen:'des', sym:normalizeSymbol(parts[0])};
}

function watchModify(action,sym){
  if(!sym) return;
  let list=lsGet('ks.watch',['BTC','ETH','SOL','XRP','DOGE','BNB']);
  if(!Array.isArray(list)) list=[];
  if(action==='ADD'){ if(!list.includes(sym)) list.push(sym); }
  else list=list.filter(s=>s!==sym);
  lsSet('ks.watch',list);
  window.dispatchEvent(new Event('watch-change'));
  setMeta(`${sym} ${action==='ADD'?'added to':'removed from'} watchlist · ${list.length} tracked`);
}

function run(raw){
  const parsed=parseCommand(raw);
  if(!parsed) return;
  if(raw&&raw.trim()){ history.push(raw.trim()); if(history.length>60) history.shift(); histIdx=-1; }
  if(parsed.action){ watchModify(parsed.action,parsed.sym); return; }
  navigate(parsed.screen,{sym:parsed.sym});
}

$('#cmd-form').addEventListener('submit',e=>{ e.preventDefault(); const v=cmdEl.value; cmdEl.value=''; hideSug(); run(v); });

/* suggestions */
function hideSug(){ sugEl.hidden=true; sugEl.innerHTML=''; }
function showSug(items){
  if(!items.length){ hideSug(); return; }
  sugEl.innerHTML=items.map((it,i)=>`<div data-i="${i}" class="${i===0?'sel':''}"><b>${esc(it.cmd)}</b><span>${esc(it.desc)}</span></div>`).join('');
  sugEl.hidden=false;
  sugEl.querySelectorAll('div').forEach(d=>d.onclick=()=>{ cmdEl.value=items[+d.dataset.i].cmd; hideSug(); cmdEl.focus(); });
}
function suggest(){
  const v=cmdEl.value.toUpperCase().trim();
  if(!v){ hideSug(); return; }
  const out=[];
  const parts=v.split(/\s+/);
  const symbols=(get('spot')||[]).map(r=>r.sym);
  if(parts.length===1){
    const q=parts[0];
    for(const [k,id] of Object.entries(ALIASES)){
      if(k.startsWith(q)&&k.length<=9) out.push({cmd:k,desc:TITLES[id]||id});
      if(out.length>=5) break;
    }
    symbols.filter(s=>s.startsWith(q)).slice(0,5).forEach(s=>out.push({cmd:s+' DES',desc:'security page'}));
    symbols.filter(s=>s.startsWith(q)).slice(0,4).forEach(s=>out.push({cmd:s+' GP',desc:'chart'}));
  } else {
    const sym=parts[0], rest=parts[1];
    for(const m of ['DES','GP','BOOK','OPT']){
      if(m.startsWith(rest)) out.push({cmd:`${sym} ${m}`,desc:TITLES[ALIASES[m]]});
    }
  }
  showSug(out.slice(0,9));
}
cmdEl.addEventListener('input',suggest);
cmdEl.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    if(sugEl.hidden||!sugEl.children.length){
      if(!history.length) return;
      histIdx=e.key==='ArrowUp'?(histIdx<0?history.length-1:Math.max(0,histIdx-1)):Math.min(history.length-1,histIdx+1);
      cmdEl.value=history[histIdx]||''; return;
    }
    const kids=[...sugEl.children];
    const i=kids.findIndex(k=>k.classList.contains('sel'));
    const ni=(i+(e.key==='ArrowDown'?1:-1)+kids.length)%kids.length;
    kids.forEach(k=>k.classList.remove('sel')); kids[ni].classList.add('sel'); kids[ni].scrollIntoView({block:'nearest'});
    return;
  }
  if(e.key==='Tab'){
    const sel=sugEl.querySelector('.sel');
    if(sel){ e.preventDefault(); cmdEl.value=sel.querySelector('b').textContent; hideSug(); }
    return;
  }
  if(e.key==='Escape'){ cmdEl.value=''; hideSug(); cmdEl.blur(); }
});

/* global keys */
document.addEventListener('keydown',e=>{
  const inField=document.activeElement===cmdEl;
  const fk=/^F([1-9]|1[0-2])$/.exec(e.key);
  if(fk){ e.preventDefault(); const id=FKEYS[+fk[1]-1][2]; navigate(id); return; }
  if(e.key==='/'&&!inField){ e.preventDefault(); cmdEl.focus(); return; }
  if(e.key==='Escape'&&!inField){ cmdEl.focus(); return; }
  if(!inField&&current&&current.onKey&&current.onKey(e)){ e.preventDefault(); return; }
  if(!inField&&e.key.length===1&&/[a-zA-Z0-9]/.test(e.key)){
    cmdEl.focus(); cmdEl.value+=e.key.toUpperCase(); suggest();
  }
});

/* hash routing */
function fromHash(){
  const h=location.hash.replace(/^#/,'');
  const [id,sym]=h.split('/');
  return {id:id||'mkt', sym:sym?normalizeSymbol(sym):undefined};
}
window.addEventListener('hashchange',()=>{ const {id,sym}=fromHash(); navigate(id,{sym},{fromHash:true}); });

/* start */
const start=fromHash();
navigate(start.id,{sym:start.sym},{fromHash:true});
window.KS={navigate,run};
