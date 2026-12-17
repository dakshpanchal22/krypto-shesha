// Live feeds: one poller per source, shared by every panel on screen.
import * as V from '../data/venues.js?v=216';
import { reasonOf } from './net.js?v=146';

const DEFS={
  spot:      {ttl:3000,    load:V.okxSpot},
  swaps:     {ttl:20000,  load:V.okxSwaps},
  funding:   {ttl:60000,  load:V.bitgetFundingAll},
  oi:        {ttl:60000,  load:V.okxOpenInterest},
  global:    {ttl:600000, load:V.cgGlobal},
  cgtop:     {ttl:600000, load:V.cgTop},
  fng:       {ttl:1800000,load:V.fng},
  fees:      {ttl:300000, load:V.btcFees},
  mempool:   {ttl:300000, load:V.mempool},
  chains:    {ttl:600000, load:V.llamaChains},
  llamatotal:{ttl:600000, load:V.llamaTotal},
  news:      {ttl:300000, load:V.news}
};

const state=new Map();
const listeners=new EventTarget();

function slot(name){
  if(!state.has(name)) state.set(name,{data:null,at:0,err:null,fails:0,nextAt:0,loading:false,subs:new Set(),timer:null});
  return state.get(name);
}

export function get(name){ const s=state.get(name); return s?s.data:null; }
export function lastUpdate(name){ const s=state.get(name); return s?s.at:0; }
export function errorOf(name){ const s=state.get(name); return s?s.err:null; }
export function health(){
  let ok=0,bad=0,newest=0;
  for(const [n,s] of state){ if(!s.subs.size) continue; if(s.err&&!s.data) bad++; else if(s.data){ ok++; newest=Math.max(newest,s.at); } }
  return {ok,bad,newest};
}
export function healthList(includeIdle){
  const out=[];
  const names=includeIdle?Object.keys(DEFS):[...state.keys()];
  for(const name of names){
    const s=state.get(name);
    if(!s){ if(includeIdle) out.push({name, age:null, ok:false, err:null, idle:true, ttl:DEFS[name]?DEFS[name].ttl:0}); continue; }
    if(!s.subs.size) continue;
    out.push({name, age: s.at?Date.now()-s.at:null, ok: !!(s.data&&!s.err), err: s.err?String(s.err.message||s.err):null, idle:false, ttl:DEFS[name]?DEFS[name].ttl:0});
  }
  return out.sort((a,b)=>(a.age==null?1e15:a.age)-(b.age==null?1e15:b.age));
}
export function onFeed(fn){ listeners.addEventListener('feed',e=>fn(e.detail)); return ()=>listeners.removeEventListener('feed',fn); }

/* One honest line a panel can print when it has nothing to show. A panel that cannot load
   must say which venue is not answering and when it tries again; an endless spinner is the
   one thing a data terminal must never do, because the user cannot tell slow from dead. */
export function errLine(name,e){
  const s=state.get(name);
  const err=e||(s?s.err:null);
  if(!err) return '';
  const host=(err.host||'').replace(/^www\./,'').toUpperCase();
  const why=err.status?('HTTP '+err.status):'NO ANSWER';
  const secs=s&&s.nextAt?Math.max(0,Math.ceil((s.nextAt-Date.now())/1000)):0;
  return `${host||'VENUE'} NOT ANSWERING · ${why}`+(secs?` · RETRY IN ${secs}S`:'');
}

async function load(name){
  const s=slot(name), def=DEFS[name];
  if(!def||s.loading) return;
  s.loading=true;
  /* A cold load starts a dozen feeds at the same instant, and on a phone that stampede is what makes
     the first paint slow: the venue queues them, the slowest overruns its timeout, and a panel is
     left empty for a cycle. The first request of each feed is therefore delayed by a random slice of
     a third of a second, which spreads the burst without delaying any single feed noticeably. Later
     polls keep their own rhythm and do not need it. */
  if(!s.started){ s.started=true; await new Promise(r=>setTimeout(r,Math.round(Math.random()*330))); }
  try{
    const data=await def.load();
    s.data=data; s.at=Date.now(); s.err=null; s.fails=0;
    for(const cb of s.subs) { try{ cb(data,{at:s.at}); }catch(e){ console.warn('feed cb',name,e); } }
    listeners.dispatchEvent(new CustomEvent('feed',{detail:{name,at:s.at}}));
  }catch(e){
    s.err=e;
    s.fails=Math.min((s.fails||0)+1,6);
    for(const cb of s.subs) { try{ cb(s.data,{at:s.at,error:e}); }catch(_){} }
  }finally{
    s.loading=false;
    if(s.subs.size){
      /* A failing venue is retried on a widening interval, not at full speed. Asking a venue
         that just refused us for the same 385KB payload every 5 seconds is how a 20-second
         stall turns into a screen that never comes back. */
      /* the tab's own daily budget can widen every interval before Cloudflare stops answering us;
         without this the board would fail at the end of a long day for a reason that looks like a
         dead venue. A guard, not a scheduler: one factor, applied to whatever interval this feed
         already uses. */
      const slow=(typeof window.__ksSlow==='function')?window.__ksSlow():1;
      const wait=s.err
        ? Math.min(180000,def.ttl*Math.pow(2,Math.min(s.fails,5)))*(0.85+Math.random()*0.3)*slow
        : def.ttl*slow;
      s.nextAt=Date.now()+Math.round(wait);
      s.timer=setTimeout(()=>load(name),Math.round(wait));
    }
  }
}

export function subscribe(name, cb){
  const s=slot(name);
  s.subs.add(cb);
  if(s.data) cb(s.data,{at:s.at});
  if(!s.timer&&!s.loading) load(name);
  return ()=>{
    s.subs.delete(cb);
    if(!s.subs.size){ clearTimeout(s.timer); s.timer=null; }
  };
}

export function refresh(name){ const s=slot(name); clearTimeout(s.timer); s.timer=null; return load(name); }

export function ready(name){
  const s=slot(name);
  if(s.data) return Promise.resolve(s.data);
  return new Promise(res=>{ const off=subscribe(name,d=>{ off(); res(d); }); setTimeout(()=>{ off(); res(s.data); },12000); });
}
