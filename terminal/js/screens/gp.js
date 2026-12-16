import { subscribe, get } from '../core/feeds.js?v=144';
import { panel, kv } from '../ui/components.js?v=144';
import { createChart } from '../ui/chart.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, cls, esc, pctChange } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=144';
import { support, priceOnlyHtml } from '../core/coverage.js?v=155';

/* one honest line: which venue, what it said, and that we are trying again.
   Built from the error object itself so this panel works whichever build of the fetch layer is cached. */
function why(e){
  /* only the venue and an HTTP status ever reach the screen. A raw fetch error string reads to a
     user as a bug in the product rather than a bug in the feed, so it is never printed. */
  const h=String((e&&e.host)||'').replace(/^www\./,'').toUpperCase();
  return (h?h+' NOT ANSWERING':'NO ANSWER')+' · '+((e&&e.status)?('HTTP '+e.status):'NO ANSWER');
}

const TFS=[['1m','1m'],['5m','5m'],['15m','15m'],['1h','1h'],['4h','4h'],['1d','1d']];
const TFWORD={'1m':'1 MIN','5m':'5 MIN','15m':'15 MIN','1h':'1 HOUR','4h':'4 HOUR','1d':'1 DAY'};

export default {
  id:'gp', title:'GRAPH',
  mount(host,ctx){
    const sym=ctx.params.sym||'BTC', inst=`${sym}-USDT`;
    let tf=ctx.params.tf||'1h';
    host.style.gridTemplateColumns='1fr 252px';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"tf rail" "chart rail"';
    host.innerHTML=[
      panel({title:`${sym}-USDT · ${tf}`,src:'okx candles',inner:'<div class="pad" id="g-tf"></div>',cls:'p-tf'}),
      panel({title:'GRAPH',src:'',inner:'<div class="chart-wrap" id="g-chart"></div>'}),
      panel({title:'LEVELS',src:'live',inner:'<div class="pad" id="g-rail"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['tf','chart','rail'][i]; });
    const tfHost=host.querySelector('#g-tf'), rail=host.querySelector('#g-rail');
    let chart=createChart(host.querySelector('#g-chart'));
    let candles=[];

    function paintTf(){
      tfHost.innerHTML=`<div class="tf">${TFS.map(([k,l])=>`<button data-tf="${k}" class="${k===tf?'on':''}">${l}</button>`).join('')}
        <span class="hint kb" style="margin-left:10px">SPACE or [ ] cycles timeframe · ← → walk the bars · ESC leaves the cursor</span></div>`;
      tfHost.querySelectorAll('button').forEach(b=>b.onclick=()=>{ tf=b.dataset.tf; paintTf(); load(); });
    }
    let retryT=null, fails=0, broken=false, priceOnly=false;
    /* one shared rule for every panel that draws market structure: no venue pair, no chart. */
    support(sym).then(c=>{
      if(c.canChart||!c.known) return;
      priceOnly=true; clearTimeout(retryT);
      host.innerHTML=priceOnlyHtml(sym,c);
      ctx.meta(`${sym} · no OKX pair · price only`);
    }).catch(()=>{});
    async function load(){
      clearTimeout(retryT);
      if(priceOnly) return;
      try{
        candles=await V.okxCandles(inst,tf,300);
        if(broken){ /* the error line replaced the canvas, so build the chart again before drawing */
          chart.destroy(); chart=createChart(host.querySelector('#g-chart')); broken=false;
        }
        chart.setData(candles);
        paintRail();
        fails=0;
        host.querySelector('.p-tf .panel-hd span').textContent=`${sym}-USDT · ${tf}`;
      }catch(e){
        fails=Math.min(fails+1,5);
        const box=host.querySelector('#g-chart');
        if(box){ box.innerHTML=`<div class="empty err">${esc(why(e))} · RETRYING</div>`; broken=true; }
        retryT=setTimeout(load,Math.round(Math.min(120000,8000*Math.pow(2,fails-1))*(0.85+Math.random()*0.3)));
      }
    }
    function paintRail(){
      const spot=(get('spot')||[]).find(r=>r.sym===sym);
      if(!candles.length) return;
      const first=candles[0].c, last=candles[candles.length-1].c;
      const hi=Math.max(...candles.map(c=>c.h)), lo=Math.min(...candles.map(c=>c.l));
      const pos=(last-lo)/((hi-lo)||1)*100;
      const vol=candles.reduce((s,c)=>s+c.v,0);
      const closes=candles.map(c=>c.c);
      const ma=n=>closes.slice(-n).reduce((a,b)=>a+b,0)/Math.min(n,closes.length);
      rail.innerHTML=`
        <div class="tile" style="background:transparent;padding:0 0 8px">
          <div class="lbl">${esc(sym)} / USDT</div>
          <div class="val ${cls(spot?spot.chg:pctChange(last,first))}">${fmtPrice(spot?spot.last:last)}</div>
          <div class="sub">${fmtPct(spot?spot.chg:pctChange(last,first))} 24h · ${fmtPct(pctChange(last,first))} over ${candles.length} bars</div>
        </div>
        ${kv([
          ['Window high',fmtPrice(hi)],
          ['Window low',fmtPrice(lo)],
          ['Range position',pos.toFixed(1)+'%'],
          ['MA20',fmtPrice(ma(20))],
          ['MA50',fmtPrice(ma(50))],
          ['MA200',fmtPrice(ma(200))],
          ['Bars',String(candles.length)],
          ['Volume',fmtCompact(vol)]
        ])}
        <div class="hint" style="margin:10px 0 3px">WHERE PRICE SITS IN THE WINDOW</div>
        <div class="bar" style="height:6px"><i style="width:${pos.toFixed(1)}%"></i></div>
        <div class="hint" style="margin-top:10px;line-height:1.7">MA20 ${ma(20)>ma(50)?'<span class="up">above</span>':'<span class="down">below</span>'} MA50 ·
        price ${last>ma(20)?'above':'below'} MA20</div>`;
    }
    paintTf(); load();
    const off=subscribe('spot',()=>paintRail());
    ctx.meta(`GP ${sym} · ${tf} · ${candles.length||300} bars from OKX`);
    return {destroy(){ off(); clearTimeout(retryT); chart.destroy(); },
      onKey(e){
        if(['ArrowLeft','ArrowRight','Home','End','Escape'].includes(e.key)){
          const n=candles.length;
          if(!n) return false;
          if(e.key==='Escape'){ chart.setCursor(null); ctx.meta(`GP ${sym} · ${tf.toUpperCase()}`); return true; }
          let i=chart.cursor();
          if(i==null) i=n-1;
          if(e.key==='ArrowLeft') i-=1;
          else if(e.key==='ArrowRight') i+=1;
          else if(e.key==='Home') i=0;
          else if(e.key==='End') i=n-1;
          const at=chart.setCursor(i);
          const c=chart.bar();
          if(c&&at!=null){
            const d=new Date(c.t);
            const stamp=d.toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
            ctx.meta(`BAR ${at+1}/${n} · ${stamp} · O ${fmtPrice(c.o)} H ${fmtPrice(c.h)} L ${fmtPrice(c.l)} C ${fmtPrice(c.c)} · vol ${fmtCompact(c.v)}`);
          }
          return true;
        }
        const step=e.key===']'?1:e.key==='['?-1:e.code==='Space'?1:0;
        if(!step) return false;
        const i=TFS.findIndex(t=>t[0]===tf);
        tf=TFS[(i+step+TFS.length)%TFS.length][0];
        paintTf(); load();
        ctx.meta(`GP ${sym} · ${TFWORD[tf]||tf} bars · space or [ ] cycles timeframe`);
        return true;
      }};
  }
};
