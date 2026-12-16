// The asset registry: one answer to "what is this asset, and what can the terminal actually do
// with it". Every asset in crypto can be listed, searched and priced — CoinGecko's free list covers
// roughly fifteen thousand of them in a single call. A live chart and order book cannot: venues only
// serve the pairs they list. So this file keeps both facts and never lets one stand in for the other.
//
// Cost discipline: CoinGecko's free tier is about 30 calls a minute with a monthly cap, so nothing
// here is polled. The coin list is kept for a day, the market snapshot for three hours, and the venue
// listing sets for six hours, all in localStorage. A refresh only happens when a record has expired.
import { getJSON } from './net.js?v=144';
import { lsGet, lsSet } from './util.js?v=144';

const CG='https://api.coingecko.com/api/v3';
const KEYS={list:'ks.reg.list.v1',markets:'ks.reg.markets.v2',venues:'ks.reg.venues.v1'};
const LIST_TTL=24*3600*1000;
const MK_TTL=3*3600*1000;
const VEN_TTL=6*3600*1000;
const PAGES=8;                 // 8 x 250 = the top 2000 by market cap

function fresh(rec,ttl){ return !!(rec&&rec.at&&(Date.now()-rec.at)<ttl); }

export async function loadList(){
  const rec=lsGet(KEYS.list,null);
  if(fresh(rec,LIST_TTL)) return rec;
  const arr=await getJSON(CG+'/coins/list',{ttl:6*3600*1000,timeout:25000});
  if(!Array.isArray(arr)||!arr.length) throw new Error('CoinGecko coin list returned nothing');
  const rows=arr.map(a=>[a.id,String(a.symbol||'').toLowerCase(),a.name]);
  const out={at:Date.now(),rows};
  lsSet(KEYS.list,out);
  return out;
}

export async function loadMarkets(onProgress){
  const rec=lsGet(KEYS.markets,null);
  if(fresh(rec,MK_TTL)) return rec;
  const rows=[];                 // [coin id, SYMBOL, price, mcap, rank, chg24]
  let pages=0, failed=0;
  for(let p=1;p<=PAGES;p++){
    try{
      const d=await getJSON(`${CG}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${p}`,{ttl:3*3600*1000,timeout:25000});
      if(!Array.isArray(d)||!d.length) break;
      for(const r of d){
        rows.push([r.id, String(r.symbol||'').toUpperCase(), r.current_price, r.market_cap, r.market_cap_rank, r.price_change_percentage_24h]);
      }
      pages++;
      if(onProgress) onProgress(pages,PAGES);
      if(d.length<250) break;
    }catch(e){ failed++; break; }
  }
  if(!rows.length){
    if(rec) return rec;                        // stale beats nothing, and the screen shows its age
    throw new Error('CoinGecko markets returned nothing'+(failed?' (rate limited)':''));
  }
  const out={at:Date.now(),rows};
  lsSet(KEYS.markets,out);
  return out;
}

/* which venues list an asset for real trading, read from each venue's own instrument list */
export async function loadVenues(){
  const rec=lsGet(KEYS.venues,null);
  if(fresh(rec,VEN_TTL)) return rec;
  const out={at:Date.now(),okx:[],gate:[],bitget:[]};
  try{
    const d=await getJSON('https://www.okx.com/api/v5/public/instruments?instType=SPOT',{ttl:6*3600*1000,timeout:20000});
    out.okx=[...new Set((d.data||[]).filter(r=>String(r.instId||'').endsWith('-USDT')).map(r=>r.instId.slice(0,-5)))];
  }catch(e){ if(rec) out.okx=rec.okx||[]; }
  try{
    const d=await getJSON('https://api.gateio.ws/api/v4/spot/currency_pairs',{ttl:6*3600*1000,timeout:20000});
    out.gate=[...new Set((Array.isArray(d)?d:[]).filter(p=>p.quote==='USDT'&&p.trade_status==='tradable').map(p=>String(p.base||'')))];
  }catch(e){ if(rec) out.gate=rec.gate||[]; }
  try{
    const d=await getJSON('https://api.bitget.com/api/v2/spot/public/symbols',{ttl:6*3600*1000,timeout:20000});
    out.bitget=[...new Set((d.data||[]).filter(s=>s.quoteCoin==='USDT').map(s=>String(s.baseCoin||'')))];
  }catch(e){ if(rec) out.bitget=rec.bitget||[]; }
  if(!out.okx.length&&!out.gate.length&&!out.bitget.length){
    if(rec) return rec;
    throw new Error('no venue listing list returned');
  }
  lsSet(KEYS.venues,out);
  return out;
}

/* one assembled index: symbol -> [{id,name,price,mcap,rank,chg,okx,gate,bitget}]
   A symbol is NOT unique in crypto: dozens of tokens share a ticker, so every lookup returns a list
   and the caller must show the choices rather than take the first one. */
export async function build(onProgress){
  const [listR,mkR,venR]=await Promise.allSettled([loadList(),loadMarkets(onProgress),loadVenues()]);
  const list=listR.status==='fulfilled'?listR.value:null;
  const mk=mkR.status==='fulfilled'?mkR.value:null;
  const ven=venR.status==='fulfilled'?venR.value:null;
  /* keyed by coin id. A ticker is not an identity: 20 different tokens use "BTC", and joining on the
     ticker handed every one of them bitcoin's price, market cap and rank. */
  const priceById=new Map();
  if(mk) for(const r of mk.rows) priceById.set(r[0],{sym:r[1],price:r[2],mcap:r[3],rank:r[4],chg:r[5]});
  const okx=new Set(ven?ven.okx:[]), gate=new Set(ven?ven.gate:[]), bit=new Set(ven?ven.bitget:[]);
  const bySym=new Map();
  const add=(sym,entry)=>{
    const S=String(sym||'').toUpperCase();
    if(!S) return;
    if(!bySym.has(S)) bySym.set(S,[]);
    bySym.get(S).push(entry);
  };
  if(list){
    for(const [id,sym,name] of list.rows){
      const S=sym.toUpperCase();
      const p=priceById.get(id);
      add(S,{id,sym:S,name:name||id,price:p?p.price:null,mcap:p?p.mcap:null,rank:p?p.rank:null,chg:p?p.chg:null,
        okx:okx.has(S),gate:gate.has(S),bitget:bit.has(S)});
    }
  }else if(mk){
    for(const r of mk.rows){
      const S=r[1]||'';
      add(S,{id:r[0],sym:S,name:S,price:r[2],mcap:r[3],rank:r[4],chg:r[5],
        okx:okx.has(S),gate:gate.has(S),bitget:bit.has(S)});
    }
  }
  /* when a ticker is shared, the market-cap leader has to be first: it is the one a trader means.
     Everything else that shares the ticker is flagged, because a venue lists a TICKER, not a coin:
     an OKX BTC-USDT pair is bitcoin, and it is not evidence that "batcat" is tradable anywhere. */
  for(const [s,arr] of bySym){
    arr.sort((a,b)=>(a.rank==null?1e9:a.rank)-(b.rank==null?1e9:b.rank));
    arr.forEach((a,i)=>{ a.shared=arr.length>1; a.leader=i===0; });
    bySym.set(s,arr);
  }
  return {
    bySym,
    total:list?list.rows.length:(mk?mk.rows.length:0),
    priced:mk?mk.rows.length:0,
    venues:{okx:okx.size,gate:gate.size,bitget:bit.size},
    at:{list:list?list.at:0,markets:mk?mk.at:0,venues:ven?ven.at:0},
    errors:[listR.status==='rejected'?('coin list: '+(listR.reason&&listR.reason.message)):null,
            mkR.status==='rejected'?('markets: '+(mkR.reason&&mkR.reason.message)):null,
            venR.status==='rejected'?('venues: '+(venR.reason&&venR.reason.message)):null].filter(Boolean)
  };
}

/* what the terminal can do with one asset, stated as a fact rather than inferred by the reader */
export function coverage(a){
  /* a shared ticker that is not the leader cannot claim venue coverage: the pair behind the ticker
     belongs to the leader, and saying otherwise is how a wrong asset gets charted. */
  if(a.shared&&!a.leader){
    return {venues:[],candles:false,book:false,priceOnly:true,shared:true};
  }
  const depthVenues=[];
  if(a.okx) depthVenues.push('OKX');
  if(a.gate) depthVenues.push('Gate');
  if(a.bitget) depthVenues.push('Bitget');
  return {
    venues:depthVenues,
    candles:!!a.okx,                 // the chart engine reads OKX candles only
    book:!!a.okx,                    // the ladder reads OKX's book; DEPTH ACROSS VENUES adds Gate and Bitget
    priceOnly:!a.okx
  };
}

/* Resolve one ticker to the coin it belongs to, through the same index the ASSETS screen uses.
   Returns null when the registry has never been built and cannot be built now, so a caller can
   choose to show nothing rather than something plausible. */
export async function identify(sym){
  const S=String(sym||'').toUpperCase();
  if(!S) return null;
  let index=null;
  try{ index=await build(); }catch(e){ return null; }
  const arr=index.bySym.get(S);
  if(!arr||!arr.length) return null;
  return arr[0];
}

export function search(index,q,limit=60){
  const Q=String(q||'').trim().toUpperCase();
  if(!Q) return [];
  const out=[];
  for(const [sym,arr] of index.bySym){
    for(const a of arr){
      let score=-1;
      if(sym===Q) score=1000;
      else if(sym.startsWith(Q)) score=800-sym.length;
      else if(String(a.name||'').toUpperCase()===Q) score=700;
      else if(String(a.name||'').toUpperCase().startsWith(Q)) score=600;
      else if(String(a.name||'').toUpperCase().includes(Q)) score=400;
      if(score<0) continue;
      out.push({...a,score:score-(a.rank?Math.min(a.rank,300):300)});
    }
  }
  out.sort((a,b)=>b.score-a.score);
  return out.slice(0,limit);
}

/* the leaderboard the screen opens on: priced assets, best rank first */
export function top(index,limit=80){
  const out=[];
  for(const arr of index.bySym.values()) for(const a of arr) if(a.rank) out.push(a);
  out.sort((a,b)=>a.rank-b.rank);
  return out.slice(0,limit);
}
