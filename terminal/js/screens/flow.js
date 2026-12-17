import { subscribe } from '../core/feeds.js?v=202';
import { panel, tile, kv } from '../ui/components.js?v=144';
import { fmtPrice, fmtCompact, cls, esc, hhmmss } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=207';
import { support, mountPriceOnly } from '../core/coverage.js?v=158';

const BUCKETS=26;

function footprint(trades,n=BUCKETS){
  if(!trades.length) return [];
  const px=trades.map(t=>t.px);
  const hi=Math.max(...px), lo=Math.min(...px);
  const step=(hi-lo)/n||hi*0.0001||1;
  const rows=Array.from({length:n},(_,i)=>({px:hi-step*i-step/2,buy:0,sell:0}));
  for(const t of trades){
    const i=Math.min(n-1,Math.max(0,Math.floor((hi-t.px)/step)));
    const notional=t.sz*t.px;
    if(t.side==='buy') rows[i].buy+=notional; else rows[i].sell+=notional;
  }
  return rows.filter(r=>r.buy+r.sell>0);
}
function deltaSeries(trades,bucketMs=5000){
  if(!trades.length) return [];
  const sorted=[...trades].sort((a,b)=>a.ts-b.ts);
  const start=sorted[0].ts;
  const map=new Map();
  for(const t of sorted){
    const k=Math.floor((t.ts-start)/bucketMs);
    const cur=map.get(k)||0;
    map.set(k,cur+(t.side==='buy'?t.sz*t.px:-t.sz*t.px));
  }
  const keys=[...map.keys()].sort((a,b)=>a-b);
  let cum=0;
  return keys.map(k=>{ cum+=map.get(k); return {t:start+k*bucketMs,v:cum}; });
}

export default {
  id:'flow', title:'ORDER FLOW',
  mount(host,ctx){
    const sym=ctx.params.sym||'BTC', inst=`${sym}-USDT`;
    host.style.gridTemplateColumns='1.25fr 1fr';
    host.style.gridTemplateRows='1fr 1fr';
    host.style.gridTemplateAreas='"fp d" "fp liq"';
    host.innerHTML=[
      panel({title:`${sym}-USDT · VOLUME AT PRICE (LAST 500 PRINTS)`,src:'okx tape',inner:'<div class="tbl-scroll" id="f-fp"><div class="empty">reading the tape…</div></div>'}),
      panel({title:'CUMULATIVE DELTA',src:'buy − sell, 5s buckets',inner:'<div class="pad" id="f-delta"></div>'}),
      panel({title:'BIG PRINTS & LIQUIDATIONS',src:'okx tape · gate liquidations',inner:'<div id="f-liq"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add(i===0?'p-main':'p-extra'); p.style.gridArea=['fp','d','liq'][i]; });
    const fpEl=host.querySelector('#f-fp'), dEl=host.querySelector('#f-delta'), liqEl=host.querySelector('#f-liq');
    let trades=[], liqs=[], liqErr='';
    /* the same shared rule as the book: no venue pair, no tape, no footprint, no liquidations */
    let priceOnly=false;

    function paintFp(){
      const rows=footprint(trades);
      if(!rows.length){ fpEl.innerHTML='<div class="empty">no prints yet</div>'; return; }
      const max=Math.max(...rows.map(r=>Math.max(r.buy,r.sell)))||1;
      const avg=rows.reduce((s,r)=>s+r.buy+r.sell,0)/rows.length;
      const body=rows.map(r=>{
        const tot=r.buy+r.sell, d=r.buy-r.sell;
        const imb=tot>avg*0.6&&Math.abs(d)/tot>0.55;
        return `<tr class="${imb?'':''}">
          <td class="num" style="color:var(--dim)">${fmtPrice(r.px)}</td>
          <td style="width:26%"><div class="bar" style="height:9px"><i style="left:auto;right:50%;width:${(r.sell/max*50).toFixed(1)}%;background:var(--down)"></i></div></td>
          <td class="num down" style="width:13%">${r.sell?'$'+fmtCompact(r.sell):''}</td>
          <td class="num ${cls(d)}" style="width:14%;font-weight:${imb?700:400}">${d>0?'+':d<0?'-':''}$${fmtCompact(Math.abs(d))}</td>
          <td class="num up" style="width:13%">${r.buy?'$'+fmtCompact(r.buy):''}</td>
          <td style="width:26%"><div class="bar" style="height:9px"><i style="width:${(r.buy/max*50).toFixed(1)}%;background:var(--up)"></i></div></td></tr>`;
      }).join('');
      fpEl.innerHTML=`<table><thead><tr><th style="text-align:right">Price</th><th colspan="2">Sell</th><th>Delta</th><th colspan="2">Buy</th></tr></thead><tbody>${body}</tbody></table>`
        +`<div class="hint" style="padding:6px 9px">${rows.length} equal price bins spanning the last 500 prints · notional in USDT</div>`;
    }
    function paintDelta(){
      const series=deltaSeries(trades);
      if(series.length<2){ dEl.innerHTML='<div class="empty">not enough prints</div>'; return; }
      const buy=trades.filter(t=>t.side==='buy').reduce((s,t)=>s+t.sz*t.px,0);
      const sell=trades.filter(t=>t.side==='sell').reduce((s,t)=>s+t.sz*t.px,0);
      const vals=series.map(p=>p.v), min=Math.min(...vals,0), max=Math.max(...vals,0);
      const span=(max-min)||1, W=300, H=90;
      const pts=series.map((p,i)=>`${(i/(series.length-1)*W).toFixed(1)},${(H-((p.v-min)/span)*H).toFixed(1)}`).join(' ');
      const zero=(H-((0-min)/span)*H).toFixed(1);
      const last=vals[vals.length-1];
      ctx.meta(`FLOW ${sym} · Δ ${last>0?'+':''}${fmtCompact(last)} · 500 prints · 4s`);
      dEl.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr 1fr">
          ${tile('Buy vol','$'+fmtCompact(buy),'aggressive',"up")}
          ${tile('Sell vol','$'+fmtCompact(sell),'aggressive',"down")}
          ${tile('Delta',(last>0?'+':'')+fmtCompact(last),'cumulative','')}
        </div>
        <svg viewBox="0 0 ${W} ${H}" width="100%" height="90" preserveAspectRatio="none" style="margin-top:8px">
          <line x1="0" y1="${zero}" x2="${W}" y2="${zero}" stroke="#2a3238" stroke-width="1"/>
          <polyline points="${pts}" fill="none" stroke="${last>=0?'#2fd48a':'#ff4d5f'}" stroke-width="1.6"/>
        </svg>
        ${kv([['Prints read',String(trades.length)],['Largest print','$'+fmtCompact(Math.max(...trades.map(t=>t.sz*t.px)))]])}`;
    }
    function paintLiq(){
      const big=[...trades].sort((a,b)=>b.sz*b.px-a.sz*a.px).slice(0,8);
      const mine=liqs.filter(l=>l.sym===sym).slice(0,10);
      const tape=(mine.length?mine:liqs).slice(0,10);
      liqEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>NOTIONAL</span><span>TIME</span></div>
        ${big.map(t=>`<div class="book-row"><span class="${t.side==='buy'?'up':'down'}">${fmtPrice(t.px)}</span>
          <span>$${fmtCompact(t.sz*t.px)}</span><span>${hhmmss(t.ts)}</span></div>`).join('')}
        <div class="panel-hd" style="border-top:1px solid var(--line)"><span>LIQUIDATIONS${mine.length?' · '+esc(sym):' · ALL PERPS'}</span><span class="src">gate</span></div>
        ${tape.map(l=>`<div class="book-row liq-row"><span class="dim">${esc(l.sym)} · ${fmtPrice(l.px)}</span>
          <span class="${l.side==='long'?'down':'up'}">${l.side==='long'?'LONG':'SHORT'} $${fmtCompact(l.notional)}</span>
          <span>${hhmmss(l.ts)}</span></div>`).join('')||`<div class="empty${liqErr?' err':''}">${liqErr||'no liquidations in the window'}</div>`}`;
    }
    async function pull(){
      if(priceOnly) return;
      try{ trades=await V.okxTradesAll(inst,500); paintFp(); paintDelta(); paintLiq(); }catch(e){ fpEl.innerHTML='<div class="empty err">tape unavailable</div>'; }
    }
    async function pullLiq(){
      if(priceOnly) return;
      try{ liqs=await V.gateLiquidations(80); liqErr=''; paintLiq(); }catch(e){ liqErr='liquidations unavailable'; paintLiq(); }
    }
    pull(); pullLiq();
    const t1=setInterval(pull,4000), t2=setInterval(pullLiq,20000);
    support(sym).then(c=>{
      if(c.canChart||!c.known) return;
      priceOnly=true;
      try{ clearInterval(t1); clearInterval(t2); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    ctx.meta(`FLOW ${sym} · 500 prints · 4s refresh`);
    return {destroy(){ clearInterval(t1); clearInterval(t2); }};
  }
};
