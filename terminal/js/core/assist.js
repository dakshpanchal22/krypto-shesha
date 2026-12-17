// ASK: the terminal's assistant. Two lanes, and it never blurs them.
//
// DATA lane   — the question is about a number the terminal holds (price, move, funding, basis,
//               open interest, breadth, volume, news, macro). The answer is assembled from the same
//               live feed objects the panels draw from, every figure comes from one of them, and the
//               answer carries the panel name and the age of the feed it came from.
// GENERAL lane — the question is not about this terminal's data: a greeting, a definition, the time,
//               the weather. The answer is marked GENERAL, and when a live number is added as an
//               example it is marked as live underneath it.
//
// There is no language model in this build, so the general lane answers only what it can answer
// exactly (definitions, time, weather from Open-Meteo, capability questions). Anything outside that
// gets an honest "I cannot answer that here" instead of a plausible sentence, because a terminal
// that guesses is worse than one that says nothing. Nothing here can place an order.
import { get, lastUpdate } from './feeds.js?v=144';
import { okxCandles } from '../data/venues.js?v=193';
import { getJSON } from './net.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, fmtSpread } from './util.js?v=144';

const NAMES={
  bitcoin:'BTC',btc:'BTC',ethereum:'ETH',ether:'ETH',eth:'ETH',solana:'SOL',sol:'SOL',ripple:'XRP',xrp:'XRP',
  dogecoin:'DOGE',doge:'DOGE',cardano:'ADA',ada:'ADA',bnb:'BNB',binancecoin:'BNB',chainlink:'LINK',link:'LINK',
  avalanche:'AVAX',avax:'AVAX',polkadot:'DOT',dot:'DOT',litecoin:'LTC',ltc:'LTC',tron:'TRX',trx:'TRX',
  sui:'SUI',near:'NEAR',aptos:'APT',apt:'APT',toncoin:'TON',ton:'TON',pepe:'PEPE',shiba:'SHIB',shib:'SHIB',
  uniswap:'UNI',uni:'UNI',stellar:'XLM',xlm:'XLM',cosmos:'ATOM',atom:'ATOM',filecoin:'FIL',fil:'FIL',
  arbitrum:'ARB',arb:'ARB',optimism:'OP',polygon:'MATIC',matic:'MATIC',hedera:'HBAR',hbar:'HBAR',
  icp:'ICP',kaspa:'KAS',kas:'KAS',ethereumclassic:'ETC',etc:'ETC',aave:'AAVE',maker:'MKR',curve:'CRV'
};

/* definitions the terminal can state exactly. Kept short on purpose: a definition it cannot state
   precisely is worse than no definition. */
const GLOSSARY=[
  {re:/\bwhat is (a )?(perp|perpetual|perpetual future)\b|^define perp/,
   term:'PERPETUAL FUTURE',
   def:'A futures contract with no expiry date. Instead of settling, it charges a funding payment every few hours between longs and shorts, which is what keeps its price next to spot.'},
  {re:/\bwhat is funding\b|^define funding|funding rate mean/,
   term:'FUNDING RATE',
   def:'The payment a perpetual future charges between longs and shorts at each settlement, set by the venue from the perp\'s premium or discount to the index. Positive funding means longs pay shorts, so holding a long costs money; negative means shorts pay longs.'},
  {re:/\bwhat is (the )?basis\b|^define basis/,
   term:'BASIS',
   def:'The gap between a derivative\'s price and the spot price of the same asset, usually quoted in percent or basis points. Positive basis means the derivative trades above spot (contango); negative means below (backwardation).'},
  {re:/\bwhat is open interest\b|\boi\b mean|^define open interest/,
   term:'OPEN INTEREST',
   def:'The total notional value of contracts currently open, not the volume traded. Volume counts activity; open interest counts exposure that is still live. It rises when new positions open and falls when they close.'},
  {re:/\bwhat is (the )?spread\b|^define spread/,
   term:'BID-ASK SPREAD',
   def:'The difference between the best bid and the best ask. It is the immediate cost of crossing the book, quoted in basis points here because on liquid pairs a percentage would round to zero.'},
  {re:/\bwhat is slippage\b/,
   term:'SLIPPAGE',
   def:'The difference between the price you expected and the price you got, caused by the book moving or by your order eating through levels. It grows with size and shrinks with depth.'},
  {re:/\bwhat is vwap\b/,
   term:'VWAP',
   def:'Volume-weighted average price: the average price of every trade in a period, weighted by size. It is the price a passive execution is usually measured against.'},
  {re:/\bwhat is (a )?liquidation\b|what are liquidations/,
   term:'LIQUIDATION',
   def:'A forced close of a leveraged position when its margin runs out. Liquidations print as real trades in the market, which is why they show up on the tape as unusually large aggressive fills.'},
  {re:/\bwhat is dominance\b/,
   term:'DOMINANCE',
   def:'An asset\'s share of total crypto market capitalisation. Bitcoin dominance falling usually means capital is rotating into smaller assets, not that bitcoin is falling.'},
  {re:/\bwhat is (the )?fear (and|&) greed\b/,
   term:'FEAR AND GREED INDEX',
   def:'A 0-100 sentiment index published by alternative.me from volatility, momentum, volume, dominance and social data. Low readings mean fear, high readings mean greed; it is one vendor\'s opinion, not a measurement of positioning.'},
  {re:/\bwhat is (a )?candle|what is a wick|what is ohlc/,
   term:'CANDLE',
   def:'One bar of price history: open, high, low and close for a fixed interval. The body spans open to close, the wicks span the extremes. A long lower wick means price fell and was bought back inside the bar.'},
  {re:/\bwhat is (a )?maker|what is (a )?taker|maker fee/,
   term:'MAKER AND TAKER',
   def:'A maker rests an order in the book and is paid a rebate or a lower fee; a taker crosses the spread and pays more. Every venue here quotes both, and the difference is the first cost any strategy has to clear.'}
];

const WMO={
  0:'clear sky',1:'mainly clear',2:'partly cloudy',3:'overcast',45:'fog',48:'freezing fog',
  51:'light drizzle',53:'drizzle',55:'heavy drizzle',56:'freezing drizzle',57:'heavy freezing drizzle',
  61:'light rain',63:'rain',65:'heavy rain',66:'freezing rain',67:'heavy freezing rain',
  71:'light snow',73:'snow',75:'heavy snow',77:'snow grains',
  80:'light rain showers',81:'rain showers',82:'violent rain showers',85:'snow showers',86:'heavy snow showers',
  95:'thunderstorm',96:'thunderstorm with hail',99:'thunderstorm with heavy hail'
};

function num(v){ return typeof v==='number'&&isFinite(v); }

export function universe(){
  const spot=get('spot')||[], swaps=get('swaps')||[];
  const fund=get('funding')||new Map(), oi=get('oi')||new Map();
  const m=new Map();
  for(const r of spot){
    if(r.cls&&r.cls!=='crypto') continue;
    m.set(r.sym,{sym:r.sym,last:r.last,chg:r.chg,high:r.high,low:r.low,vol:r.vol,bid:r.bid,ask:r.ask,spot:true});
  }
  for(const r of swaps){
    if(r.cls&&r.cls!=='crypto') continue;
    const cur=m.get(r.sym)||{sym:r.sym};
    cur.perp=true; cur.swVol=r.vol; cur.swapLast=r.last;
    if(!num(cur.last)){ cur.last=r.last; cur.chg=r.chg; }
    m.set(r.sym,cur);
  }
  for(const [s,v] of fund){ const cur=m.get(s); if(cur&&v&&num(v.rate)){ cur.rate=v.rate; cur.ivl=num(v.ivl)&&v.ivl>0?v.ivl:8; cur.next=v.next||0; } }
  for(const [s,v] of oi){ const cur=m.get(s); if(cur&&num(v)) cur.oi=v; }
  return [...m.values()].filter(r=>num(r.last)&&r.last>0);
}

function age(name){
  const at=lastUpdate(name);
  if(!at) return '';
  const s=Math.round((Date.now()-at)/1000);
  return s<90?`${s}s ago`:`${Math.round(s/60)}m ago`;
}
function feedNote(names){
  const parts=names.filter(n=>lastUpdate(n)).map(n=>`${n.toUpperCase()} ${age(n)}`);
  return parts.length?`live · ${parts.join(' · ')}`:'waiting for the feed';
}
/* which panel the number is drawn on, so the reader can go and check it */
function panelOf(names){
  const map={spot:'MARKETS (F2) / SECURITY (F3)',swaps:'DERIVATIVES (F6)',funding:'DERIVATIVES (F6)',oi:'DERIVATIVES (F6)',
    news:'NEWS (F8)',global:'MACRO (F12)',fng:'MACRO (F12)',fees:'MACRO (F12)',mempool:'MACRO (F12)',
    chains:'DEFI (F11)',llamatotal:'DEFI (F11)',cgtop:'MACRO (F12)'};
  const out=[...new Set(names.filter(n=>lastUpdate(n)).map(n=>map[n]).filter(Boolean))];
  return out.join(' · ');
}

function symbolsIn(q,U){
  const words=String(q).toLowerCase().match(/[a-z0-9]+/g)||[];
  const found=[];
  const have=new Set(U.map(r=>r.sym));
  for(const w of words){
    const mapped=NAMES[w];
    if(mapped&&have.has(mapped)){ if(!found.includes(mapped)) found.push(mapped); continue; }
    const up=w.toUpperCase();
    if(have.has(up)){ if(!found.includes(up)) found.push(up); }
  }
  return found;
}

function px(r){ return fmtPrice(r.last); }
function row(k,v,cls){ return {k,v,cls:cls||''}; }
function data(o){ return {...o,lane:'data'}; }
function general(o){ return {...o,lane:'general'}; }

/* ---------- general lane helpers ---------- */

async function weatherLookup(q){
  // "weather in X", "what is the weather in X", "X weather", "temperature in X"
  let m=/\b(?:weather|temperature|forecast|rain|hot|cold)\b[^a-z]*(?:in|at|for)\s+([a-z][a-z\s.'-]{1,40})/i.exec(q);
  if(!m) m=/\bin\s+([a-z][a-z\s.'-]{1,40})\s*(?:weather|forecast|temperature)\b/i.exec(q);
  const city=m?m[1].replace(/\b(?:today|tomorrow|now|please|right now)\b/gi,'').replace(/[?.!]/g,'').trim():'';
  if(!city){
    return general({title:'WEATHER',text:'Name a city and I will read the current weather from Open-Meteo, which needs no key: try "weather in Jamnagar".',
      rows:[row('example','weather in Mumbai'),row('example','weather in London')],
      note:'general · Open-Meteo forecast API',prov:'Open-Meteo (free, no key)'});
  }
  try{
    const g=await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,{ttl:86400000,timeout:8000});
    const p=(g.results||[])[0];
    if(!p){
      return general({title:'WEATHER',text:`I could not find a place called "${city}" in Open-Meteo's geocoder, so I will not guess at a temperature for it.`,
        rows:[row('looked for',city)],note:'general · Open-Meteo geocoder',prov:'Open-Meteo (free, no key)'});
    }
    const place=[p.name,p.admin1,p.country].filter(Boolean).join(', ');
    const f=await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}`
      +'&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m'
      +'&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1',{ttl:600000,timeout:8000});
    const c=f.current||{}, d=(f.daily||{});
    const desc=WMO[c.weather_code]||'conditions not in the code table';
    const tMax=num((d.temperature_2m_max||[])[0])?(d.temperature_2m_max||[])[0]:NaN;
    const tMin=num((d.temperature_2m_min||[])[0])?(d.temperature_2m_min||[])[0]:NaN;
    const rain=num((d.precipitation_probability_max||[])[0])?(d.precipitation_probability_max||[])[0]:NaN;
    return general({title:`WEATHER · ${place.toUpperCase()}`,
      text:`It is ${num(c.temperature_2m)?c.temperature_2m.toFixed(1)+'°C':'—'} in ${place}, ${desc}${num(c.apparent_temperature)?`, feels like ${c.apparent_temperature.toFixed(1)}°C`:''}${num(tMax)&&num(tMin)?`; today runs ${tMin.toFixed(0)}°C to ${tMax.toFixed(0)}°C`:''}${num(rain)?` with a ${rain.toFixed(0)}% chance of precipitation`:''}. Read from Open-Meteo just now; it is a forecast model, not a station reading.`,
      rows:[row('temperature',num(c.temperature_2m)?c.temperature_2m.toFixed(1)+'°C':'—'),
            row('feels like',num(c.apparent_temperature)?c.apparent_temperature.toFixed(1)+'°C':'—'),
            row('humidity',num(c.relative_humidity_2m)?c.relative_humidity_2m.toFixed(0)+'%':'—'),
            row('wind',num(c.wind_speed_10m)?c.wind_speed_10m.toFixed(0)+' km/h':'—'),
            row('today',num(tMax)&&num(tMin)?`${tMin.toFixed(0)}°C – ${tMax.toFixed(0)}°C`:'—'),
            row('rain chance',num(rain)?rain.toFixed(0)+'%':'—')],
      note:'general · Open-Meteo, no key, no cost',prov:'Open-Meteo forecast API'});
  }catch(e){
    return general({title:'WEATHER',text:`The weather lookup did not answer (${(e&&e.message)||'no response'}). I will not fill in a temperature I did not read.`,
      rows:[],note:'general · Open-Meteo',prov:'Open-Meteo (failed)'});
  }
}

/* ---------- the summary: every figure from a feed, nothing invented ---------- */
function pearson(a,b){
  const n=Math.min(a.length,b.length);
  if(n<8) return NaN;
  let sa=0,sb=0;
  for(let i=0;i<n;i++){ sa+=a[i]; sb+=b[i]; }
  const ma=sa/n, mb=sb/n;
  let num2=0,da=0,db=0;
  for(let i=0;i<n;i++){ const x=a[i]-ma, y=b[i]-mb; num2+=x*y; da+=x*x; db+=y*y; }
  return (da>0&&db>0)?num2/Math.sqrt(da*db):NaN;
}
/* hourly-return correlation against ETH and SOL, the same measure and window F6 draws. If either
   series will not load, the sentence is left out rather than half-written. */
async function correlation(sym){
  if(sym==='BTC') return null;
  try{
    const [a,b]=await Promise.all([okxCandles(`${sym}-USDT`,'1h',72),okxCandles('BTC-USDT','1h',72)]);
    if(a.length<10||b.length<10) return null;
    const ra=a.slice(1).map((x,i)=>Math.log(x.c/a[i].c)), rb=b.slice(1).map((x,i)=>Math.log(x.c/b[i].c));
    const c=pearson(ra,rb);
    return isFinite(c)?{c,n:Math.min(ra.length,rb.length)}:null;
  }catch(e){ return null; }
}
async function summarise(sym,U){
  const r=U.find(x=>x.sym===sym);
  if(!r) return null;
  const basis=num(r.swapLast)&&num(r.last)?(r.swapLast/r.last-1)*100:NaN;
  const ivl=num(r.ivl)&&r.ivl>0?r.ivl:8;
  const ann=num(r.rate)?r.rate*(24/ivl)*365*100:NaN;
  const news=get('news')||[];
  const nameWords=[sym.toLowerCase()];
  for(const [k,v] of Object.entries(NAMES)) if(v===sym&&k.length>3) nameWords.push(k);
  const heads=news.filter(n=>{
    const t=String(n.title||'').toLowerCase();
    return nameWords.some(w=>t.includes(w));
  }).slice(0,2);
  const sent=[];
  sent.push(`${sym} is trading at ${px(r)}, ${fmtPct(r.chg)} over 24 hours${num(r.low)&&num(r.high)?`, inside a ${fmtPrice(r.low)}–${fmtPrice(r.high)} range`:''}.`);
  if(num(r.vol)) sent.push(`Spot quote volume is $${fmtCompact(r.vol)} on OKX.`);
  if(num(r.rate)) sent.push(`Perp funding is ${(r.rate*100).toFixed(4)}% per ${ivl}h (${ann.toFixed(0)}% a year, ${r.rate>0?'longs pay shorts':'shorts pay longs'}), with $${num(r.oi)?fmtCompact(r.oi):'—'} of open interest behind it.`);
  if(num(basis)) sent.push(`The perp trades ${basis>=0?'+':''}${basis.toFixed(3)}% versus spot.`);
  const corr=await correlation(sym);
  if(corr) sent.push(`Its hourly returns have run at ${corr.c.toFixed(2)} correlation to BTC over the last ${corr.n} hours.`);
  if(heads.length) sent.push(`On the wires: ${heads.map(h=>`"${h.title}" (${h.src})`).join(' and ')}.`);
  const rows=[row('last',px(r)),row('24h',fmtPct(r.chg),r.chg>=0?'up':'down')];
  if(num(r.low)&&num(r.high)) rows.push(row('24h range',`${fmtPrice(r.low)} – ${fmtPrice(r.high)}`));
  if(num(r.vol)) rows.push(row('spot volume',`$${fmtCompact(r.vol)}`));
  if(num(r.rate)) rows.push(row('funding',`${(r.rate*100).toFixed(4)}% / ${ivl}h · ${ann.toFixed(0)}%/yr`,r.rate>0?'up':'down'));
  if(num(r.oi)) rows.push(row('open interest',`$${fmtCompact(r.oi)}`));
  if(num(basis)) rows.push(row('perp vs spot',`${basis>=0?'+':''}${basis.toFixed(3)}%`,basis>=0?'up':'down'));
  if(corr) rows.push(row('corr to BTC',corr.c.toFixed(2)));
  return data({title:`SUMMARY · ${sym}`,text:sent.join(' '),rows,
    note:feedNote(['spot','swaps','funding','oi','news']),prov:panelOf(['spot','swaps','funding','oi','news'])});
}

/* ---------- the router ---------- */
export async function ask(question){
  const q=String(question||'').trim();
  const U=universe();
  const low=q.toLowerCase();
  const syms=symbolsIn(q,U);
  const one=syms[0];
  const by=s=>U.find(r=>r.sym===s);

  if(!q){
    return general({title:'ASK',text:'Ask about the market and I answer from the data on this screen, with the panel and the age of the feed. Ask something general — a greeting, a definition, the weather — and I answer it and mark it general. I will not guess at a number.',
      rows:[row('market','"what is BTC doing" · "top gainers" · "who pays the most funding"'),
            row('summary','"summarise BTC" · "brief me on ETH"'),
            row('general','"hello" · "what is funding" · "weather in Jamnagar"')],
      note:'',prov:''});
  }

  /* ---- general lane first, but only for questions that cannot be about our data ---- */
  if(/^(hi|hey|hello|yo|hola|namaste|good (morning|afternoon|evening|night)|sup|gm)\b[\s!.?]*$/i.test(low)){
    return general({title:'HELLO',text:'Hello. I am the terminal assistant. Ask me about the market and I will read it off the live feeds on this screen and tell you which panel it came from; ask me something general and I will answer it and label it general.',
      rows:[row('try','"what is BTC doing"'),row('try','"summarise BTC"'),row('try','"weather in Jamnagar"')],
      note:'general',prov:'no feed used'});
  }

  if(/\b(weather|temperature|forecast)\b/.test(low)||/\b(is it (hot|cold|raining)|will it rain)\b/.test(low)){
    return await weatherLookup(q);
  }

  if(/^(what|which) (is the )?(time|date)\b|\bwhat time is it\b|\btoday'?s date\b/.test(low)){
    const now=new Date();
    return general({title:'TIME',text:`This device reads ${now.toLocaleTimeString('en-GB')} on ${now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}, in the browser's own timezone. The header shows both IST and UTC from the same clock.`,
      rows:[row('local',now.toLocaleTimeString('en-GB')),row('UTC',now.toISOString().slice(11,19))],
      note:'general · the browser clock',prov:'this device'});
  }

  const gl=GLOSSARY.find(g=>g.re.test(low));
  if(gl){
    const r=one?by(one):null;
    const rows=[];
    let liveNote='';
    if(r){
      if(/FUNDING/.test(gl.term)&&num(r.rate)){ rows.push(row(`${r.sym} now`,`${(r.rate*100).toFixed(4)}% / ${num(r.ivl)&&r.ivl>0?r.ivl:8}h`,r.rate>=0?'up':'down')); liveNote='funding'; }
      if(/BASIS/.test(gl.term)&&num(r.swapLast)&&num(r.last)){ const b=(r.swapLast/r.last-1)*100; rows.push(row(`${r.sym} now`,`${b>=0?'+':''}${b.toFixed(3)}%`,b>=0?'up':'down')); liveNote='swaps'; }
      if(/OPEN INTEREST/.test(gl.term)&&num(r.oi)){ rows.push(row(`${r.sym} now`,`$${fmtCompact(r.oi)}`)); liveNote='oi'; }
      if(/SPREAD/.test(gl.term)&&num(r.bid)&&num(r.ask)){ rows.push(row(`${r.sym} now`,fmtSpread(r.bid,r.ask))); liveNote='spot'; }
    }
    return general({title:gl.term,text:gl.def+(rows.length?` The ${r.sym} line under this is live from the ${liveNote.toUpperCase()} feed, not part of the definition.`:''),
      rows,note:rows.length?`definition is general knowledge · ${feedNote([liveNote])}`:'general knowledge · no feed used',
      prov:rows.length?`definition: general · example: ${panelOf([liveNote])}`:'general knowledge'});
  }

  if(/^(help|what can you|how do i|what do you|who are you|what are you)/.test(low)){
    return general({title:'WHAT I CAN ANSWER',
      text:'Two lanes. Market questions are answered from the feeds already loaded on this screen, and each answer names the panel and how old the feed is, so you can check it without asking me. General questions — a greeting, a definition, the time, the weather — are answered and marked GENERAL. Anything outside those two lanes gets "I cannot answer that" rather than a guess, because this build has no language model behind it.',
      rows:[row('a contract','"what is BTC doing" · "ETH spread" · "SOL range"'),
            row('the market','"top gainers" · "biggest volume" · "who pays the most funding" · "is the market green"'),
            row('summary','"summarise BTC" · "brief me on ETH"'),
            row('macro','"market cap" · "fear and greed" · "bitcoin dominance"'),
            row('news','"what is the news on ETH"'),
            row('general','"hello" · "what is basis" · "what time is it" · "weather in Mumbai"')],
      note:'',prov:''});
  }

  /* ---- data lane ---- */
  if(!U.length && !get('news')){
    return data({title:'NOTHING LOADED YET',text:'The market feeds have not returned yet, so there is no honest number to give you. The panels will fill in a few seconds; ask again then.',
      rows:[],note:feedNote(['spot','swaps']),prov:''});
  }

  if(/summar|brief me|tell me about|overview of|round ?up/.test(low)){
    const target=one||'BTC';
    const s=await summarise(target,U);
    if(s) return s;
    return data({title:'SUMMARY',text:`I have no loaded row for ${target}, so I will not summarise it.`,rows:[],note:feedNote(['spot','swaps']),prov:''});
  }

  if(/\bnews\b|headline|what'?s happening|wires/.test(low)){
    const news=get('news')||[];
    if(!news.length) return data({title:'NEWS',text:'The news feed has not returned yet.',rows:[],note:feedNote(['news']),prov:''});
    const words=one?[one.toLowerCase()]:[];
    const list=(words.length?news.filter(n=>String(n.title).toLowerCase().includes(words[0])):news).slice(0,5);
    if(!list.length) return data({title:'NEWS',text:`The wires have nothing on ${one} in the last batch of headlines.`,rows:[],note:feedNote(['news']),prov:panelOf(['news'])});
    const mins=n=>Math.round((Date.now()-n.ts)/60000);
    return data({title:`NEWS${one?' · '+one:''}`,text:`The latest ${list.length} headline${list.length===1?'':'s'} from the three wires the terminal polls, newest first. These are headlines as the wire published them; the terminal does not write the story.`,
      rows:list.map(n=>row(n.src,`${n.title.slice(0,90)}${n.title.length>90?'…':''} · ${mins(n)}m`)),
      note:feedNote(['news']),prov:panelOf(['news'])});
  }

  if(/market ?cap|dominance|fear|greed|sentiment|total value|macro/.test(low)){
    const g=get('global'), f=get('fng');
    if(!g&&!f) return data({title:'MACRO',text:'The macro feeds have not returned yet.',rows:[],note:feedNote(['global','fng']),prov:''});
    const rows=[];
    if(g){ rows.push(row('total market cap',`$${fmtCompact(g.mcap)}`,g.chg24>=0?'up':'down'),row('24h',fmtPct(g.chg24),g.chg24>=0?'up':'down'),
      row('BTC dominance',g.btcDom.toFixed(1)+'%'),row('ETH dominance',g.ethDom.toFixed(1)+'%')); }
    if(f){ rows.push(row('fear and greed',`${f.value} · ${f.label}`,f.value>=50?'up':'down')); }
    const t=[];
    if(g) t.push(`Crypto is worth $${fmtCompact(g.mcap)} in total, ${fmtPct(g.chg24)} over 24 hours, with bitcoin at ${g.btcDom.toFixed(1)}% dominance and ethereum at ${g.ethDom.toFixed(1)}%.`);
    if(f) t.push(`The fear and greed index reads ${f.value} (${f.label}).`);
    return data({title:'MACRO',text:t.join(' '),rows,note:feedNote(['global','fng']),prov:panelOf(['global','fng'])});
  }

  if(/compare|versus|\bvs\b|against/.test(low)&&syms.length>=2){
    const a=by(syms[0]), b=by(syms[1]);
    return data({title:`${syms[0]} vs ${syms[1]}`,
      text:`${syms[0]} is ${fmtPct(a.chg)} over 24h at ${px(a)}; ${syms[1]} is ${fmtPct(b.chg)} at ${px(b)}. The 24h change spread between them is ${(a.chg-b.chg).toFixed(2)} points, ${a.chg>b.chg?syms[0]:syms[1]} the stronger.`,
      rows:[row(syms[0],`${px(a)}  ${fmtPct(a.chg)}`,a.chg>=0?'up':'down'),
            row(syms[1],`${px(b)}  ${fmtPct(b.chg)}`,b.chg>=0?'up':'down'),
            row('quote volume',`${syms[0]} $${fmtCompact(a.vol||0)} · ${syms[1]} $${fmtCompact(b.vol||0)}`),
            row('open interest',`${syms[0]} ${num(a.oi)?'$'+fmtCompact(a.oi):'—'} · ${syms[1]} ${num(b.oi)?'$'+fmtCompact(b.oi):'—'}`)],
      note:feedNote(['spot','swaps','oi']),prov:panelOf(['spot','swaps','oi'])});
  }

  if(/basis|perp.*spot|spot.*perp/.test(low)&&one){
    const r=by(one);
    if(!num(r.swapLast)||!num(r.last)) return data({title:`${r.sym} BASIS`,text:`I need both the spot and the perp quote for ${r.sym} and only one has loaded, so there is no basis to report.`,rows:[],note:feedNote(['spot','swaps']),prov:''});
    const b=(r.swapLast/r.last-1)*100;
    return data({title:`${r.sym} BASIS`,
      text:`${r.sym} spot is ${fmtPrice(r.last)} and the USDT perp is ${fmtPrice(r.swapLast)}, a basis of ${b>=0?'+':''}${b.toFixed(3)}% (${(b*100).toFixed(1)} bp): the perp trades ${b>=0?'above':'below'} spot. Positive basis with positive funding is the usual pair.`,
      rows:[row('spot',fmtPrice(r.last)),row('perp',fmtPrice(r.swapLast)),row('basis',`${b>=0?'+':''}${b.toFixed(3)}%`,b>=0?'up':'down'),
            ...(num(r.rate)?[row('funding',`${(r.rate*100).toFixed(4)}% / ${num(r.ivl)&&r.ivl>0?r.ivl:8}h`,r.rate>=0?'up':'down')]:[])],
      note:feedNote(['spot','swaps','funding']),prov:panelOf(['spot','swaps','funding'])});
  }

  if(/spread/.test(low)){
    const r=one?by(one):null;
    if(!r) return data({title:'SPREAD',text:'Name a contract and I will give its spread from the live book quote. Example: "spread on ETH".',rows:[],note:feedNote(['spot']),prov:''});
    return data({title:`${r.sym} SPREAD`,
      text:`${r.sym} is bid ${num(r.bid)?fmtPrice(r.bid):'—'} and offered at ${num(r.ask)?fmtPrice(r.ask):'—'}, a spread of ${num(r.bid)&&num(r.ask)?fmtSpread(r.bid,r.ask):'—'} on a last print of ${px(r)}.`,
      rows:[row('bid',num(r.bid)?fmtPrice(r.bid):'—','up'),row('ask',num(r.ask)?fmtPrice(r.ask):'—','down'),
            row('last',px(r)),row('24h',fmtPct(r.chg),r.chg>=0?'up':'down')],
      note:feedNote(['spot']),prov:panelOf(['spot'])});
  }

  if(/range|volatil|high and low|highs and lows/.test(low)&&one){
    const r=by(one);
    const pct=num(r.high)&&num(r.low)&&r.low>0?(r.high/r.low-1)*100:NaN;
    return data({title:`${r.sym} 24H RANGE`,
      text:`${r.sym} has traded between ${num(r.low)?fmtPrice(r.low):'—'} and ${num(r.high)?fmtPrice(r.high):'—'} in the last 24 hours, a ${num(pct)?pct.toFixed(2)+'%':'—'} range, and sits ${num(pct)&&num(r.high)&&r.high>r.low?(((r.last-r.low)/(r.high-r.low))*100).toFixed(0):'—'}% of the way up that range.`,
      rows:[row('high',num(r.high)?fmtPrice(r.high):'—','up'),row('last',px(r)),row('low',num(r.low)?fmtPrice(r.low):'—','down'),
            row('range',num(pct)?pct.toFixed(2)+'%':'—')],
      note:feedNote(['spot']),prov:panelOf(['spot'])});
  }

  if(/funding/.test(low)){
    const withF=U.filter(r=>num(r.rate));
    if(!withF.length) return data({title:'FUNDING',text:'The funding feed has not returned yet, so there is no honest funding number to give.',rows:[],note:feedNote(['funding']),prov:''});
    /* a named contract is answered on its own terms first: "what is BTC funding" must not come back
       with a market-wide list, and a symbol it has no print for must say so rather than fall through */
    const named=one?by(one):null;
    if(named){
      if(!num(named.rate)) return data({title:`${named.sym} FUNDING`,
        text:`${named.sym} has no funding print in the feed this page is showing, so I will not give you a rate for it. The DERIVATIVES screen will show it if the venue publishes one.`,
        rows:[],note:feedNote(['funding']),prov:panelOf(['funding'])});
      const ivl=num(named.ivl)&&named.ivl>0?named.ivl:8;
      const ann=named.rate*(24/ivl)*365*100;
      const liquid=withF.filter(x=>(x.oi||0)>=1e6);
      const ranked=[...liquid].sort((a,b)=>b.rate-a.rate);
      const rank=ranked.findIndex(x=>x.sym===named.sym)+1;
      const when=named.next&&named.next>Date.now()?` The next settlement is in ${Math.floor((named.next-Date.now())/3600000)}h ${String(Math.round(((named.next-Date.now())%3600000)/60000)).padStart(2,'0')}m.`:'';
      return data({title:`${named.sym} FUNDING`,
        text:`${named.sym} perp funding is ${(named.rate*100).toFixed(4)}% per ${ivl}h, which is ${ann.toFixed(1)}% a year. ${named.rate>0?'Longs pay shorts, so holding a long costs money.':'Shorts pay longs, so holding a long is paid.'}${when}${rank?` Of the ${ranked.length} liquid perps with a print it ranks ${rank} by rate.`:''} This is Bitget's print; F6 shows the same contract across OKX, Gate and Bitget.`,
        rows:[row('rate',`${(named.rate*100).toFixed(4)}% / ${ivl}h`,named.rate>=0?'up':'down'),
              row('annualised',`${ann.toFixed(1)}%`,ann>=0?'up':'down'),
              row('who pays',named.rate>0?'longs pay shorts':'shorts pay longs'),
              ...(num(named.oi)?[row('open interest',`$${fmtCompact(named.oi)}`)]:[]),
              ...(rank?[row('rank by rate',`${rank} of ${ranked.length} liquid perps`)]:[])],
        note:feedNote(['funding','oi']),prov:panelOf(['funding','oi'])});
    }
    const liquid=withF.filter(x=>(x.oi||0)>=1e6);
    const pool=liquid.length>=5?liquid:withF;
    const sorted=[...pool].sort((a,b)=>b.rate-a.rate);
    const top=sorted.slice(0,4), bottom=sorted.slice(-3).reverse();
    const ivlOf=r=>(num(r.ivl)&&r.ivl>0?r.ivl:8);
    const ann=r=>(r.rate*(24/ivlOf(r))*365*100);
    return data({title:'FUNDING · WHO PAYS',
      text:`${top[0].sym} carries the highest funding at ${(top[0].rate*100).toFixed(4)}% per ${ivlOf(top[0])}h (${ann(top[0]).toFixed(0)}% a year, longs pay shorts). ${bottom[0].sym} is the most negative at ${(bottom[0].rate*100).toFixed(4)}% per ${ivlOf(bottom[0])}h (${ann(bottom[0]).toFixed(0)}% a year, shorts pay longs). Each rate is per that contract's own settlement, which runs every ${[...new Set(withF.map(ivlOf))].sort((a,b)=>a-b).join('/')}h across the ${withF.length} contracts with a print; ${sorted.filter(r=>r.rate>0).length} are positive${liquid.length>=5?' (ranked among contracts with at least $1M open interest, so a dust contract cannot lead)':''}. This is Bitget's print; F6 breaks the selected contract out across OKX, Gate and Bitget.`,
      rows:[...top.map(r=>row(r.sym,`${(r.rate*100).toFixed(4)}%/${ivlOf(r)}h · ${ann(r).toFixed(0)}%/yr`,r.rate>0?'up':'down')),
            ...bottom.filter(r=>!top.includes(r)).map(r=>row(r.sym,`${(r.rate*100).toFixed(4)}%/${ivlOf(r)}h · ${ann(r).toFixed(0)}%/yr`,r.rate>0?'up':'down'))],
      note:feedNote(['funding','spot']),prov:panelOf(['funding','spot'])});
  }

  if(/open interest|\boi\b/.test(low)){
    const withOi=U.filter(r=>num(r.oi)&&r.oi>0).sort((a,b)=>b.oi-a.oi);
    if(!withOi.length) return data({title:'OPEN INTEREST',text:'The open-interest feed has not returned yet.',rows:[],note:feedNote(['oi']),prov:''});
    const total=withOi.reduce((s,r)=>s+r.oi,0);
    return data({title:'OPEN INTEREST LEADERS',
      text:`${withOi[0].sym} holds the largest open interest at $${fmtCompact(withOi[0].oi)}, ${(withOi[0].oi/total*100).toFixed(1)}% of the $${fmtCompact(total)} across ${withOi.length} perpetuals reporting.`,
      rows:withOi.slice(0,5).map(r=>row(r.sym,`$${fmtCompact(r.oi)} · ${(r.oi/total*100).toFixed(1)}%`)),
      note:feedNote(['oi','swaps']),prov:panelOf(['oi','swaps'])});
  }

  if(/gainer|best|top perform|up the most|rising|moon|winning/.test(low)){
    const list=U.filter(r=>num(r.chg)&&(r.vol||0)>=1e6).sort((a,b)=>b.chg-a.chg).slice(0,5);
    if(!list.length) return data({title:'GAINERS',text:'Not enough of the market has loaded to rank movers yet.',rows:[],note:feedNote(['spot','swaps']),prov:''});
    return data({title:'TOP GAINERS · 24H',
      text:`${list[0].sym} leads the liquid pairs at ${fmtPct(list[0].chg)} on $${fmtCompact(list[0].vol||0)} of quote volume. These are the five strongest of ${U.length} contracts, ignoring anything under $1M traded so dust does not win.`,
      rows:list.map(r=>row(r.sym,`${fmtPct(r.chg)}  ${px(r)}  $${fmtCompact(r.vol||0)}`,'up')),
      note:feedNote(['spot','swaps']),prov:panelOf(['spot','swaps'])});
  }

  if(/loser|worst|down the most|falling|dropping|dump|bleeding/.test(low)){
    const list=U.filter(r=>num(r.chg)&&(r.vol||0)>=1e6).sort((a,b)=>a.chg-b.chg).slice(0,5);
    if(!list.length) return data({title:'LOSERS',text:'Not enough of the market has loaded to rank movers yet.',rows:[],note:feedNote(['spot','swaps']),prov:''});
    return data({title:'WORST PERFORMERS · 24H',
      text:`${list[0].sym} is the weakest liquid pair at ${fmtPct(list[0].chg)} on $${fmtCompact(list[0].vol||0)}. Five weakest of ${U.length} contracts, again ignoring anything under $1M traded.`,
      rows:list.map(r=>row(r.sym,`${fmtPct(r.chg)}  ${px(r)}  $${fmtCompact(r.vol||0)}`,'down')),
      note:feedNote(['spot','swaps']),prov:panelOf(['spot','swaps'])});
  }

  if(/volume|most traded|liquid|busiest/.test(low)){
    const list=[...U].filter(r=>num(r.vol)).sort((a,b)=>b.vol-a.vol).slice(0,5);
    if(!list.length) return data({title:'VOLUME',text:'The spot feed has not returned yet.',rows:[],note:feedNote(['spot']),prov:''});
    const total=U.reduce((s,r)=>s+(r.vol||0),0);
    return data({title:'MOST TRADED · 24H',
      text:`${list[0].sym} is the busiest pair at $${fmtCompact(list[0].vol)} of quote volume, ${(list[0].vol/total*100).toFixed(1)}% of the $${fmtCompact(total)} traded across the ${U.length} contracts loaded here.`,
      rows:list.map(r=>row(r.sym,`$${fmtCompact(r.vol)}  ${fmtPct(r.chg)}`,r.chg>=0?'up':'down')),
      note:feedNote(['spot','swaps']),prov:panelOf(['spot','swaps'])});
  }

  if(/breadth|how many|advanc|declin|market wide|green|red|risk on|risk off|what'?s moving|moving/.test(low)){
    const c=U.filter(r=>num(r.chg));
    if(!c.length) return data({title:'BREADTH',text:'The spot feed has not returned yet.',rows:[],note:feedNote(['spot']),prov:''});
    const up=c.filter(r=>r.chg>0), down=c.filter(r=>r.chg<0);
    const avg=c.reduce((s,r)=>s+r.chg,0)/c.length;
    return data({title:'MARKET BREADTH',
      text:`Of ${c.length} contracts, ${up.length} are up and ${down.length} are down, with an average 24h change of ${fmtPct(avg)}. That is ${up.length/(up.length+down.length)>0.6?'a broad advance':up.length/(up.length+down.length)<0.4?'a broad decline':'a mixed tape'}.`,
      rows:[row('advancing',String(up.length),'up'),row('declining',String(down.length),'down'),
            row('average change',fmtPct(avg),avg>=0?'up':'down'),
            row('strongest',`${c.slice().sort((a,b)=>b.chg-a.chg)[0].sym} ${fmtPct(c.slice().sort((a,b)=>b.chg-a.chg)[0].chg)}`),
            row('weakest',`${c.slice().sort((a,b)=>a.chg-b.chg)[0].sym} ${fmtPct(c.slice().sort((a,b)=>a.chg-b.chg)[0].chg)}`)],
      note:feedNote(['spot','swaps']),prov:panelOf(['spot','swaps'])});
  }

  if(one){
    const r=by(one);
    const extras=[];
    if(num(r.rate)) extras.push(`funding ${(r.rate*100).toFixed(4)}% per ${num(r.ivl)&&r.ivl>0?r.ivl:8}h`);
    if(num(r.oi)) extras.push(`$${fmtCompact(r.oi)} open interest`);
    if(num(r.bid)&&num(r.ask)) extras.push(`spread ${fmtSpread(r.bid,r.ask)}`);
    return data({title:`${r.sym}`,
      text:`${r.sym} is ${fmtPct(r.chg)} over 24 hours at ${px(r)}${num(r.high)&&num(r.low)?`, between ${fmtPrice(r.low)} and ${fmtPrice(r.high)}`:''}, on $${fmtCompact(r.vol||0)} of quote volume${extras.length?'; '+extras.join(', '):''}.`,
      rows:[row('last',px(r)),row('24h',fmtPct(r.chg),r.chg>=0?'up':'down'),
            row('24h high',num(r.high)?fmtPrice(r.high):'—'),row('24h low',num(r.low)?fmtPrice(r.low):'—'),
            row('quote volume',`$${fmtCompact(r.vol||0)}`),
            ...(num(r.rate)?[row('funding',`${(r.rate*100).toFixed(4)}% / ${num(r.ivl)&&r.ivl>0?r.ivl:8}h`,r.rate>=0?'up':'down')]:[]),
            ...(num(r.oi)?[row('open interest',`$${fmtCompact(r.oi)}`)]:[])],
      note:feedNote(['spot','swaps','funding','oi']),prov:panelOf(['spot','swaps','funding','oi'])});
  }

  /* ---- neither lane: say so, and say why ---- */
  return {lane:'none',title:'NOT SOMETHING I CAN ANSWER HERE',
    text:'This build has no language model in it, so I can answer two kinds of question exactly: anything about the numbers the terminal is showing, and a small set of general ones (greetings, definitions, the time, the weather). Everything else I will not guess at, because a plausible sentence with no source behind it is the one thing this terminal is not allowed to produce.',
    rows:[row('market','"what is BTC doing" · "top gainers" · "market cap"'),
          row('summary','"summarise BTC"'),
          row('general','"what is funding" · "weather in Jamnagar"'),
          row('why not more','open-ended general questions need a model call, which this build does not make')],
    note:'',prov:''};
}
