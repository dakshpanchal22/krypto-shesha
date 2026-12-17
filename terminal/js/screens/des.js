import { subscribe, get } from '../core/feeds.js?v=202';
import { panel, tile, kv } from '../ui/components.js?v=144';
import { createChart } from '../ui/chart.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, fmtNum, fmtSz, fmtSpread, cls, esc, pctChange } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=207';
import { support, mountPriceOnly } from '../core/coverage.js?v=158';
import { identify } from '../core/registry.js?v=157';
import { walkUsd, bps, REF_USD } from '../core/exec.js?v=207';

export default {
  id:'des', title:'SECURITY DESCRIPTION',
  mount(host,ctx){
    const sym=ctx.params.sym||'BTC';
    const inst=`${sym}-USDT`;
    host.style.gridTemplateColumns='1fr 1.15fr 330px';
    host.style.gridTemplateRows='auto 1fr 1fr';
    host.style.gridTemplateAreas='"head head head" "chart chart depth" "tape ven facts"';
    host.innerHTML=[
      panel({title:`${sym} · USDT`,src:'okx spot',inner:'<div id="d-head" class="pad">loading…</div>',cls:'p-head'}),
      panel({title:`${sym}-USDT · 1H CANDLES`,src:'okx',inner:'<div class="chart-wrap" id="d-chart"></div>'}),
      panel({title:'DEPTH · TOP 8 EACH SIDE',src:'okx level 2',inner:'<div id="d-depth"><div class="empty">loading book…</div></div>'}),
      panel({title:'TIME & SALES',src:'okx prints',inner:'<div id="d-tape"><div class="empty">reading tape…</div></div>'}),
      panel({title:'CROSS-VENUE · COST OF $10K',src:'okx · gate · bitget · coinbase · kraken books',inner:'<div id="d-ven" class="pad"></div>'}),
      panel({title:'PROFILE & DERIVATIVES',src:'coingecko · bitget · okx',inner:'<div id="d-facts" class="pad"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['head','chart','depth','tape','ven','facts'][i]; });
    const head=host.querySelector('#d-head'), ven=host.querySelector('#d-ven'), facts=host.querySelector('#d-facts');
    const depthEl=host.querySelector('#d-depth'), tapeEl=host.querySelector('#d-tape');
    const chart=createChart(host.querySelector('#d-chart'));

    let spot=null;
    /* CoinGecko's top-250 feed is keyed by TICKER, and a ticker is not an identity: on a shared ticker
       those numbers belong to another coin. The registry resolves the coin by id, so the profile shows
       numbers only for the coin the ticker actually belongs to, and says why when it does not. */
    let cgShared=false, cgResolved=false;
    identify(sym).then(a=>{ cgResolved=true; cgShared=!!(a&&a.shared&&!a.leader); paint(); }).catch(()=>{});
    const paint=()=>{
      if(!spot) return;
      const cgRaw=(get('cgtop')||new Map()).get(sym)||{};
      const cg=cgShared?{}:cgRaw;
      const f=(get('funding')||new Map()).get(sym);
      const oi=(get('oi')||new Map()).get(sym);
      head.innerHTML=`<div class="tiles" style="grid-template-columns:repeat(4,1fr)">
          ${tile('Last',`<span class="${cls(spot.chg)}">${fmtPrice(spot.last)}</span>`,`${fmtPct(spot.chg)} 24h`)}
          ${tile('24h Range',`<span class="rng">${fmtPrice(spot.low)}–${fmtPrice(spot.high)}</span>`,`open ${fmtPrice(spot.open)}`)}
          ${tile('Quote Volume',`$${fmtCompact(spot.vol)}`,'24h · OKX spot')}
          ${tile('Book',`${fmtPrice(spot.bid)} / ${fmtPrice(spot.ask)}`,`spread ${fmtSpread(spot.bid,spot.ask)}`)}
        </div>
        <div class="d-chips">${[['GP','chart','gp'],['BOOK','depth','book'],['FLOW','order flow','flow'],['OPT','options','opt'],['DERIV','funding','deriv']]
          .map(([m,d,id])=>`<button class="chip" data-screen="${id}">${m} <i>${d}</i></button>`).join('')}
          <span class="hint kb" style="align-self:center;margin-left:4px">ENTER on a chip opens it for ${esc(sym)}</span></div>`;
      head.querySelectorAll('.chip').forEach(b=>b.onclick=()=>ctx.nav(b.dataset.screen,{sym}));
      facts.innerHTML=(cgShared?`<div class="hint" style="line-height:1.6;margin-bottom:6px"><span class="flat">TICKER SHARED</span> — ${esc(sym)} is used by more than one coin, so CoinGecko's rank, market cap and supply are not shown here rather than risk showing another coin's.</div>`:'')+kv([
        ['Rank',cg.rank?`#${cg.rank}`:'—'],
        ['Market cap',cg.mcap?'$'+fmtCompact(cg.mcap):'—'],
        ['Fully diluted',cg.fdv?'$'+fmtCompact(cg.fdv):'—'],
        ['Circulating',cg.supply?fmtCompact(cg.supply):'—'],
        ['Max supply',cg.maxSupply?fmtCompact(cg.maxSupply):'—'],
        ['ATH',cg.ath?'$'+fmtPrice(cg.ath):'—'],
        ['From ATH',cg.athChg!=null?`<span class="${cls(cg.athChg)}">${cg.athChg.toFixed(1)}%</span>`:'—'],
        ['7d',cg.chg7!=null?`<span class="${cls(cg.chg7)}">${fmtPct(cg.chg7)}</span>`:'—'],
        [`Funding (${f&&f.ivl?f.ivl:8}h)`,f?`<span class="${cls(f.rate)}">${(f.rate*100).toFixed(4)}%</span>`:'—'],
        ['Next funding',f&&f.next?new Date(f.next).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'—'],
        ['Open interest',oi?'$'+fmtCompact(oi):'—'],
        ['Basis (perp−spot)',spot?(()=>{const sw=(get('swaps')||[]).find(s=>s.sym===sym);return sw?`<span class="${cls(sw.last-spot.last)}">${((sw.last/spot.last-1)*100).toFixed(3)}%</span>`:'—';})():'—']
      ]);
    };
    let venueTries=0, venTickers=[], venBooks=[], venMid=NaN, venTimer=null, venLive=true;
    /* This table used to print each venue's last price, which answers "where is the price" and not
       "where would I trade": a venue can print the best last price and still be the worst place to
       buy if the size behind its top level is small. So each venue's visible book is walked for one
       fixed $10K and the row shows the average fill, plus what that fill costs in basis points
       against OKX's mid. Fees and transfer cost are not in the number, and the line under the table
       says so rather than letting the reader assume the price is the cost. */
    const paintVenues=()=>{
      if(!venLive) return;
      if(!venTickers.length){
        venueTries++;
        if(venueTries<3) return;
        ven.innerHTML='<div class="empty err">no venue answered for this pair \u00b7 gate, bitget, coinbase and kraken were all tried</div>';
        return;
      }
      const bkBy=new Map(venBooks.map(b=>[b.venue,b]));
      const base=spot?spot.last:venTickers[0].last;
      /* The reference is OKX's mid, and it comes from the spot ticker's own bid and ask rather than
         from OKX's book. The book is one more request that can fail on its own, and when it did the
         whole basis-point column went blank while every other venue had a price: one missing feed
         must not erase a comparison that four other feeds could still answer. */
      const ref=spot&&spot.bid>0&&spot.ask>0?(spot.bid+spot.ask)/2:venMid;
      const rowFor=(venue,last,chg)=>{
        const b=bkBy.get(venue);
        const w=b?walkUsd(b.asks,REF_USD):null;
        const d=w?bps(w.avgPx,ref):NaN;
        return `<tr><td class="sym">${esc(venue)}</td>
          <td class="num">${fmtPrice(last)}</td>
          <td class="num ${cls(chg)}">${fmtPct(chg)}</td>
          <td class="num">${w?fmtPrice(w.avgPx)+(w.complete?'':'*'):'\u2014'}</td>
          <td class="num ${isFinite(d)?(d<=0?'up':'down'):''}">${isFinite(d)?(d>0?'+':'')+d.toFixed(1):'\u2014'}</td></tr>`;
      };
      const body=rowFor('OKX',spot?spot.last:base,spot?spot.chg:0)
        + venTickers.map(r=>rowFor(r.venue,r.last,r.chg)).join('');
      const thin=venBooks.some(b=>{ const w=walkUsd(b.asks,REF_USD); return w&&!w.complete; });
      /* Coinbase and Kraken quote this pair in USD, not USDT, so their basis points carry the
         USD/USDT difference on top of their own book. That is a fact about the comparison, and a
         reader who takes -12 bp at face value would move an order to a venue that is not cheaper. */
      const usdQ=venBooks.filter(b=>b.venue==='Coinbase'||b.venue==='Kraken').map(b=>b.venue);
      ven.innerHTML=`<table><thead><tr><th style="text-align:left">Venue</th><th>Last</th><th>24h</th><th>$10K buy</th><th>\u0394 OKX bp</th></tr></thead>
        <tbody>${body}</tbody></table>
        <div class="hint" style="padding:7px 9px">${isFinite(ref)?'OKX mid '+fmtPrice(ref)+' \u00b7 ':''}buying $10K walks each venue's visible book, so a thin venue shows what it would really charge, not its best print. Fees and transfer cost are not included.${thin?' <span class="flat">*</span> the book filled only part of $10K.':''}${usdQ.length?' '+usdQ.join(' and ')+' quote USD, not USDT, so part of that gap is the USD/USDT difference rather than a cheaper book.':''}</div>`;
    };
    const pullVenues=async()=>{
      const [tk,bk]=await Promise.all([V.venuesFor(sym).catch(()=>[]),V.venueBooks(sym).catch(()=>[])]);
      if(!venLive) return;
      if(tk.length) venTickers=tk;
      if(bk.length) venBooks=bk;
      const okx=bk.find(b=>b.venue==='OKX');
      if(okx&&okx.bids.length&&okx.asks.length) venMid=(okx.bids[0][0]+okx.asks[0][0])/2;
      paintVenues();
    };
    const offSpot=subscribe('spot',rows=>{
      if(!rows) return;
      spot=rows.find(r=>r.sym===sym);
      if(!spot){ head.innerHTML=`<div class="empty err">${esc(sym)} is not an OKX USDT spot pair. Try another symbol.</div>`; return; }
      paint();
      if(!venTimer){ ven.innerHTML='<div class="empty">reading venue books…</div>'; venTimer=setInterval(pullVenues,30000); pullVenues(); }
    });
    const offTop=subscribe('cgtop',paint), offFund=subscribe('funding',paint), offOi=subscribe('oi',paint), offSwaps=subscribe('swaps',paint);
    V.okxCandles(inst,'1h',240).then(c=>chart.setData(c)).catch(()=>{});

    let live=true, priceOnly=false;
    /* the shared coverage rule: no venue pair means no candles, no ladder, no tape. This screen says
       so instead of leaving three empty grids that read as a slow feed. */
    support(sym).then(c=>{
      if(c.canChart||!c.known) return;
      priceOnly=true; live=false;
      try{ clearInterval(t1); clearInterval(t2); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    async function pullDepth(){
      if(priceOnly) return;
      try{
        const bk=await V.okxBook(inst,20);
        if(!live) return;
        const bids=bk.bids.slice(0,8), asks=bk.asks.slice(0,8);
        const maxSz=Math.max(...bids.map(r=>r.sz),...asks.map(r=>r.sz))||1;
        const bestB=bids[0]?bids[0].px:0, bestA=asks[0]?asks[0].px:0;
        const row=(r,side)=>{
          const w=(r.sz/maxSz*100).toFixed(1);
          return `<div class="book-row ${side}"><span class="depth" style="width:${w}%"></span>
            <span class="${side==='bid'?'up':'down'}">${fmtPrice(r.px)}</span><span>${fmtSz(r.sz)}</span><span>${'$'+fmtCompact(r.sz*r.px)}</span></div>`;
        };
        depthEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>VALUE</span></div>
          <div>${asks.slice().reverse().map(r=>row(r,'ask')).join('')}</div>
          <div class="book-mid"><span class="amber">${fmtPrice((bestB+bestA)/2)}</span>
            <span class="hint">spread ${fmtSpread(bestB,bestA)}</span></div>
          <div>${bids.map(r=>row(r,'bid')).join('')}</div>`;
      }catch(e){ if(live) depthEl.innerHTML='<div class="empty err">book unavailable</div>'; }
    }
    async function pullTape(){
      if(priceOnly) return;
      try{
        const t=await V.okxTrades(inst,40);
        if(!live) return;
        let buy=0, sell=0;
        for(const x of t){ const n=x.sz*x.px; if(x.side==='buy') buy+=n; else sell+=n; }
        const tot=buy+sell||1;
        tapeEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>TIME</span></div>
          <div style="overflow:hidden">${t.slice(0,26).map(x=>`<div class="book-row">
            <span class="${x.side==='buy'?'up':'down'}">${fmtPrice(x.px)}</span>
            <span style="text-align:right">${fmtSz(x.sz)}</span>
            <span style="text-align:right;color:var(--dim)">${new Date(x.ts).toLocaleTimeString('en-GB')}</span></div>`).join('')}</div>
          <div class="hint" style="padding:3px 8px;border-top:1px solid var(--line)">LAST 40 PRINTS · ${(buy/tot*100).toFixed(0)}% BUY</div>`;
      }catch(e){ if(live) tapeEl.innerHTML='<div class="empty err">tape unavailable</div>'; }
    }
    pullDepth(); pullTape();
    const t1=setInterval(pullDepth,1600), t2=setInterval(pullTape,2200);

    ctx.meta(`DES ${sym} · real prices, read-only`);
    return {destroy(){ live=false; venLive=false; clearInterval(t1); clearInterval(t2); clearInterval(venTimer); offSpot();offTop();offFund();offOi();offSwaps(); chart.destroy(); }};
  }
};
