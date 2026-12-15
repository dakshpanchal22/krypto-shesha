import { subscribe, get } from '../core/feeds.js?v=17';
import { panel, tile, makeTable, kv } from '../ui/components.js?v=17';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=17';

export default {
  id:'deriv', title:'DERIVATIVES — PERPS, FUNDING, OPEN INTEREST',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.6fr 1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"tbl rail"';
    host.innerHTML=[
      panel({title:'USDT PERPETUALS · FUNDING · OPEN INTEREST',src:'okx · bitget',inner:'<div class="tbl-scroll" id="dv-tbl"><div class="empty">loading perps…</div></div>'}),
      panel({title:'FUNDING EXTREMES',src:'bitget usdt-futures',inner:'<div class="pad" id="dv-rail"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['tbl','rail'][i]; });
    const tblHost=host.querySelector('#dv-tbl'), rail=host.querySelector('#dv-rail');
    let table;

    function build(){
      const swaps=get('swaps')||[], spot=get('spot')||[];
      const fund=get('funding')||new Map(), oi=get('oi')||new Map();
      if(!swaps.length) return;
      const spotMap=new Map(spot.map(r=>[r.sym,r]));
      const rows=swaps.map(s=>{
        const sp=spotMap.get(s.sym);
        const f=fund.get(s.sym);
        return {
          sym:s.sym, last:s.last, chg:s.chg, vol:s.vol,
          oi:oi.get(s.sym)||0,
          rate:f?f.rate*100:NaN,
          next:f?f.next:0,
          basis:sp?((s.last/sp.last-1)*100):NaN
        };
      }).filter(r=>r.oi>0||r.vol>0);
      const cols=[
        {k:'sym',label:'Contract',align:'left',fmt:r=>esc(r.sym)+'<span class="q">&nbsp;PERP</span>'},
        {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
        {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
        {k:'rate',label:'Funding 8h',fmt:r=>isFinite(r.rate)?r.rate.toFixed(4)+'%':'—',cls:r=>cls(r.rate)},
        {k:'next',label:'Next',fmt:r=>r.next?new Date(r.next).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'—',mob:false},
        {k:'oi',label:'Open interest',fmt:r=>'$'+fmtCompact(r.oi)},
        {k:'basis',label:'Basis',fmt:r=>isFinite(r.basis)?r.basis.toFixed(3)+'%':'—',cls:r=>cls(r.basis),mob:false},
        {k:'vol',label:'Vol',fmt:r=>'$'+fmtCompact(r.vol),mob:false}
      ];
      if(!table) table=makeTable(tblHost,{cols,rows,sortKey:'oi',onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else table.setRows(rows);

      const withRate=[...rows].filter(r=>isFinite(r.rate)&&r.oi>1e5).sort((a,b)=>b.rate-a.rate);
      const totalOi=rows.reduce((s,r)=>s+r.oi,0);
      const btc=rows.find(r=>r.sym==='BTC'), eth=rows.find(r=>r.sym==='ETH');
      rail.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr">
          ${tile('Total OI',`$${fmtCompact(totalOi)}`,rows.length+' contracts')}
          ${tile('BTC share',totalOi?((btc?btc.oi:0)/totalOi*100).toFixed(1)+'%':'—','of open interest')}
        </div>
        <div class="hint" style="margin:10px 0 4px">MOST POSITIVE FUNDING (LONGS PAY)</div>
        ${withRate.slice(0,6).map(r=>`<div style="display:flex;justify-content:space-between;font-size:11px;padding:1px 0">
          <span>${esc(r.sym)}</span><span class="up">${r.rate.toFixed(4)}%</span></div>`).join('')}
        <div class="hint" style="margin:10px 0 4px">MOST NEGATIVE FUNDING (SHORTS PAY)</div>
        ${withRate.slice(-6).reverse().map(r=>`<div style="display:flex;justify-content:space-between;font-size:11px;padding:1px 0">
          <span>${esc(r.sym)}</span><span class="down">${r.rate.toFixed(4)}%</span></div>`).join('')}
        <div class="hint" style="margin-top:12px;line-height:1.7">Funding is what one side pays the other to hold the perp. Positive means longs are paying, so the crowd is leaning long.
        Basis is perp minus spot on the same venue: positive basis means the perp trades rich.</div>`;
      ctx.meta(`${rows.length} perps · OI $${fmtCompact(totalOi)}`);
    }
    const offs=[subscribe('swaps',build),subscribe('spot',build),subscribe('funding',build),subscribe('oi',build)];
    return {destroy(){ offs.forEach(f=>f()); }};
  }
};
