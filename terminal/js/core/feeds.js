// Live feeds: one poller per source, shared by every panel on screen.
import * as V from '../data/venues.js?v=109';

const DEFS={
  spot:      {ttl:5000,   load:V.okxSpot},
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
  if(!state.has(name)) state.set(name,{data:null,at:0,err:null,loading:false,subs:new Set(),timer:null});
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

async function load(name){
  const s=slot(name), def=DEFS[name];
  if(!def||s.loading) return;
  s.loading=true;
  try{
    const data=await def.load();
    s.data=data; s.at=Date.now(); s.err=null;
    for(const cb of s.subs) { try{ cb(data,{at:s.at}); }catch(e){ console.warn('feed cb',name,e); } }
    listeners.dispatchEvent(new CustomEvent('feed',{detail:{name,at:s.at}}));
  }catch(e){
    s.err=e;
    for(const cb of s.subs) { try{ cb(s.data,{at:s.at,error:e}); }catch(_){} }
  }finally{
    s.loading=false;
    if(s.subs.size) s.timer=setTimeout(()=>load(name),def.ttl);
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
