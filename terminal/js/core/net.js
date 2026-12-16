// cached JSON fetch with in-flight dedupe, timeout and one retry
const cache=new Map();
const inflight=new Map();

// ?deadfeed=okx sends every request to that host to a dead address, so feed-failure
// handling can be proven instead of hoped for. No effect without the query param.
const DEAD=(()=>{ try{ const d=new URLSearchParams(location.search).get('deadfeed'); return d?d.split(',').map(x=>x.trim()).filter(Boolean):[]; }catch(e){ return []; } })();
function deaden(url){ for(const host of DEAD){ if(String(url).includes(host)) return 'https://dead-feed.invalid/'; } return url; }

export function getJSON(url,{ttl=5000,timeout=14000,retry=1}={}){
  url=deaden(url);
  const now=Date.now();
  const hit=cache.get(url);
  if(hit&&now-hit.at<ttl) return Promise.resolve(hit.data);
  if(inflight.has(url)) return inflight.get(url);
  const p=(async()=>{
    let lastErr;
    for(let attempt=0;attempt<=retry;attempt++){
      const ctl=new AbortController();
      const to=setTimeout(()=>ctl.abort(),timeout);
      try{
        // cache:'no-store' matters: without it the browser revalidates its cached copy and OKX takes
        // 13-14s to answer instead of 2s, which starved every feed and raised the SLOW banner.
        const res=await fetch(url,{signal:ctl.signal,cache:'no-store',headers:{accept:'application/json,text/plain,*/*'}});
        clearTimeout(to);
        if(!res.ok) throw new Error('HTTP '+res.status);
        const data=await res.json();
        cache.set(url,{at:Date.now(),data});
        return data;
      }catch(e){
        clearTimeout(to); lastErr=e;
        if(attempt<retry) await new Promise(r=>setTimeout(r,300+attempt*400));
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
