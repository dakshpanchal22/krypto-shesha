import { subscribe } from '../core/feeds.js?v=144';
import { panel, kv } from '../ui/components.js?v=144';
import { getJSON } from '../core/net.js?v=144';
import { fmtPrice, fmtCompact, fmtSz, fmtSpread, cls, esc } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=144';
import { support, mountPriceOnly } from '../core/coverage.js?v=158';

function why(e){
  /* only the venue and an HTTP status ever reach the screen. A raw fetch error string reads to a
     user as a bug in the product rather than a bug in the feed, so it is never printed. */
  const h=String((e&&e.host)||'').replace(/^www\./,'').toUpperCase();
  return (h?h+' NOT ANSWERING':'NO ANSWER')+' · '+((e&&e.status)?('HTTP '+e.status):'NO ANSWER');
}


/* ---------- depth across venues ----------
   The ladder below is OKX's book. This panel asks the same question of every USDT venue the
   terminal can read for free, because one venue's depth is not the market: a $2M bid on OKX is
   not a $2M bid if Gate and Bitget carry nothing at that price.
   Each venue publishes level-2 as [price, size] pairs but in its own shape and its own sort
   order, so every book is re-sorted here rather than trusted: bids high to low, asks low to high.
   Coinbase and Kraken are deliberately absent: they quote USD, not USDT, so folding them into a
   USDT depth share would mix two markets. */
const VENUE_BOOKS={
  okx: async sym=>{
    const d=await getJSON(`https://www.okx.com/api/v5/market/books?instId=${sym}-USDT&sz=400`,{ttl:4000});
    const o=(d.data||[])[0];
    if(!o) return null;
    return {venue:'OKX',bids:(o.bids||[]).map(r=>[+r[0],+r[1]]),asks:(o.asks||[]).map(r=>[+r[0],+r[1]])};
  },
  gate: async sym=>{
    const d=await getJSON(`https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${sym}_USDT&limit=100`,{ttl:4000});
    if(!d||!d.bids) return null;
    return {venue:'Gate',bids:d.bids.map(r=>[+r[0],+r[1]]),asks:d.asks.map(r=>[+r[0],+r[1]])};
  },
  bitget: async sym=>{
    const d=await getJSON(`https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${sym}USDT&type=step0&limit=150`,{ttl:4000});
    const o=d&&d.data;
    if(!o||!o.bids) return null;
    return {venue:'Bitget',bids:o.bids.map(r=>[+r[0],+r[1]]),asks:o.asks.map(r=>[+r[0],+r[1]])};
  }
};
const DEPTH_BAND=0.01;   // 1% either side of the venue's own mid
function depthStats(b){
  if(!b) return null;
  const bids=b.bids.filter(r=>r[0]>0&&r[1]>0).sort((x,y)=>y[0]-x[0]);
  const asks=b.asks.filter(r=>r[0]>0&&r[1]>0).sort((x,y)=>x[0]-y[0]);
  if(!bids.length||!asks.length) return null;
  const bb=bids[0][0], ba=asks[0][0], mid=(bb+ba)/2;
  if(!(mid>0)||ba<bb) return null;
  const bidN=bids.filter(r=>r[0]>=mid*(1-DEPTH_BAND)).reduce((s,r)=>s+r[0]*r[1],0);
  const askN=asks.filter(r=>r[0]<=mid*(1+DEPTH_BAND)).reduce((s,r)=>s+r[0]*r[1],0);
  return {venue:b.venue,bb,ba,mid,spreadBp:(ba-bb)/mid*1e4,bidN,askN,imb:(bidN+askN)>0?bidN/(bidN+askN)*100:NaN,levels:bids.length+asks.length};
}

export default {
  id:'book', title:'ORDER BOOK & TAPE',
  mount(host,ctx){
    const sym=ctx.params.sym||'BTC', inst=`${sym}-USDT`;
    host.style.gridTemplateColumns='1.35fr 1fr';
    host.style.gridTemplateRows='1fr 1fr 0.8fr';
    host.style.gridTemplateAreas='"bk tape" "bk stats" "vd vd"';
    host.innerHTML=[
      panel({title:`${sym}-USDT · DEPTH`,src:'okx level2',inner:'<div class="book" id="b-book"><div class="empty">loading…</div></div>'}),
      panel({title:'MERGED TAPE · LAST 10S',src:'okx prints · gate liqs',foot:'<span id="b-tfoot"></span>',inner:'<div class="tape-cov" id="b-tcov"></div><div class="tape-list" id="b-tape"></div>'}),
      panel({title:'MICROSTRUCTURE',src:'computed from the book',inner:'<div class="pad" id="b-stats"></div>'}),
      panel({title:`${sym}-USDT · DEPTH ACROSS VENUES`,src:'okx · gate · bitget',srcShort:'3 venues',
        inner:'<div class="dv-stats" id="b-vst"></div><div class="tbl-scroll" id="b-vtbl" style="flex:1 1 auto;min-height:0"><div class="empty">reading three books…</div></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['bk','tape','stats','vd'][i]; });
    const bookEl=host.querySelector('#b-book'), tapeEl=host.querySelector('#b-tape'), statsEl=host.querySelector('#b-stats');
    const vSt=host.querySelector('#b-vst'), vTbl=host.querySelector('#b-vtbl');
    let vToken=0;
    let prevMid=null, midHistory=[];
    /* the shared coverage rule, asked here too: a symbol with no venue pair gets the price-only
       panel instead of three grids waiting on a pair that does not exist */
    let priceOnly=false;

    let fails=0, pauseUntil=0;              // ladder backoff
    let tFails=0, tPauseUntil=0;            // print-feed backoff, tracked on its own so one dead
                                            // feed can never silence the other one
    let lFails=0, lPauseUntil=0;            // liquidation-feed backoff
    let prints=[], printErr='', liqs=[], liqErr='', liqAt=0, dropped=0;
    const hhmmss=ms=>{ const d=new Date(ms);
      return d.toLocaleTimeString('en-GB',{hour12:false})+'.'+String(d.getMilliseconds()).padStart(3,'0'); };
    const backoff=(n,base)=>Math.min(60000,base*Math.pow(2,n-1))*(0.85+Math.random()*0.3);

    /* ---------- one tape, two partial feeds ----------
       OKX publishes prints and Gate publishes liquidations. Neither publishes the other and no free
       source hands over a consolidated tape, so this panel is a MERGED view of two partial feeds,
       not a tape of the market. It says which venue feeds which column in a line above the rows,
       because a tape that quietly shows one venue's prints reads as the whole market.
       The merge is on the trade's own timestamp, never on when the row arrived: the two feeds have
       different latency, and sorting by arrival would print a fast move out of order.
       A liquidation is only merged for this contract's own symbol; a BTC tape carrying an ETH
       liquidation would put a number at the wrong price and look entirely plausible doing it. */
    /* a stated window, not a row count. Ten seconds, not sixty: the panel only fits about two dozen
       rows, and at this print rate sixty seconds of prints do not fit, so a title saying 60S would
       promise a span the panel cannot show. Ten seconds is what the rows actually cover. The footer
       carries the longer fact - the newest liquidation with its age - so the reach is still there. */
    const TAPE_WINDOW_MS=10000;
    /* One unit per quantity per screen, one precision convention: size is BTC at a fixed six decimals
       here and in the ladder beside it, so a reader can compare a tape row with a ladder row without
       converting. Six decimals is a microcoin, under five cents at this price, so nothing a reader
       needs is rounded away. The exact size is in the row's tooltip. */
    const sz6=v=>(v>0?v.toFixed(6):'\u2014');
    /* cum is a different quantity: a running total in BTC that reaches five figures, where six
       decimals would be noise. Three significant digits with a K suffix. */
    const cum3=v=>{
      const a=Math.abs(v);
      if(a>=1e6) return (v/1e6).toPrecision(3)+'M';
      if(a>=1e3) return (v/1e3).toPrecision(3)+'K';
      return v.toPrecision(3);
    };
    function renderTape(){
      const cutoff=Date.now()-TAPE_WINDOW_MS;
      const printsIn=prints.filter(t=>t.ts>=cutoff).map(t=>({ts:t.ts,venue:'OKX',liq:false,px:t.px,sz:t.sz,notional:t.px*t.sz,side:t.side,count:1}));
      // collapse runs of consecutive prints at the same price into one row with a count, the way a
      // real tape does. This is what lets a 60s window fit, and it is also truer than six identical
      // rows: they are one price being hit six times.
      const rows=[];
      for(const r of printsIn){
        const prev=rows[rows.length-1];
        if(prev && prev.px===r.px){ prev.sz+=r.sz; prev.notional+=r.notional; prev.count++; }
        else rows.push(r);
      }
      // liquidations are NEVER collapsed or thinned: each is a separate forced exit at its own size
      for(const l of liqs) if(l.ts>=cutoff)
        rows.push({ts:l.ts,venue:'GATE',liq:true,px:l.px,sz:l.qty,notional:l.notional,side:l.side==='long'?'sell':'buy',count:1});
      rows.sort((a,b)=>b.ts-a.ts);
      /* the invariant, enforced rather than assumed: a row's notional must be the sum of size times
         price over the prints it represents. A row that fails is not rendered, because a wrong
         notional is a number a reader has no way to check and will simply believe. The count of
         dropped rows is not swallowed - it goes to the footer as an alarm. */
      const shown=rows.filter(r=>Math.abs(r.sz*r.px-r.notional)<=0.01+Math.abs(r.notional)*1e-9);
      dropped=rows.length-shown.length;
      tapeEl.innerHTML=`<div class="book-head"><span>VENUE</span><span>PRICE</span><span>SIZE</span><span>NOTIONAL</span><span>TIME</span></div>`+
        shown.map(r=>`<div${r.liq?' class="tape-liq"':''} title="size ${r.sz.toPrecision(8)} · notional $${r.notional.toFixed(2)} · price ${r.px} · ${r.count} print${r.count>1?'s':''}">`+
          `<span class="tape-tag${r.liq?' liq':''}">${r.venue}</span>`+
          `<span class="${r.side==='buy'?'up':'down'}">${fmtPrice(r.px)}</span>`+
          `<span>${sz6(r.sz)}${r.count>1?' <b class="dim">x'+r.count+'</b>':''}</span>`+
          `<span class="${r.liq?'down':''}">${r.liq?'LIQ ':''}${'$'+fmtCompact(r.notional)}</span>`+
          `<span>${hhmmss(r.ts)}</span></div>`).join('');
      // cut the tape on a row boundary so the panel edge never slices a print
      requestAnimationFrame(()=>{
        let g=40;
        while(tapeEl.scrollHeight>tapeEl.clientHeight+1 && tapeEl.children.length>2 && g-->0) tapeEl.lastElementChild.remove();
      });
      // what is merged, and which feed is missing when one is. One feed down is the normal
      // failure, not the exception: the tape keeps printing the other one and says so here.
      const covEl=host.querySelector('#b-tcov');
      if(covEl){
        const both=printErr&&liqErr;
        // the count matters as much as the rows: a liquidation arrives up to ~16s behind the print
        // feed, so on trade-time order it slots in below every print since and can sit off screen.
        // The panel carries the fact whether or not the row is in view.
        const recent=liqs.filter(l=>l.ts>Date.now()-300000).length;
        covEl.className='tape-cov'+(printErr||liqErr?' bad':'');
        covEl.textContent=both
          ? 'BOTH FEEDS DOWN · ROWS BELOW ARE THE LAST RECEIVED'
          : (printErr?'OKX PRINTS DOWN':'OKX PRINTS')+' · '+(liqErr?'GATE LIQS DOWN':'GATE LIQS')+' · TRADE-TIME MERGE · '+recent+' GATE LIQ IN 5M';
      }
      // a liquidation lands up to ~16s behind the print feed, so on trade-time order it sits below
      // every print since and is off screen on a phone. This footer keeps the newest one visible as
      // a fact about the feed, not as a tape row, so the trade-time order above is never disturbed.
      const footEl=host.querySelector('#b-tfoot');
      if(footEl){
        const last=liqs.length?liqs.reduce((a,b)=>b.ts>a.ts?b:a):null;
        const alarm=dropped?'<b class="down">GUARD DROPPED '+dropped+' ROW'+(dropped>1?'S':'')+' · </b>':'';
        footEl.innerHTML=alarm+liqErr
          ? '<span class="down">GATE LIQUIDATIONS NOT ANSWERING · '+esc(liqErr)+'</span>'
          : last
            ? 'NEWEST GATE LIQ <b class="amber">'+esc(last.sym)+' '+fmtPrice(last.px)+'</b> · '+
              (last.side==='long'?'<span class="down">LONG $'+fmtCompact(last.notional)+'</span>':'<span class="up">SHORT $'+fmtCompact(last.notional)+'</span>')+
              ' · '+Math.max(0,Math.round((Date.now()-last.ts)/1000))+'s ago'
            : 'NO GATE LIQUIDATION FOR '+esc(sym)+' IN THE LAST 80 GATE PUBLISHED';
      }
      // the panel names its sources and the age of each feed
      const srcEl=host.querySelectorAll('.panel')[1]?.querySelector('.src');
      if(srcEl){
        const age=ms=>{ const s=(Date.now()-ms)/1000; return s<10?s.toFixed(1)+'s':Math.round(s)+'s'; };
        srcEl.textContent=`okx ${printErr?'DOWN':(prints[0]?age(prints[0].ts):'—')} · gate ${liqErr?'DOWN':(liqAt?age(liqAt):'—')}`;
      }
    }

    async function pullLiq(){
      if(priceOnly||Date.now()<lPauseUntil) return;
      try{
        const all=await V.gateLiquidations(80);
        liqs=all.filter(l=>l.ts>0&&l.sym===sym);
        liqErr=''; liqAt=Date.now(); lFails=0;
      }catch(e){
        liqErr=why(e);
        lFails=Math.min(lFails+1,5); lPauseUntil=Date.now()+backoff(lFails,6000);
      }
      renderTape();
    }

    function paintBook(b){
      const bids=b.bids.slice(0,30), asks=b.asks.slice(0,30);
      const bestBid=bids[0]?bids[0].px:0, bestAsk=asks[0]?asks[0].px:0;
      const mid=(bestBid+bestAsk)/2;
      let ca=0, cb=0;
      const askCum=asks.map(r=>{ ca+=r.sz*r.px; return ca; });
      const bidCum=bids.map(r=>{ cb+=r.sz*r.px; return cb; });
      const maxCum=Math.max(ca,cb)||1;
      /* TWO INVARIANTS, because one alone cannot tell you which bug you have. Order: asks must
         ascend away from the mid and bids must descend, in the order the venue returns them. CUM:
         notional accumulates away from the mid, so it must never fall on that walk. A sort failure
         with sound accumulation means the labels are right and the rows are shuffled; sound order
         with a CUM failure means the accumulation is wrong; both failing means it is accumulating
         over the wrong sequence. Marking the ladder keeps the failure visible: a guard that
         silently absorbs is worse than no guard. */
      const breaks=[];
      for(let i=1;i<asks.length;i++) if(!(asks[i].px>asks[i-1].px)) breaks.push('ask price not ascending at row '+(i+1)+' ('+fmtPrice(asks[i-1].px)+' then '+fmtPrice(asks[i].px)+')');
      for(let i=1;i<bids.length;i++) if(!(bids[i].px<bids[i-1].px)) breaks.push('bid price not descending at row '+(i+1)+' ('+fmtPrice(bids[i-1].px)+' then '+fmtPrice(bids[i].px)+')');
      for(let i=1;i<askCum.length;i++) if(askCum[i]<askCum[i-1]-0.005) breaks.push('ask CUM fell at row '+(i+1)+' (
      const row=(px,sz,cum,max,side)=>`<div class="book-row ${side}"><span class="depth" style="width:${Math.min(100,cum/max*100).toFixed(1)}%"></span>`+
        `<span class="${side==='bid'?'up':'down'}">${fmtPrice(px)}</span><span>${sz6(sz)}</span><span>$${cum3(cum)}</span></div>`;
      const askRows=asks.map((r,i)=>row(r.px,r.sz,askCum[i],maxCum,'ask')).reverse().join('');
      const bidRows=bids.map((r,i)=>row(r.px,r.sz,bidCum[i],maxCum,'bid')).join('');
      /* CUM is cumulative notional in USDT, not a size: it runs away from the mid, and the dollar
         sign travels with the number rather than living in a header the eye skips, because 127K
         beside a BTC size column reads as 127,000 BTC. */
      const guardLine=breaks.length?'<div style="color:#ff4d4d;font-size:10px;line-height:1.3;letter-spacing:.05em;padding:2px 6px;text-transform:uppercase">LADDER GUARD · '+breaks.length+' BREAK'+(breaks.length>1?'S':'')+' · '+esc(breaks[0])+'</div>':'';
      bookEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>CUM $</span></div>${guardLine}
        <div class="book-asks">${askRows}</div>
        <div class="book-mid"><span class="amber">${fmtPrice(mid)}</span><span class="hint">spread ${fmtSpread(bestBid,bestAsk)}</span></div>
        <div class="book-bids">${bidRows}</div>`;
      // trim the deepest row on each side until the ladder fits its box, so a row is never cut in half.
      // asks are laid out bottom-up against the mid, so their deep end is the FIRST child, not the last.
      requestAnimationFrame(()=>{
        const rowsH=el=>{ let h=0; for(const c of el.children) h+=c.getBoundingClientRect().height; return h; };
        const asksEl=bookEl.querySelector('.book-asks'), bidsEl=bookEl.querySelector('.book-bids');
        let g=60;
        while(asksEl && asksEl.children.length>1 && rowsH(asksEl)>asksEl.clientHeight+1 && g-->0) asksEl.firstElementChild.remove();
        g=60;
        while(bidsEl && bidsEl.children.length>1 && rowsH(bidsEl)>bidsEl.clientHeight+1 && g-->0) bidsEl.lastElementChild.remove();
      });
      const bidVol=bids.reduce((s,r)=>s+r.sz*r.px,0), askVol=asks.reduce((s,r)=>s+r.sz*r.px,0);
      const imb=bidVol/(bidVol+askVol)*100;
      if(prevMid!=null){ midHistory.push(mid-prevMid); if(midHistory.length>30) midHistory.shift(); }
      prevMid=mid;
      const move=midHistory.reduce((a,b)=>a+b,0);
      statsEl.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr">
          ${`<div class="tile"><div class="lbl">Bid side (top 30)</div><div class="val up" style="font-size:14px">$${fmtCompact(bidVol)}</div></div>`}
          ${`<div class="tile"><div class="lbl">Ask side (top 30)</div><div class="val down" style="font-size:14px">$${fmtCompact(askVol)}</div></div>`}
        </div>
        <div style="margin-top:9px" class="hint">BOOK IMBALANCE — ${imb.toFixed(1)}% BID</div>
        <div class="bar" style="height:6px;margin:4px 0 10px"><i style="width:${imb.toFixed(1)}%;background:${imb>50?'var(--up)':'var(--down)'}"></i></div>
        ${kv([
          ['Best bid',fmtPrice(bestBid)],
          ['Best ask',fmtPrice(bestAsk)],
          ['Spread',fmtSpread(bestBid,bestAsk)],
          ['Mid',fmtPrice(mid)],
          ['drift · last 30 book updates',`<span class="${cls(move)}">${move>=0?'+':''}${move.toFixed(2)} USDT</span>`],
          ['Trades seen',String(prints.length)]
        ])}
        <div class="hint" style="margin-top:9px;line-height:1.7">Bars are cumulative notional from the spread outward, both sides scaled to the larger of the two. Book imbalance above is the precise comparison. The ladder trims to what fits.</div>`;
    }

    async function pull(){
      if(priceOnly) return;
      const now=Date.now();
      const wantBook=now>=pauseUntil, wantTape=now>=tPauseUntil;
      if(!wantBook&&!wantTape) return;
      const [br,tr]=await Promise.allSettled([
        wantBook?V.okxBook(inst,40):Promise.resolve(null),
        wantTape?V.okxTrades(inst,40):Promise.resolve(null)
      ]);
      if(wantTape){
        if(tr.status==='fulfilled'&&tr.value){ prints=tr.value; printErr=''; tFails=0; }
        else if(tr.status==='rejected'){
          printErr=why(tr.reason);
          tFails=Math.min(tFails+1,5); tPauseUntil=Date.now()+backoff(tFails,4000);
        }
      }
      if(wantBook){
        if(br.status==='fulfilled'&&br.value){ paintBook(br.value); fails=0; }
        else{
          /* a venue that is refusing or stalling us is asked again on a widening interval, not every 1.5s */
          fails=Math.min(fails+1,5);
          pauseUntil=Date.now()+backoff(fails,4000);
          bookEl.innerHTML=`<div class="empty err">${esc(why(br.reason))} · RETRYING</div>`;
          if(statsEl) statsEl.innerHTML='';
        }
      }
      renderTape();
    }

    /* ---- depth across venues: every 6s, not with the 1.5s ladder ----
       three public books per cycle is well inside every venue's limit, and the ladder's own
       refresh is already the hot loop; this one only needs to be right, not instant. */
    async function pullVenues(){
      if(priceOnly) return;
      const my=++vToken;
      const names=['okx','gate','bitget'];
      const raw=await Promise.all(names.map(async n=>{
        try{ return depthStats(await VENUE_BOOKS[n](sym)); }
        catch(e){ return {venue:{okx:'OKX',gate:'Gate',bitget:'Bitget'}[n],missing:(e&&e.message)||'no answer'}; }
      }));
      if(my!==vToken) return;
      const live=raw.filter(r=>r&&!r.missing);
      const gone=raw.filter(r=>r&&r.missing);
      if(!live.length){
        vSt.innerHTML='';
        vTbl.innerHTML='<div class="empty err">no venue returned a book for '+esc(sym)+'-USDT</div>';
        return;
      }
      const midAll=live.reduce((s,r)=>s+r.mid,0)/live.length;
      const nbb=live.reduce((a,b)=>b.bb>a.bb?b:a);
      const nbo=live.reduce((a,b)=>b.ba<a.ba?b:a);
      const crossBp=(nbo.ba-nbb.bb)/midAll*1e4;
      const totBid=live.reduce((s,r)=>s+r.bidN,0), totAsk=live.reduce((s,r)=>s+r.askN,0);
      const okx=live.find(r=>r.venue==='OKX');
      const okxShare=okx&&totBid>0?okx.bidN/totBid*100:NaN;
      const stats=[];
      stats.push(`<span class="dv-stat"><i>best bid</i><b>${fmtPrice(nbb.bb)} <span class="dim">${esc(nbb.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>best ask</i><b>${fmtPrice(nbo.ba)} <span class="dim">${esc(nbo.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>cross-venue</i><b class="${crossBp<=0?'down':'flat'}">${crossBp.toFixed(2)} bp${crossBp<=0?' crossed':''}</b></span>`);
      if(isFinite(okxShare)) stats.push(`<span class="dv-stat"><i>okx share of 1% bid</i><b>${okxShare.toFixed(0)}%</b></span>`);
      stats.push(`<span class="dv-stat"><i>reporting</i><b>${live.length} of 3</b></span>`);
      if(gone.length) stats.push(`<span class="dv-stat"><i>note</i><b class="flat">${esc(gone.map(g=>g.venue+' '+g.missing).join(' · '))}</b></span>`);
      vSt.innerHTML=stats.join('');
      const rowFor=r=>{
        if(!r||r.missing) return `<tr><td style="text-align:left" class="dim">${esc(r?r.venue:'—')}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
        const share=totBid>0?r.bidN/totBid*100:NaN;
        return `<tr><td style="text-align:left">${esc(r.venue)}</td>
          <td class="num">${fmtPrice(r.mid)}</td>
          <td class="num">${r.spreadBp.toFixed(2)}</td>
          <td class="num">$${fmtCompact(r.bidN)}</td>
          <td class="num">$${fmtCompact(r.askN)}</td>
          <td class="num ${r.imb>=50?'up':'down'}">${isFinite(r.imb)?r.imb.toFixed(1)+'%':'—'}</td></tr>`;
      };
      vTbl.innerHTML=`<table><thead><tr>
        <th style="text-align:left">Venue</th><th>Mid</th><th>Spread bp</th><th>Bid $ ≤1%</th><th>Ask $ ≤1%</th><th>Bid imbalance</th>
      </tr></thead><tbody>${raw.map(rowFor).join('')}</tbody></table>
      <div class="hint" style="padding:5px 9px;line-height:1.55">${isFinite(okxShare)?`OKX holds <b class="${okxShare<50?'flat':'up'}">${okxShare.toFixed(0)}%</b> of the bid depth within 1% across these three venues, so one venue's book is ${okxShare<50?'not the market':'most of the market'}. `:''}Notional resting within 1% of each venue's own mid, from that venue's public level-2 feed. Cross-venue is the best ask minus the best bid across all three: at or below zero, the top of one book is through the top of another. A crossed reading is not free money: it usually means one book moved a moment before the other, and the size shown is what the two books actually carry. USD-quoted books (Coinbase, Kraken) are excluded because they are a different quote asset, not a different venue for the same instrument.</div>`;
    }

    pull(); pullLiq(); pullVenues();
    const timer=setInterval(pull,1500);
    const lTimer=setInterval(pullLiq,20000);
    const vTimer=setInterval(pullVenues,6000);
    support(sym).then(c=>{
      if(c.canBook||!c.known) return;
      priceOnly=true;
      try{ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    ctx.meta(`BOOK ${sym} · refreshing every 1.5s`);
    return {destroy(){ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }};
  }
};
+cum3(askCum[i-1])+' then 
      const row=(px,sz,cum,max,side)=>`<div class="book-row ${side}"><span class="depth" style="width:${Math.min(100,cum/max*100).toFixed(1)}%"></span>`+
        `<span class="${side==='bid'?'up':'down'}">${fmtPrice(px)}</span><span>${sz6(sz)}</span><span>$${cum3(cum)}</span></div>`;
      const askRows=asks.map((r,i)=>row(r.px,r.sz,askCum[i],maxCum,'ask')).reverse().join('');
      const bidRows=bids.map((r,i)=>row(r.px,r.sz,bidCum[i],maxCum,'bid')).join('');
      /* CUM is cumulative notional in USDT, not a size: it runs away from the mid, and the dollar
         sign travels with the number rather than living in a header the eye skips, because 127K
         beside a BTC size column reads as 127,000 BTC. */
      bookEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>CUM $</span></div>
        <div class="book-asks">${askRows}</div>
        <div class="book-mid"><span class="amber">${fmtPrice(mid)}</span><span class="hint">spread ${fmtSpread(bestBid,bestAsk)}</span></div>
        <div class="book-bids">${bidRows}</div>`;
      // trim the deepest row on each side until the ladder fits its box, so a row is never cut in half.
      // asks are laid out bottom-up against the mid, so their deep end is the FIRST child, not the last.
      requestAnimationFrame(()=>{
        const rowsH=el=>{ let h=0; for(const c of el.children) h+=c.getBoundingClientRect().height; return h; };
        const asksEl=bookEl.querySelector('.book-asks'), bidsEl=bookEl.querySelector('.book-bids');
        let g=60;
        while(asksEl && asksEl.children.length>1 && rowsH(asksEl)>asksEl.clientHeight+1 && g-->0) asksEl.firstElementChild.remove();
        g=60;
        while(bidsEl && bidsEl.children.length>1 && rowsH(bidsEl)>bidsEl.clientHeight+1 && g-->0) bidsEl.lastElementChild.remove();
      });
      const bidVol=bids.reduce((s,r)=>s+r.sz*r.px,0), askVol=asks.reduce((s,r)=>s+r.sz*r.px,0);
      const imb=bidVol/(bidVol+askVol)*100;
      if(prevMid!=null){ midHistory.push(mid-prevMid); if(midHistory.length>30) midHistory.shift(); }
      prevMid=mid;
      const move=midHistory.reduce((a,b)=>a+b,0);
      statsEl.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr">
          ${`<div class="tile"><div class="lbl">Bid side (top 30)</div><div class="val up" style="font-size:14px">$${fmtCompact(bidVol)}</div></div>`}
          ${`<div class="tile"><div class="lbl">Ask side (top 30)</div><div class="val down" style="font-size:14px">$${fmtCompact(askVol)}</div></div>`}
        </div>
        <div style="margin-top:9px" class="hint">BOOK IMBALANCE — ${imb.toFixed(1)}% BID</div>
        <div class="bar" style="height:6px;margin:4px 0 10px"><i style="width:${imb.toFixed(1)}%;background:${imb>50?'var(--up)':'var(--down)'}"></i></div>
        ${kv([
          ['Best bid',fmtPrice(bestBid)],
          ['Best ask',fmtPrice(bestAsk)],
          ['Spread',fmtSpread(bestBid,bestAsk)],
          ['Mid',fmtPrice(mid)],
          ['drift · last 30 book updates',`<span class="${cls(move)}">${move>=0?'+':''}${move.toFixed(2)} USDT</span>`],
          ['Trades seen',String(prints.length)]
        ])}
        <div class="hint" style="margin-top:9px;line-height:1.7">Bars are cumulative notional from the spread outward, both sides scaled to the larger of the two. Book imbalance above is the precise comparison. The ladder trims to what fits.</div>`;
    }

    async function pull(){
      if(priceOnly) return;
      const now=Date.now();
      const wantBook=now>=pauseUntil, wantTape=now>=tPauseUntil;
      if(!wantBook&&!wantTape) return;
      const [br,tr]=await Promise.allSettled([
        wantBook?V.okxBook(inst,40):Promise.resolve(null),
        wantTape?V.okxTrades(inst,40):Promise.resolve(null)
      ]);
      if(wantTape){
        if(tr.status==='fulfilled'&&tr.value){ prints=tr.value; printErr=''; tFails=0; }
        else if(tr.status==='rejected'){
          printErr=why(tr.reason);
          tFails=Math.min(tFails+1,5); tPauseUntil=Date.now()+backoff(tFails,4000);
        }
      }
      if(wantBook){
        if(br.status==='fulfilled'&&br.value){ paintBook(br.value); fails=0; }
        else{
          /* a venue that is refusing or stalling us is asked again on a widening interval, not every 1.5s */
          fails=Math.min(fails+1,5);
          pauseUntil=Date.now()+backoff(fails,4000);
          bookEl.innerHTML=`<div class="empty err">${esc(why(br.reason))} · RETRYING</div>`;
          if(statsEl) statsEl.innerHTML='';
        }
      }
      renderTape();
    }

    /* ---- depth across venues: every 6s, not with the 1.5s ladder ----
       three public books per cycle is well inside every venue's limit, and the ladder's own
       refresh is already the hot loop; this one only needs to be right, not instant. */
    async function pullVenues(){
      if(priceOnly) return;
      const my=++vToken;
      const names=['okx','gate','bitget'];
      const raw=await Promise.all(names.map(async n=>{
        try{ return depthStats(await VENUE_BOOKS[n](sym)); }
        catch(e){ return {venue:{okx:'OKX',gate:'Gate',bitget:'Bitget'}[n],missing:(e&&e.message)||'no answer'}; }
      }));
      if(my!==vToken) return;
      const live=raw.filter(r=>r&&!r.missing);
      const gone=raw.filter(r=>r&&r.missing);
      if(!live.length){
        vSt.innerHTML='';
        vTbl.innerHTML='<div class="empty err">no venue returned a book for '+esc(sym)+'-USDT</div>';
        return;
      }
      const midAll=live.reduce((s,r)=>s+r.mid,0)/live.length;
      const nbb=live.reduce((a,b)=>b.bb>a.bb?b:a);
      const nbo=live.reduce((a,b)=>b.ba<a.ba?b:a);
      const crossBp=(nbo.ba-nbb.bb)/midAll*1e4;
      const totBid=live.reduce((s,r)=>s+r.bidN,0), totAsk=live.reduce((s,r)=>s+r.askN,0);
      const okx=live.find(r=>r.venue==='OKX');
      const okxShare=okx&&totBid>0?okx.bidN/totBid*100:NaN;
      const stats=[];
      stats.push(`<span class="dv-stat"><i>best bid</i><b>${fmtPrice(nbb.bb)} <span class="dim">${esc(nbb.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>best ask</i><b>${fmtPrice(nbo.ba)} <span class="dim">${esc(nbo.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>cross-venue</i><b class="${crossBp<=0?'down':'flat'}">${crossBp.toFixed(2)} bp${crossBp<=0?' crossed':''}</b></span>`);
      if(isFinite(okxShare)) stats.push(`<span class="dv-stat"><i>okx share of 1% bid</i><b>${okxShare.toFixed(0)}%</b></span>`);
      stats.push(`<span class="dv-stat"><i>reporting</i><b>${live.length} of 3</b></span>`);
      if(gone.length) stats.push(`<span class="dv-stat"><i>note</i><b class="flat">${esc(gone.map(g=>g.venue+' '+g.missing).join(' · '))}</b></span>`);
      vSt.innerHTML=stats.join('');
      const rowFor=r=>{
        if(!r||r.missing) return `<tr><td style="text-align:left" class="dim">${esc(r?r.venue:'—')}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
        const share=totBid>0?r.bidN/totBid*100:NaN;
        return `<tr><td style="text-align:left">${esc(r.venue)}</td>
          <td class="num">${fmtPrice(r.mid)}</td>
          <td class="num">${r.spreadBp.toFixed(2)}</td>
          <td class="num">$${fmtCompact(r.bidN)}</td>
          <td class="num">$${fmtCompact(r.askN)}</td>
          <td class="num ${r.imb>=50?'up':'down'}">${isFinite(r.imb)?r.imb.toFixed(1)+'%':'—'}</td></tr>`;
      };
      vTbl.innerHTML=`<table><thead><tr>
        <th style="text-align:left">Venue</th><th>Mid</th><th>Spread bp</th><th>Bid $ ≤1%</th><th>Ask $ ≤1%</th><th>Bid imbalance</th>
      </tr></thead><tbody>${raw.map(rowFor).join('')}</tbody></table>
      <div class="hint" style="padding:5px 9px;line-height:1.55">${isFinite(okxShare)?`OKX holds <b class="${okxShare<50?'flat':'up'}">${okxShare.toFixed(0)}%</b> of the bid depth within 1% across these three venues, so one venue's book is ${okxShare<50?'not the market':'most of the market'}. `:''}Notional resting within 1% of each venue's own mid, from that venue's public level-2 feed. Cross-venue is the best ask minus the best bid across all three: at or below zero, the top of one book is through the top of another. A crossed reading is not free money: it usually means one book moved a moment before the other, and the size shown is what the two books actually carry. USD-quoted books (Coinbase, Kraken) are excluded because they are a different quote asset, not a different venue for the same instrument.</div>`;
    }

    pull(); pullLiq(); pullVenues();
    const timer=setInterval(pull,1500);
    const lTimer=setInterval(pullLiq,20000);
    const vTimer=setInterval(pullVenues,6000);
    support(sym).then(c=>{
      if(c.canBook||!c.known) return;
      priceOnly=true;
      try{ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    ctx.meta(`BOOK ${sym} · refreshing every 1.5s`);
    return {destroy(){ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }};
  }
};
+cum3(askCum[i])+')');
      for(let i=1;i<bidCum.length;i++) if(bidCum[i]<bidCum[i-1]-0.005) breaks.push('bid CUM fell at row '+(i+1)+' (
      const row=(px,sz,cum,max,side)=>`<div class="book-row ${side}"><span class="depth" style="width:${Math.min(100,cum/max*100).toFixed(1)}%"></span>`+
        `<span class="${side==='bid'?'up':'down'}">${fmtPrice(px)}</span><span>${sz6(sz)}</span><span>$${cum3(cum)}</span></div>`;
      const askRows=asks.map((r,i)=>row(r.px,r.sz,askCum[i],maxCum,'ask')).reverse().join('');
      const bidRows=bids.map((r,i)=>row(r.px,r.sz,bidCum[i],maxCum,'bid')).join('');
      /* CUM is cumulative notional in USDT, not a size: it runs away from the mid, and the dollar
         sign travels with the number rather than living in a header the eye skips, because 127K
         beside a BTC size column reads as 127,000 BTC. */
      bookEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>CUM $</span></div>
        <div class="book-asks">${askRows}</div>
        <div class="book-mid"><span class="amber">${fmtPrice(mid)}</span><span class="hint">spread ${fmtSpread(bestBid,bestAsk)}</span></div>
        <div class="book-bids">${bidRows}</div>`;
      // trim the deepest row on each side until the ladder fits its box, so a row is never cut in half.
      // asks are laid out bottom-up against the mid, so their deep end is the FIRST child, not the last.
      requestAnimationFrame(()=>{
        const rowsH=el=>{ let h=0; for(const c of el.children) h+=c.getBoundingClientRect().height; return h; };
        const asksEl=bookEl.querySelector('.book-asks'), bidsEl=bookEl.querySelector('.book-bids');
        let g=60;
        while(asksEl && asksEl.children.length>1 && rowsH(asksEl)>asksEl.clientHeight+1 && g-->0) asksEl.firstElementChild.remove();
        g=60;
        while(bidsEl && bidsEl.children.length>1 && rowsH(bidsEl)>bidsEl.clientHeight+1 && g-->0) bidsEl.lastElementChild.remove();
      });
      const bidVol=bids.reduce((s,r)=>s+r.sz*r.px,0), askVol=asks.reduce((s,r)=>s+r.sz*r.px,0);
      const imb=bidVol/(bidVol+askVol)*100;
      if(prevMid!=null){ midHistory.push(mid-prevMid); if(midHistory.length>30) midHistory.shift(); }
      prevMid=mid;
      const move=midHistory.reduce((a,b)=>a+b,0);
      statsEl.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr">
          ${`<div class="tile"><div class="lbl">Bid side (top 30)</div><div class="val up" style="font-size:14px">$${fmtCompact(bidVol)}</div></div>`}
          ${`<div class="tile"><div class="lbl">Ask side (top 30)</div><div class="val down" style="font-size:14px">$${fmtCompact(askVol)}</div></div>`}
        </div>
        <div style="margin-top:9px" class="hint">BOOK IMBALANCE — ${imb.toFixed(1)}% BID</div>
        <div class="bar" style="height:6px;margin:4px 0 10px"><i style="width:${imb.toFixed(1)}%;background:${imb>50?'var(--up)':'var(--down)'}"></i></div>
        ${kv([
          ['Best bid',fmtPrice(bestBid)],
          ['Best ask',fmtPrice(bestAsk)],
          ['Spread',fmtSpread(bestBid,bestAsk)],
          ['Mid',fmtPrice(mid)],
          ['drift · last 30 book updates',`<span class="${cls(move)}">${move>=0?'+':''}${move.toFixed(2)} USDT</span>`],
          ['Trades seen',String(prints.length)]
        ])}
        <div class="hint" style="margin-top:9px;line-height:1.7">Bars are cumulative notional from the spread outward, both sides scaled to the larger of the two. Book imbalance above is the precise comparison. The ladder trims to what fits.</div>`;
    }

    async function pull(){
      if(priceOnly) return;
      const now=Date.now();
      const wantBook=now>=pauseUntil, wantTape=now>=tPauseUntil;
      if(!wantBook&&!wantTape) return;
      const [br,tr]=await Promise.allSettled([
        wantBook?V.okxBook(inst,40):Promise.resolve(null),
        wantTape?V.okxTrades(inst,40):Promise.resolve(null)
      ]);
      if(wantTape){
        if(tr.status==='fulfilled'&&tr.value){ prints=tr.value; printErr=''; tFails=0; }
        else if(tr.status==='rejected'){
          printErr=why(tr.reason);
          tFails=Math.min(tFails+1,5); tPauseUntil=Date.now()+backoff(tFails,4000);
        }
      }
      if(wantBook){
        if(br.status==='fulfilled'&&br.value){ paintBook(br.value); fails=0; }
        else{
          /* a venue that is refusing or stalling us is asked again on a widening interval, not every 1.5s */
          fails=Math.min(fails+1,5);
          pauseUntil=Date.now()+backoff(fails,4000);
          bookEl.innerHTML=`<div class="empty err">${esc(why(br.reason))} · RETRYING</div>`;
          if(statsEl) statsEl.innerHTML='';
        }
      }
      renderTape();
    }

    /* ---- depth across venues: every 6s, not with the 1.5s ladder ----
       three public books per cycle is well inside every venue's limit, and the ladder's own
       refresh is already the hot loop; this one only needs to be right, not instant. */
    async function pullVenues(){
      if(priceOnly) return;
      const my=++vToken;
      const names=['okx','gate','bitget'];
      const raw=await Promise.all(names.map(async n=>{
        try{ return depthStats(await VENUE_BOOKS[n](sym)); }
        catch(e){ return {venue:{okx:'OKX',gate:'Gate',bitget:'Bitget'}[n],missing:(e&&e.message)||'no answer'}; }
      }));
      if(my!==vToken) return;
      const live=raw.filter(r=>r&&!r.missing);
      const gone=raw.filter(r=>r&&r.missing);
      if(!live.length){
        vSt.innerHTML='';
        vTbl.innerHTML='<div class="empty err">no venue returned a book for '+esc(sym)+'-USDT</div>';
        return;
      }
      const midAll=live.reduce((s,r)=>s+r.mid,0)/live.length;
      const nbb=live.reduce((a,b)=>b.bb>a.bb?b:a);
      const nbo=live.reduce((a,b)=>b.ba<a.ba?b:a);
      const crossBp=(nbo.ba-nbb.bb)/midAll*1e4;
      const totBid=live.reduce((s,r)=>s+r.bidN,0), totAsk=live.reduce((s,r)=>s+r.askN,0);
      const okx=live.find(r=>r.venue==='OKX');
      const okxShare=okx&&totBid>0?okx.bidN/totBid*100:NaN;
      const stats=[];
      stats.push(`<span class="dv-stat"><i>best bid</i><b>${fmtPrice(nbb.bb)} <span class="dim">${esc(nbb.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>best ask</i><b>${fmtPrice(nbo.ba)} <span class="dim">${esc(nbo.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>cross-venue</i><b class="${crossBp<=0?'down':'flat'}">${crossBp.toFixed(2)} bp${crossBp<=0?' crossed':''}</b></span>`);
      if(isFinite(okxShare)) stats.push(`<span class="dv-stat"><i>okx share of 1% bid</i><b>${okxShare.toFixed(0)}%</b></span>`);
      stats.push(`<span class="dv-stat"><i>reporting</i><b>${live.length} of 3</b></span>`);
      if(gone.length) stats.push(`<span class="dv-stat"><i>note</i><b class="flat">${esc(gone.map(g=>g.venue+' '+g.missing).join(' · '))}</b></span>`);
      vSt.innerHTML=stats.join('');
      const rowFor=r=>{
        if(!r||r.missing) return `<tr><td style="text-align:left" class="dim">${esc(r?r.venue:'—')}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
        const share=totBid>0?r.bidN/totBid*100:NaN;
        return `<tr><td style="text-align:left">${esc(r.venue)}</td>
          <td class="num">${fmtPrice(r.mid)}</td>
          <td class="num">${r.spreadBp.toFixed(2)}</td>
          <td class="num">$${fmtCompact(r.bidN)}</td>
          <td class="num">$${fmtCompact(r.askN)}</td>
          <td class="num ${r.imb>=50?'up':'down'}">${isFinite(r.imb)?r.imb.toFixed(1)+'%':'—'}</td></tr>`;
      };
      vTbl.innerHTML=`<table><thead><tr>
        <th style="text-align:left">Venue</th><th>Mid</th><th>Spread bp</th><th>Bid $ ≤1%</th><th>Ask $ ≤1%</th><th>Bid imbalance</th>
      </tr></thead><tbody>${raw.map(rowFor).join('')}</tbody></table>
      <div class="hint" style="padding:5px 9px;line-height:1.55">${isFinite(okxShare)?`OKX holds <b class="${okxShare<50?'flat':'up'}">${okxShare.toFixed(0)}%</b> of the bid depth within 1% across these three venues, so one venue's book is ${okxShare<50?'not the market':'most of the market'}. `:''}Notional resting within 1% of each venue's own mid, from that venue's public level-2 feed. Cross-venue is the best ask minus the best bid across all three: at or below zero, the top of one book is through the top of another. A crossed reading is not free money: it usually means one book moved a moment before the other, and the size shown is what the two books actually carry. USD-quoted books (Coinbase, Kraken) are excluded because they are a different quote asset, not a different venue for the same instrument.</div>`;
    }

    pull(); pullLiq(); pullVenues();
    const timer=setInterval(pull,1500);
    const lTimer=setInterval(pullLiq,20000);
    const vTimer=setInterval(pullVenues,6000);
    support(sym).then(c=>{
      if(c.canBook||!c.known) return;
      priceOnly=true;
      try{ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    ctx.meta(`BOOK ${sym} · refreshing every 1.5s`);
    return {destroy(){ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }};
  }
};
+cum3(bidCum[i-1])+' then 
      const row=(px,sz,cum,max,side)=>`<div class="book-row ${side}"><span class="depth" style="width:${Math.min(100,cum/max*100).toFixed(1)}%"></span>`+
        `<span class="${side==='bid'?'up':'down'}">${fmtPrice(px)}</span><span>${sz6(sz)}</span><span>$${cum3(cum)}</span></div>`;
      const askRows=asks.map((r,i)=>row(r.px,r.sz,askCum[i],maxCum,'ask')).reverse().join('');
      const bidRows=bids.map((r,i)=>row(r.px,r.sz,bidCum[i],maxCum,'bid')).join('');
      /* CUM is cumulative notional in USDT, not a size: it runs away from the mid, and the dollar
         sign travels with the number rather than living in a header the eye skips, because 127K
         beside a BTC size column reads as 127,000 BTC. */
      bookEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>CUM $</span></div>
        <div class="book-asks">${askRows}</div>
        <div class="book-mid"><span class="amber">${fmtPrice(mid)}</span><span class="hint">spread ${fmtSpread(bestBid,bestAsk)}</span></div>
        <div class="book-bids">${bidRows}</div>`;
      // trim the deepest row on each side until the ladder fits its box, so a row is never cut in half.
      // asks are laid out bottom-up against the mid, so their deep end is the FIRST child, not the last.
      requestAnimationFrame(()=>{
        const rowsH=el=>{ let h=0; for(const c of el.children) h+=c.getBoundingClientRect().height; return h; };
        const asksEl=bookEl.querySelector('.book-asks'), bidsEl=bookEl.querySelector('.book-bids');
        let g=60;
        while(asksEl && asksEl.children.length>1 && rowsH(asksEl)>asksEl.clientHeight+1 && g-->0) asksEl.firstElementChild.remove();
        g=60;
        while(bidsEl && bidsEl.children.length>1 && rowsH(bidsEl)>bidsEl.clientHeight+1 && g-->0) bidsEl.lastElementChild.remove();
      });
      const bidVol=bids.reduce((s,r)=>s+r.sz*r.px,0), askVol=asks.reduce((s,r)=>s+r.sz*r.px,0);
      const imb=bidVol/(bidVol+askVol)*100;
      if(prevMid!=null){ midHistory.push(mid-prevMid); if(midHistory.length>30) midHistory.shift(); }
      prevMid=mid;
      const move=midHistory.reduce((a,b)=>a+b,0);
      statsEl.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr">
          ${`<div class="tile"><div class="lbl">Bid side (top 30)</div><div class="val up" style="font-size:14px">$${fmtCompact(bidVol)}</div></div>`}
          ${`<div class="tile"><div class="lbl">Ask side (top 30)</div><div class="val down" style="font-size:14px">$${fmtCompact(askVol)}</div></div>`}
        </div>
        <div style="margin-top:9px" class="hint">BOOK IMBALANCE — ${imb.toFixed(1)}% BID</div>
        <div class="bar" style="height:6px;margin:4px 0 10px"><i style="width:${imb.toFixed(1)}%;background:${imb>50?'var(--up)':'var(--down)'}"></i></div>
        ${kv([
          ['Best bid',fmtPrice(bestBid)],
          ['Best ask',fmtPrice(bestAsk)],
          ['Spread',fmtSpread(bestBid,bestAsk)],
          ['Mid',fmtPrice(mid)],
          ['drift · last 30 book updates',`<span class="${cls(move)}">${move>=0?'+':''}${move.toFixed(2)} USDT</span>`],
          ['Trades seen',String(prints.length)]
        ])}
        <div class="hint" style="margin-top:9px;line-height:1.7">Bars are cumulative notional from the spread outward, both sides scaled to the larger of the two. Book imbalance above is the precise comparison. The ladder trims to what fits.</div>`;
    }

    async function pull(){
      if(priceOnly) return;
      const now=Date.now();
      const wantBook=now>=pauseUntil, wantTape=now>=tPauseUntil;
      if(!wantBook&&!wantTape) return;
      const [br,tr]=await Promise.allSettled([
        wantBook?V.okxBook(inst,40):Promise.resolve(null),
        wantTape?V.okxTrades(inst,40):Promise.resolve(null)
      ]);
      if(wantTape){
        if(tr.status==='fulfilled'&&tr.value){ prints=tr.value; printErr=''; tFails=0; }
        else if(tr.status==='rejected'){
          printErr=why(tr.reason);
          tFails=Math.min(tFails+1,5); tPauseUntil=Date.now()+backoff(tFails,4000);
        }
      }
      if(wantBook){
        if(br.status==='fulfilled'&&br.value){ paintBook(br.value); fails=0; }
        else{
          /* a venue that is refusing or stalling us is asked again on a widening interval, not every 1.5s */
          fails=Math.min(fails+1,5);
          pauseUntil=Date.now()+backoff(fails,4000);
          bookEl.innerHTML=`<div class="empty err">${esc(why(br.reason))} · RETRYING</div>`;
          if(statsEl) statsEl.innerHTML='';
        }
      }
      renderTape();
    }

    /* ---- depth across venues: every 6s, not with the 1.5s ladder ----
       three public books per cycle is well inside every venue's limit, and the ladder's own
       refresh is already the hot loop; this one only needs to be right, not instant. */
    async function pullVenues(){
      if(priceOnly) return;
      const my=++vToken;
      const names=['okx','gate','bitget'];
      const raw=await Promise.all(names.map(async n=>{
        try{ return depthStats(await VENUE_BOOKS[n](sym)); }
        catch(e){ return {venue:{okx:'OKX',gate:'Gate',bitget:'Bitget'}[n],missing:(e&&e.message)||'no answer'}; }
      }));
      if(my!==vToken) return;
      const live=raw.filter(r=>r&&!r.missing);
      const gone=raw.filter(r=>r&&r.missing);
      if(!live.length){
        vSt.innerHTML='';
        vTbl.innerHTML='<div class="empty err">no venue returned a book for '+esc(sym)+'-USDT</div>';
        return;
      }
      const midAll=live.reduce((s,r)=>s+r.mid,0)/live.length;
      const nbb=live.reduce((a,b)=>b.bb>a.bb?b:a);
      const nbo=live.reduce((a,b)=>b.ba<a.ba?b:a);
      const crossBp=(nbo.ba-nbb.bb)/midAll*1e4;
      const totBid=live.reduce((s,r)=>s+r.bidN,0), totAsk=live.reduce((s,r)=>s+r.askN,0);
      const okx=live.find(r=>r.venue==='OKX');
      const okxShare=okx&&totBid>0?okx.bidN/totBid*100:NaN;
      const stats=[];
      stats.push(`<span class="dv-stat"><i>best bid</i><b>${fmtPrice(nbb.bb)} <span class="dim">${esc(nbb.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>best ask</i><b>${fmtPrice(nbo.ba)} <span class="dim">${esc(nbo.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>cross-venue</i><b class="${crossBp<=0?'down':'flat'}">${crossBp.toFixed(2)} bp${crossBp<=0?' crossed':''}</b></span>`);
      if(isFinite(okxShare)) stats.push(`<span class="dv-stat"><i>okx share of 1% bid</i><b>${okxShare.toFixed(0)}%</b></span>`);
      stats.push(`<span class="dv-stat"><i>reporting</i><b>${live.length} of 3</b></span>`);
      if(gone.length) stats.push(`<span class="dv-stat"><i>note</i><b class="flat">${esc(gone.map(g=>g.venue+' '+g.missing).join(' · '))}</b></span>`);
      vSt.innerHTML=stats.join('');
      const rowFor=r=>{
        if(!r||r.missing) return `<tr><td style="text-align:left" class="dim">${esc(r?r.venue:'—')}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
        const share=totBid>0?r.bidN/totBid*100:NaN;
        return `<tr><td style="text-align:left">${esc(r.venue)}</td>
          <td class="num">${fmtPrice(r.mid)}</td>
          <td class="num">${r.spreadBp.toFixed(2)}</td>
          <td class="num">$${fmtCompact(r.bidN)}</td>
          <td class="num">$${fmtCompact(r.askN)}</td>
          <td class="num ${r.imb>=50?'up':'down'}">${isFinite(r.imb)?r.imb.toFixed(1)+'%':'—'}</td></tr>`;
      };
      vTbl.innerHTML=`<table><thead><tr>
        <th style="text-align:left">Venue</th><th>Mid</th><th>Spread bp</th><th>Bid $ ≤1%</th><th>Ask $ ≤1%</th><th>Bid imbalance</th>
      </tr></thead><tbody>${raw.map(rowFor).join('')}</tbody></table>
      <div class="hint" style="padding:5px 9px;line-height:1.55">${isFinite(okxShare)?`OKX holds <b class="${okxShare<50?'flat':'up'}">${okxShare.toFixed(0)}%</b> of the bid depth within 1% across these three venues, so one venue's book is ${okxShare<50?'not the market':'most of the market'}. `:''}Notional resting within 1% of each venue's own mid, from that venue's public level-2 feed. Cross-venue is the best ask minus the best bid across all three: at or below zero, the top of one book is through the top of another. A crossed reading is not free money: it usually means one book moved a moment before the other, and the size shown is what the two books actually carry. USD-quoted books (Coinbase, Kraken) are excluded because they are a different quote asset, not a different venue for the same instrument.</div>`;
    }

    pull(); pullLiq(); pullVenues();
    const timer=setInterval(pull,1500);
    const lTimer=setInterval(pullLiq,20000);
    const vTimer=setInterval(pullVenues,6000);
    support(sym).then(c=>{
      if(c.canBook||!c.known) return;
      priceOnly=true;
      try{ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    ctx.meta(`BOOK ${sym} · refreshing every 1.5s`);
    return {destroy(){ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }};
  }
};
+cum3(bidCum[i])+')');
      if(breaks.length) console.warn('LADDER GUARD',breaks);
      const row=(px,sz,cum,max,side)=>`<div class="book-row ${side}"><span class="depth" style="width:${Math.min(100,cum/max*100).toFixed(1)}%"></span>`+
        `<span class="${side==='bid'?'up':'down'}">${fmtPrice(px)}</span><span>${sz6(sz)}</span><span>$${cum3(cum)}</span></div>`;
      const askRows=asks.map((r,i)=>row(r.px,r.sz,askCum[i],maxCum,'ask')).reverse().join('');
      const bidRows=bids.map((r,i)=>row(r.px,r.sz,bidCum[i],maxCum,'bid')).join('');
      /* CUM is cumulative notional in USDT, not a size: it runs away from the mid, and the dollar
         sign travels with the number rather than living in a header the eye skips, because 127K
         beside a BTC size column reads as 127,000 BTC. */
      bookEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>CUM $</span></div>
        <div class="book-asks">${askRows}</div>
        <div class="book-mid"><span class="amber">${fmtPrice(mid)}</span><span class="hint">spread ${fmtSpread(bestBid,bestAsk)}</span></div>
        <div class="book-bids">${bidRows}</div>`;
      // trim the deepest row on each side until the ladder fits its box, so a row is never cut in half.
      // asks are laid out bottom-up against the mid, so their deep end is the FIRST child, not the last.
      requestAnimationFrame(()=>{
        const rowsH=el=>{ let h=0; for(const c of el.children) h+=c.getBoundingClientRect().height; return h; };
        const asksEl=bookEl.querySelector('.book-asks'), bidsEl=bookEl.querySelector('.book-bids');
        let g=60;
        while(asksEl && asksEl.children.length>1 && rowsH(asksEl)>asksEl.clientHeight+1 && g-->0) asksEl.firstElementChild.remove();
        g=60;
        while(bidsEl && bidsEl.children.length>1 && rowsH(bidsEl)>bidsEl.clientHeight+1 && g-->0) bidsEl.lastElementChild.remove();
      });
      const bidVol=bids.reduce((s,r)=>s+r.sz*r.px,0), askVol=asks.reduce((s,r)=>s+r.sz*r.px,0);
      const imb=bidVol/(bidVol+askVol)*100;
      if(prevMid!=null){ midHistory.push(mid-prevMid); if(midHistory.length>30) midHistory.shift(); }
      prevMid=mid;
      const move=midHistory.reduce((a,b)=>a+b,0);
      statsEl.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr">
          ${`<div class="tile"><div class="lbl">Bid side (top 30)</div><div class="val up" style="font-size:14px">$${fmtCompact(bidVol)}</div></div>`}
          ${`<div class="tile"><div class="lbl">Ask side (top 30)</div><div class="val down" style="font-size:14px">$${fmtCompact(askVol)}</div></div>`}
        </div>
        <div style="margin-top:9px" class="hint">BOOK IMBALANCE — ${imb.toFixed(1)}% BID</div>
        <div class="bar" style="height:6px;margin:4px 0 10px"><i style="width:${imb.toFixed(1)}%;background:${imb>50?'var(--up)':'var(--down)'}"></i></div>
        ${kv([
          ['Best bid',fmtPrice(bestBid)],
          ['Best ask',fmtPrice(bestAsk)],
          ['Spread',fmtSpread(bestBid,bestAsk)],
          ['Mid',fmtPrice(mid)],
          ['drift · last 30 book updates',`<span class="${cls(move)}">${move>=0?'+':''}${move.toFixed(2)} USDT</span>`],
          ['Trades seen',String(prints.length)]
        ])}
        <div class="hint" style="margin-top:9px;line-height:1.7">Bars are cumulative notional from the spread outward, both sides scaled to the larger of the two. Book imbalance above is the precise comparison. The ladder trims to what fits.</div>`;
    }

    async function pull(){
      if(priceOnly) return;
      const now=Date.now();
      const wantBook=now>=pauseUntil, wantTape=now>=tPauseUntil;
      if(!wantBook&&!wantTape) return;
      const [br,tr]=await Promise.allSettled([
        wantBook?V.okxBook(inst,40):Promise.resolve(null),
        wantTape?V.okxTrades(inst,40):Promise.resolve(null)
      ]);
      if(wantTape){
        if(tr.status==='fulfilled'&&tr.value){ prints=tr.value; printErr=''; tFails=0; }
        else if(tr.status==='rejected'){
          printErr=why(tr.reason);
          tFails=Math.min(tFails+1,5); tPauseUntil=Date.now()+backoff(tFails,4000);
        }
      }
      if(wantBook){
        if(br.status==='fulfilled'&&br.value){ paintBook(br.value); fails=0; }
        else{
          /* a venue that is refusing or stalling us is asked again on a widening interval, not every 1.5s */
          fails=Math.min(fails+1,5);
          pauseUntil=Date.now()+backoff(fails,4000);
          bookEl.innerHTML=`<div class="empty err">${esc(why(br.reason))} · RETRYING</div>`;
          if(statsEl) statsEl.innerHTML='';
        }
      }
      renderTape();
    }

    /* ---- depth across venues: every 6s, not with the 1.5s ladder ----
       three public books per cycle is well inside every venue's limit, and the ladder's own
       refresh is already the hot loop; this one only needs to be right, not instant. */
    async function pullVenues(){
      if(priceOnly) return;
      const my=++vToken;
      const names=['okx','gate','bitget'];
      const raw=await Promise.all(names.map(async n=>{
        try{ return depthStats(await VENUE_BOOKS[n](sym)); }
        catch(e){ return {venue:{okx:'OKX',gate:'Gate',bitget:'Bitget'}[n],missing:(e&&e.message)||'no answer'}; }
      }));
      if(my!==vToken) return;
      const live=raw.filter(r=>r&&!r.missing);
      const gone=raw.filter(r=>r&&r.missing);
      if(!live.length){
        vSt.innerHTML='';
        vTbl.innerHTML='<div class="empty err">no venue returned a book for '+esc(sym)+'-USDT</div>';
        return;
      }
      const midAll=live.reduce((s,r)=>s+r.mid,0)/live.length;
      const nbb=live.reduce((a,b)=>b.bb>a.bb?b:a);
      const nbo=live.reduce((a,b)=>b.ba<a.ba?b:a);
      const crossBp=(nbo.ba-nbb.bb)/midAll*1e4;
      const totBid=live.reduce((s,r)=>s+r.bidN,0), totAsk=live.reduce((s,r)=>s+r.askN,0);
      const okx=live.find(r=>r.venue==='OKX');
      const okxShare=okx&&totBid>0?okx.bidN/totBid*100:NaN;
      const stats=[];
      stats.push(`<span class="dv-stat"><i>best bid</i><b>${fmtPrice(nbb.bb)} <span class="dim">${esc(nbb.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>best ask</i><b>${fmtPrice(nbo.ba)} <span class="dim">${esc(nbo.venue)}</span></b></span>`);
      stats.push(`<span class="dv-stat"><i>cross-venue</i><b class="${crossBp<=0?'down':'flat'}">${crossBp.toFixed(2)} bp${crossBp<=0?' crossed':''}</b></span>`);
      if(isFinite(okxShare)) stats.push(`<span class="dv-stat"><i>okx share of 1% bid</i><b>${okxShare.toFixed(0)}%</b></span>`);
      stats.push(`<span class="dv-stat"><i>reporting</i><b>${live.length} of 3</b></span>`);
      if(gone.length) stats.push(`<span class="dv-stat"><i>note</i><b class="flat">${esc(gone.map(g=>g.venue+' '+g.missing).join(' · '))}</b></span>`);
      vSt.innerHTML=stats.join('');
      const rowFor=r=>{
        if(!r||r.missing) return `<tr><td style="text-align:left" class="dim">${esc(r?r.venue:'—')}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
        const share=totBid>0?r.bidN/totBid*100:NaN;
        return `<tr><td style="text-align:left">${esc(r.venue)}</td>
          <td class="num">${fmtPrice(r.mid)}</td>
          <td class="num">${r.spreadBp.toFixed(2)}</td>
          <td class="num">$${fmtCompact(r.bidN)}</td>
          <td class="num">$${fmtCompact(r.askN)}</td>
          <td class="num ${r.imb>=50?'up':'down'}">${isFinite(r.imb)?r.imb.toFixed(1)+'%':'—'}</td></tr>`;
      };
      vTbl.innerHTML=`<table><thead><tr>
        <th style="text-align:left">Venue</th><th>Mid</th><th>Spread bp</th><th>Bid $ ≤1%</th><th>Ask $ ≤1%</th><th>Bid imbalance</th>
      </tr></thead><tbody>${raw.map(rowFor).join('')}</tbody></table>
      <div class="hint" style="padding:5px 9px;line-height:1.55">${isFinite(okxShare)?`OKX holds <b class="${okxShare<50?'flat':'up'}">${okxShare.toFixed(0)}%</b> of the bid depth within 1% across these three venues, so one venue's book is ${okxShare<50?'not the market':'most of the market'}. `:''}Notional resting within 1% of each venue's own mid, from that venue's public level-2 feed. Cross-venue is the best ask minus the best bid across all three: at or below zero, the top of one book is through the top of another. A crossed reading is not free money: it usually means one book moved a moment before the other, and the size shown is what the two books actually carry. USD-quoted books (Coinbase, Kraken) are excluded because they are a different quote asset, not a different venue for the same instrument.</div>`;
    }

    pull(); pullLiq(); pullVenues();
    const timer=setInterval(pull,1500);
    const lTimer=setInterval(pullLiq,20000);
    const vTimer=setInterval(pullVenues,6000);
    support(sym).then(c=>{
      if(c.canBook||!c.known) return;
      priceOnly=true;
      try{ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }catch(e){}
      mountPriceOnly(host,ctx,sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    ctx.meta(`BOOK ${sym} · refreshing every 1.5s`);
    return {destroy(){ clearInterval(timer); clearInterval(lTimer); clearInterval(vTimer); }};
  }
};
