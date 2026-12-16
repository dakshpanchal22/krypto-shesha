// cached JSON fetch with in-flight dedupe, per-venue pacing, timeout, backoff and a circuit breaker
const cache=new Map();
const inflight=new Map();

// ?deadfeed=okx sends every request to that host to a dead address, so feed-failure
// handling can be proven instead of hoped for. No effect without the query param.
const DEAD=(()=>{ try{ const d=new URLSearchParams(location.search).get('deadfeed'); return d?d.split(',').map(x=>x.trim()).filter(Boolean):[]; }catch(e){ return []; } })();
function deaden(url){ for(const host of DEAD){ if(String(url).includes(host)) return 'https://dead-feed.invalid/'; } return url; }

/* Every venue gets its own small queue. On a cold load OKX is asked for a 385KB ticker book,
   a 300-bar candle series, a level-2 book and a tape at the same moment, and they race each
   other: the slowest one overruns its timeout and its panel is left empty. Capping concurrency
   per venue makes the queue visible instead of making the last request fail. */
const PER_HOST=3;
const hosts=new Map();
function hs(host){ let h=hosts.get(host); if(!h){ h={active:0,q:[],fails:0,coolUntil:0,status:0,reason:''}; hosts.set(host,h); } return h; }
function hostOf(url){ try{ return new URL(url).host; }catch(e){ return 'unknown'; } }
function pump(host){
  const h=hs(host);
  while(h.active<PER_HOST&&h.q.length){ const job=h.q.shift(); h.active++; job(); }
}
function schedule(host,run){
  return new Promise((resolve,reject)=>{
    const h=hs(host);
    h.q.push(()=>{ Promise.resolve().then(run).then(resolve,reject).finally(()=>{ h.active--; pump(host); }); });
    pump(host);
  });
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const jitter=ms=>Math.round(ms*(0.75+Math.random()*0.5));

function fail(host,status,reason){
  const e=new Error(reason||('HTTP '+status));
  e.host=host; e.status=status; e.reason=reason||('HTTP '+status);
  return e;
}
export function hostHealth(){ return [...hosts].map(([host,h])=>({host,fails:h.fails,coolUntil:h.coolUntil,status:h.status,reason:h.reason})); }
export function reasonOf(e){
  if(!e) return '';
  const host=(e.host||'').replace(/^www\./,'').toUpperCase();
  const why=e.status?('HTTP '+e.status):(e.reason||'NO ANSWER');
  return (host?host+' · ':'')+why;
}

export function getJSON(url,{ttl=5000,timeout=20000,retry=1}={}){
  url=deaden(url);
  const host=hostOf(url);
  const now=Date.now();
  const hit=cache.get(url);
  if(hit&&now-hit.at<ttl) return Promise.resolve(hit.data);
  if(inflight.has(url)) return inflight.get(url);
  const p=(async()=>{
    let lastErr=null;
    for(let attempt=0;attempt<=retry;attempt++){
      const h=hs(host);
      /* a venue that just told us to slow down is not asked again until its window is over */
      if(h.coolUntil>Date.now()) await sleep(Math.min(h.coolUntil-Date.now(),3000));
      let ctl=null,to=null;
      try{
        // cache:'no-store' matters: without it the browser revalidates its cached copy and OKX takes
        // 13-14s to answer instead of 2s, which starved every feed and raised the SLOW banner.
        const res=await schedule(host,()=>{
          ctl=new AbortController();
          to=setTimeout(()=>ctl.abort(),timeout);
          return fetch(url,{signal:ctl.signal,cache:'no-store',headers:{accept:'application/json,text/plain,*/*'}});
        });
        clearTimeout(to);
        const hh=hs(host);
        if(!res.ok){
          const ra=Math.max(0,+(res.headers.get('retry-after')||0));
          hh.status=res.status; hh.reason='HTTP '+res.status;
          if(res.status===429||res.status===503||res.status===403){
            hh.fails++;
            hh.coolUntil=Date.now()+(ra>0?ra:Math.min(60,4*Math.pow(2,hh.fails)))*1000;
          }
          throw fail(host,res.status,'HTTP '+res.status+(ra?' · retry-after '+ra+'s':''));
        }
        const data=await res.json();
        hh.fails=0; hh.coolUntil=0; hh.status=200; hh.reason='';
        cache.set(url,{at:Date.now(),data});
        return data;
      }catch(e){
        if(to) clearTimeout(to);
        const hh=hs(host);
        if(!e||!e.host){
          hh.fails++;
          const why=(e&&e.name==='AbortError')?('no answer in '+(timeout/1000)+'s'):String((e&&e.message)||e);
          lastErr=fail(host,0,why);
          hh.reason=lastErr.reason;
        }else lastErr=e;
        if(attempt<retry) await sleep(300+jitter(400*Math.pow(2,attempt)));
      }
    }
    // serve stale rather than fail when we have it
    if(hit) return hit.data;
    throw lastErr;
  })();
  inflight.set(url,p);
  p.finally(()=>inflight.delete(url)).catch(()=>{});
  return p;
}
export function cached(url){ const h=cache.get(url); return h?h.data:null; }
