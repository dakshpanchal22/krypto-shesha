import { subscribe, get } from '../core/feeds.js?v=26';
import { panel, makeTable, toast } from '../ui/components.js?v=26';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=26';
import { list as watchList } from '../core/watchlist.js?v=26';

export default {
  id:'watch', title:'WATCHLIST',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"h" "t"';
    host.innerHTML=[
      panel({title:'WATCHLIST',src:'stored in this browser',inner:'<div class="pad hint" id="w-h"></div>',cls:'p-main'}),
      panel({title:'TRACKED PAIRS',src:'okx spot + perps',inner:'<div class="tbl-scroll" id="w-tbl"><div class="empty">loading…</div></div>',cls:'p-main'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>p.style.gridArea=['h','t'][i]);
    const hEl=host.querySelector('#w-h'), tblHost=host.querySelector('#w-tbl');
    let table;
    const cols=[
      {k:'sym',label:'Symbol',align:'left',fmt:r=>esc(r.sym)+`<span class="q">${r.perp?'PERP':'USDT'}</span>`},
      {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
      {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
      {k:'high',label:'24h High',fmt:r=>fmtPrice(r.high),mob:false},
      {k:'low',label:'24h Low',fmt:r=>fmtPrice(r.low),mob:false},
      {k:'vol',label:'Quote Vol',fmt:r=>'$'+fmtCompact(r.vol)},
      {k:'spread',label:'Spread %',fmt:r=>isFinite(r.spread)?r.spread.toFixed(3)+'%':'—',mob:false}
    ];
    function rows(){
      const spot=new Map((get('spot')||[]).map(r=>[r.sym,r]));
      const perp=new Map((get('swaps')||[]).map(r=>[r.sym,r]));
      return watchList().map(sym=>{
        const s=spot.get(sym);
        if(s) return {sym, last:s.last, chg:s.chg, high:s.high, low:s.low, vol:s.vol, spread:(s.ask-s.bid)/s.ask*100};
        const p=perp.get(sym);
        if(p) return {sym, perp:true, last:p.last, chg:p.chg, high:NaN, low:NaN, vol:p.vol, spread:NaN};
        return null;
      }).filter(Boolean);
    }
    function paint(){
      const rs=rows(), syms=watchList();
      hEl.innerHTML=`${syms.length} tracked · <b class="amber">W</b> on any table row adds or removes it · <b class="amber">ADD SOL</b> / <b class="amber">DEL SOL</b> from the command line · ENTER on a row opens the contract`;
      if(!table) table=makeTable(tblHost,{cols,rows:rs,sortKey:null,empty:'watchlist empty — type ADD BTC',onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else table.setRows(rs);
      ctx.meta(`${syms.length} pairs tracked · ${rs.length} priced`);
    }
    const offs=[subscribe('spot',paint),subscribe('swaps',paint)];
    const onCh=()=>{ paint(); toast('watchlist updated',watchList().join(' · ')); };
    window.addEventListener('watch-change',onCh);
    paint();
    return {destroy(){ offs.forEach(f=>f()); window.removeEventListener('watch-change',onCh); }};
  }
};
