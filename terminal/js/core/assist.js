// ASK: plain-English questions answered from the feeds already loaded on this screen.
// No model call, no network request, nothing leaves the page. Every number printed here is
// read from the same live feed object the panels draw from, and the answer names that source.
import { get, lastUpdate } from './feeds.js?v=146';
import { fmtPrice, fmtPct, fmtCompact, fmtSpread } from './util.js?v=146';

const NAMES={
  bitcoin:'BTC',btc:'BTC',ethereum:'ETH',ether:'ETH',eth:'ETH',solana:'SOL',sol:'SOL',ripple:'XRP',xrp:'XRP',
  dogecoin:'DOGE',doge:'DOGE',cardano:'ADA',ada:'ADA',bnb:'BNB',binancecoin:'BNB',chainlink:'LINK',link:'LINK',
  avalanche:'AVAX',avax:'AVAX',polkadot:'DOT',dot:'DOT',litecoin:'LTC',ltc:'LTC',tron:'TRX',trx:'TRX',
  sui:'SUI',near:'NEAR',aptos:'APT',apt:'APT',toncoin:'TON',ton:'TON',pepe:'PEPE',shiba:'SHIB',shib:'SHIB',
  uniswap:'UNI',uni:'UNI',stellar:'XLM',xlm:'XLM',cosmos:'ATOM',atom:'ATOM',filecoin:'FIL',fil:'FIL',
  arbitrum:'ARB',arb:'ARB',optimism:'OP',polygon:'MATIC',matic:'MATIC',hedera:'HBAR',hbar:'HBAR',
  icp:'ICP',kaspa:'KAS',kas:'KAS',ethereumclassic:'ETC',etc:'ETC',aave:'AAVE',maker:'MKR',curve:'CRV'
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
    cur.perp=true; cur.swVol=r.vol;
    if(!num(cur.last)){ cur.last=r.last; cur.chg=r.chg; }
    m.set(r.sym,cur);
  }
  for(const [s,v] of fund){ const cur=m.get(s); if(cur&&v&&num(v.rate)){ cur.rate=v.rate; cur.ivl=num(v.ivl)&&v.ivl>0?v.ivl:8; } }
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

export function ask(question){
  const q=String(question||'').trim();
  const U=universe();
  const low=q.toLowerCase();
  const syms=symbolsIn(q,U);
  const one=syms[0];
  const by=s=>U.find(r=>r.sym===s);

  if(!q) return {title:'ASK',text:'Ask about anything on this screen. Try "what is BTC doing", "top gainers", "who pays the most funding", "is the market green", "spread on ETH".',rows:[],note:''};
  if(!U.length) return {title:'ASK',text:'No market data is loaded yet. The spot feed has not returned, so there is nothing honest to answer from. Try again in a few seconds.',rows:[],note:''};

  if(/^(help|what can you|how do i|what do you)/.test(low)){
    return {title:'WHAT I CAN ANSWER',
      text:'I answer from the data on this screen: one contract, the whole market, funding, open interest, volume, breadth and spreads. No model call is involved, so an answer is only as fresh as the feed named under it.',
      rows:[row('a contract','"what is BTC doing", "ETH spread", "SOL range"'),
            row('the market','"top gainers", "biggest volume", "who pays the most funding", "open interest leaders"'),
            row('the tape','"is the market green", "how many pairs are up", "what is moving"'),
            row('two contracts','"compare BTC and ETH"')],
      note:feedNote(['spot','swaps']),intent:'help'};
  }

  if(/compare|versus|\bvs\b|against/.test(low)&&syms.length>=2){
    const a=by(syms[0]), b=by(syms[1]);
    return {title:`${syms[0]} vs ${syms[1]}`,
      text:`${syms[0]} is ${fmtPct(a.chg)} over 24h at ${px(a)}; ${syms[1]} is ${fmtPct(b.chg)} at ${px(b)}. The 24h change spread between them is ${(a.chg-b.chg).toFixed(2)} points, ${a.chg>b.chg?syms[0]:syms[1]} the stronger.`,
      rows:[row(syms[0],`${px(a)}  ${fmtPct(a.chg)}`,a.chg>=0?'up':'down'),
            row(syms[1],`${px(b)}  ${fmtPct(b.chg)}`,b.chg>=0?'up':'down'),
            row('quote volume',`${syms[0]} $${fmtCompact(a.vol||0)} · ${syms[1]} $${fmtCompact(b.vol||0)}`),
            row('open interest',`${syms[0]} ${num(a.oi)?'$'+fmtCompact(a.oi):'—'} · ${syms[1]} ${num(b.oi)?'$'+fmtCompact(b.oi):'—'}`)],
      note:feedNote(['spot','swaps','oi']),intent:'compare'};
  }

  if(/spread/.test(low)){
    const r=one?by(one):null;
    if(!r) return {title:'SPREAD',text:'Name a contract and I will give its spread from the live book quote. Example: "spread on ETH".',rows:[],note:feedNote(['spot']),intent:'spread'};
    return {title:`${r.sym} SPREAD`,
      text:`${r.sym} is bid ${num(r.bid)?fmtPrice(r.bid):'—'} and offered at ${num(r.ask)?fmtPrice(r.ask):'—'}, a spread of ${num(r.bid)&&num(r.ask)?fmtSpread(r.bid,r.ask):'—'} on a last print of ${px(r)}.`,
      rows:[row('bid',num(r.bid)?fmtPrice(r.bid):'—','up'),row('ask',num(r.ask)?fmtPrice(r.ask):'—','down'),
            row('last',px(r)),row('24h',fmtPct(r.chg),r.chg>=0?'up':'down')],
      note:feedNote(['spot']),intent:'spread'};
  }

  if(/range|volatil|high and low|highs and lows/.test(low)&&one){
    const r=by(one);
    const pct=num(r.high)&&num(r.low)&&r.low>0?(r.high/r.low-1)*100:NaN;
    return {title:`${r.sym} 24H RANGE`,
      text:`${r.sym} has traded between ${num(r.low)?fmtPrice(r.low):'—'} and ${num(r.high)?fmtPrice(r.high):'—'} in the last 24 hours, a ${num(pct)?pct.toFixed(2)+'%':'—'} range, and sits ${num(pct)&&num(r.high)&&r.high>r.low?(((r.last-r.low)/(r.high-r.low))*100).toFixed(0):'—'}% of the way up that range.`,
      rows:[row('high',num(r.high)?fmtPrice(r.high):'—','up'),row('last',px(r)),row('low',num(r.low)?fmtPrice(r.low):'—','down'),
            row('range',num(pct)?pct.toFixed(2)+'%':'—')],
      note:feedNote(['spot']),intent:'range'};
  }

  if(/funding/.test(low)){
    const withF=U.filter(r=>num(r.rate));
    if(!withF.length) return {title:'FUNDING',text:'The funding feed has not returned yet, so there is no honest funding number to give.',rows:[],note:feedNote(['funding']),intent:'funding'};
    const sorted=[...withF].sort((a,b)=>b.rate-a.rate);
    const top=sorted.slice(0,4), bottom=sorted.slice(-3).reverse();
    const ivlOf=r=>(num(r.ivl)&&r.ivl>0?r.ivl:8);
    const ann=r=>(r.rate*(24/ivlOf(r))*365*100);
    return {title:'FUNDING · WHO PAYS',
      text:`${top[0].sym} carries the highest funding at ${(top[0].rate*100).toFixed(4)}% per ${ivlOf(top[0])}h (${ann(top[0]).toFixed(0)}% a year, longs pay shorts). ${bottom[0].sym} is the most negative at ${(bottom[0].rate*100).toFixed(4)}% per ${ivlOf(bottom[0])}h (${ann(bottom[0]).toFixed(0)}% a year, shorts pay longs). Each rate is per that contract's own settlement, which runs every ${[...new Set(withF.map(ivlOf))].sort((a,b)=>a-b).join('/')}h across the ${withF.length} contracts with a print; ${sorted.filter(r=>r.rate>0).length} are positive.`,
      rows:[...top.map(r=>row(r.sym,`${(r.rate*100).toFixed(4)}%/${ivlOf(r)}h · ${ann(r).toFixed(0)}%/yr`,r.rate>0?'up':'down')),
            ...bottom.filter(r=>!top.includes(r)).map(r=>row(r.sym,`${(r.rate*100).toFixed(4)}%/${ivlOf(r)}h · ${ann(r).toFixed(0)}%/yr`,r.rate>0?'up':'down'))],
      note:feedNote(['funding','spot']),intent:'funding'};
  }

  if(/open interest|\boi\b/.test(low)){
    const withOi=U.filter(r=>num(r.oi)&&r.oi>0).sort((a,b)=>b.oi-a.oi);
    if(!withOi.length) return {title:'OPEN INTEREST',text:'The open-interest feed has not returned yet.',rows:[],note:feedNote(['oi']),intent:'oi'};
    const total=withOi.reduce((s,r)=>s+r.oi,0);
    return {title:'OPEN INTEREST LEADERS',
      text:`${withOi[0].sym} holds the largest open interest at $${fmtCompact(withOi[0].oi)}, ${(withOi[0].oi/total*100).toFixed(1)}% of the $${fmtCompact(total)} across ${withOi.length} perpetuals reporting.`,
      rows:withOi.slice(0,5).map(r=>row(r.sym,`$${fmtCompact(r.oi)} · ${(r.oi/total*100).toFixed(1)}%`)),
      note:feedNote(['oi','swaps']),intent:'oi'};
  }

  if(/gainer|best|top perform|up the most|rising|moon|winning/.test(low)){
    const list=U.filter(r=>num(r.chg)&&(r.vol||0)>=1e6).sort((a,b)=>b.chg-a.chg).slice(0,5);
    return {title:'TOP GAINERS · 24H',
      text:`${list[0].sym} leads the liquid pairs at ${fmtPct(list[0].chg)} on $${fmtCompact(list[0].vol||0)} of quote volume. These are the five strongest of ${U.length} contracts, ignoring anything under $1M traded so dust does not win.`,
      rows:list.map(r=>row(r.sym,`${fmtPct(r.chg)}  ${px(r)}  $${fmtCompact(r.vol||0)}`,'up')),
      note:feedNote(['spot','swaps']),intent:'gainers'};
  }

  if(/loser|worst|down the most|falling|dropping|dump|bleeding/.test(low)){
    const list=U.filter(r=>num(r.chg)&&(r.vol||0)>=1e6).sort((a,b)=>a.chg-b.chg).slice(0,5);
    return {title:'WORST PERFORMERS · 24H',
      text:`${list[0].sym} is the weakest liquid pair at ${fmtPct(list[0].chg)} on $${fmtCompact(list[0].vol||0)}. Five weakest of ${U.length} contracts, again ignoring anything under $1M traded.`,
      rows:list.map(r=>row(r.sym,`${fmtPct(r.chg)}  ${px(r)}  $${fmtCompact(r.vol||0)}`,'down')),
      note:feedNote(['spot','swaps']),intent:'losers'};
  }

  if(/volume|most traded|liquid|busiest/.test(low)){
    const list=[...U].filter(r=>num(r.vol)).sort((a,b)=>b.vol-a.vol).slice(0,5);
    const total=U.reduce((s,r)=>s+(r.vol||0),0);
    return {title:'MOST TRADED · 24H',
      text:`${list[0].sym} is the busiest pair at $${fmtCompact(list[0].vol)} of quote volume, ${(list[0].vol/total*100).toFixed(1)}% of the $${fmtCompact(total)} traded across the ${U.length} contracts loaded here.`,
      rows:list.map(r=>row(r.sym,`$${fmtCompact(r.vol)}  ${fmtPct(r.chg)}`,r.chg>=0?'up':'down')),
      note:feedNote(['spot','swaps']),intent:'volume'};
  }

  if(/breadth|how many|advanc|declin|market wide|green|red|risk on|risk off/.test(low)){
    const c=U.filter(r=>num(r.chg));
    const up=c.filter(r=>r.chg>0), down=c.filter(r=>r.chg<0);
    const avg=c.reduce((s,r)=>s+r.chg,0)/c.length;
    return {title:'MARKET BREADTH',
      text:`Of ${c.length} contracts, ${up.length} are up and ${down.length} are down, with an average 24h change of ${fmtPct(avg)}. That is ${up.length/(up.length+down.length)>0.6?'a broad advance':up.length/(up.length+down.length)<0.4?'a broad decline':'a mixed tape'}.`,
      rows:[row('advancing',String(up.length),'up'),row('declining',String(down.length),'down'),
            row('average change',fmtPct(avg),avg>=0?'up':'down'),
            row('strongest',`${c.slice().sort((a,b)=>b.chg-a.chg)[0].sym} ${fmtPct(c.slice().sort((a,b)=>b.chg-a.chg)[0].chg)}`),
            row('weakest',`${c.slice().sort((a,b)=>a.chg-b.chg)[0].sym} ${fmtPct(c.slice().sort((a,b)=>a.chg-b.chg)[0].chg)}`)],
      note:feedNote(['spot','swaps']),intent:'breadth'};
  }

  if(one){
    const r=by(one);
    const extras=[];
    if(num(r.rate)) extras.push(`funding ${(r.rate*100).toFixed(4)}% per ${num(r.ivl)&&r.ivl>0?r.ivl:8}h`);
    if(num(r.oi)) extras.push(`$${fmtCompact(r.oi)} open interest`);
    if(num(r.bid)&&num(r.ask)) extras.push(`spread ${fmtSpread(r.bid,r.ask)}`);
    return {title:`${r.sym}`,
      text:`${r.sym} is ${fmtPct(r.chg)} over 24 hours at ${px(r)}${num(r.high)&&num(r.low)?`, between ${fmtPrice(r.low)} and ${fmtPrice(r.high)}`:''}, on $${fmtCompact(r.vol||0)} of quote volume${extras.length?'; '+extras.join(', '):''}.`,
      rows:[row('last',px(r)),row('24h',fmtPct(r.chg),r.chg>=0?'up':'down'),
            row('24h high',num(r.high)?fmtPrice(r.high):'—'),row('24h low',num(r.low)?fmtPrice(r.low):'—'),
            row('quote volume',`$${fmtCompact(r.vol||0)}`),
            ...(num(r.rate)?[row('funding',`${(r.rate*100).toFixed(4)}% / ${num(r.ivl)&&r.ivl>0?r.ivl:8}h`,r.rate>=0?'up':'down')]:[]),
            ...(num(r.oi)?[row('open interest',`$${fmtCompact(r.oi)}`)]:[])],
      note:feedNote(['spot','swaps','funding','oi']),intent:'quote'};
  }

  // nothing recognised: say what is loaded rather than pretend to answer
  const c=U.filter(r=>num(r.chg));
  const avg=c.reduce((s,r)=>s+r.chg,0)/(c.length||1);
  const top=c.slice().sort((a,b)=>b.chg-a.chg)[0], bottom=c.slice().sort((a,b)=>a.chg-b.chg)[0];
  return {title:'NOT A QUESTION I CAN ANSWER FROM THE DATA',
    text:`I did not recognise that one. I will not guess at it, because an answer here has to be a number this screen is actually showing. What is loaded right now: ${U.length} contracts, average 24h change ${fmtPct(avg)}, best ${top?top.sym+' '+fmtPct(top.chg):'—'}, worst ${bottom?bottom.sym+' '+fmtPct(bottom.chg):'—'}.`,
    rows:[row('try','"what is BTC doing"'),row('try','"top gainers"'),row('try','"who pays the most funding"'),row('try','"is the market green"')],
    note:feedNote(['spot','swaps']),intent:'unknown'};
}
