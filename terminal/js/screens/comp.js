// Side-by-side comparison of two to four contracts, one column per symbol.
import { subscribe, get } from '../core/feeds.js?v=138';
import { panel } from '../ui/components.js?v=138';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=138';
import * as V from '../data/venues.js?v=138';

const WINDOWS=[['24h','24h'],['7d','7d'],['30d','30d']];

export default {
  id:'comp', title:'COMPARE',
  mount(host,ctx){
    const syms=(ctx.params.syms||['BTC','ETH']).slice(0,4);
    let win=ctx.params.win||'24h';
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"c"';
    host.innerHTML=[
      panel({title:`COMPARE · ${syms.join(' · ')}`,src:'okx spot + perps · bitget funding',cls:'p-main',inner:
        `<div class="pad hint" id="c-h" style="padding:5px 10px;border-bottom:1px solid var(--line)"></div>
         <div class="tbl-scroll" id="c-tbl"><div class="empty">loading…</div></div>`})
    ].join('');
    host.querySelector('.panel').style.gridArea='c';
    const hEl=host.querySelector('#c-h'), tblHost=host.querySelector('#c-tbl');

    const spot=new Map(), swap=new Map();
    let funding=new Map(), oi=new Map(), sparks=new Map(), cur=0;

    function rows(){
      const out=[];
      for(const s of syms){
        const sp=spot.get(s), sw=swap.get(s), f=funding.get(s);
        const ref=sw||sp;
        const mid=sp&&sp.bid&&sp.ask?(sp.bid+sp.ask)/2:NaN;
        out.push({
          sym:s,
          last:ref?ref.last:NaN,
          chg:ref?ref.chg:NaN,
          high:sp?sp.high:(sw?NaN:NaN),
          low:sp?sp.low:NaN,
          rate:f&&isFinite(f.rate)?f.rate*100:NaN, ivl:f&&isFinite(f.ivl)&&f.ivl>0?f.ivl:8,
          oi:oi.get(s),
          basis:sp&&sw&&sp.last?(sw.last/sp.last-1)*100:NaN,
          spread:mid?(sp.ask-sp.bid)/mid*10000:NaN,
          vol:ref?ref.vol:NaN
        });
      }
      return out;
    }

    function sparkline(values){
      const W=112, H=30, pad=2;
      if(!values||values.length<2) return '';
      let lo=Math.min(...values), hi=Math.max(...values);
      if(hi===lo){ hi=lo+1; lo=lo-1; }
      const x=i=>pad+(i/(values.length-1))*(W-pad*2);
      const y=v=>H-pad-((v-lo)/(hi-lo))*(H-pad*2);
      const pts=values.map((v,i)=>`${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
      const up=values[values.length-1]>=values[0];
      const col=up?'#2fd48a':'#ff4d5f';
      return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:26px;display:block" aria-hidden="true">
        <polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>`;
    }

    function paint(){
      const rs=rows();
      const series=r=>{ const s=sparks.get(r.sym); return s&&s.win===win?s.v:null; };
      const net=r=>{ const v=series(r); return v&&v.length>1?(v[v.length-1]/v[0]-1)*100:NaN; };
      const head=`<tr><th class="hide-m">Metric</th>${rs.map((r,i)=>
        `<th class="col ${i===cur?'on':''}" data-i="${i}">
           <div class="csym">${esc(r.sym)}</div>
           <div class="cpx">${fmtPrice(r.last)}</div>
           <div class="cchg ${cls(r.chg)}">${fmtPct(r.chg)}</div>
         </th>`).join('')}</tr>`;
      const row=(label,fmt,clsOf,hideOnPhone)=>`<tr><td class="hide-m dim">${label}</td>${rs.map(r=>{
        const v=fmt(r);
        return `<td class="${clsOf?clsOf(r):''}${hideOnPhone?' hide-m':''}">${v}</td>`;
      }).join('')}</tr>`;
      tblHost.innerHTML=`<table class="comp">
        <thead>${head}</thead>
        <tbody>
          ${row('24h',r=>fmtPct(r.chg),r=>cls(r.chg))}
          ${row(`Window (${win})`,r=>{const n=net(r); return isFinite(n)?fmtPct(n):'—';},r=>cls(net(r)))}
          ${row('Spark',r=>sparkline(series(r)))}
          ${row('24h low – high',r=>isFinite(r.low)&&isFinite(r.high)?`${fmtPrice(r.low)} – ${fmtPrice(r.high)}`:'—',null,true)}
          ${row('Funding / period',r=>isFinite(r.rate)?r.rate.toFixed(4)+'%'+`<span class="iv">${isFinite(r.ivl)?r.ivl:8}h</span>`:'—',r=>cls(r.rate))}
          ${row('Open interest',r=>r.oi?'$'+fmtCompact(r.oi):'—')}
          ${row('Basis',r=>isFinite(r.basis)?r.basis.toFixed(3)+'%':'—',r=>cls(r.basis))}
          ${row('Spread',r=>isFinite(r.spread)?r.spread.toFixed(1)+' bp':'—')}
          ${row('Quote vol',r=>r.vol?'$'+fmtCompact(r.vol):'—',null,true)}
        </tbody></table>`;
      hEl.innerHTML=`<span class="hint kb">← → pick a column · ENTER opens that security page · [ ] window ${win} · ${syms.length} contracts</span>`;
      const ths=[...tblHost.querySelectorAll('th')].slice(1);
      ths.forEach((th,i)=>th.onclick=()=>{ cur=i; paint(); if(window.matchMedia('(max-width:820px)').matches&&syms[i]) ctx.nav('des',{sym:syms[i]}); });
    }

    async function loadSparks(){
      // the series is only meaningful with the window it was fetched for: press ] twice quickly
      // and two loads race, so each carries its window and a stale one is thrown away
      const w=win;
      const map=new Map();
      await Promise.all(syms.map(async s=>{
        try{
          // the spark and the Window row both measure this series, so its length has to be the
          // window: 24 x 1h, 168 x 1h, 180 x 4h. 300 4h candles is 50 days, not 30.
          const cfg=w==='24h'?{tf:'1h',n:24}:w==='7d'?{tf:'1h',n:168}:{tf:'4h',n:180};
          const rows=await V.okxCandles(`${s}-USDT`,cfg.tf,cfg.n);
          map.set(s,{win:w,v:(rows||[]).map(c=>c.c)});
        }catch(e){ map.set(s,{win:w,v:[]}); }
      }));
      if(win!==w) return;
      sparks=map;
    }

    function fromFeeds(){
      for(const r of get('spot')||[]) if(syms.includes(r.sym)) spot.set(r.sym,r);
      for(const r of get('swaps')||[]) if(syms.includes(r.sym)) swap.set(r.sym,r);
      const f=get('funding'); if(f&&typeof f.get==='function') funding=f;
      const o=get('oi'); if(o&&typeof o.get==='function') oi=o;
    }

    function paintAll(){ fromFeeds(); paint(); }

    paintAll();
    loadSparks().then(paint);
    const offs=['spot','swaps','funding','oi'].map(k=>subscribe(k,paintAll));
    const timer=setInterval(()=>{ loadSparks().then(paint); }, 60000);
    ctx.meta(`COMPARE ${syms.join(' ')} · ${win} window · live okx + bitget`);

    return {
      destroy(){ offs.forEach(f=>f&&f()); clearInterval(timer); },
      onKey(e){
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
          cur=(cur+(e.key==='ArrowRight'?1:-1)+syms.length)%syms.length;
          paint();
          ctx.meta(`COMPARE ${syms.join(' ')} · column ${syms[cur]}`);
          return true;
        }
        if(e.key==='Enter'){
          ctx.nav('des',{sym:syms[cur]});
          return true;
        }
        if(e.key===']'||e.key==='['){
          const i=WINDOWS.findIndex(w=>w[0]===win);
          win=WINDOWS[(i+(e.key===']'?1:-1)+WINDOWS.length)%WINDOWS.length][0];
          loadSparks().then(paint);
          ctx.meta(`COMPARE ${syms.join(' ')} · ${win} window`);
          return true;
        }
        return false;
      }
    };
  }
};
