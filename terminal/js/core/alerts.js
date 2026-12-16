// Local alerts: rules live in the browser, the engine runs while the tab is open.
import { get } from './feeds.js?v=141';
import * as V from '../data/venues.js?v=141';
import { lsGet, lsSet, fmtPrice, fmtCompact, esc } from './util.js?v=141';

const RULES='ks.alerts', LOG='ks.alertlog', SKEY='ks.alertstate.';
/* rule state lives in localStorage, one key per rule, so a reload or a second tab cannot
   re-fire what already fired and no write can clobber another rule's state */
function stGet(id){
  const v=lsGet(SKEY+id,{});
  return v&&typeof v==='object'?v:{};
}
let stateDirty=false;
function stPatch(id,patch){
  const prev=stGet(id);
  const next=Object.assign({},prev,patch);
  lsSet(SKEY+id,next);
  for(const k of Object.keys(patch)) if(prev[k]!==next[k]) stateDirty=true;
  return next;
}
function stDrop(id){ try{ localStorage.removeItem(SKEY+id); }catch(e){} }
/* claim a fire before it happens, so two tabs racing the same rule cannot both fire it */
function claim(id,gap=60000){
  const st=stGet(id), now=Date.now();
  if(st.lastFire&&now-st.lastFire<gap) return false;
  stPatch(id,{lastFire:now});
  return true;
}
const throttle=new Map();       // sym -> {at, candles}
let started=false;

export function rules(){ const r=lsGet(RULES,[]); return Array.isArray(r)?r:[]; }
function save(list){ lsSet(RULES,list); window.dispatchEvent(new Event('alerts-change')); }
export function logEntries(){ const l=lsGet(LOG,[]); return Array.isArray(l)?l:[]; }
export function clearLog(){ lsSet(LOG,[]); window.dispatchEvent(new Event('alerts-change')); }
export function removeRule(id){ save(rules().filter(r=>r.id!==id)); stDrop(id); }
export function resetRule(id){ stDrop(id); window.dispatchEvent(new Event('alerts-change')); }
export function setEnabled(id,on){
  const list=rules().map(r=>r.id===id?{...r,off:on?undefined:true}:r);
  save(list.map(r=>{ const c={...r}; if(c.off===undefined) delete c.off; return c; }));
}
export function updateRule(id,text){
  const cur=rules().find(r=>r.id===id);
  if(!cur) return null;
  const r=parseRule(text);
  if(!r) return null;
  r.id=id; r.at=cur.at; r.off=cur.off;
  save(rules().map(x=>x.id===id?r:x));
  stDrop(id);
  return r;
}

/* what a rule is, in the smallest number of words that still says exactly what the engine tests */
export function ruleShort(r){
  const f=v=>String(Number(v));
  const g=v=>Number(v).toLocaleString('en-US',{maximumFractionDigits:6});
  switch(r.kind){
    case 'price':     return {cond:r.op==='>'?'price above':'price below',level:fmtPrice(r.level),unit:''};
    case 'fundlevel': return {cond:r.op==='>'?'funding above':'funding below',level:f(r.level)+'%',unit:'per settlement'};
    case 'funding':   return {cond:'funding flips sign',level:'',unit:''};
    case 'oi':        return {cond:'open interest '+(r.pct>0?'up':'down'),level:g(Math.abs(r.pct))+'%',unit:'since set'};
    case 'basis':     return {cond:r.op==='abs'?'basis reaches':'basis '+(r.op==='>'?'above':'below'),level:(r.op==='abs'?'\u00b1':'')+g(r.level)+'%',unit:'perp vs spot'};
    case 'move':      return {cond:'24h move reaches',level:'\u00b1'+g(r.pct)+'%',unit:''};
    case 'vol':       return {cond:'volume spike',level:'\u2265'+g(r.mult)+'\u00d7',unit:'20-bar avg'};
    case 'print':     return {cond:'single print',level:'\u2265$'+fmtCompact(r.level),unit:''};
    default:          return {cond:r.kind,level:'',unit:''};
  }
}

/* the compact text form of a rule, so the builder and the command line stay one language */
export function ruleText(r){
  const n=(v)=>String(Number(v));
  switch(r.kind){
    case 'price':     return `${r.sym} ${r.op} ${n(r.level)}`;
    case 'fundlevel': return `${r.sym} FUNDING ${r.op} ${n(r.level)}`;
    case 'funding':   return `${r.sym} FUNDING`;
    case 'oi':        return `${r.sym} OI ${n(r.pct)}`;
    case 'basis':     return r.op==='abs'?`${r.sym} BASIS ${n(r.level)}`:`${r.sym} BASIS ${r.op} ${n(r.level)}`;
    case 'move':      return `${r.sym} MOVE ${n(r.pct)}`;
    case 'vol':       return `${r.sym} VOL ${n(r.mult)}`;
    case 'print':     return `${r.sym} PRINT ${n(r.level)}`;
    default:          return r.label||'';
  }
}

/* read the rule's own inputs right now and say whether it is true at this moment */
export async function testRule(r){
  const px=async()=>await spotPrice(r.sym);
  if(r.kind==='price'){
    const p=await px(); if(!isFinite(p)) return {ok:false,text:`${r.sym} has no OKX spot quote right now`};
    const cond=r.op==='>'?p>r.level:p<r.level;
    return {ok:true,text:`last ${fmtPrice(p)} ${cond?'is':'is not'} ${r.op==='>'?'above':'below'} ${fmtPrice(r.level)} \u2014 ${cond?'would fire now':'waiting'}`};
  }
  if(r.kind==='fundlevel'){
    const f=await fundingOf(r.sym); if(!isFinite(f)) return {ok:false,text:`no funding reported for ${r.sym}`};
    const pct=f*100, cond=r.op==='>'?pct>r.level:pct<r.level;
    return {ok:true,text:`funding ${pct.toFixed(4)}% ${cond?'is':'is not'} ${r.op==='>'?'above':'below'} ${r.level}% \u2014 ${cond?'would fire now':'waiting'}`};
  }
  if(r.kind==='funding'){
    const f=await fundingOf(r.sym); if(!isFinite(f)) return {ok:false,text:`no funding reported for ${r.sym}`};
    return {ok:true,text:`funding is ${(f*100).toFixed(4)}% now \u2014 fires on the next sign change`};
  }
  if(r.kind==='oi'){
    const cur=await oiUsd(r.sym); if(!isFinite(cur)||!cur) return {ok:false,text:`no open interest for ${r.sym}`};
    return {ok:true,text:`open interest $${fmtCompact(cur)} now \u2014 fires after a ${r.pct>0?'+':''}${r.pct}% move from where it stood when the rule was set`};
  }
  if(r.kind==='basis'){
    const b=await basisPct(r.sym); if(!isFinite(b)) return {ok:false,text:`no perp quote for ${r.sym} to compare`};
    const cond=r.op==='abs'?Math.abs(b)>=r.level:(r.op==='>'?b>r.level:b<r.level);
    return {ok:true,text:`basis ${b>0?'+':''}${b.toFixed(3)}% ${cond?'is':'is not'} past ${r.op==='abs'?'\u00b1':''}${r.level}% \u2014 ${cond?'would fire now':'waiting'}`};
  }
  if(r.kind==='move'){
    const c=await chg24(r.sym); if(!isFinite(c)) return {ok:false,text:`no 24h change for ${r.sym}`};
    const cond=Math.abs(c)>=r.pct;
    return {ok:true,text:`24h ${c>0?'+':''}${c.toFixed(2)}% ${cond?'is':'is not'} past \u00b1${r.pct}% \u2014 ${cond?'would fire now':'waiting'}`};
  }
  if(r.kind==='vol'){
    const cs=await candlesOf(r.sym); if(!cs||cs.length<21) return {ok:false,text:`not enough 1m candles for ${r.sym} yet`};
    const last=cs[cs.length-2]||cs[cs.length-1];
    const base=cs.slice(0,-2).slice(-20);
    const avg=base.reduce((s,c)=>s+c.vol,0)/base.length;
    const ratio=avg?last.vol/avg:NaN;
    if(!isFinite(ratio)) return {ok:false,text:`no volume history for ${r.sym}`};
    return {ok:true,text:`last 1m volume ${ratio.toFixed(1)}\u00d7 the 20-bar average \u2014 fires at ${r.mult}\u00d7`};
  }
  if(r.kind==='print'){
    const t=await V.okxTradesAll(`${r.sym}-USDT`,50); if(!t||!t.length) return {ok:false,text:`no prints for ${r.sym}`};
    const big=Math.max(...t.map(x=>x.sz*x.px));
    return {ok:true,text:`largest print in the last ${t.length}: $${fmtCompact(big)} \u2014 fires at \u2265$${fmtCompact(r.level)}`};
  }
  return {ok:false,text:'unknown rule type'};
}

export function normalizeSym(s){
  return String(s||'').toUpperCase().replace(/[-_/]/g,'').replace(/(USDT|USD|PERP)$/,'')||'';
}

export function parseRule(text){
  const parts=String(text||'').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if(parts.length<2) return null;
  const sym=normalizeSym(parts[0]);
  if(!sym) return null;
  const rest=parts.slice(1);
  const head=rest[0];
  const opOf=t=>['>','ABOVE','OVER','CROSS','UP'].includes(t)?'>':['<','BELOW','UNDER','DOWN'].includes(t)?'<':null;
  const num=t=>{ const n=parseFloat(String(t||'').replace(/[^0-9.\-]/g,'')); return isFinite(n)?n:NaN; };
  if(['FUNDING','FUND','FUNDINGFLIP'].includes(head)){
    const op=opOf(rest[1]), lvl=num(rest[2]);
    if(op&&isFinite(lvl)) return {kind:'fundlevel',sym,op,level:lvl,label:`${sym} funding ${op==='>'?'above':'below'} ${lvl}% per settlement`};
    return {kind:'funding',sym,label:`${sym} funding flips sign`};
  }
  if(['OI','OPENINT','OPEN-INTEREST'].includes(head)){
    const pct=num(rest[1]);
    if(isFinite(pct)&&pct!==0) return {kind:'oi',sym,pct,label:`${sym} open interest ${pct>0?'up':'down'} ${Math.abs(pct)}% since the rule was set`};
    return null;
  }
  if(['BASIS','PREMIUM'].includes(head)){
    const op=opOf(rest[1]), lvl=num(rest[2]);
    if(op&&isFinite(lvl)) return {kind:'basis',sym,op,level:lvl,label:`${sym} perp basis ${op==='>'?'above':'below'} ${lvl}%`};
    const abs=num(rest[1]);
    if(isFinite(abs)&&abs>0) return {kind:'basis',sym,op:'abs',level:abs,label:`${sym} perp basis reaches ±${abs}%`};
    return null;
  }
  if(['MOVE','24H','CHG','CHANGE'].includes(head)){
    const pct=num(rest[1]);
    if(isFinite(pct)&&pct>0) return {kind:'move',sym,pct,label:`${sym} 24h move reaches ±${pct}%`};
    return null;
  }
  if(['VOL','VOLUME','SPIKE'].includes(head)){
    const mult=Math.max(1.5,Math.min(20,parseFloat(rest[1])||3));
    return {kind:'vol',sym,mult,label:`${sym} 1m volume ≥ ${mult}× the 20-bar average`};
  }
  if(['PRINT','BIG','BLOCK'].includes(head)){
    const level=Math.max(1000,parseFloat(String(rest[1]||'').replace(/[^0-9.]/g,''))||100000);
    return {kind:'print',sym,level,label:`${sym} single print ≥ $${fmtCompact(level)}`};
  }
  const opTok=head, lvlTok=rest[1];
  const op=['>','ABOVE','OVER','CROSS'].includes(opTok)?'>':['<','BELOW','UNDER'].includes(opTok)?'<':null;
  const level=parseFloat(String(lvlTok||'').replace(/[^0-9.]/g,''));
  if(!op||!isFinite(level)) return null;
  return {kind:'price',sym,op,level,label:`${sym} ${op==='>'?'crosses above':'crosses below'} ${fmtPrice(level)}`};
}

export function addRule(text){
  const r=parseRule(text);
  if(!r) return null;
  r.id='a'+Math.random().toString(36).slice(2,9);
  r.at=Date.now();
  save([...rules(),r]);
  return r;
}

/* ---------- toast ---------- */
/* a genuine cluster must be unmissable at a glance: newest on top, three visible, the rest counted */
const MAX_TOASTS=3;
const liveToasts=[];
function layoutToasts(host){
  liveToasts.forEach((it,i)=>{ it.el.style.display=i<MAX_TOASTS?'':'none'; });
  const hidden=Math.max(0,liveToasts.length-MAX_TOASTS);
  let more=host.querySelector('.alert-more');
  if(hidden>0){
    if(!more){ more=document.createElement('div'); more.className='alert-more'; host.appendChild(more); }
    more.textContent='+'+hidden+' more';
  } else if(more) more.remove();
}
function dropToast(host,el){
  const i=liveToasts.findIndex(x=>x.el===el);
  if(i>=0) liveToasts.splice(i,1);
  el.remove();
  layoutToasts(host);
}
function toast(entry){
  let host=document.getElementById('alert-toasts');
  if(!host){ host=document.createElement('div'); host.id='alert-toasts'; document.body.appendChild(host); }
  const el=document.createElement('div');
  el.className='alert-toast';
  el.innerHTML=`<b>ALERT</b><span>${esc(entry.text)}</span><i>${entry.clock}</i>`;
  host.prepend(el);
  liveToasts.unshift({el});
  layoutToasts(host);
  setTimeout(()=>{ if(el.isConnected){ el.classList.add('out'); setTimeout(()=>{ if(el.isConnected) dropToast(host,el); },400); } },6000);
  el.onclick=()=>dropToast(host,el);
}

function fire(rule,text){
  const now=Date.now();
  const prev=logEntries()[0];
  if(prev&&prev.id===rule.id&&prev.text===text&&now-(prev.ts||0)<30000) return;  /* the other tab logged it first */
  const d=new Date();
  const entry={id:rule.id,text,clock:d.toTimeString().slice(0,8),ts:Date.now(),sym:rule.sym};
  const l=logEntries(); l.unshift(entry); lsSet(LOG,l.slice(0,120));
  window.dispatchEvent(new Event('alerts-change'));
  toast(entry);
  if(navigator.vibrate) try{ navigator.vibrate(60); }catch(e){}
}

/* ---------- engine ---------- */
const memo=new Map();
async function cached(key,ttl,fn){
  const m=memo.get(key);
  if(m&&Date.now()-m.at<ttl) return m.v;
  const v=await fn();
  memo.set(key,{at:Date.now(),v});
  return v;
}
async function feed(name,ttl,fn){
  const live=get(name);
  if(live) return live;
  try{ return await cached(name,ttl,fn); }catch(e){ return null; }
}
async function spotRow(sym){
  const rows=await feed('spot',8000,V.okxSpot);
  return Array.isArray(rows)?rows.find(r=>r.sym===sym):undefined;
}
async function fundingOf(sym){
  let rate=NaN;
  try{ const d=await V.okxFunding(`${sym}-USDT-SWAP`); if(d&&isFinite(d.rate)) rate=d.rate; }catch(e){}
  if(!isFinite(rate)){
    try{
      const m=await feed('funding',60000,V.bitgetFundingAll);
      const f=m&&typeof m.get==='function'?m.get(sym):null;
      if(f&&isFinite(f.rate)) rate=f.rate;
    }catch(e){}
  }
  return rate;
}
async function spotPrice(sym){
  const r=await spotRow(sym);
  return r?r.last:NaN;
}
async function chg24(sym){
  const r=await spotRow(sym);
  return r?r.chg:NaN;
}
async function oiUsd(sym){
  const m=await feed('oi',60000,V.okxOpenInterest);
  return m&&typeof m.get==='function'?m.get(sym):NaN;
}
async function basisPct(sym){
  const sp=await spotPrice(sym);
  const rows=await feed('swaps',20000,V.okxSwaps);
  const pp=Array.isArray(rows)?(rows.find(r=>r.sym===sym)||{}).last:NaN;
  if(!isFinite(sp)||!isFinite(pp)||!sp) return NaN;
  return (pp/sp-1)*100;
}
async function candlesOf(sym){
  const t=throttle.get(sym);
  if(t&&Date.now()-t.at<30000) return t.candles;
  const rows=await V.okxCandles(`${sym}-USDT`,'1m',26);
  const candles=(rows||[]).map(c=>({ts:c.t,vol:c.v}));
  throttle.set(sym,{at:Date.now(),candles});
  return candles;
}

export function start(){
  if(started||window.__ksAlertsStarted) return;
  started=true; window.__ksAlertsStarted=true;
  setInterval(tick,8000);
  setTimeout(tick,1500);
}
let lastTickAt=0;

let ticking=false;
async function tick(){
  if(ticking) return;
  const now=Date.now();
  if(now-lastTickAt<5000) return;
  lastTickAt=now; ticking=true;
  try{
    for(const rule of rules()){
      if(rule.off) continue;
      try{
        if(rule.kind==='price'){
          const px=await spotPrice(rule.sym);
          if(!isFinite(px)) continue;
          const cond=rule.op==='>'?px>rule.level:px<rule.level;
          const clear=rule.op==='>'?px<rule.level*0.999:px>rule.level*1.001;   /* a hair back across the level re-arms */
          const st=stGet(rule.id);
          if(st.fired===undefined){ stPatch(rule.id,{fired:cond}); continue; }   /* first look sets the baseline, it does not fire */
          if(cond&&!st.fired){
            if(claim(rule.id)){ fire(rule,`${rule.sym} ${rule.op==='>'?'above':'below'} ${fmtPrice(rule.level)} \u00b7 last ${fmtPrice(px)}`); stPatch(rule.id,{fired:true}); }
          } else if(clear&&st.fired){ stPatch(rule.id,{fired:false}); }
        } else if(rule.kind==='funding'){
          const f=await fundingOf(rule.sym);
          if(!isFinite(f)) continue;
          const sign=Math.sign(f), st=stGet(rule.id);
          if(st.lastSign===undefined){ stPatch(rule.id,{lastSign:sign}); continue; }
          if(sign!==st.lastSign&&sign!==0){
            if(claim(rule.id)) fire(rule,`${rule.sym} funding flipped ${st.lastSign>0?'+':''}${(st.lastSign*100).toFixed(4)}% \u2192 ${(f*100).toFixed(4)}%`);
            stPatch(rule.id,{lastSign:sign});
          } else stPatch(rule.id,{lastSign:sign});
        } else if(rule.kind==='fundlevel'){
          const f=await fundingOf(rule.sym);
          if(!isFinite(f)) continue;
          const pct=f*100, cond=rule.op==='>'?pct>rule.level:pct<rule.level, st=stGet(rule.id);
          const clear=rule.op==='>'?pct<rule.level-Math.abs(rule.level)*0.1:pct>rule.level+Math.abs(rule.level)*0.1;
          if(st.fired===undefined){ stPatch(rule.id,{fired:cond}); continue; }
          if(cond&&!st.fired){
            if(claim(rule.id)){ fire(rule,`${rule.sym} funding ${rule.op==='>'?'above':'below'} ${rule.level}% \u00b7 now ${pct.toFixed(4)}%`); stPatch(rule.id,{fired:true}); }
          } else if(clear&&st.fired){ stPatch(rule.id,{fired:false}); }
        } else if(rule.kind==='oi'){
          const cur=await oiUsd(rule.sym);
          if(!isFinite(cur)||!cur) continue;
          const st=stGet(rule.id);
          if(!isFinite(st.base)){ stPatch(rule.id,{base:cur,baseAt:now}); continue; }
          const delta=(cur/st.base-1)*100;
          const hit=rule.pct>0?delta>=rule.pct:delta<=-Math.abs(rule.pct);
          if(hit&&claim(rule.id,600000)){
            fire(rule,`${rule.sym} open interest ${delta>0?'+':''}${delta.toFixed(1)}% since ${new Date(st.baseAt).toTimeString().slice(0,5)} \u00b7 $${fmtCompact(cur)}`);
            stPatch(rule.id,{base:cur,baseAt:now});
          }
        } else if(rule.kind==='basis'){
          const b=await basisPct(rule.sym);
          if(!isFinite(b)) continue;
          const cond=rule.op==='abs'?Math.abs(b)>=rule.level:(rule.op==='>'?b>rule.level:b<rule.level), st=stGet(rule.id);
          const clear=rule.op==='abs'?Math.abs(b)<rule.level*0.8:(rule.op==='>'?b<rule.level*0.8:b>rule.level*1.2);
          if(st.fired===undefined){ stPatch(rule.id,{fired:cond}); continue; }
          if(cond&&!st.fired){
            if(claim(rule.id)){ fire(rule,`${rule.sym} basis ${b>0?'+':''}${b.toFixed(3)}% (perp vs spot)`); stPatch(rule.id,{fired:true}); }
          } else if(clear&&st.fired){ stPatch(rule.id,{fired:false}); }
        } else if(rule.kind==='move'){
          const c=await chg24(rule.sym);
          if(!isFinite(c)) continue;
          const cond=Math.abs(c)>=rule.pct, st=stGet(rule.id);
          if(st.fired===undefined){ stPatch(rule.id,{fired:cond}); continue; }
          if(cond&&!st.fired){
            if(claim(rule.id)){ fire(rule,`${rule.sym} ${c>0?'+':''}${c.toFixed(2)}% on the day`); stPatch(rule.id,{fired:true}); }
          } else if(!cond&&st.fired&&Math.abs(c)<rule.pct*0.8){ stPatch(rule.id,{fired:false}); }
        } else if(rule.kind==='vol'){
          const cs=await candlesOf(rule.sym);
          if(!cs||cs.length<21) continue;
          const last=cs[cs.length-2]||cs[cs.length-1];
          const base=cs.slice(0,-2).slice(-20);
          const avg=base.reduce((s,c)=>s+c.vol,0)/base.length;
          if(!avg) continue;
          const ratio=last.vol/avg;
          if(ratio>=rule.mult&&claim(rule.id,300000)) fire(rule,`${rule.sym} volume ${ratio.toFixed(1)}\u00d7 the 20-bar average on the last 1m candle`);
        } else if(rule.kind==='print'){
          const trades=await V.okxTradesAll(`${rule.sym}-USDT`,200);
          if(!trades||!trades.length) continue;
          const newest=Math.max(...trades.map(t=>t.ts)), st=stGet(rule.id);
          if(st.seen===undefined){ stPatch(rule.id,{seen:newest}); continue; }
          const hit=trades.filter(t=>t.ts>st.seen&&t.sz*t.px>=rule.level).sort((a,b)=>b.sz*b.px-a.sz*a.px)[0];
          if(hit&&claim(rule.id,20000)) fire(rule,`${rule.sym} print $${fmtCompact(hit.sz*hit.px)} at ${fmtPrice(hit.px)}`);
          stPatch(rule.id,{seen:Math.max(st.seen,newest)});
        }
      }catch(e){ /* a single rule failing must not stop the others */ }
    }
  } finally {
    ticking=false;
    if(stateDirty){ stateDirty=false; window.dispatchEvent(new Event('alerts-change')); }
  }
}

export function ruleState(id){ return stGet(id); }

/* ALERTTEST n: push n synthetic alerts through the real toast path so the stack can be proved */
export function testToasts(n=3){
  const count=Math.max(1,Math.min(12,Number(n)||3));
  for(let i=1;i<=count;i++){
    const d=new Date();
    toast({id:'test'+i,text:`test alert ${i} of ${count} \u00b7 BTC 45,4${10+i}.00`,clock:d.toTimeString().slice(0,8),ts:Date.now(),sym:'BTC'});
  }
  return count;
}
