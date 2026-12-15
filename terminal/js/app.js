// KRYPTO SHESHA terminal shell: workspaces, command line, function keys, tape, clocks.
import { subscribe, get, health, errorOf } from './core/feeds.js?v=18';
import { start as startAlerts, addRule as alertAdd } from './core/alerts.js?v=18';
import { fmtPrice, fmtPct, cls, esc, lsGet, lsSet, normalizeSymbol } from './core/util.js?v=18';

const SCREENS={
  help:'./screens/help.js', mkt:'./screens/mkt.js', des:'./screens/des.js', gp:'./screens/gp.js',
  book:'./screens/book.js', deriv:'./screens/deriv.js', opt:'./screens/opt.js', news:'./screens/news.js',
  scrn:'./screens/scrn.js', watch:'./screens/watch.js', defi:'./screens/defi.js', macro:'./screens/macro.js',
  flow:'./screens/flow.js', alerts:'./screens/alerts.js'
};
const TITLES={help:'HELP',mkt:'MARKETS',des:'SECURITY',gp:'GRAPH',book:'BOOK',deriv:'DERIVATIVES',
  opt:'OPTIONS',news:'NEWS',scrn:'SCREENER',watch:'WATCHLIST',defi:'DEFI',macro:'MACRO',flow:'ORDER FLOW',alerts:'ALERTS'};
const MNEM={help:'HELP',mkt:'MKT',des:'DES',gp:'GP',book:'BOOK',deriv:'DERIV',opt:'OPT',news:'NEWS',
  scrn:'SCRN',watch:'WATCH',defi:'DEFI',macro:'MACRO',flow:'FLOW',alerts:'ALRT'};
const SYM_SCREENS=['des','gp','book','opt','flow'];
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
  MACRO:'macro',SENT:'macro',SENTIMENT:'macro',GLOBAL:'macro',
  FLOW:'flow',OF:'flow',FOOTPRINT:'flow',TAPE:'flow',LIQ:'flow',
  ALERTS:'alerts',ALRT:'alerts',AL:'alerts'
};
const LAYOUTS=['1','2','4','6'];
const DEFAULTS=['MKT','BTC GP','BOOK ETH','NEWS','DERIV','OPT'];
const VERSION=new URL(import.meta.url).searchParams.get('v')||'1';

const $=s=>document.querySelector(s);
const wsEl=$('#ws'), tabsEl=$('#celltabs'), layEl=$('#lay'), cmdEl=$('#cmd'), sugEl=$('#sug'),
      fkeysEl=$('#fkeys'), tapeEl=$('#tape'), scrTitle=$('#scr-title'), scrMeta=$('#scr-meta'),
      led=$('#led'), feedState=$('#feed-state');

const state={layout:'1',panels:[{cmd:'MKT'}],active:0};
let history=[], histIdx=-1;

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

/* ---------- clocks + tape + health ---------- */
function tickClock(){
  const now=new Date();
  const ist=new Date(now.getTime()+(330+now.getTimezoneOffset())*60000);
  $('#clk-ist').textContent=ist.toTimeString().slice(0,8)+' IST';
  $('#clk-utc').textContent=now.toISOString().slice(11,19)+' UTC';
}
setInterval(tickClock,1000); tickClock();
subscribe('spot',rows=>{
  if(!rows||!rows.length) return;
  const top=[...rows].sort((a,b)=>b.vol-a.vol).slice(0,16);
  const html=top.map(r=>`<span class="tape-item"><b>${esc(r.sym)}</b><span class="px">${fmtPrice(r.last)}</span><span class="${cls(r.chg)}">${fmtPct(r.chg)}</span></span>`).join('');
  tapeEl.innerHTML=html+html;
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

/* ---------- commands ---------- */
function parseCommand(raw){
  const parts=String(raw||'').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if(!parts.length) return null;
  if(parts[parts.length-1]==='GO') parts.pop();
  if(!parts.length) return null;
  if(['ALERT','ALRT'].includes(parts[0])&&parts.length>1) return {alertRule:parts.slice(1).join(' ')};
  if(['ADD','DEL','REMOVE','RM'].includes(parts[0])) return {action:parts[0], sym:normalizeSymbol(parts[1]||'')};
  if(['WS','LAYOUT','GRID','PANEL'].includes(parts[0])){
    const n=parts[1]?parts[1].replace(/[^1246]/g,''):'1';
    return {layout:LAYOUTS.includes(n)?n:'1'};
  }
  const m=parts.map(p=>ALIASES[p]);
  if(m[0]) return {screen:m[0], sym:parts[1]?normalizeSymbol(parts[1]):undefined};
  if(m[1]) return {screen:m[1], sym:normalizeSymbol(parts[0])};
  return {screen:'des', sym:normalizeSymbol(parts[0])};
}
function cmdFor(screen,params){
  const m=MNEM[screen]||screen.toUpperCase();
  if(SYM_SCREENS.includes(screen)&&params&&params.sym) return `${params.sym} ${m}`;
  return m;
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

/* ---------- workspace ---------- */
function setMeta(text){
  const p=state.panels[state.active];
  if(p&&p.metaEl) p.metaEl.textContent=text||'';
  if(state.panels.length===1) scrMeta.textContent=text||'';
  else scrMeta.textContent=`${state.panels.length} panels · click a panel to address it · WS 1/2/4/6 changes layout`;
}
function setActive(i){
  if(i<0||i>=state.panels.length) return;
  state.active=i;
  state.panels.forEach((p,idx)=>p.el&&p.el.classList.toggle('active',idx===i));
  tabsEl.querySelectorAll('button').forEach((b,idx)=>b.classList.toggle('on',idx===i));
  save();
}
function buildTabs(){
  tabsEl.innerHTML=state.panels.map((p,i)=>{
    const q=parseCommand(p.cmd)||{screen:'mkt'};
    const label=(MNEM[q.screen]||'MKT')+(q.sym?' '+q.sym:'');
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
      params:{sym:parsed.sym},
      nav:(id,pr)=>setPanelCmd(i,cmdFor(id,pr)),
      meta:txt=>{ if(p.metaEl) p.metaEl.textContent=txt||''; if(state.panels.length===1) scrMeta.textContent=txt||''; }
    });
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
  if(parsed.alertRule){ const r=alertAdd(parsed.alertRule); setMeta(r?`alert set · ${r.label}`:'could not read that rule'); return; }
  if(parsed.action){ watchModify(parsed.action,parsed.sym); return; }
  if(parsed.layout){ setLayout(parsed.layout); return; }
  p.cmd=(raw||'').trim().toUpperCase()||'MKT';
  const input=p.el&&p.el.querySelector('.ccmd input');
  if(input) input.value=p.cmd;
  buildTabs(); mountPanel(i); save(); writeHash(); headTitle();
}
function setLayout(l){
  if(!LAYOUTS.includes(l)) l='1';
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
    scrTitle.textContent=(TITLES[q.screen]||'MARKETS')+(q.sym?' · '+q.sym:'');
  } else {
    scrTitle.textContent=`WORKSPACE · ${state.panels.length} PANELS`;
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
  });
  buildTabs(); buildLayoutBar(); headTitle();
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
  if(raw&&raw.trim()){ history.push(raw.trim()); if(history.length>60) history.shift(); histIdx=-1; }
  if(parsed.layout){ setLayout(parsed.layout); return; }
  if(parsed.alertRule){ const r=alertAdd(parsed.alertRule); setMeta(r?`alert set · ${r.label}`:'could not read that rule'); return; }
  if(parsed.action){ watchModify(parsed.action,parsed.sym); return; }
  const cmd=(raw||'').trim().toUpperCase();
  setPanelCmd(state.active,cmd);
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
  const out=[], parts=v.split(/\s+/);
  const symbols=(get('spot')||[]).map(r=>r.sym);
  if(parts.length===1){
    const q=parts[0];
    for(const [k,id] of Object.entries(ALIASES)){
      if(k.startsWith(q)&&k.length<=9) out.push({cmd:k,desc:TITLES[id]||id});
      if(out.length>=5) break;
    }
    ['WS 1','WS 2','WS 4','WS 6'].filter(c=>c.startsWith(q)).forEach(c=>out.push({cmd:c,desc:'workspace layout'}));
    symbols.filter(s=>s.startsWith(q)).slice(0,5).forEach(s=>out.push({cmd:s+' DES',desc:'security page'}));
    symbols.filter(s=>s.startsWith(q)).slice(0,4).forEach(s=>out.push({cmd:s+' GP',desc:'chart'}));
  } else {
    const sym=parts[0], rest=parts[1];
    for(const m of ['DES','GP','BOOK','OPT']) if(m.startsWith(rest)) out.push({cmd:`${sym} ${m}`,desc:TITLES[ALIASES[m]]});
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
  const inField=e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA';
  const fk=/^F([1-9]|1[0-2])$/.exec(e.key);
  if(fk){ e.preventDefault(); screenForActive(FKEYS[+fk[1]-1][2]); return; }
  if(e.altKey&&/^[1-6]$/.test(e.key)){ e.preventDefault(); setActive(+e.key-1); const p=state.panels[state.active]; p.el&&p.el.querySelector('.ccmd input').focus(); return; }
  if(e.key==='/'&&!inField){ e.preventDefault(); cmdEl.focus(); return; }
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
window.KS={state,setPanelCmd,setLayout,run};
