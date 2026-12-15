// Local alerts: rules live in the browser, the engine runs while the tab is open.
import { get } from './feeds.js?v=58';
import * as V from '../data/venues.js?v=58';
import { lsGet, lsSet, fmtPrice, fmtCompact, esc } from './util.js?v=58';

const RULES='ks.alerts', LOG='ks.alertlog';
const state=new Map();          // rule id -> {armed, lastSign, lastFire, seen}
const throttle=new Map();       // sym -> {at, candles}
let started=false;

export function rules(){ const r=lsGet(RULES,[]); return Array.isArray(r)?r:[]; }
function save(list){ lsSet(RULES,list); window.dispatchEvent(new Event('alerts-change')); }
export function logEntries(){ const l=lsGet(LOG,[]); return Array.isArray(l)?l:[]; }
export function clearLog(){ lsSet(LOG,[]); window.dispatchEvent(new Event('alerts-change')); }
export function removeRule(id){ save(rules().filter(r=>r.id!==id)); state.delete(id); }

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
    if(op&&isFinite(lvl)) return {kind:'fundlevel',sym,op,level:lvl,label:`${sym} funding ${op==='>'?'above':'below'} ${lvl}% per 8h`};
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
function toast(entry){
  let host=document.getElementById('alert-toasts');
  if(!host){ host=document.createElement('div'); host.id='alert-toasts'; document.body.appendChild(host); }
  const el=document.createElement('div');
  el.className='alert-toast';
  el.innerHTML=`<b>ALERT</b><span>${esc(entry.text)}</span><i>${entry.clock}</i>`;
  host.appendChild(el);
  setTimeout(()=>{ el.classList.add('out'); setTimeout(()=>el.remove(),400); },9000);
  el.onclick=()=>el.remove();
}

function fire(rule,text){
  const st=state.get(rule.id);
  const now=Date.now();
  if(st&&st.lastFire&&now-st.lastFire<60000) return;
  if(st) st.lastFire=now;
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
      const st=state.get(rule.id)||{armed:true};
      state.set(rule.id,st);
      try{
        if(rule.kind==='price'){
          const px=await spotPrice(rule.sym);
          if(!isFinite(px)) continue;
          const cond=rule.op==='>'?px>rule.level:px<rule.level;
          if(st.armed&&cond){ fire(rule,`${rule.sym} ${rule.op==='>'?'above':'below'} ${fmtPrice(rule.level)} · last ${fmtPrice(px)}`); st.armed=false; }
          else if(!st.armed&&!cond){ st.armed=true; }
        } else if(rule.kind==='funding'){
          const f=await fundingOf(rule.sym);
          if(!isFinite(f)) continue;
          const sign=Math.sign(f);
          if(st.lastSign===undefined) st.lastSign=sign;
          else if(sign!==st.lastSign&&sign!==0){ fire(rule,`${rule.sym} funding flipped ${st.lastSign>0?'+':''}${(st.lastSign*100).toFixed(4)}% → ${(f*100).toFixed(4)}%`); st.lastSign=sign; }
          else st.lastSign=sign;
        } else if(rule.kind==='fundlevel'){
          const f=await fundingOf(rule.sym);
          if(!isFinite(f)) continue;
          const pct=f*100;
          const cond=rule.op==='>'?pct>rule.level:pct<rule.level;
          if(st.armed&&cond){ fire(rule,`${rule.sym} funding ${rule.op==='>'?'above':'below'} ${rule.level}% · now ${pct.toFixed(4)}%`); st.armed=false; }
          else if(!st.armed&&!cond){ st.armed=true; }
        } else if(rule.kind==='oi'){
          const cur=await oiUsd(rule.sym);
          if(!isFinite(cur)||!cur) continue;
          if(!isFinite(st.base)){ st.base=cur; st.baseAt=Date.now(); continue; }
          const delta=(cur/st.base-1)*100;
          const hit=rule.pct>0?delta>=rule.pct:delta<=-Math.abs(rule.pct);
          if(hit&&(!st.lastFire||Date.now()-st.lastFire>600000)){
            fire(rule,`${rule.sym} open interest ${delta>0?'+':''}${delta.toFixed(1)}% since ${new Date(st.baseAt).toTimeString().slice(0,5)} · $${fmtCompact(cur)}`);
            st.base=cur; st.baseAt=Date.now(); st.lastFire=Date.now();
          }
        } else if(rule.kind==='basis'){
          const b=await basisPct(rule.sym);
          if(!isFinite(b)) continue;
          const cond=rule.op==='abs'?Math.abs(b)>=rule.level:(rule.op==='>'?b>rule.level:b<rule.level);
          if(st.armed&&cond){ fire(rule,`${rule.sym} basis ${b>0?'+':''}${b.toFixed(3)}% (perp vs spot)`); st.armed=false; }
          else if(!st.armed&&!cond){ st.armed=true; }
        } else if(rule.kind==='move'){
          const c=await chg24(rule.sym);
          if(!isFinite(c)) continue;
          const cond=Math.abs(c)>=rule.pct;
          if(st.armed&&cond){ fire(rule,`${rule.sym} ${c>0?'+':''}${c.toFixed(2)}% on the day`); st.armed=false; }
          else if(!st.armed&&Math.abs(c)<rule.pct*0.8){ st.armed=true; }
        } else if(rule.kind==='vol'){
          const cs=await candlesOf(rule.sym);
          if(!cs||cs.length<21) continue;
          const last=cs[cs.length-2]||cs[cs.length-1];
          const base=cs.slice(0,-2).slice(-20);
          const avg=base.reduce((s,c)=>s+c.vol,0)/base.length;
          if(!avg) continue;
          const ratio=last.vol/avg;
          if(ratio>=rule.mult&&(!st.lastFire||Date.now()-st.lastFire>300000)){
            fire(rule,`${rule.sym} volume ${ratio.toFixed(1)}× the 20-bar average on the last 1m candle`);
            st.lastFire=Date.now();
          }
        } else if(rule.kind==='print'){
          const trades=await V.okxTradesAll(`${rule.sym}-USDT`,200);
          if(!trades||!trades.length) continue;
          const newest=Math.max(...trades.map(t=>t.ts));
          if(st.seen===undefined){ st.seen=newest; continue; }
          const hit=trades.filter(t=>t.ts>st.seen&&t.sz*t.px>=rule.level).sort((a,b)=>b.sz*b.px-a.sz*a.px)[0];
          if(hit){ fire(rule,`${rule.sym} print $${fmtCompact(hit.sz*hit.px)} at ${fmtPrice(hit.px)}`); }
          st.seen=Math.max(st.seen,newest);
        }
      }catch(e){ /* a single rule failing must not stop the others */ }
    }
  } finally { ticking=false; }
}

export function ruleState(id){ return state.get(id)||{}; }
