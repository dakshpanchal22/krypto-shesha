// Adapters: every function returns normalized plain objects. All endpoints are public
// and CORS-enabled, so the terminal talks to exchanges straight from the browser.
import { getJSON } from '../core/net.js?v=144';
import { normalizeSymbol } from '../core/util.js?v=144';

const OKX='https://www.okx.com';
const GATE='https://api.gateio.ws/api/v4';
const BITGET='https://api.bitget.com/api/v2';
const COINBASE='https://api.exchange.coinbase.com';
const KRAKEN='https://api.kraken.com/0/public';
const DERIBIT='https://www.deribit.com/api/v2/public';
const LLAMA='https://api.llama.fi';
const CG='https://api.coingecko.com/api/v3';

/* ---------- OKX: the primary book ---------- */
/* OKX lists tokenised equities and commodities beside crypto. instCategory tells them apart:
   1 crypto, 3 tokenised equity, 4 tokenised commodity. XRP starts with X and XAUT is gold, so a
   name prefix cannot decide this. */
/* The asset-class tag for every instrument OKX lists is two calls and about two megabytes, and the
   in-memory cache that made that acceptable only lives as long as the page. Every reload paid it
   again, on a phone, before the first panel could paint. The answer barely changes - a new tokenised
   equity appears now and then - so it is kept in local storage for a day. The network call stays as
   the fallback for a browser that has no storage, a private window, or a stale entry. */
const CAT_KEY='ks.okxcats.v1', CAT_MAX=86400000;
export async function okxCategories(){
  try{
    const raw=localStorage.getItem(CAT_KEY);
    if(raw){
      const o=JSON.parse(raw);
      if(o&&o.at&&Date.now()-o.at<CAT_MAX&&Array.isArray(o.e)){
        const m=new Map();
        for(const pair of o.e) m.set(pair[0],pair[1]);
        if(m.size) return m;
      }
    }
  }catch(e){ /* storage refused: fall through to the network */ }
  const [sp,sw]=await Promise.all([
    getJSON(OKX+'/api/v5/public/instruments?instType=SPOT',{ttl:3600000,timeout:8000}),
    getJSON(OKX+'/api/v5/public/instruments?instType=SWAP',{ttl:3600000,timeout:8000}).catch(()=>({data:[]}))
  ]);
  const m=new Map();
  for(const r of [...(sp.data||[]),...(sw.data||[])]){
    const c=+r.instCategory;
    m.set(r.instId, c===3?'equity':c===4?'commodity':'crypto');
  }
  try{ if(m.size) localStorage.setItem(CAT_KEY, JSON.stringify({at:Date.now(),e:[...m]})); }catch(e){ /* quota or private mode */ }
  return m;
}
export async function okxSpot(){
  // the asset-class tag and the tickers are independent: awaiting them one after the other made the
  // first paint wait on 385KB of tickers and then 1.9MB of instrument lists, which overran the
  // 9s "slow feed" check on a cold load. Both now start together.
  const [d,cats]=await Promise.all([
    getJSON(OKX+'/api/v5/market/tickers?instType=SPOT',{ttl:15000,timeout:10000}),
    okxCategories().catch(()=>new Map())
  ]);
  const out=[];
  for(const r of d.data||[]){
    if(!r.instId.endsWith('-USDT')) continue;
    const last=+r.last, open=+r.open24h;
    if(!isFinite(last)||last<=0) continue;
    out.push({
      sym:r.instId.slice(0,-5), inst:r.instId, venue:'OKX',
      last, open, high:+r.high24h, low:+r.low24h,
      vol:+(r.volCcy24h||0), bid:+r.bidPx, ask:+r.askPx, cls:cats.get(r.instId)||'crypto',
      chg:open>0?(last/open-1)*100:0, ts:+r.ts
    });
  }
  return out;
}

const BARS={ '1m':'1m','5m':'5m','15m':'15m','1h':'1H','4h':'4H','1d':'1D' };
export async function okxCandles(inst,bar='1h',limit=300){
  const b=BARS[bar]||'1H';
  const d=await getJSON(`${OKX}/api/v5/market/candles?instId=${inst}&bar=${b}&limit=${limit}`,{ttl:15000});
  return (d.data||[]).map(r=>({t:+r[0],o:+r[1],h:+r[2],l:+r[3],c:+r[4],v:+r[5]})).reverse();
}
export async function okxBook(inst,sz=40){
  const d=await getJSON(`${OKX}/api/v5/market/books?instId=${inst}&sz=${sz}`,{ttl:1200});
  const o=(d.data||[])[0]||{bids:[],asks:[]};
  const norm=a=>a.map(r=>({px:+r[0],sz:+r[1],orders:+r[3]||0}));
  return {bids:norm(o.bids),asks:norm(o.asks),ts:+o.ts||Date.now()};
}
export async function okxTradesAll(inst,limit=500){
  const d=await getJSON(`${OKX}/api/v5/market/trades?instId=${inst}&limit=${limit}`,{ttl:2500});
  return (d.data||[]).map(r=>({px:+r.px,sz:+r.sz,side:r.side,ts:+r.ts}));
}
export async function okxTrades(inst,limit=50){
  const d=await getJSON(`${OKX}/api/v5/market/trades?instId=${inst}&limit=${limit}`,{ttl:900});
  return (d.data||[]).map(r=>({px:+r.px,sz:+r.sz,side:r.side,ts:+r.ts}));
}
export async function okxSwaps(){
  const [d,cats]=await Promise.all([
    getJSON(OKX+'/api/v5/market/tickers?instType=SWAP',{ttl:20000,timeout:10000}),
    okxCategories().catch(()=>new Map())
  ]);
  const out=[];
  for(const r of d.data||[]){
    if(!r.instId.endsWith('-USDT-SWAP')) continue;
    const last=+r.last, open=+r.open24h;
    /* OKX reports SWAP volCcy24h in the base coin, not in USDT: value it at the last price.
       SPOT volCcy24h is already quote (USDT), which is why the two cannot be added as they are. */
    out.push({sym:r.instId.replace('-USDT-SWAP',''), inst:r.instId, last, chg:open>0?(last/open-1)*100:0, high:+r.high24h, low:+r.low24h, vol:+(r.volCcy24h||0)*last, cls:cats.get(r.instId)||'crypto'});
  }
  return out;
}
export async function okxFundingHistory(inst,limit=100){
  const d=await getJSON(`${OKX}/api/v5/public/funding-rate-history?instId=${inst}&limit=${limit}`,{ttl:300000});
  return (d.data||[]).map(r=>({t:+r.fundingTime,rate:+r.fundingRate,realized:+(r.realizedRate||r.fundingRate)})).sort((a,b)=>a.t-b.t);
}
export async function okxOpenInterest(){
  const d=await getJSON(OKX+'/api/v5/public/open-interest?instType=SWAP',{ttl:60000});
  const m=new Map();
  for(const r of d.data||[]){
    if(!r.instId.endsWith('-USDT-SWAP')) continue;
    m.set(r.instId.replace('-USDT-SWAP',''), +(r.oiUsd||0));
  }
  return m;
}
/* OPEN INTEREST OVER TIME, not just its size now. A rising OI with a rising price is new money
   taking the trade; the same price move on falling OI is positions being closed. The table above
   shows the current snapshot per contract and cannot say which of those is happening.
   Scope, stated because it is easy to conflate: OKX's statistics endpoint reports ALL of OKX's BTC
   contracts together (USDT-margined and coin-margined), while the table's Open interest column is
   the USDT swap alone. They are different measurements and the panel labels this one as all
   contracts rather than letting the two numbers sit there looking like one. */
export async function okxOiHistory(ccy='BTC',period='1H',limit=48){
  const d=await getJSON(`${OKX}/api/v5/rubik/stat/contracts/open-interest-volume?ccy=${ccy}&period=${period}`,{ttl:300000});
  const rows=(d.data||[]).map(r=>({t:+r[0],oi:+r[1],vol:+r[2]})).filter(r=>r.t>0&&r.oi>0);
  rows.sort((a,b)=>a.t-b.t);
  return rows.slice(-limit);
}
export async function okxFunding(inst){
  const d=await getJSON(`${OKX}/api/v5/public/funding-rate?instId=${inst}`,{ttl:60000});
  const r=(d.data||[])[0];
  if(!r) return null;
  const gap=(+r.nextFundingTime-+r.fundingTime)/3600000;
  return {rate:+r.fundingRate, next:+r.nextFundingTime, premium:+(r.premium||0), venue:'OKX', ivl:gap>0?Math.round(gap):8};
}

/* ---------- other venues: cross-check ---------- */
export async function gateTicker(sym){
  const pair=sym+'_USDT';
  const d=await getJSON(`${GATE}/spot/tickers?currency_pair=${pair}`,{ttl:6000});
  const r=Array.isArray(d)?d[0]:null; if(!r) return null;
  return {venue:'Gate', last:+r.last, bid:+r.highest_bid, ask:+r.lowest_ask, chg:+r.change_percentage, vol:+(r.quote_volume||0)};
}
export async function gateContract(sym){
  try{
    const r=await getJSON(`${GATE}/futures/usdt/contracts/${sym}_USDT`,{ttl:60000});
    return {venue:'Gate', rate:+(r.funding_rate||0), mark:+r.mark_price, index:+r.index_price, oi:+r.position_size||0};
  }catch(e){ return null; }
}
export async function bitgetTicker(sym){
  const d=await getJSON(`${BITGET}/spot/market/tickers?symbol=${sym}USDT`,{ttl:6000});
  const r=(d.data||[])[0]; if(!r) return null;
  const last=+r.lastPr, open=+r.open;
  return {venue:'Bitget', last, bid:+r.bidPr, ask:+r.askPr, chg:open>0?(last/open-1)*100:0, vol:+(r.quoteVolume||0)};
}
export async function bitgetFundingAll(){
  const d=await getJSON(`${BITGET}/mix/market/current-fund-rate?productType=USDT-FUTURES`,{ttl:60000});
  const m=new Map();
  for(const r of d.data||[]) m.set(r.symbol.replace(/USDT$/,''),{rate:+r.fundingRate, next:+r.nextUpdate, venue:'Bitget', ivl:+(r.fundingRateInterval||8)});
  return m;
}
export async function coinbaseTicker(sym){
  try{
    const [t,s]=await Promise.all([
      getJSON(`${COINBASE}/products/${sym}-USD/ticker`,{ttl:6000}),
      getJSON(`${COINBASE}/products/${sym}-USD/stats`,{ttl:60000})
    ]);
    const last=+t.price, open=+s.open;
    return {venue:'Coinbase', last, bid:+t.bid, ask:+t.ask, chg:open>0?(last/open-1)*100:0, vol:+(s.volume||0)*last};
  }catch(e){ return null; }
}
const KRAKEN_ALIAS={BTC:'XBT',DOGE:'XDG'};
export async function krakenTicker(sym){
  try{
    const p=(KRAKEN_ALIAS[sym]||sym)+'USD';
    const d=await getJSON(`${KRAKEN}/Ticker?pair=${p}`,{ttl:6000});
    const r=d.result?Object.values(d.result)[0]:null; if(!r) return null;
    const last=+r.c[0], open=+r.o;
    return {venue:'Kraken', last, bid:+r.b[0], ask:+r.a[0], chg:open>0?(last/open-1)*100:0, vol:+(r.v[1]||0)*last};
  }catch(e){ return null; }
}
export async function venuesFor(sym){
  const safe=p=>p.then(v=>v||null).catch(()=>null);   /* one venue being down must not blank the panel */
  const res=await Promise.all([safe(gateTicker(sym)),safe(bitgetTicker(sym)),safe(coinbaseTicker(sym)),safe(krakenTicker(sym))]);
  return res.filter(Boolean);
}

/* ---------- top of book per venue: the size behind the print ----------
   venuesFor() answers "what is the last price on each venue", which is not the same question as
   "where would I actually trade". This returns each venue's visible book so the caller can walk it
   for a fixed notional. Every venue returns its own level order, so the levels are sorted here:
   asks ascending, bids descending, whatever the venue thought. A venue that fails returns null
   rather than an empty book, so "no answer" never renders as "no liquidity". */
function normLevels(rows){
  const out=[];
  for(const r of rows||[]){
    const px=+(r&&r[0]), sz=+(r&&r[1]);
    if(px>0&&sz>0) out.push([px,sz]);
  }
  return out;
}
export async function venueBooks(sym){
  const pair=sym+'_USDT', up=sym+'USDT', cb=sym+'-USD', kr=(KRAKEN_ALIAS[sym]||sym)+'USD';
  const one=async(venue,fn)=>{
    try{
      const b=await fn(); if(!b) return null;
      const asks=normLevels(b[0]).sort((a,c)=>a[0]-c[0]);
      const bids=normLevels(b[1]).sort((a,c)=>c[0]-a[0]);
      if(!asks.length&&!bids.length) return null;
      return {venue,asks,bids};
    }catch(e){ return null; }
  };
  const res=await Promise.all([
    one('OKX',async()=>{ const b=await okxBook(sym+'-USDT',20); return [b.asks.map(r=>[r.px,r.sz]),b.bids.map(r=>[r.px,r.sz])]; }),
    one('Gate',async()=>{ const d=await getJSON(`${GATE}/spot/order_book?currency_pair=${pair}&limit=20`,{ttl:5000}); return [d.asks,d.bids]; }),
    one('Bitget',async()=>{ const d=await getJSON(`${BITGET}/spot/market/orderbook?symbol=${up}&type=step0&limit=20`,{ttl:5000}); const b=(d&&d.data)||{}; return [b.asks,b.bids]; }),
    one('Coinbase',async()=>{ const d=await getJSON(`${COINBASE}/products/${cb}/book?level=2`,{ttl:5000}); return [d.asks,d.bids]; }),
    one('Kraken',async()=>{ const d=await getJSON(`${KRAKEN}/Depth?pair=${kr}&count=20`,{ttl:5000}); const r=d&&d.result?Object.values(d.result)[0]:null; return r?[r.asks,r.bids]:null; })
  ]);
  return res.filter(Boolean);
}

/* ---------- aggressive flow per venue: who was the taker ----------
   Each venue reports the taker side of every print, so "buy" means a market buy lifted an offer and
   "sell" means a market sell hit a bid. That is the only side a tape can prove. Shapes differ per
   venue, so everything is normalised to {px, sz, side, ts} here and nothing downstream has to know
   which exchange it came from. A venue that fails returns null, never an empty list: "no answer" and
   "no trades" are different facts and the panel prints them differently. */
export async function venueTrades(sym, limit=100){
  const pair=sym+'_USDT', up=sym+'USDT', cb=sym+'-USD', kr=(KRAKEN_ALIAS[sym]||sym)+'USD';
  const keep=rows=>{
    const out=[];
    for(const r of rows||[]){
      if(r&&r.px>0&&r.sz>0&&(r.side==='buy'||r.side==='sell')&&r.ts>0) out.push(r);
    }
    return out;
  };
  const one=async(venue,fn)=>{
    try{ const rows=keep(await fn()); return rows.length?{venue,trades:rows}:null; }catch(e){ return null; }
  };
  const res=await Promise.all([
    one('Gate',async()=>{
      const d=await getJSON(`${GATE}/spot/trades?currency_pair=${pair}&limit=${limit}`,{ttl:4000});
      return (Array.isArray(d)?d:[]).map(r=>({px:+r.price,sz:+r.amount,side:r.side,ts:Math.round(+r.create_time_ms||+r.create_time*1000)}));
    }),
    one('Coinbase',async()=>{
      const d=await getJSON(`${COINBASE}/products/${cb}/trades?limit=${limit}`,{ttl:4000});
      return (Array.isArray(d)?d:[]).map(r=>({px:+r.price,sz:+r.size,side:r.side,ts:Date.parse(r.time)||0}));
    }),
    one('Kraken',async()=>{
      const d=await getJSON(`${KRAKEN}/Trades?pair=${kr}&count=${limit}`,{ttl:4000});
      const r=d&&d.result?Object.values(d.result)[0]:null;
      return (Array.isArray(r)?r:[]).map(x=>({px:+x[0],sz:+x[1],side:x[3]==='b'?'buy':'sell',ts:Math.round(+x[2]*1000)}));
    })
  ]);
  return res.filter(Boolean);
}

export async function gateMultipliers(){
  const d=await getJSON(`${GATE}/futures/usdt/contracts`,{ttl:3600000});
  const m={};
  for(const c of (Array.isArray(d)?d:[])) m[(c.name||'').replace('_USDT','')]=+c.quanto_multiplier||0;
  return m;
}
export async function gateLiquidations(limit=80){
  const [d,m]=await Promise.all([
    getJSON(`${GATE}/futures/usdt/liq_orders?limit=${limit}`,{ttl:20000}),
    gateMultipliers().catch(()=>({}))
  ]);
  // without the contract multipliers a liquidation size means nothing, so report the feed as
  // unavailable rather than filter every row out and show "no liquidations"
  if(!Object.keys(m).length) throw new Error('gate contract multipliers unavailable');
  return (Array.isArray(d)?d:[]).map(r=>{
    const sym=(r.contract||'').replace('_USDT','');
    const mult=m[sym]||0;
    const qty=Math.abs(+r.size||0)*mult;
    return { sym, qty, px:+r.fill_price, notional:qty*(+r.fill_price||0),
      side:(+r.order_size<0?'long':'short'), ts:(+r.time||0)*1000 };
  }).filter(r=>r.notional>0);
}

/* ---------- Deribit options ---------- */
const MONTHS={JAN:0,FEB:1,MAR:2,APR:3,MAY:4,JUN:5,JUL:6,AUG:7,SEP:8,OCT:9,NOV:10,DEC:11};
function parseDeribit(name){
  // BTC-26FEB27-82000-C
  const p=name.split('-'); if(p.length<4) return null;
  const exp=p[1], m=/^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(exp); if(!m) return null;
  const ms=Date.UTC(2000+ +m[3],MONTHS[m[2]],+m[1],8,0,0);
  return {cur:p[0], expMs:ms, strike:+p[2], type:p[3]==='C'?'C':'P'};
}
export async function deribitOptions(cur='BTC'){
  const [sum,idx]=await Promise.all([
    getJSON(`${DERIBIT}/get_book_summary_by_currency?currency=${cur}&kind=option`,{ttl:60000}),
    getJSON(`${DERIBIT}/get_index_price?index_name=${cur.toLowerCase()}_usd`,{ttl:15000})
  ]);
  const rows=[];
  for(const r of sum.result||[]){
    const p=parseDeribit(r.instrument_name); if(!p) continue;
    rows.push({...p, iv:r.mark_iv, oi:+(r.open_interest||0), mark:r.mark_price, vol:+(r.volume||0), underlying:+r.underlying_price||0});
  }
  const index=idx.result?+idx.result.index_price:0;
  return {index, rows, ts:Date.now()};
}

/* ---------- macro / on-chain / defi ---------- */
export async function cgGlobal(){
  const d=await getJSON(CG+'/global',{ttl:600000});
  const g=d.data||{};
  return {
    mcap:+(g.total_market_cap?.usd||0), vol:+(g.total_volume?.usd||0),
    btcDom:+(g.market_cap_percentage?.btc||0), ethDom:+(g.market_cap_percentage?.eth||0),
    chg24:+(g.market_cap_change_percentage_24h_usd||0), coins:+(g.active_cryptocurrencies||0)
  };
}
export async function cgTop(){
  const d=await getJSON(CG+'/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&sparkline=false',{ttl:600000});
  const m=new Map();
  for(const r of d||[]) m.set((r.symbol||'').toUpperCase(),{
    id:r.id, name:r.name, rank:r.market_cap_rank, mcap:r.market_cap, vol:r.total_volume,
    fdv:r.fully_diluted_valuation, supply:r.circulating_supply, maxSupply:r.max_supply,
    ath:r.ath, athChg:r.ath_change_percentage, chg7:r.price_change_percentage_7d_in_currency
  });
  return m;
}
export async function fng(){
  const d=await getJSON('https://api.alternative.me/fng/?limit=31',{ttl:1800000});
  const a=(d.data||[]).map(x=>({v:+x.value, label:x.value_classification, t:+x.timestamp*1000}));
  return {value:a[0]?.v, label:a[0]?.label, prev:a[1]?.v, history:a.slice().reverse()};
}
export async function mempool(){
  const d=await getJSON('https://mempool.space/api/mempool',{ttl:300000});
  return {count:d.count, vsize:d.vsize, fee:d.total_fee};
}
export async function btcFees(){
  const d=await getJSON('https://mempool.space/api/v1/fees/recommended',{ttl:300000});
  return {fast:d.fastestFee, half:d.halfHourFee, hour:d.hourFee, eco:d.economyFee};
}
export async function llamaChains(){
  const d=await getJSON(LLAMA+'/v2/chains',{ttl:600000});
  return (d||[]).filter(c=>c.tvl>0).map(c=>({name:c.name, tvl:c.tvl, sym:c.tokenSymbol})).sort((a,b)=>b.tvl-a.tvl);
}
export async function llamaTotal(){
  const d=await getJSON(LLAMA+'/v2/historicalChainTvl',{ttl:600000});
  return (d||[]).map(r=>({t:r.date*1000, v:r.tvl}));
}

/* ---------- news wires ---------- */
const FEEDS=[
  {name:'Cointelegraph', url:'https://cointelegraph.com/rss'},
  {name:'CoinDesk', url:'https://www.coindesk.com/arc/outboundfeeds/rss/'},
  {name:'Decrypt', url:'https://decrypt.co/feed'}
];
/* RSS bodies are HTML: strip the tags, keep the paragraph breaks, and decode the handful of entities
   the wires actually use. A paragraph break is information - without it the body arrives as one wall
   of text - so closing block tags become newlines before the tags come out. */
function cleanText(html){
  return String(html||'')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi,'\n\n')
    .replace(/<br\s*\/?>/gi,'\n')
    .replace(/<[^>]*>/g,'')
    .replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&#0?39;|&apos;/g,"'")
    .replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/[ \t]{2,}/g,' ').replace(/\n{3,}/g,'\n\n')
    .trim();
}

export async function news(){
  const lists=await Promise.all(FEEDS.map(async f=>{
    try{
      const d=await getJSON('https://api.rss2json.com/v1/api.json?count=20&rss_url='+encodeURIComponent(f.url),{ttl:300000,timeout:20000});
      return (d.items||[]).map(it=>{
        /* The wire sends two fields and they are not the same length: description is a teaser,
           content is the article as the feed carries it. The reader used to get 240 characters of
           the teaser and no way to tell a two-line summary from a full story. Both are cleaned here
           and the panel says how many characters the wire actually sent, so a short body reads as
           "the wire carried a summary" rather than as a page that failed to load the rest. */
        const teaser=cleanText(it.description);
        const full=cleanText(it.content)||teaser;
        return {
          src:f.name, title:it.title, link:it.link,
          ts:Date.parse(it.pubDate)||Date.now(),
          desc:teaser.slice(0,240),
          body:full.slice(0,6000),
          bodyChars:full.length,
        };
      });
    }catch(e){ return []; }
  }));
  return lists.flat().sort((a,b)=>b.ts-a.ts);
}
