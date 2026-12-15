import { subscribe } from '../core/feeds.js?v=27';
import { panel, makeTable } from '../ui/components.js?v=27';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=27';

export default {
  id:'scrn', title:'SCREENER',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"f" "t"';
    host.innerHTML=[
      panel({title:'FILTER',src:'',inner:`<div class="pad" style="display:flex;gap:8px;align-items:center">
        <span class="hint">QUERY</span>
        <input id="s-q" placeholder="type to filter: BTC, SOL, USDT…" style="flex:1;background:#0a0d0f;border:1px solid var(--line2);padding:3px 7px;outline:none"/>
        <span class="hint" id="s-n"></span></div>`,cls:'p-f'}),
      panel({title:'ALL OKX USDT SPOT PAIRS',src:'okx.com',inner:'<div class="tbl-scroll" id="s-tbl"><div class="empty">loading…</div></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['f','t'][i]; });
    const q=host.querySelector('#s-q'), tblHost=host.querySelector('#s-tbl'), nEl=host.querySelector('#s-n');
    let rows=[], table, filter='';
    const cols=[
      {k:'sym',label:'Symbol',align:'left',fmt:r=>esc(r.sym)+'<span class="q">USDT</span>'},
      {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
      {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
      {k:'high',label:'24h High',fmt:r=>fmtPrice(r.high),mob:false},
      {k:'low',label:'24h Low',fmt:r=>fmtPrice(r.low),mob:false},
      {k:'range',label:'Range %',fmt:r=>((r.high-r.low)/(r.low||1)*100).toFixed(2)+'%',mob:false},
      {k:'vol',label:'Quote Vol',fmt:r=>'$'+fmtCompact(r.vol)},
      {k:'bid',label:'Bid',fmt:r=>fmtPrice(r.bid),mob:false},
      {k:'ask',label:'Ask',fmt:r=>fmtPrice(r.ask),mob:false}
    ];
    function render(){
      const f=filter.toUpperCase();
      const view=rows.filter(r=>!f||r.sym.includes(f));
      nEl.textContent=`${view.length} of ${rows.length}`;
      if(!table) table=makeTable(tblHost,{cols,rows:view,sortKey:'vol',onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else table.setRows(view);
      ctx.meta(`${view.length} pairs · sorted by quote volume · click a header to re-sort`);
    }
    q.oninput=()=>{ filter=q.value; render(); };
    const off=subscribe('spot',d=>{ if(d&&d.length){ rows=d; render(); } });
    return {destroy(){ off(); }};
  }
};
