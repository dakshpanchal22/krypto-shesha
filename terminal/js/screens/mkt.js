import { subscribe, get } from '../core/feeds.js?v=202';
import { panel, tile, makeTable } from '../ui/components.js?v=144';
import { fmtPrice, fmtPct, cls, fmtCompact, esc } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=211';

/* one honest line: which venue, what it said, and that we are trying again.
   Built from the error object itself so this panel works whichever build of the fetch layer is cached. */
function why(e){
  /* only the venue and an HTTP status ever reach the screen. A raw fetch error string reads to a
     user as a bug in the product rather than a bug in the feed, so it is never printed. */
  const h=String((e&&e.host)||'').replace(/^www\./,'').toUpperCase();
  return (h?h+' NOT ANSWERING':'NO ANSWER')+' · '+((e&&e.status)?('HTTP '+e.status):'NO ANSWER');
}

const SPARK_TTL=300000, sparkCache=new Map(), sparkBusy=new Set();
function sparkData(sym){ const e=sparkCache.get(sym); return e&&Date.now()-e.at<SPARK_TTL?e.v:null; }
function sparkCell(sym){
  const v=sparkData(sym);
  if(!v||v.length<2) return '<span class="dim">·</span>';
  let lo=Math.min(...v), hi=Math.max(...v);
  if(hi===lo){ hi=lo+1; lo=lo-1; }
  const W=74, H=18, x=i=>1+(i/(v.length-1))*(W-2), y=p=>H-2-((p-lo)/(hi-lo))*(H-4);
  const pts=v.map((p,i)=>`${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const col=v[v.length-1]>=v[0]?'#2fd48a':'#ff4d5f';
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1"/></svg>`;
}
async function ensureSparks(syms){
  let added=false;
  const need=syms.filter(s=>!sparkData(s)&&!sparkBusy.has(s));
  for(let i=0;i<need.length;i+=2){
    const chunk=need.slice(i,i+2);
    chunk.forEach(s=>sparkBusy.add(s));
    await Promise.all(chunk.map(async s=>{
      try{ const rows=await V.okxCandles(`${s}-USDT`,'1h',24); sparkCache.set(s,{at:Date.now(),v:(rows||[]).map(c=>c.c)}); added=true; }
      catch(e){ sparkCache.set(s,{at:Date.now(),v:[]}); }
      sparkBusy.delete(s);
    }));
  }
  return added;
}

export default {
  id:'mkt', title:'MARKETS — SPOT MONITOR',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.7fr 1fr';
    host.style.gridTemplateRows='1fr auto';
    host.innerHTML=[
      panel({title:'MARKET MONITOR · OKX SPOT · USDT PAIRS',src:'okx.com',inner:'<div class="tbl-scroll" id="m-all"><div class="empty">loading tickers…</div></div>'}),
      panel({title:'MOVERS · 24H',src:'okx',inner:'<div class="tbl-scroll" id="m-mov"><div class="empty">loading…</div></div>'}),
      panel({title:'BREADTH & LIQUIDITY',src:'okx · bitget funding',inner:'<div id="m-breadth" class="pad"></div>'})
    ].join('');
    host.style.gridTemplateAreas='"a b" "a c"';
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['a','b','c'][i]; });

    const all=host.querySelector('#m-all'), mov=host.querySelector('#m-mov'), breadth=host.querySelector('#m-breadth');
    const mountAt={sparkAt:0};
    let tableAll, tableMov;
    const off=subscribe('spot',(rawRows,meta)=>{
      if(!rawRows){
        /* nothing to draw and we know why: name the venue and say we are retrying, never a bare spinner */
        if(meta&&meta.error){
          tableAll=null; tableMov=null;
          const line=`<div class="empty err">${esc(why(meta.error))} · RETRYING</div>`;
          all.innerHTML=line; mov.innerHTML=line; breadth.innerHTML=line;
        }
        return;
      }
      /* breadth and the volume table are crypto only: OKX lists tokenised equities and gold beside it */
      /* stablecoin-to-stablecoin pairs are mint and redeem flow, not market activity */
      const STABLE=new Set(['USDC','USDT','DAI','TUSD','USDD','FDUSD','PYUSD','USDE','USDP','GUSD','LUSD','RLUSD','USDG','USD0','EURT','EURS','EURC','AEUR']);
      const rows=rawRows.filter(r=>(r.cls||'crypto')==='crypto'&&!STABLE.has(r.sym));
      const sorted=[...rows].sort((a,b)=>b.vol-a.vol);
      const top=sorted.slice(0,60);
      const cols=[
        {k:'sym',label:'Symbol',align:'left',fmt:r=>`${esc(r.sym)}<span class="q">USDT</span>`},
        {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
        {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
        {k:'spark',label:'24h shape',fmt:r=>sparkCell(r.sym),mob:false},
        {k:'high',label:'24h High',fmt:r=>fmtPrice(r.high),mob:false},
        {k:'low',label:'24h Low',fmt:r=>fmtPrice(r.low),mob:false},
        {k:'vol',label:'Quote Vol',fmt:r=>'$'+fmtCompact(r.vol)}
      ];
      if(!tableAll) tableAll=makeTable(all,{cols,rows:top,sortKey:'vol',onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else tableAll.setRows(top);
      if(Date.now()-(mountAt.sparkAt||0)>60000){
        mountAt.sparkAt=Date.now();
        ensureSparks(top.slice(0,16).map(r=>r.sym)).then(added=>{ if(added&&tableAll) tableAll.setRows(top); });
      }

      const byChg=[...rows].filter(r=>r.vol>250000).sort((a,b)=>b.chg-a.chg);
      /* label the split: without it the last gainer's +4% runs straight into the worst loser's -39% */
      const gainN=byChg.filter(r=>r.chg>0).length, loseN=byChg.filter(r=>r.chg<0).length;
      const movers=[
        {__group:`GAINING · top ${Math.min(16,gainN)} of ${gainN} up`},
        ...byChg.slice(0,16),
        {__group:`LOSING · bottom ${Math.min(16,loseN)} of ${loseN} down`},
        ...byChg.slice(-16).reverse()
      ];
      const mcols=[
        {k:'sym',label:'Symbol',align:'left',fmt:r=>esc(r.sym)},
        {k:'last',label:'Last',fmt:r=>fmtPrice(r.last),mob:false},
        {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
        {k:'vol',label:'Quote Vol',fmt:r=>'$'+fmtCompact(r.vol),mob:false}
      ];
      if(!tableMov) tableMov=makeTable(mov,{cols:mcols,rows:movers,sortKey:null,onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else tableMov.setRows(movers);

      const up=rows.filter(r=>r.chg>0).length, down=rows.filter(r=>r.chg<0).length;
      const total=rows.length||1;
      const vol=rows.reduce((s,r)=>s+(r.vol||0),0);
      const avg=rows.reduce((s,r)=>s+(r.chg||0),0)/total;
      const gain=byChg[0], lose=byChg[byChg.length-1];
      breadth.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr 1fr">
          ${tile('Pairs',total,'trading now')}
          ${tile('Advancing',`<span class="up">${up}</span>`,`${(up/total*100).toFixed(0)}% of book`)}
          ${tile('Declining',`<span class="down">${down}</span>`,`${(down/total*100).toFixed(0)}% of book`)}
        </div>
        <div class="tiles" style="grid-template-columns:1fr 1fr;margin-top:1px">
          ${tile('Average 24h',`<span class="${cls(avg)}">${fmtPct(avg)}</span>`,'across all crypto USDT pairs')}
          ${tile('USDT Volume',`$${fmtCompact(vol)}`,'24h, OKX spot')}
        </div>
        <div style="margin-top:9px" class="hint">BREADTH</div>
        <div class="bar" style="margin:4px 0 10px"><i style="width:${(up/total*100).toFixed(1)}%;background:var(--up)"></i></div>
        <div class="hint" style="line-height:1.7">Best ${gain?`<span class="up">${esc(gain.sym)} ${fmtPct(gain.chg)}</span>`:''} ·
        Worst ${lose?`<span class="down">${esc(lose.sym)} ${fmtPct(lose.chg)}</span>`:''}</div>
        <div class="hint" style="margin-top:8px">Click any row for its security page. Type a symbol + GP for the chart.</div>`;
      ctx.meta(`${total} crypto USDT pairs · updated ${new Date().toLocaleTimeString('en-GB')}`);
    });
    return {destroy(){ off(); }};
  }
};
