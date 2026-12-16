import { subscribe } from '../core/feeds.js?v=144';
import { panel, kv } from '../ui/components.js?v=144';
import { fmtPrice, fmtCompact, fmtSz, fmtSpread, cls, esc } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=144';

/* one honest line: which venue, what it said, and that we are trying again.
   Built from the error object itself so this panel works whichever build of the fetch layer is cached. */
function why(e){
  const h=String((e&&e.host)||'').replace(/^www\./,'').toUpperCase();
  const r=(e&&e.reason)||'';
  const w=(e&&e.status)?('HTTP '+e.status):(/failed to fetch|networkerror|load failed/i.test(r)?'NO ANSWER':(r||'NO ANSWER'));
  return (h?h+' NOT ANSWERING':'NO ANSWER')+' · '+String(w).toUpperCase();
}

export default {
  id:'book', title:'ORDER BOOK & TAPE',
  mount(host,ctx){
    const sym=ctx.params.sym||'BTC', inst=`${sym}-USDT`;
    host.style.gridTemplateColumns='1.35fr 1fr';
    host.style.gridTemplateRows='1fr 1fr';
    host.style.gridTemplateAreas='"bk tape" "bk stats"';
    host.innerHTML=[
      panel({title:`${sym}-USDT · DEPTH`,src:'okx level2',inner:'<div class="book" id="b-book"><div class="empty">loading…</div></div>'}),
      panel({title:'TIME & SALES',src:'okx trades',inner:'<div class="tape-list" id="b-tape"></div>'}),
      panel({title:'MICROSTRUCTURE',src:'computed from the book',inner:'<div class="pad" id="b-stats"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['bk','tape','stats'][i]; });
    const bookEl=host.querySelector('#b-book'), tapeEl=host.querySelector('#b-tape'), statsEl=host.querySelector('#b-stats');
    let prevMid=null, midHistory=[];

    let fails=0, pauseUntil=0;
    async function pull(){
      if(Date.now()<pauseUntil) return;
      try{
        const [b,t]=await Promise.all([V.okxBook(inst,40),V.okxTrades(inst,40)]);
        const bids=b.bids.slice(0,30), asks=b.asks.slice(0,30);
        const bestBid=bids[0]?bids[0].px:0, bestAsk=asks[0]?asks[0].px:0;
        const mid=(bestBid+bestAsk)/2;
        const maxSz=Math.max(...bids.map(r=>r.sz),...asks.map(r=>r.sz))||1;
        let ca=0, cb=0;
        const askCum=asks.map(r=>{ ca+=r.sz*r.px; return ca; });
        const bidCum=bids.map(r=>{ cb+=r.sz*r.px; return cb; });
        const maxCum=Math.max(ca,cb)||1;
        const row=(px,sz,cum,max,side)=>`<div class="book-row ${side}"><span class="depth" style="width:${Math.min(100,cum/max*100).toFixed(1)}%"></span>`+
          `<span class="${side==='bid'?'up':'down'}">${fmtPrice(px)}</span><span>${fmtSz(sz)}</span><span>${fmtCompact(cum)}</span></div>`;
        const askRows=asks.map((r,i)=>row(r.px,r.sz,askCum[i],maxCum,'ask')).reverse().join('');
        const bidRows=bids.map((r,i)=>row(r.px,r.sz,bidCum[i],maxCum,'bid')).join('');
        bookEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>CUM</span></div>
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
        const hhmmss=(ms)=>{ const d=new Date(ms);
          return d.toLocaleTimeString('en-GB',{hour12:false})+'.'+String(d.getMilliseconds()).padStart(3,'0'); };
        tapeEl.innerHTML=`<div class="book-head"><span>PRICE</span><span>SIZE</span><span>NOTIONAL</span><span>TIME</span></div>`+
          t.slice(0,34).map(x=>`<div><span class="${x.side==='buy'?'up':'down'}">${fmtPrice(x.px)}</span>`+
            `<span>${fmtSz(x.sz)}</span><span>${'$'+fmtCompact(x.px*x.sz)}</span>`+
            `<span>${hhmmss(x.ts)}</span></div>`).join('');
        // the tape prints the exchange's own trade time, so say how fresh the newest print is
        if(t[0]){
          const age=(Date.now()-t[0].ts)/1000;
          const srcEl=host.querySelectorAll('.panel')[1]?.querySelector('.src');
          if(srcEl) srcEl.textContent=`okx trades · newest ${age<10?age.toFixed(1):Math.round(age)}s ago`;
        }
        // cut the tape on a row boundary so the panel edge never slices a print
        requestAnimationFrame(()=>{
          let g=40;
          while(tapeEl.scrollHeight>tapeEl.clientHeight+1 && tapeEl.children.length>2 && g-->0) tapeEl.lastElementChild.remove();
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
            ['Trades seen',String(t.length)]
          ])}
          <div class="hint" style="margin-top:9px;line-height:1.7">Bars are cumulative notional from the spread outward, both sides scaled to the larger of the two. Book imbalance above is the precise comparison. The ladder trims to what fits.</div>`;
        fails=0;
      }catch(e){
        /* a venue that is refusing or stalling us is asked again on a widening interval, not every 1.5s */
        fails=Math.min(fails+1,5);
        pauseUntil=Date.now()+Math.min(60000,4000*Math.pow(2,fails-1))*(0.85+Math.random()*0.3);
        bookEl.innerHTML=`<div class="empty err">${esc(why(e))} · RETRYING</div>`;
        if(tapeEl) tapeEl.innerHTML='';
        if(statsEl) statsEl.innerHTML='';
      }
    }
    pull();
    const timer=setInterval(pull,1500);
    ctx.meta(`BOOK ${sym} · refreshing every 1.5s`);
    return {destroy(){ clearInterval(timer); }};
  }
};
