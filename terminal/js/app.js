// KRYPTO SHESHA terminal shell: workspaces, command line, function keys, tape, clocks.
import { subscribe, get, health, errorOf, healthList } from './core/feeds.js?v=202';
import { start as startAlerts, addRule as alertAdd, testToasts as alertTest } from './core/alerts.js?v=201';
import { fmtPrice, fmtPct, cls, esc, lsGet, lsSet, normalizeSymbol } from './core/util.js?v=144';
import * as V from './data/venues.js?v=216';
import { list as watchList } from './core/watchlist.js?v=144';
import { ask } from './core/assist.js?v=148';
import { build as buildRegistry } from './core/registry.js?v=157';
import { link as syncLink, decode as syncDecode, apply as syncApply, takeFromUrl as syncTakeFromUrl } from './core/sync.js?v=166';
import { toast } from './ui/components.js?v=144';
import { watch as watchBuild } from './core/build.js?v=183';

const SCREENS={
  help:'./screens/help.js', mkt:'./screens/mkt.js', des:'./screens/des.js', gp:'./screens/gp.js',
  book:'./screens/book.js?v=206', deriv:'./screens/deriv.js', opt:'./screens/opt.js?v=229', news:'./screens/news.js',
  scrn:'./screens/scrn.js', watch:'./screens/watch.js?v=165', defi:'./screens/defi.js', macro:'./screens/macro.js?v=227',
  flow:'./screens/flow.js?v=168', alerts:'./screens/alerts.js', comp:'./screens/comp.js', status:'./screens/status.js',
  reg:'./screens/reg.js'
};
const TITLES={help:'HELP',mkt:'MARKETS',des:'SECURITY',gp:'GRAPH',book:'BOOK',deriv:'DERIVATIVES',
  opt:'OPTIONS',news:'NEWS',scrn:'SCREENER',watch:'WATCHLIST',defi:'DEFI',macro:'MACRO',flow:'ORDER FLOW',alerts:'ALERTS',comp:'COMPARE',status:'FEED STATUS',reg:'ASSETS'};
const MNEM={help:'HELP',mkt:'MKT',des:'DES',gp:'GP',book:'BOOK',deriv:'DERIV',opt:'OPT',news:'NEWS',
  scrn:'SCRN',watch:'WATCH',defi:'DEFI',macro:'MACRO',flow:'FLOW',alerts:'ALRT',comp:'COMP',status:'STATUS',reg:'ASSETS'};
const SYM_SCREENS=['des','gp','book','opt','flow','deriv'];
const FKEYS=[['F1','HELP','help'],['F2','MKT','mkt'],['F3','DES','des'],['F4','GP','gp'],['F5','BOOK','book'],
  ['F6','DERIV','deriv'],['F7','OPT','opt'],['F8','NEWS','news'],['F9','SCRN','scrn'],['F10','WATCH','watch'],
  ['F11','DEFI','defi'],['F12','MACRO','macro'],['OF','FLOW','flow'],['AL','ALERTS','alerts']];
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
  ASSETS:'reg',REG:'reg',REGISTRY:'reg',COINS:'reg',COIN:'reg',ASSET:'reg',
  MACRO:'macro',SENT:'macro',SENTIMENT:'macro',GLOBAL:'macro',
  FLOW:'flow',OF:'flow',FOOTPRINT:'flow',TAPE:'flow',LIQ:'flow',
  ALERTS:'alerts',ALRT:'alerts',AL:'alerts',
  STATUS:'status',STAT:'status',FEEDS:'status',HEALTH:'status',PIPE:'status'
};
const LAYOUTS=['1','2','4','6'];
/* screener presets as first-class commands: the screen had these filters, the command line could not reach them */
const PRESET_ALIASES={GAINERS:'gain',GAINER:'gain',GAIN:'gain',WINNERS:'gain',LOSERS:'lose',LOSER:'lose',LOSE:'lose',
  VOLUME:'vol',VOL:'vol',MOSTTRADED:'vol',OI:'oi',OPENINT:'oi',OPENINTEREST:'oi',BASIS:'basis',
  'FUND+':'fundp',FUNDP:'fundp','FUNDING+':'fundp','FUND-':'fundn',FUNDN:'fundn','FUNDING-':'fundn',ALL:'all'};
const PRESET_MNEM={gain:'GAINERS',lose:'LOSERS',vol:'VOL',oi:'OI',basis:'BASIS',fundp:'FUND+',fundn:'FUND-',all:'ALL'};
const DEFAULTS=['MKT','PRINTS BTC','BOOK ETH','NEWS','BTC DERIV','BTC OPT'];
const VERSION=new URL(import.meta.url).searchParams.get('v')||'1';

const $=s=>document.querySelector(s);
const wsEl=$('#ws'), tabsEl=$('#celltabs'), layEl=$('#lay'), cmdEl=$('#cmd'), sugEl=$('#sug'),
      fkeysEl=$('#fkeys'), tapeEl=$('#tape'), scrTitle=$('#scr-title'), scrMeta=$('#scr-meta'),
      led=$('#led'), feedState=$('#feed-state'), mPanelsEl=$('#m-panels'),
      sClockEl=$('#s-clock'), sFeedsEl=$('#s-feeds'), sNoteEl=$('#s-note'), qstripEl=$('#qstrip');

const state={layout:'1',panels:[{cmd:'MKT'}],active:0};
let history=lsGet('ks.hist',[]), histIdx=-1;
if(!Array.isArray(history)) history=[];

/* ---------- boot ---------- */
const bootEl=$('#boot'), bootStatus=$('#boot-status');
function finishBoot(){
  if(!bootEl||bootEl.classList.contains('gone')) return;
  bootEl.classList.add('gone');
  $('#app').hidden=false;
  setTimeout(()=>bootEl.remove(),600);
}
subscribe('spot',d=>{ if(d&&d.length){ bootStatus.textContent='MARKET DATA LIVE'; setTimeout(finishBoot,220); } });
setTimeout(()=>{ if(bootEl&&!bootEl.classList.contains('gone')){ bootStatus.textContent='SLOW CONNECTION — ENTERING ANYWAY'; finishBoot(); } },6000);
['click','keydown'].forEach(ev=>document.addEventListener(ev,()=>{ if(bootEl&&!bootEl.classList.contains('gone')) finishBoot(); },{once:true}));

try{ startAlerts(); }catch(e){ console.warn('alerts engine',e); }
/* the registry is cached for hours; loading it once here lets the command line resolve a typed name
   to a coin without a network round trip at the moment the user presses enter */
registryIndex().then(i=>{ if(i) console.info('registry ready ·',i.total,'assets'); }).catch(()=>{});

/* ---------- clocks + tape + health ---------- */
function tickClock(){
  const now=new Date();
  const ist=new Date(now.getTime()+(330+now.getTimezoneOffset())*60000);
  $('#clk-ist').textContent=ist.toTimeString().slice(0,8)+' IST';
  $('#clk-utc').textContent=now.toISOString().slice(11,19)+' UTC';
}
setInterval(tickClock,1000); tickClock();
function refreshFades(){
  document.querySelectorAll('.tbl-scroll').forEach(el=>{
    const more=el.scrollHeight-el.clientHeight>6;
    el.classList.toggle('fade-b',more);
  });
  if(railEl){
    const more=railEl.scrollWidth-railEl.clientWidth>4;
    railEl.classList.toggle('fade-r',more&&!railEl.hidden);
  }
}
/* alerts never cover numbers: reserve the band they sit in */
function refreshToastDock(){
  const t=document.querySelector('#alert-toasts');
  const fk=document.querySelector('.fkeys');
  const sb=document.querySelector('.sbar');
  if(!t||!fk) return;
  const dock=(fk.getBoundingClientRect().height||0)+((sb&&sb.offsetParent)?sb.getBoundingClientRect().height:0)+8;
  document.documentElement.style.setProperty('--dock',Math.round(dock)+'px');
  const h=Math.round(t.getBoundingClientRect().height||0);
  document.documentElement.style.setProperty('--toast-h',h+'px');
  document.body.classList.toggle('has-toasts',h>4);
}
setInterval(refreshFades,1200); setTimeout(refreshFades,900); setTimeout(refreshFades,2600);
setInterval(refreshToastDock,700); setTimeout(refreshToastDock,600);
let tapeSig='', tapeEls=new Map();
function tapeItem(r){
  return `<button class="tape-item" data-sym="${esc(r.sym)}" title="${esc(r.sym)} · click for its security page">`+
    `<b>${esc(r.sym)}</b><span class="px">${fmtPrice(r.last)}</span>`+
    `<span class="ch ${cls(r.chg)}">${r.chg>=0?'▲':'▼'} ${fmtPct(r.chg)}</span></button>`;
}
function tapeBind(){
  tapeEls=new Map();
  tapeEl.querySelectorAll('.tape-item').forEach(b=>{
    const sym=b.dataset.sym;
    if(!tapeEls.has(sym)) tapeEls.set(sym,[]);
    tapeEls.get(sym).push(b);
    b.onclick=()=>{ setPanelCmd(state.active, `${sym} DES`); };
  });
}
subscribe('spot',rows=>{
  if(!rows||!rows.length) return;
  const top=[...rows].sort((a,b)=>b.vol-a.vol).slice(0,24);
  const sig=top.map(r=>r.sym).join(',');
  if(sig!==tapeSig){
    tapeSig=sig;
    const html=top.map(tapeItem).join('');
    tapeEl.innerHTML=html+html;
    tapeBind();
    requestAnimationFrame(()=>{
      const w=tapeEl.scrollWidth/2;
      if(w>0) tapeEl.style.animationDuration=Math.max(45,Math.round(w/70))+'s';
    });
    return;
  }
  for(const r of top){
    const els=tapeEls.get(r.sym)||[];
    for(const el of els){
      const px=el.querySelector('.px'), ch=el.querySelector('.ch');
      if(px) px.textContent=fmtPrice(r.last);
      if(ch){ ch.textContent=`${r.chg>=0?'▲':'▼'} ${fmtPct(r.chg)}`; ch.className='ch '+cls(r.chg); }
    }
  }
});
setInterval(()=>{
  const h=health(), spotErr=errorOf('spot');
  if(h.ok>0&&!spotErr){ led.className='led on'; feedState.textContent='LIVE'; }
  else if(h.ok>0){ led.className='led'; feedState.textContent='DEGRADED'; }
  else { led.className='led off'; feedState.textContent='OFFLINE'; }
},2000);

/* ---------- function keys ---------- */
fkeysEl.innerHTML=FKEYS.map(([k,n,id])=>`<button class="fk" data-id="${id}"><span class="k">${k}</span><span class="n">${n}</span></button>`).join('');
fkeysEl.querySelectorAll('.fk').forEach(b=>b.onclick=()=>screenForActive(b.dataset.id));

/* a link that carries the whole workspace state is applied before anything reads it, and it only
   ever touches localStorage and the URL, so it cannot throw into the render path */
const SYNC_IN=(()=>{ try{ return syncTakeFromUrl(); }catch(e){ return null; } })();

/* ---------- commands ---------- */
function parseCommand(raw){
  const parts=String(raw||'').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if(!parts.length) return null;
  if(parts[parts.length-1]==='GO') parts.pop();
  if(!parts.length) return null;
  if(parts[0]==='SYNC') return {sync:parts.slice(1)};
  if(['ALERT','ALRT'].includes(parts[0])&&parts.length>1) return {alertRule:parts.slice(1).join(' ')};
  if(['ADD','DEL','REMOVE','RM'].includes(parts[0])) return {action:parts[0], sym:normalizeSymbol(parts[1]||'')};
  if(['WS','LAYOUT','GRID','PANEL'].includes(parts[0])){
    const n=parts[1]?parts[1].replace(/[^1246]/g,''):'1';
    return {layout:LAYOUTS.includes(n)?n:'1'};
  }
  if(PRESET_ALIASES[parts[0]]&&parts[0]!=='ALL') return {screen:'scrn', preset:PRESET_ALIASES[parts[0]]};
  /* PRINTS is the tape on its own, so the panel that carries the liquidation strip can hold a cell
     instead of needing a four-panel layout to be visible. A phone shows one cell by default, and a
     panel you cannot address by name is a panel you cannot reach on a phone. */
  if(['PRINTS','TAPE','TAPES'].includes(parts[0])) return {screen:'book', sym:parts[1]?normalizeSymbol(parts[1]):undefined, preset:'tape'};
  const COMP=['COMP','COMPARE','CMP','VS'];
  if(COMP.includes(parts[0])){
    const list=parts.slice(1).map(p=>normalizeSymbol(p)).filter(Boolean).slice(0,4);
    return {screen:'comp', syms:list.length?list:['BTC','ETH']};
  }
  const ci=parts.findIndex(p=>COMP.includes(p));
  if(ci>0){
    const list=parts.filter((p,i)=>i!==ci).map(p=>normalizeSymbol(p)).filter(Boolean).slice(0,4);
    return {screen:'comp', syms:list.length?list:['BTC','ETH']};
  }
  const m=parts.map(p=>ALIASES[p]);
  if(m[0]==='scrn'&&parts[1]&&PRESET_ALIASES[parts[1]]) return {screen:'scrn', preset:PRESET_ALIASES[parts[1]]};
  if(m[0]) return {screen:m[0], sym:parts[1]?normalizeSymbol(parts[1]):undefined};
  if(m[1]) return {screen:m[1], sym:normalizeSymbol(parts[0])};
  return {screen:'des', sym:normalizeSymbol(parts[0])};
}
function cmdFor(screen,params){
  const m=MNEM[screen]||screen.toUpperCase();
  if(screen==='scrn'&&params&&params.preset&&PRESET_MNEM[params.preset]) return `SCRN ${PRESET_MNEM[params.preset]}`;
  if(screen==='comp') return `COMP ${((params&&params.syms)||['BTC','ETH']).join(' ')}`;
  if(SYM_SCREENS.includes(screen)&&params&&params.sym) return `${params.sym} ${m}`;
  return m;
}
/* ---------- resolving a typed symbol to an asset ----------
   A ticker is not an identity. "XMR" is a prefix of an OKX instrument called XMRVLUSDT, and the old
   ADD took the first prefix match, so asking to watch Monero silently watched a different token.
   The order is now: an exact ticker that the venue lists, then an exact ticker the registry knows,
   then a unique name match. Anything ambiguous returns the choices and adds nothing, because a guess
   that acts is worse than a question. */
/* var, not let: the warm-up call below runs at module top, before this line, and a let here put it in
   the temporal dead zone and killed the whole app on load. */
var regIndex=null, regLoading=null;
function registryIndex(){
  if(regIndex) return Promise.resolve(regIndex);
  if(!regLoading) regLoading=buildRegistry().then(i=>{ regIndex=i; return i; }).catch(()=>null);
  return regLoading;
}
function spotSymsAll(){
  const spot=get('spot')||[], swaps=get('swaps')||[];
  return [...new Set([...spot.map(r=>r.sym),...swaps.map(r=>r.sym)])];
}
function registryHits(tok){
  if(!regIndex||!tok) return [];
  const T=tok.toUpperCase();
  const hits=[];
  for(const [sym,list] of regIndex.bySym){
    for(const a of list){
      const n=String(a.name||'').toUpperCase();
      if(sym.startsWith(T)||n.startsWith(T)) hits.push(a);
    }
  }
  hits.sort((a,b)=>(a.rank==null?1e9:a.rank)-(b.rank==null?1e9:b.rank));
  return hits;
}
async function resolveWatch(tok){
  const S=normalizeSymbol(tok);
  if(!S) return {none:true};
  const live=spotSymsAll();
  if(live.includes(S)) return {sym:S,how:'an OKX pair, live now'};
  const idx=await registryIndex();
  if(idx){
    const exact=idx.bySym.get(S)||[];
    if(exact.length===1) return {sym:S,how:exact[0].name+(exact[0].okx?'':' · price only, no OKX pair')};
    if(exact.length>1) return {ambiguous:exact.slice(0,5),ticker:S};
    const byName=[];
    for(const list of idx.bySym.values()) for(const a of list){
      if(String(a.name||'').toUpperCase()===S) byName.push(a);
    }
    if(byName.length===1) return {sym:byName[0].sym,how:'matched by name · '+byName[0].name};
    if(byName.length>1) return {ambiguous:byName.slice(0,5),ticker:S};
  }
  return {none:true};
}
/* SYNC carries the watchlist, the alert rules, the saved screens and the workspace to another device
   in the link itself, because there is no server to sync through. It is a transfer, not live sync, and
   the message says which one it is. */
function syncCmd(args){
  const a=(args||[]).map(x=>String(x).toUpperCase());
  if(a[0]==='APPLY'){
    const code=(args||[])[1];
    if(!code){ setMeta('SYNC APPLY needs the code from the other device'); return; }
    const r=syncApply(syncDecode(code));
    if(!r.ok){ setMeta('that code is not a state code from this terminal — nothing changed'); return; }
    const line=`state imported · ${r.watch} tracked · ${r.alerts} alert rules · ${r.screens} saved screens · reloading`;
    setMeta(line);
    try{ toast(line); }catch(e){}
    setTimeout(()=>location.reload(),900);
    return;
  }
  const L=syncLink();
  let copied=false;
  try{ navigator.clipboard.writeText(L); copied=true; }catch(e){}
  /* the status line is not on every screen, so the answer to a typed command also goes to the toast:
     a command that appears to do nothing is worse than one that refuses */
  if(copied){
    const line=`link copied · open it on the other device and the same watchlist, alert rules, saved screens and workspace load there · ${L.length} characters · a transfer, not live sync`;
    setMeta(line); try{ toast('sync link copied · '+L.length+' characters'); }catch(e){}
  }else{
    setMeta(`open this on the other device · ${L}`); try{ toast('sync link ready · copy it from the status line'); }catch(e){}
  }
}

async function watchModify(action,sym){
  const tok=String(sym||'').trim();
  if(!tok) return;
  let list=lsGet('ks.watch',['BTC','ETH','SOL','XRP','DOGE','BNB']);
  if(!Array.isArray(list)) list=[];
  if(action!=='ADD'){
    const S=normalizeSymbol(tok);
    list=list.filter(s=>s!==S);
    lsSet('ks.watch',list);
    window.dispatchEvent(new Event('watch-change'));
    setMeta(`${S} removed from watchlist · ${list.length} tracked`);
    return;
  }
  const r=await resolveWatch(tok);
  if(r.ambiguous){
    setMeta(`${r.ticker} is ${r.ambiguous.length}${r.ambiguous.length===5?'+':''} different coins — pick one: `+
      r.ambiguous.map(a=>`${a.sym} ${a.name}${a.rank?' #'+a.rank:''}`).join(' · '));
    return;
  }
  if(r.none){ setMeta(`no asset called ${tok} in the registry or on OKX — nothing added`); return; }
  if(!list.includes(r.sym)) list.push(r.sym);
  lsSet('ks.watch',list);
  window.dispatchEvent(new Event('watch-change'));
  setMeta(`${r.sym} added · ${r.how} · ${list.length} tracked`);
}

/* ---------- workspace ---------- */
function setMeta(text){
  const p=state.panels[state.active];
  if(p&&p.metaEl) p.metaEl.textContent=text||'';
  if(state.panels.length===1) scrMeta.textContent=text||'';
  else scrMeta.textContent=`${state.panels.length} panels · click a panel to address it · WS 1/2/4/6 changes layout`;
}
function focusPanel(i){
  const n=state.panels.length;
  if(!n) return;
  const idx=((i%n)+n)%n;
  setActive(idx);
  const p=state.panels[idx];
  if(!p||!p.el) return;
  const t=p.el.querySelector('[data-kbd]')||p.el.querySelector('.ccmd input');
  if(t) t.focus();
}
function updateMPanels(){
  if(!mPanelsEl) return;
  const p=state.panels[state.active];
  const tot=p&&p.bodyEl?p.bodyEl.querySelectorAll('.panel').length:0;
  const main=p&&p.bodyEl?p.bodyEl.querySelectorAll('.panel:not(.p-extra)').length:0;
  if(!tot||tot<=main){ mPanelsEl.hidden=true; return; }
  const on=document.body.classList.contains('m-all');
  mPanelsEl.hidden=false;
  mPanelsEl.textContent=on?'SHOW LESS':`+${tot-main} PANEL${tot-main>1?'S':''}`;
  mPanelsEl.title=on?'show only the primary panels':'show every panel on this screen';
  mPanelsEl.setAttribute('aria-label',mPanelsEl.textContent);
}
if(mPanelsEl) mPanelsEl.onclick=()=>{ document.body.classList.toggle('m-all'); updateMPanels(); };

function paintBodyScreen(){
  const q=parseCommand((state.panels[state.active]||{}).cmd)||{screen:'mkt'};
  document.body.dataset.scr=q.screen||'mkt';
}
function setActive(i){
  if(i<0||i>=state.panels.length) return;
  state.active=i;
  paintBodyScreen();
  state.panels.forEach((p,idx)=>p.el&&p.el.classList.toggle('active',idx===i));
  tabsEl.querySelectorAll('button').forEach((b,idx)=>b.classList.toggle('on',idx===i));
  updateMPanels();
  paintQuote();
  save();
}
function buildTabs(){
  tabsEl.innerHTML=state.panels.map((p,i)=>{
    const q=parseCommand(p.cmd)||{screen:'mkt'};
    /* a cell that is the tape alone is named for what it shows: "PRINTS BTC", not "BOOK BTC TAPE".
       The tab is the only thing a reader has to go on when choosing a cell on a phone. */
    const label=(q.screen==='book'&&q.preset==='tape')?'PRINTS'+(q.sym?' '+q.sym:''):(MNEM[q.screen]||'MKT')+(q.sym?' '+q.sym:'')+(q.preset&&PRESET_MNEM[q.preset]?' '+PRESET_MNEM[q.preset]:'');
    return `<button data-i="${i}" class="${i===state.active?'on':''}">${i+1} ${esc(label)}</button>`;
  }).join('');
  tabsEl.querySelectorAll('button').forEach(b=>b.onclick=()=>setActive(+b.dataset.i));
}
function buildLayoutBar(){
  layEl.innerHTML=LAYOUTS.map(l=>`<button data-l="${l}" class="${l===state.layout?'on':''}" title="workspace layout">${l}</button>`).join('');
  layEl.querySelectorAll('button').forEach(b=>b.onclick=()=>setLayout(b.dataset.l));
}
async function mountPanel(i){
  const p=state.panels[i];
  const parsed=parseCommand(p.cmd)||{screen:'mkt'};
  const screen=SCREENS[parsed.screen]?parsed.screen:'mkt';
  if(p.inst&&p.inst.destroy){ try{ p.inst.destroy(); }catch(e){} }
  p.inst=null;
  if(!p.bodyEl) return;
  p.bodyEl.innerHTML='';
  p.bodyEl.removeAttribute('style');
  if(p.ro){ p.ro.disconnect(); p.ro=null; }
  if(p.metaEl) p.metaEl.textContent='';
  try{
    const mod=await import(`${SCREENS[screen]}?v=${VERSION}`);
    if(!p.bodyEl.isConnected) return;
    if(window.ResizeObserver){
      p.ro=new ResizeObserver(entries=>{
        const r=entries[0].contentRect;
        p.bodyEl.classList.toggle('compact', r.width<560||r.height<430);
      });
      p.ro.observe(p.bodyEl);
    }
    p.inst=mod.default.mount(p.bodyEl,{
      params:{sym:parsed.sym, syms:parsed.syms, win:parsed.win, preset:parsed.preset},
      nav:(id,pr)=>setPanelCmd(i,cmdFor(id,pr)),
      meta:txt=>{ if(p.metaEl) p.metaEl.textContent=txt||''; if(state.panels.length===1) scrMeta.textContent=txt||''; }
    });
    setTimeout(updateMPanels,0);
  }catch(e){
    console.error(e);
    p.bodyEl.innerHTML=`<div class="empty err">panel failed: ${esc(e.message)}</div>`;
  }
}
function setPanelCmd(i,raw){
  const p=state.panels[i];
  if(!p) return;
  const parsed=parseCommand(raw);
  if(!parsed) return;
  if(/^ALERTTEST\b/i.test(raw||'')){
    const n=parseInt(String(raw).split(/\s+/)[1],10);
    const fired=alertTest(isFinite(n)?n:3);
    setMeta(`fired ${fired} test alerts · they go through the same toast path as a real one`);
    return;
  }
  if(parsed.sync){ syncCmd(parsed.sync); return; }
  if(parsed.alertRule){ const r=alertAdd(parsed.alertRule); setMeta(r?`alert set · ${r.label}`:'could not read that rule'); return; }
  if(parsed.action){ watchModify(parsed.action,parsed.sym); paintRail(); return; }
  if(parsed.layout){ setLayout(parsed.layout); return; }
  p.cmd=(raw||'').trim().toUpperCase()||'MKT';
  if(parsed.sym) pushRecent(parsed.sym);
  const input=p.el&&p.el.querySelector('.ccmd input');
  if(input) input.value=p.cmd;
  buildTabs(); mountPanel(i); save(); writeHash(); headTitle(); paintBodyScreen(); paintQuote();
}
/* Tapping 1 then 2 then 4 then 6 quickly used to leave panels with empty bodies and a table bleeding
   across cells: each tap tore the workspace down and rebuilt it while the previous build's async
   mounts were still running. Collapsing a burst of taps into one render removes the race at its
   source instead of teaching every panel to defend against a torn-down parent. 140ms is under the
   threshold where a tap feels dropped. */
let layoutTimer=null;
function setLayout(l, immediate){
  if(!LAYOUTS.includes(l)) l='1';
  if(!immediate){
    clearTimeout(layoutTimer);
    layoutTimer=setTimeout(()=>setLayout(l,true),140);
    return;
  }
  const n=+l;
  while(state.panels.length>n) state.panels.pop();
  while(state.panels.length<n) state.panels.push({cmd:DEFAULTS[state.panels.length]||'MKT'});
  state.layout=l;
  if(state.active>=n) state.active=0;
  renderWorkspace(); save(); writeHash(); headTitle();
}
function headTitle(){
  if(state.panels.length===1){
    const q=parseCommand(state.panels[0].cmd)||{screen:'mkt'};
    const tail=q.screen==='comp'?((q.syms||[]).join(' ')):(q.sym||'');
    scrTitle.textContent=(TITLES[q.screen]||'MARKETS')+(tail?' · '+tail:'');
  } else {
    const phone=window.matchMedia('(max-width:820px)').matches;
    scrTitle.textContent=phone?'WORKSPACE':`WORKSPACE · ${state.panels.length} PANELS`;
  }
}
function renderWorkspace(){
  wsEl.dataset.layout=state.layout;
  wsEl.innerHTML='';
  state.panels.forEach((p,i)=>{
    const cell=document.createElement('section');
    cell.className='cell'+(i===state.active?' active':'');
    cell.dataset.i=i;
    cell.innerHTML=`<div class="cellbar"><span class="cellnum">${i+1}</span>
      <form class="ccmd" autocomplete="off"><input value="${esc(p.cmd)}" spellcheck="false" aria-label="panel ${i+1} command"/><button class="go" type="submit">GO</button></form>
      <span class="cellmeta"></span></div><div class="cellbody"></div>`;
    wsEl.appendChild(cell);
    p.el=cell; p.bodyEl=cell.querySelector('.cellbody'); p.metaEl=cell.querySelector('.cellmeta');
    const form=cell.querySelector('form');
    form.addEventListener('submit',e=>{ e.preventDefault(); const v=form.querySelector('input').value; setPanelCmd(i,v); });
    cell.querySelector('input').addEventListener('focus',()=>setActive(i));
    cell.addEventListener('mousedown',()=>setActive(i),true);
    cell.addEventListener('pointerdown',()=>setActive(i),true);
  });
  buildTabs(); buildLayoutBar(); headTitle(); paintBodyScreen();
  state.panels.forEach((p,i)=>mountPanel(i));
}
function save(){
  lsSet('ks.ws',{layout:state.layout,cmds:state.panels.map(p=>p.cmd),active:state.active});
}
function writeHash(){
  const cmds=state.panels.map(p=>encodeURIComponent(p.cmd).replace(/%20/g,'+')).join('/');
  const h=`#w/${state.layout}/${cmds}`;
  if(location.hash!==h) history_replace(h);
}
function history_replace(h){ try{ window.history.replaceState(null,'',h); }catch(e){ location.hash=h; } }
function readHash(){
  const raw=location.hash.replace(/^#/,'');
  if(!raw) return null;
  if(raw.startsWith('w/')){
    const [ ,layout,...cmds]=raw.split('/');
    return {layout:LAYOUTS.includes(layout)?layout:'1', cmds:cmds.map(c=>decodeURIComponent(c.replace(/\+/g,' ')).toUpperCase())};
  }
  if(raw.toLowerCase().startsWith('comp/')){
    const syms=raw.split('/').slice(1).map(x=>x.toUpperCase()).filter(Boolean).slice(0,4);
    return {layout:'1',cmds:[`COMP ${syms.length?syms.join(' '):'BTC ETH'}`]};
  }
  const [id,sym]=raw.split('/');
  if(SCREENS[(id||'').toLowerCase()]) return {layout:'1',cmds:[cmdFor(id.toLowerCase(),{sym:sym?normalizeSymbol(sym):undefined})]};
  return null;
}
function screenForActive(id){
  const cur=parseCommand(state.panels[state.active]?.cmd||'');
  const sym=cur&&cur.sym&&SYM_SCREENS.includes(id)?cur.sym:undefined;
  setPanelCmd(state.active,cmdFor(id,{sym}));
}

/* ---------- top command line ---------- */
function run(raw){
  const parsed=parseCommand(raw);
  if(!parsed) return;
  if(raw&&raw.trim()){
    const t=raw.trim();
    if(history[history.length-1]!==t) history.push(t);
    if(history.length>80) history.shift();
    histIdx=-1; lsSet('ks.hist',history);
  }
  if(parsed.layout){ setLayout(parsed.layout); return; }
  if(/^ALERTTEST\b/i.test(raw||'')){
    const n=parseInt(String(raw).split(/\s+/)[1],10);
    const fired=alertTest(isFinite(n)?n:3);
    setMeta(`fired ${fired} test alerts · they go through the same toast path as a real one`);
    return;
  }
  if(/^ASK\b/i.test(raw||'')){ askOpen(String(raw).replace(/^ask\s*/i,'')); return; }
  if(parsed.sync){ syncCmd(parsed.sync); return; }
  if(parsed.alertRule){ const r=alertAdd(parsed.alertRule); setMeta(r?`alert set · ${r.label}`:'could not read that rule'); return; }
  if(parsed.action){ watchModify(parsed.action,parsed.sym); return; }
  const cmd=(raw||'').trim().toUpperCase();
  setPanelCmd(state.active,cmd);
}
$('#cmd-form').addEventListener('submit',e=>{
  e.preventDefault();
  const sel=selRow();
  const v=sel?sel.querySelector('b').textContent.trim():cmdEl.value;
  cmdEl.value=''; hideSug(); run(v);
});

/* ---------- quote strip: the active panel's contract ---------- */
let qSym='', q1m=NaN, q1mAt=0, q1mBusy=false;
function activeSym(){
  const p=state.panels[state.active];
  if(!p) return '';
  const q=parseCommand(p.cmd)||{};
  return q.sym||(q.syms&&q.syms[0])||'';
}
function paintQuote(){
  if(!qstripEl) return;
  const sym=activeSym();
  if(!sym){ qstripEl.hidden=true; qSym=''; return; }
  const changed=sym!==qSym;
  if(changed){ qSym=sym; q1m=NaN; q1mAt=0; }
  qstripEl.hidden=false;
  const spot=(get('spot')||[]).find(r=>r.sym===sym);
  const swap=(get('swaps')||[]).find(r=>r.sym===sym);
  const ref=swap||spot;
  const fund=get('funding');
  const f=fund&&typeof fund.get==='function'?fund.get(sym):null;
  const rate=f&&isFinite(f.rate)?f.rate*100:NaN;
  const mid=spot&&spot.bid&&spot.ask?(spot.bid+spot.ask)/2:NaN;
  const spread=mid?(spot.ask-spot.bid)/mid*10000:NaN;
  const cell=(k,v,c)=>`<span><span class="qs-k">${k}</span><span class="qs-v ${c||''}">${v}</span></span>`;
  qstripEl.innerHTML=[
    `<button class="qs-sym" data-sym="${esc(sym)}" title="open ${esc(sym)} security page">${esc(sym)}</button>`,
    cell('LAST',ref?fmtPrice(ref.last):'-'),
    cell('24H',ref?fmtPct(ref.chg):'-',ref?cls(ref.chg):''),
    cell('<span class="hide-m">1M CANDLE</span><span class="qs-m">1M CNDL</span>',isFinite(q1m)?fmtPct(q1m,3):'-',isFinite(q1m)?cls(q1m):''),
    /* the funding feed is Bitget's print, and it can exist for a contract that has no OKX pair at all.
       Saying "OKX SPOT" beside it, or showing the rate without saying whose it is, is the strip
       claiming a venue this asset does not trade on. */
    cell(`<span class="hide-m">FUND ${f&&isFinite(f.ivl)&&f.ivl>0?f.ivl:8}H${ref?'':' · BITGET'}</span><span class="qs-m">FUND</span>`,isFinite(rate)?rate.toFixed(4)+'%':'-',isFinite(rate)?cls(rate):''),
    `<span class="hide-m">${cell('SPREAD',isFinite(spread)?spread.toFixed(1)+' bp':'-')}</span>`,
    `<span class="hide-m">${cell('VENUE',spot?'OKX SPOT':(swap?'OKX PERP':'NO OKX PAIR'))}</span>`
  ].join('');
  const symBtn=qstripEl.querySelector('.qs-sym');
  if(symBtn) symBtn.onclick=()=>setPanelCmd(state.active,`${sym} DES`);
  if(changed||Date.now()-q1mAt>20000){
    if(!q1mBusy){
      q1mBusy=true; q1mAt=Date.now();
      V.okxCandles(`${sym}-USDT`,'1m',2).then(rows=>{
        q1mBusy=false;
        if(rows&&rows.length>1&&qSym===sym) q1m=(rows[rows.length-1].c/rows[rows.length-2].c-1)*100;
        paintQuote();
      }).catch(()=>{ q1mBusy=false; });
    }
  }
}
/* ---------- contract rail: the same contract one tap away ---------- */
const railEl=$('#rail');
function recents(){ const r=lsGet('ks.recent',[]); return Array.isArray(r)?r:[]; }
function pushRecent(sym){
  if(!sym) return;
  const r=[sym,...recents().filter(s=>s!==sym)].slice(0,10);
  lsSet('ks.recent',r);
  paintRail();
}
function railTarget(sym){
  const q=parseCommand((state.panels[state.active]||{}).cmd)||{};
  const scr=SYM_SCREENS.includes(q.screen)?q.screen:'des';
  return `${sym} ${scr.toUpperCase()}`;
}
function railChip(sym,kind){
  return `<button class="rail-i ${kind}" data-sym="${esc(sym)}" title="${kind?'watchlist':'recent'} · open ${esc(sym)}">`+
    `<b>${esc(sym)}</b><span class="rail-p"></span><span class="rail-c"></span></button>`;
}
function paintRailPrices(){
  if(!railEl||railEl.hidden) return;
  const spot=new Map((get('spot')||[]).map(r=>[r.sym,r]));
  const swap=new Map((get('swaps')||[]).map(r=>[r.sym,r]));
  for(const b of railEl.querySelectorAll('.rail-i')){
    const r=spot.get(b.dataset.sym)||swap.get(b.dataset.sym);
    const p=b.querySelector('.rail-p'), c=b.querySelector('.rail-c');
    if(!r){ if(p) p.textContent=''; if(c){ c.textContent=''; c.className='rail-c'; } continue; }
    if(p) p.textContent=fmtPrice(r.last);
    if(c){ c.textContent=fmtPct(r.chg); c.className='rail-c '+cls(r.chg); }
  }
}
function paintRail(){
  if(!railEl) return;
  const wl=(watchList()||[]).filter(Boolean);
  const rec=recents();
  const seen=new Set();
  const chips=[];
  if(wl.length){
    chips.push('<span class="rail-l">WATCH</span>');
    for(const s of wl.slice(0,10)){ if(seen.has(s)) continue; seen.add(s); chips.push(railChip(s,'w')); }
  }
  const recOnly=rec.filter(s=>!seen.has(s)).slice(0,8);
  if(recOnly.length){
    chips.push('<span class="rail-l">RECENT</span>');
    for(const s of recOnly) chips.push(railChip(s,''));
  }
  railEl.hidden=!chips.length;
  if(!chips.length){ railEl.innerHTML=''; return; }
  railEl.innerHTML=chips.join('');
  railEl.querySelectorAll('.rail-i').forEach(b=>b.onclick=()=>setPanelCmd(state.active,railTarget(b.dataset.sym)));
  paintRailPrices();
}
paintRail();

const warnEl=$('#warn'), warnBad=new Set(), warnSlow=new Set(), feedStart=Date.now();
/* the saved-data age has to advance on screen while nothing else is happening, so the banner is
   repainted once a second rather than only when a feed event fires */
setInterval(()=>{ try{ paintWarn(); }catch(e){} },1000);
function paintWarn(){
  if(!warnEl) return;
  const bad=[...warnBad];
  const slow=[...warnSlow].filter(x=>!bad.includes(x));
  const parts=[];
  /* The age of saved data goes FIRST and is the shortest line in the banner, because a phone cuts
     the banner to one line: whatever is at the end is the part he never sees, and "saved, and how
     old" is the part that decides whether a number on this screen can be acted on. */
  const stale=window.__ksStale||{};
  const stamps=Object.keys(stale).map(k=>stale[k]).filter(t=>t>0);
  if(stamps.length){
    const age=Date.now()-Math.min(...stamps);
    const say=age<60000?Math.round(age/1000)+'S':(age<3600000?Math.round(age/60000)+'M':Math.round(age/3600000)+'H');
    parts.push(`SAVED DATA · ${say}`);
  }
  /* when the tab has spent most of the account's daily allowance, that is the fact, and it goes
     before any venue name: a reader who is told "OKX not answering" will go and check OKX. */
  const bud=(typeof window.__ksBudget==='function')?window.__ksBudget():null;
  if(bud&&bud.used/bud.cap>0.4){
    parts.push(`REDUCED RATE · DAILY LIMIT ${Math.round(bud.used/bud.cap*100)}% USED`);
  }
  if(bad.length) parts.push(`${bad.join(' + ')} NOT ANSWERING`);
  if(slow.length) parts.push(`${slow.join(' + ')} SLOW — WAITING ON DATA`);
  warnEl.hidden=!parts.length;
  if(parts.length) warnEl.textContent=parts.join(' · ');
}
function feedWatch(label){
  return (d,m)=>{
    const ok=!!(d&&d.length);
    if(m&&m.error&&!ok) warnBad.add(label); else warnBad.delete(label);
    if(ok) warnSlow.delete(label);
    paintWarn();
  };
}
/* a feed that has not answered in the first ten seconds says so, rather than waiting out the retry */
setInterval(()=>{
  for(const [name,label] of [['spot','OKX SPOT'],['swaps','OKX SWAPS']]){
    const d=get(name);
    if(d&&d.length){ warnSlow.delete(label); continue; }
    if(Date.now()-feedStart>9000) warnSlow.add(label); else warnSlow.delete(label);
  }
  paintWarn();
},3000);
subscribe('spot',feedWatch('OKX SPOT'));
subscribe('swaps',feedWatch('OKX SWAPS'));
subscribe('spot',()=>{ paintQuote(); paintRailPrices(); });
subscribe('swaps',()=>{ paintQuote(); paintRailPrices(); });
subscribe('funding',()=>paintQuote());
setInterval(paintQuote,3000);
setTimeout(paintQuote,900);

/* ---------- status bar: clocks + feed health ---------- */
const FEED_LABEL={spot:'SPOT',swaps:'PERP',funding:'FUND',oi:'OI',global:'GLOBAL',cgtop:'TOP100',
  fng:'F&G',fees:'FEES',mempool:'MEMPOOL',chains:'TVL',llamatotal:'TVL SUM',news:'NEWS'};
function ageText(ms){
  if(ms==null) return '-';
  if(ms<1000) return 'now';
  const s=Math.round(ms/1000);
  if(s<60) return s+'s';
  const m=Math.round(s/60);
  return m<60?m+'m':Math.round(m/60)+'h';
}
function paintStatus(){
  if(sClockEl){
    const d=new Date();
    const ist=d.toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour12:false});
    const utc=d.toLocaleTimeString('en-GB',{timeZone:'UTC',hour12:false});
    sClockEl.textContent=`${ist} IST · ${utc} UTC`;
  }
  if(sFeedsEl){
    const list=healthList();
    sFeedsEl.innerHTML=list.map(f=>{
      const stale=f.age==null||(f.ttl&&f.age>f.ttl*3);
      const cls=f.err?(f.ok?'warn':'bad'):(stale?'warn':'ok');
      const title=`${f.name} · ${f.err?('error: '+f.err):('updated '+ageText(f.age)+' ago')}`;
      return `<span class="s-feed ${cls}" title="${esc(title)}"><i class="dot"></i><span class="n">${esc(FEED_LABEL[f.name]||f.name)}</span>${f.err?'!':''}</span>`;
    }).join('');
    if(sNoteEl){
      const bad=list.filter(f=>f.err&&!f.ok).length;
      const newest=list.length?Math.min(...list.map(f=>f.age==null?1e15:f.age)):null;
      sNoteEl.textContent=list.length?`${list.length} feed${list.length===1?'':'s'} · newest ${ageText(newest)}${bad?' · '+bad+' failing':''}`:'no feeds on this screen';
    }
  }
}
setInterval(paintStatus,1000);
setTimeout(paintStatus,600);
// keep the core market feeds warm so the status bar and the tape are always live
['swaps','funding','oi'].forEach(n=>{ try{ subscribe(n,()=>{}); }catch(e){} });

/* ---------- command-line suggestions ---------- */
const FNS=[
  {m:'DES',id:'des',t:'SECURITY',arg:'SYM'},
  {m:'GP',id:'gp',t:'GRAPH',arg:'SYM'},
  {m:'BOOK',id:'book',t:'ORDER BOOK',arg:'SYM'},
  {m:'FLOW',id:'flow',t:'ORDER FLOW',arg:'SYM'},
  {m:'OPT',id:'opt',t:'OPTIONS',arg:'SYM'},
  {m:'DERIV',id:'deriv',t:'FUNDING / BASIS',arg:'SYM'},
  {m:'MKT',id:'mkt',t:'MARKETS',arg:''},
  {m:'NEWS',id:'news',t:'WIRES',arg:''},
  {m:'SCRN',id:'scrn',t:'SCREENER',arg:''},
  {m:'WATCH',id:'watch',t:'WATCHLIST',arg:''},
  {m:'DEFI',id:'defi',t:'DEFI TVL',arg:''},
  {m:'MACRO',id:'macro',t:'MACRO / SENTIMENT',arg:''},
  {m:'ASSETS',id:'reg',t:'ASSET REGISTRY · EVERY ASSET',arg:''},
  {m:'COMP',id:'comp',t:'COMPARE CONTRACTS',arg:'SYMS'},
  {m:'STATUS',id:'status',t:'FEED HEALTH',arg:''},
  {m:'ALRT',id:'alerts',t:'ALERTS + LOG',arg:'RULE'},
  {m:'HELP',id:'help',t:'COMMAND REFERENCE',arg:''}
];
const SYM_FNS=FNS.filter(f=>f.arg==='SYM');
/* every top-level verb the command line accepts, in one list, so type-ahead covers the whole surface */
const VERBS=[...FNS.map(f=>({m:f.m,t:f.t,arg:f.arg,id:f.id})),
  {m:'WS',t:'WORKSPACE LAYOUT',arg:'1 / 2 / 4 / 6'},
  {m:'ADD',t:'ADD TO WATCHLIST',arg:'SYMBOL'},
  {m:'DEL',t:'REMOVE FROM WATCHLIST',arg:'SYMBOL'},
  {m:'ALERTTEST',t:'FIRE N TEST TOASTS',arg:'1-5'},
  {m:'GAINERS',t:'SCREENER · BEST 24H CHANGE',arg:''},
  {m:'LOSERS',t:'SCREENER · WORST 24H CHANGE',arg:''},
  {m:'VOL',t:'SCREENER · MOST TRADED',arg:''},
  {m:'OI',t:'SCREENER · MOST OPEN INTEREST',arg:''},
  {m:'BASIS',t:'SCREENER · PERP RICHEST TO SPOT',arg:''},
  {m:'FUND+',t:'SCREENER · LONGS PAY MOST',arg:''},
  {m:'FUND-',t:'SCREENER · SHORTS PAY MOST',arg:''}
];
const RULE_TPL=[
  {suf:'> 100000',t:'price crosses above a level'},
  {suf:'< 80000',t:'price crosses below a level'},
  {suf:'FUNDING',t:'funding rate flips sign'},
  {suf:'FUNDING > 0.05',t:'funding above a percent per settlement'},
  {suf:'OI 5',t:'open interest moves 5%'},
  {suf:'BASIS 0.15',t:'perp basis reaches a band'},
  {suf:'MOVE 5',t:'24h move reaches 5%'},
  {suf:'VOL 3',t:'1m volume >= 3x 20-bar average'},
  {suf:'PRINT 500000',t:'single print >= $500K'}
];
function hideSug(){ sugEl.hidden=true; sugEl.innerHTML=''; }
function hl(text,q){
  const t=String(text), Q=String(q||'');
  if(!Q) return esc(t);
  const i=t.toUpperCase().indexOf(Q.toUpperCase());
  if(i<0) return esc(t);
  return esc(t.slice(0,i))+'<i>'+esc(t.slice(i,i+Q.length))+'</i>'+esc(t.slice(i+Q.length));
}
function fuzzy(t,q){
  let i=0; const T=t.toUpperCase(), Q=q.toUpperCase();
  for(const ch of T){ if(ch===Q[i]) i++; if(i>=Q.length) return true; }
  return !Q.length;
}
function matchFn(q){
  const Q=String(q||'').toUpperCase(), hits=[];
  for(const f of VERBS){
    const names=[f.m,...Object.keys(ALIASES).filter(k=>ALIASES[k]===f.id)];
    let score=9;
    for(const n of names){
      if(n===Q) score=Math.min(score,0);
      else if(n.startsWith(Q)) score=Math.min(score,1);
      else if(Q.length>1&&n.includes(Q)) score=Math.min(score,2);
    }
    if(score===9&&Q.length>1&&fuzzy(f.m,Q)) score=4;
    if(score===9&&Q.length>1&&f.t.toUpperCase().includes(Q)) score=5;
    if(score<9) hits.push({f,score});
  }
  hits.sort((a,b)=>a.score-b.score||a.f.m.length-b.f.m.length);
  return hits.map(h=>h.f);
}
function spotSyms(){ return [...new Set((get('spot')||[]).map(r=>r.sym).filter(Boolean))]; }
function showSug(items,all){
  if(!items.length){ hideSug(); return; }
  const shown=all?items:items.slice(0,9);
  sugEl.innerHTML=shown.map((it,i)=>
    `<div class="sug-i${i===0?' sel':''}" data-i="${i}"><b>${it.cmdHtml||esc(it.cmd)}</b>`+
    `<span><u>${it.descHtml||esc(it.desc||'')}</u>${it.arg?`<em>${esc(it.arg)}</em>`:''}</span></div>`
  ).join('')+`<div class="sug-foot"><span>${items.length}${all?' COMMANDS':' MATCH'+(items.length===1?'':'ES')}</span><span class="sug-more" hidden></span><span>TAB COMPLETE</span><span>ENTER RUN</span><span>ESC CLOSE</span></div>`;
  sugEl.hidden=false;
  // never let the list hide rows silently: say how many are below and keep saying it while it scrolls
  const paintMore=()=>{
    const rows=[...sugEl.querySelectorAll('.sug-i')];
    const box=sugEl.getBoundingClientRect();
    const foot=sugEl.querySelector('.sug-foot');
    const lim=box.bottom-(foot?foot.getBoundingClientRect().height:0);
    const below=rows.filter(r=>r.getBoundingClientRect().bottom>lim+1).length;
    const m=sugEl.querySelector('.sug-more');
    if(!m) return;
    if(below>0){ m.hidden=false; m.textContent=`\u2193 ${below} MORE BELOW`; }
    else m.hidden=true;
  };
  sugEl.onscroll=paintMore;
  requestAnimationFrame(paintMore);
  sugEl.querySelectorAll('.sug-i').forEach(d=>d.onclick=()=>{
    const it=items[+d.dataset.i];
    cmdEl.value=it.cmd; hideSug(); cmdEl.focus();
  });
}
function catalogItems(){
  return VERBS.slice().sort((a,b)=>a.m.localeCompare(b.m)).map(v=>({cmd:v.m,desc:v.t,arg:v.arg}));
}
function suggest(){
  const val=cmdEl.value.replace(/\s+/g,' ');
  const raw=val.toUpperCase().trim();
  if(!raw||raw==='/'){ showSug(catalogItems(),true); return; }
  const parts=raw.split(' ');
  const trailing=/\s$/.test(val);
  const q=trailing?'':parts[parts.length-1];
  const stage=trailing?parts.length+1:parts.length;
  const out=[];
  const push=o=>{ if(out.length<9) out.push(o); };
  if(stage<=1){
    for(const f of matchFn(q)) push({cmd:f.m,desc:f.t,arg:f.arg,cmdHtml:hl(f.m,q),descHtml:hl(f.t,q)});
    const S=spotSyms().filter(s=>s.startsWith(q)).slice(0,2);
    for(const s of S) push({cmd:`${s} DES`,desc:'SECURITY PAGE',cmdHtml:`${hl(s,q)} DES`});
    for(const s of S) push({cmd:`${s} GP`,desc:'GRAPH',cmdHtml:`${hl(s,q)} GP`});
    for(const l of LAYOUTS) if(('WS '+l).startsWith(raw)) push({cmd:`WS ${l}`,desc:`${l}-PANEL WORKSPACE`,arg:'1/2/4/6'});
  } else {
    const t0=parts[0], t1=parts[1]||'';
    if(t0==='ALERTTEST'){
      for(const n of ['1','2','3','4','5']) if(!t1||n.startsWith(t1)) push({cmd:`ALERTTEST ${n}`,desc:`fire ${n} test toast${n==='1'?'':'s'}`,cmdHtml:`ALERTTEST ${hl(n,t1)}`});
    } else if(['ALRT','ALERT'].includes(t0)){
      if(parts.length<=2&&!trailing){
        for(const s of spotSyms().filter(s=>s.startsWith(t1)).slice(0,3))
          push({cmd:`ALRT ${s} > `,desc:'PRICE CROSS RULE',cmdHtml:`ALRT ${hl(s,t1)} > `});
        for(const s of spotSyms().filter(s=>s.startsWith(t1)).slice(0,2))
          push({cmd:`ALRT ${s} FUNDING`,desc:'FUNDING FLIP RULE',cmdHtml:`ALRT ${esc(s)} FUNDING`});
      } else {
        const sym=(parts[1]||'BTC').toUpperCase();
        const typed=parts.slice(2).join(' ');
        for(const r of RULE_TPL){
          const full=`${sym} ${r.suf}`;
          if(!typed||full.toUpperCase().startsWith(typed)||r.suf.toUpperCase().startsWith(typed))
            push({cmd:`ALRT ${full}`,desc:r.t,cmdHtml:`ALRT ${hl(full,typed)}`});
        }
      }
    } else if(['COMP','COMPARE','CMP','VS'].includes(t0)){
      for(const s of spotSyms().filter(s=>s.startsWith(t1)).slice(0,4))
        push({cmd:`COMP ${s}`,desc:'COMPARE WITH A SECOND CONTRACT',cmdHtml:`COMP ${hl(s,t1)}`});
    } else if(['WS','LAYOUT','GRID','PANEL'].includes(t0)){
      for(const l of LAYOUTS) if(!t1||l.startsWith(t1)) push({cmd:`WS ${l}`,desc:`${l}-PANEL WORKSPACE`,arg:'1/2/4/6'});
    } else if(t0==='SYNC'){
      push({cmd:'SYNC',desc:'COPY WATCHLIST + WORKSPACE TO ANOTHER DEVICE AS A LINK',cmdHtml:`${hl('SYNC',t0)}`});
      push({cmd:'SYNC APPLY',desc:'PASTE A CODE FROM THE OTHER DEVICE',cmdHtml:`${hl('SYNC',t0)} APPLY`});
    } else if(['ADD','DEL','REMOVE','RM'].includes(t0)){
      const all=spotSymsAll();
      const seen=new Set();
      if(all.includes(t1)){
        push({cmd:`${t0} ${t1}`,desc:'EXACT TICKER ON OKX — LIVE NOW',cmdHtml:`${t0} ${hl(t1,t1)}`});
        seen.add(t1);
      }
      if(regIndex){
        /* Enter runs the highlighted row, so the top row has to be the safest one: the coin whose
           ticker is exactly what was typed. Prefix neighbours are a different coin and say so. */
        for(const a of (regIndex.bySym.get(t1)||[])){
          if(seen.has(a.sym)) continue;
          seen.add(a.sym);
          push({cmd:`${t0} ${a.sym}`,desc:`${a.name}${a.rank?' #'+a.rank:''} · TICKER ${a.sym}${a.okx?'':' · PRICE ONLY'}${a.shared?' · SHARED TICKER':''}`,cmdHtml:`${t0} ${hl(a.sym,t1)}`});
        }
        for(const a of registryHits(t1)){
          if(seen.has(a.sym)) continue;
          seen.add(a.sym);
          if(seen.size>5) break;
          push({cmd:`${t0} ${a.sym}`,desc:`${a.name}${a.rank?' #'+a.rank:''} · DIFFERENT COIN, NAME STARTS WITH ${t1}${a.okx?'':' · PRICE ONLY'}`,cmdHtml:`${t0} ${hl(a.sym,t1)}`});
        }
      }
      for(const s of all.filter(s=>s.startsWith(t1)&&s!==t1).slice(0,3))
        push({cmd:`${t0} ${s}`,desc:'OKX PREFIX MATCH — CHECK THE NAME',cmdHtml:`${t0} ${hl(s,t1)}`});
    } else {
      const f0=FNS.find(f=>f.m===t0)||(ALIASES[t0]?FNS.find(f=>f.id===ALIASES[t0]):null);
      if(f0&&f0.arg==='SYM'){
        for(const s of spotSyms().filter(s=>s.startsWith(t1)).slice(0,8))
          push({cmd:`${t0} ${s}`,desc:f0.t,cmdHtml:`${esc(t0)} ${hl(s,t1)}`});
      } else if(f0){
        push({cmd:t0,desc:f0.t,arg:f0.arg,cmdHtml:esc(t0)});
      } else {
        for(const f of SYM_FNS) if(!t1||f.m.startsWith(t1)||fuzzy(f.m,t1))
          push({cmd:`${t0} ${f.m}`,desc:f.t,cmdHtml:`${esc(t0)} ${hl(f.m,t1)}`});
        for(const f of FNS) if(f.arg===''&&(!t1||f.m.startsWith(t1)))
          push({cmd:`${t0} ${f.m}`,desc:f.t,cmdHtml:`${esc(t0)} ${hl(f.m,t1)}`});
      }
    }
  }
  showSug(out);
}
function sugRows(){ return [...sugEl.querySelectorAll('.sug-i')]; }
function selRow(){ return sugEl.querySelector('.sug-i.sel'); }
function paintPlaceholder(){
  cmdEl.placeholder = innerWidth<=820
    ? '/ command  ·  BTC GP  ·  MKT'
    : '/ to search everything   ·   BTC GP   ·   MKT   ·   F1-F12';
}
paintPlaceholder();
addEventListener('resize',paintPlaceholder);
cmdEl.addEventListener('input',suggest);
cmdEl.addEventListener('focus',()=>{ suggest(); });
cmdEl.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const kids=sugRows();
    if(sugEl.hidden||!kids.length){
      if(!history.length) return;
      histIdx=e.key==='ArrowUp'?(histIdx<0?history.length-1:Math.max(0,histIdx-1)):Math.min(history.length-1,histIdx+1);
      cmdEl.value=history[histIdx]||''; return;
    }
    const i=kids.findIndex(k=>k.classList.contains('sel'));
    const ni=(i+(e.key==='ArrowDown'?1:-1)+kids.length)%kids.length;
    kids.forEach(k=>k.classList.remove('sel')); kids[ni].classList.add('sel'); kids[ni].scrollIntoView({block:'nearest'});
    return;
  }
  if(e.key==='Tab'){
    const sel=selRow();
    if(sel){ e.preventDefault(); cmdEl.value=sel.querySelector('b').textContent.trim(); suggest(); }
    return;
  }
  if(e.key==='Escape'){ cmdEl.value=''; hideSug(); cmdEl.blur(); }
});

/* ---------- ASK: plain-English answers from the data on screen ---------- */
const askEl=document.createElement('div');
askEl.id='ask'; askEl.hidden=true;
askEl.innerHTML=`<div class="ask-box">
  <div class="ask-hd"><span>ASK THE TERMINAL</span><span>market answers from the live feeds · general answers marked</span></div>
  <form id="ask-form" autocomplete="off">
    <input id="ask-in" spellcheck="false" aria-label="ask a question"/>
    <button class="go" type="submit">ASK</button>
  </form>
  <div id="ask-out"></div>
  <div class="ask-foot"><span><span class="long">no model call · market answers come from this page's own feeds · weather goes to Open-Meteo</span><span class="short">no model call</span></span><span id="ask-note"></span><span class="esc">ESC CLOSE</span></div>
</div>`;
document.body.appendChild(askEl);
const askIn=askEl.querySelector('#ask-in'), askOut=askEl.querySelector('#ask-out'), askNote=askEl.querySelector('#ask-note');
/* the lane is the whole point of the assistant: a market answer and a general answer must never
   look alike, so the badge and the provenance line are rendered before the text is read. */
function askLaneBadge(lane){
  const map={
    data:['LIVE DATA','var(--up)','every figure below is read from a feed this page is showing'],
    general:['GENERAL','var(--amber)','not terminal data · answered from general knowledge or a public API'],
    none:['NO SOURCE','var(--dim)','this build will not guess']
  };
  const [label,colour,sub]=map[lane]||map.none;
  return `<div class="ask-lane" style="display:flex;gap:8px;align-items:baseline;padding:2px 0 6px;font-size:9px;letter-spacing:.16em;color:${colour}">
    <b style="font-weight:600">${label}</b><span style="color:var(--dim2);letter-spacing:.06em;font-size:9px">${esc(sub)}</span></div>`;
}
function askRender(a){
  askOut.innerHTML=askLaneBadge(a.lane)+`<div class="ask-title">${esc(a.title)}</div>`+
    `<div class="ask-text">${esc(a.text)}</div>`+
    (a.rows&&a.rows.length?`<div class="ask-rows">${a.rows.map(r=>
      `<div class="ask-r"><span>${esc(r.k)}</span><b class="${esc(r.cls||'')}">${esc(r.v)}</b></div>`).join('')}</div>`:'')+
    (a.prov?`<div class="ask-prov" style="margin-top:7px;padding-top:5px;border-top:1px solid var(--line);font-size:9px;letter-spacing:.1em;color:var(--dim2)">SOURCE · ${esc(a.prov)}</div>`:'');
  askNote.textContent=a.note||'';
}
async function askRun(q){
  const a=await ask(q);
  askRender(a);
  return a;
}
function askSetHint(){
  // the example line has to fit the field it sits in, so shorten it on narrow screens
  askIn.placeholder = innerWidth<560
    ? 'summarise BTC  ·  weather in Mumbai'
    : 'summarise BTC   ·   what is BTC funding   ·   top gainers   ·   what is basis   ·   weather in Mumbai';
}
addEventListener('resize',()=>{ if(!askEl.hidden) askSetHint(); });
function askOpen(seed){
  askEl.hidden=false;
  askSetHint();
  askIn.value=seed||'';
  if(seed) askRun(seed); else { askOut.innerHTML=''; askNote.textContent=''; }
  askIn.focus(); askIn.select();
}
function askClose(){ askEl.hidden=true; }
askEl.querySelector('#ask-form').addEventListener('submit',e=>{
  e.preventDefault();
  const q=askIn.value.trim();
  if(!q) return;
  askOut.innerHTML='<div class="ask-title">READING THE FEEDS…</div>';
  askRun(q).catch(e=>{ askOut.innerHTML='<div class="ask-title">ASK FAILED</div><div class="ask-text">'+esc((e&&e.message)||'no answer')+'</div>'; });
  askIn.select();
});
askEl.addEventListener('mousedown',e=>{ if(e.target===askEl) askClose(); });
const askBtn=document.getElementById('ask-btn');
if(askBtn) askBtn.onclick=()=>askOpen('');

/* ---------- universal search: contracts, functions, screens ---------- */
const palEl=document.createElement('div');
palEl.id='pal'; palEl.hidden=true;
palEl.innerHTML=`<div class="pal-box">
  <div class="pal-hd"><span>SEARCH EVERYTHING</span><span>contracts · functions · screens</span></div>
  <input id="pal-in" placeholder="BTC   ·   GRAPH   ·   SOL FUNDING   ·   WATCH   ·   ALRT" spellcheck="false" autocomplete="off" aria-label="search everything"/>
  <div id="pal-list"></div>
  <div class="pal-foot"><span>↑↓ move</span><span>ENTER open</span><span>ESC close</span></div>
</div>`;
document.body.appendChild(palEl);
const palIn=palEl.querySelector('#pal-in'), palList=palEl.querySelector('#pal-list');
let palItems=[], palSel=0;

function fuzzyScore(q,t){
  const T=String(t==null?'':t).toUpperCase(), Q=String(q==null?'':q).toUpperCase();
  if(!Q) return 0;
  if(T===Q) return 1000;
  if(T.startsWith(Q)) return 900-T.length;
  const i=T.indexOf(Q);
  if(i>=0) return 700-i*2;
  let ti=0, sc=0;
  for(const ch of Q){
    const j=T.indexOf(ch,ti);
    if(j<0) return -1;
    sc+=(j===ti?8:1); ti=j+1;
  }
  return 200+sc;
}
function palBuild(q){
  const out=[];
  const spot=get('spot')||[], swaps=get('swaps')||[];
  const sm=new Map(spot.map(r=>[r.sym,r])), wm=new Map(swaps.map(r=>[r.sym,r]));
  const syms=[...new Set([...swaps.map(r=>r.sym),...spot.map(r=>r.sym)])];
  const parts=String(q||'').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if(parts.length>1){
    const sym=parts[0], rest=parts.slice(1).join(' ');
    if(syms.includes(sym)){
      for(const f of SYM_FNS){
        const sc=Math.max(fuzzyScore(rest,f.m),fuzzyScore(rest,f.t));
        if(sc>0) out.push({k:'COMMAND',label:`${sym} ${f.m}`,sub:f.t,cmd:`${sym} ${f.m}`,score:1500+sc});
      }
    }
  }
  for(const f of FNS){
    const sc=Math.max(fuzzyScore(q,f.m),fuzzyScore(q,f.t));
    if(sc>0) out.push({k:'FUNCTION',label:f.m,sub:f.t,cmd:f.m,score:sc});
  }
  for(const s of syms){
    const sc=fuzzyScore(q,s);
    if(sc<=0) continue;
    const sp=sm.get(s), sw=wm.get(s);
    const px=sp?sp.last:(sw?sw.last:NaN), ch=sp?sp.chg:(sw?sw.chg:NaN);
    out.push({k:'CONTRACT',label:s,sub:`${isFinite(px)?fmtPrice(px):''}${isFinite(ch)?'  '+fmtPct(ch):''}${sp?'':'  PERP'}`,cmd:`${s} DES`,score:sc});
  }
  out.sort((a,b)=>b.score-a.score);
  return out.slice(0,40);
}
function palRender(){
  if(!palItems.length){ palList.innerHTML='<div class="pal-empty">no match · try a contract, a function like GP, or a screen like ALRT</div>'; return; }
  let last='';
  palList.innerHTML=palItems.map((it,i)=>{
    const head=it.k!==last?`<div class="pal-grp">${it.k}</div>`:'';
    last=it.k;
    return head+`<div class="pal-i${i===palSel?' sel':''}" data-i="${i}"><b>${esc(it.label)}</b><span>${esc(it.sub||'')}</span><em>${esc(it.cmd)}</em></div>`;
  }).join('');
  const sel=palList.querySelector('.pal-i.sel');
  if(sel) sel.scrollIntoView({block:'nearest'});
  palList.querySelectorAll('.pal-i').forEach(d=>d.onclick=()=>palPick(+d.dataset.i));
}
function palPick(i){
  const it=palItems[i];
  if(!it) return;
  palClose();
  run(it.cmd);
}
function palOpen(seed){
  palEl.hidden=false;
  palIn.value=seed||'';
  palItems=palBuild(palIn.value); palSel=0; palRender();
  palIn.focus(); palIn.select();
}
function palClose(){ palEl.hidden=true; palIn.value=''; palList.innerHTML=''; palItems=[]; }
palIn.addEventListener('input',()=>{ palItems=palBuild(palIn.value); palSel=0; palRender(); });
palIn.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    if(!palItems.length) return;
    palSel=(palSel+(e.key==='ArrowDown'?1:-1)+palItems.length)%palItems.length;
    palRender(); return;
  }
  if(e.key==='Enter'){ e.preventDefault(); palPick(palSel); return; }
  if(e.key==='Escape'){ e.preventDefault(); palClose(); return; }
});
palEl.addEventListener('mousedown',e=>{ if(e.target===palEl) palClose(); });

/* global keys */
document.addEventListener('keydown',e=>{
  const inField=e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA';
  const fk=/^F([1-9]|1[0-2])$/.exec(e.key);
  if(fk){ e.preventDefault(); screenForActive(FKEYS[+fk[1]-1][2]); return; }
  if(e.altKey&&/^[1-6]$/.test(e.key)){ e.preventDefault(); focusPanel(+e.key-1); return; }
  if(e.altKey&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){ e.preventDefault(); focusPanel(state.active+(e.key==='ArrowRight'?1:-1)); return; }
  if(e.altKey&&e.key.toLowerCase()==='p'){ e.preventDefault(); document.body.classList.toggle('m-all'); updateMPanels(); setMeta(document.body.classList.contains('m-all')?'all panels':'primary panels only'); return; }
  if(e.altKey&&e.key.toLowerCase()==='l'){ e.preventDefault(); const o=LAYOUTS; setLayout(o[(o.indexOf(state.layout)+1)%o.length]); setMeta(`workspace ${state.layout} panels · alt-L cycles`); return; }
  if(!askEl.hidden&&e.key==='Escape'){ e.preventDefault(); askClose(); return; }
  if(!palEl.hidden&&e.key==='Escape'){ e.preventDefault(); palClose(); return; }
  if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){ e.preventDefault(); askOpen(''); return; }
  if(e.key==='/'&&!inField){ e.preventDefault(); palOpen(''); return; }
  if(e.key==='Escape'&&!inField){ cmdEl.focus(); return; }
  if(inField) return;
  const active=state.panels[state.active];
  if(active&&active.inst&&active.inst.onKey&&active.inst.onKey(e)){ e.preventDefault(); return; }
  if(e.key.length===1&&/[a-zA-Z0-9]/.test(e.key)){
    cmdEl.focus(); cmdEl.value+=e.key.toUpperCase(); suggest();
  }
});
window.addEventListener('hashchange',()=>{ const h=readHash(); if(!h) return; applyState(h); });

/* ---------- start ---------- */
function applyState(h){
  state.layout=h.layout;
  state.panels=(h.cmds&&h.cmds.length?h.cmds:['MKT']).slice(0,+h.layout).map(c=>({cmd:c||'MKT'}));
  while(state.panels.length<+h.layout) state.panels.push({cmd:DEFAULTS[state.panels.length]||'MKT'});
  state.active=Math.min(state.active||0,state.panels.length-1);
  renderWorkspace();
}
const fromHash=readHash();
const stored=lsGet('ks.ws',null);
if(fromHash) applyState(fromHash);
else if(stored&&stored.cmds&&stored.cmds.length){
  applyState({layout:LAYOUTS.includes(String(stored.layout))?String(stored.layout):'1',cmds:stored.cmds});
} else applyState({layout:'1',cmds:['MKT']});
save(); writeHash();
if(SYNC_IN&&SYNC_IN.ok){
  const line=`workspace imported from a link · ${SYNC_IN.watch} tracked · ${SYNC_IN.alerts} alert rules · ${SYNC_IN.screens} saved screens`;
  setTimeout(()=>{ setMeta(line); try{ toast(line); }catch(e){} },500);
}
window.KS={state,setPanelCmd,setLayout,run};
/* tell the user when a newer build is deployed than the one this tab loaded */
try{ watchBuild(); }catch(e){}
