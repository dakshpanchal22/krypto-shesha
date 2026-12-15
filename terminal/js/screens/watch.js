import { subscribe } from '../core/feeds.js?v=23';
import { panel, makeTable } from '../ui/components.js?v=23';
import { fmtPrice, fmtPct, fmtCompact, cls, esc, lsGet, lsSet } from '../core/util.js?v=23';

const KEY='ks.watch';
const DEFAULT=['BTC','ETH','SOL','XRP','DOGE','BNB'];

export default {
  id:'watch', title:'WATCHLIST',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"h" "t"';
    host.innerHTML=[
      panel({title:'WATCHLIST',src:'stored in this browser',inner:'<div class="pad hint" id="w-h"></div>',cls:'p-h'}),
      panel({title:'TRACKED PAIRS',src:'okx spot',inner:'<div class="tbl-scroll" id="w-tbl"><div class="empty">loading…</div></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['h','t'][i]; });
    const hEl=host.querySelector('#w-h'), tblHost=host.querySelector('#w-tbl');
    let table, syms=lsGet(KEY,DEFAULT);
    if(!Array.isArray(syms)||!syms.length) syms=DEFAULT;
    const cols=[
      {k:'sym',label:'Symbol',align:'left',fmt:r=>esc(r.sym)+'<span class="q">USDT</span>'},
      {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
      {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
      {k:'high',label:'24h High',fmt:r=>fmtPrice(r.high),mob:false},
      {k:'low',label:'24h Low',fmt:r=>fmtPrice(r.low),mob:false},
      {k:'vol',label:'Quote Vol',fmt:r=>'$'+fmtCompact(r.vol)},
      {k:'spread',label:'Spread %',fmt:r=>(((r.ask-r.bid)/r.ask)*100).toFixed(3)+'%',mob:false}
    ];
    function render(all){
      const view=syms.map(s=>(all||[]).find(r=>r.sym===s)).filter(Boolean);
      hEl.innerHTML=`${view.length} pairs tracked · add with <b class="amber">ADD SOL</b> · remove with <b class="amber">DEL SOL</b> · click a row for the security page`;
      if(!table) table=makeTable(tblHost,{cols,rows:view,sortKey:null,empty:'watchlist empty — type ADD BTC',onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else table.setRows(view);
    }
    let all=[];
    const off=subscribe('spot',d=>{ if(d){ all=d; render(all); } });
    const onCh=()=>{ syms=lsGet(KEY,DEFAULT); render(all); };
    window.addEventListener('watch-change',onCh);
    ctx.meta(`watchlist · ${syms.length} pairs`);
    return {destroy(){ off(); window.removeEventListener('watch-change',onCh); }};
  }
};
