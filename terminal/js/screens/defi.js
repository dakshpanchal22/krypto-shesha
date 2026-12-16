import { subscribe } from '../core/feeds.js?v=127';
import { panel, tile, makeTable } from '../ui/components.js?v=127';
import { fmtCompact, esc } from '../core/util.js?v=127';

export default {
  id:'defi', title:'DEFI — CHAIN TVL',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.5fr 1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"head head" "tbl trend"';
    host.innerHTML=[
      panel({title:'TOTAL VALUE LOCKED · ALL CHAINS',src:'defillama',inner:'<div class="pad" id="df-head">loading…</div>'}),
      panel({title:'CHAINS BY TVL',src:'defillama /v2/chains',inner:'<div class="tbl-scroll" id="df-tbl"><div class="empty">loading…</div></div>'}),
      panel({title:'TOTAL TVL · LAST 90 DAYS',src:'defillama',inner:'<div class="pad" id="df-trend"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['head','tbl','trend'][i]; });
    const head=host.querySelector('#df-head'), tblHost=host.querySelector('#df-tbl'), trend=host.querySelector('#df-trend');
    let table;
    const offChains=subscribe('chains',rows=>{
      if(!rows||!rows.length) return;
      const total=rows.reduce((s,r)=>s+r.tvl,0);
      head.innerHTML=`<div class="tiles" style="grid-template-columns:repeat(4,1fr)">
        ${tile('Total TVL','$'+fmtCompact(total),rows.length+' chains')}
        ${tile('Largest chain',esc(rows[0].name),'$'+fmtCompact(rows[0].tvl))}
        ${tile('Top 5 share',(rows.slice(0,5).reduce((s,r)=>s+r.tvl,0)/total*100).toFixed(1)+'%','concentration')}
        ${tile('Chains > $1B',String(rows.filter(r=>r.tvl>1e9).length),'real money')}
      </div>`;
      const cols=[
        {k:'name',label:'Chain',align:'left',fmt:r=>esc(r.name)},
        {k:'sym',label:'Token',align:'left',mob:false,fmt:r=>`<span class="dim">${esc(r.sym||'')}</span>`},
        {k:'tvl',label:'TVL',fmt:r=>'$'+fmtCompact(r.tvl)},
        {k:'share',label:'Share',fmt:r=>(r.tvl/total*100).toFixed(2)+'%'}
      ];
      const rows2=rows.slice(0,60).map(r=>({...r,share:r.tvl/total*100}));
      if(!table) table=makeTable(tblHost,{cols,rows:rows2,sortKey:'tvl'});
      else table.setRows(rows2);
      ctx.meta(`${rows.length} chains · $${fmtCompact(total)} locked`);
    });
    const offTotal=subscribe('llamatotal',hist=>{
      if(!hist||!hist.length) return;
      const cut=hist.slice(-90);
      const min=Math.min(...cut.map(h=>h.v)), max=Math.max(...cut.map(h=>h.v));
      const pts=cut.map((h,i)=>`${(i/(cut.length-1)*260).toFixed(1)},${(120-((h.v-min)/((max-min)||1))*110).toFixed(1)}`).join(' ');
      const now=cut[cut.length-1].v, then=cut[0].v;
      const chg=(now/then-1)*100;
      trend.innerHTML=`<svg viewBox="0 0 260 120" width="100%" height="120" preserveAspectRatio="none">
          <polyline points="${pts}" fill="none" stroke="${chg>=0?'#2fd48a':'#ff4d5f'}" stroke-width="1.6"/></svg>
        <div class="hint" style="margin-top:6px">90 days: <span class="${chg>=0?'up':'down'}">${chg>=0?'+':''}${chg.toFixed(1)}%</span> ·
        now $${fmtCompact(now)} · low $${fmtCompact(min)} · high $${fmtCompact(max)}</div>
        <div class="hint" style="margin-top:8px;line-height:1.7">TVL is the value deposited in a chain's contracts. It is a measure of use, not of price.</div>`;
    });
    return {destroy(){ offChains(); offTotal(); }};
  }
};
