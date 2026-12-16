import { subscribe, get } from '../core/feeds.js?v=144';
import { panel, makeTable, toast } from '../ui/components.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=144';
import { list as watchList } from '../core/watchlist.js?v=144';
import { build } from '../core/registry.js?v=157';

/* The watchlist is the one screen that can hold a ticker the venue does not list, because the user
   types the symbol himself. It used to drop those rows silently — a watched asset simply vanished
   from the table with no explanation, which is the worst of both worlds: he cannot tell whether the
   feed is slow or the asset was never tradable here. Now every watched symbol keeps its row, and the
   registry says what it is and what the terminal can do with it. */
export default {
  id:'watch', title:'WATCHLIST',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"t"';
    host.innerHTML=[
      panel({title:'TRACKED PAIRS',src:'okx spot + perps · coingecko registry',cls:'p-main',inner:
        `<div class="pad hint" id="w-h" style="padding:5px 10px;border-bottom:1px solid var(--line)"></div>
         <div class="tbl-scroll" id="w-tbl"><div class="empty">loading…</div></div>`})
    ].join('');
    host.querySelector('.panel').style.gridArea='t';
    const hEl=host.querySelector('#w-h'), tblHost=host.querySelector('#w-tbl');
    let table, index=null, dead=false;

    const cols=[
      {k:'sym',label:'Symbol',align:'left',fmt:r=>esc(r.sym)+`<span class="q">${r.perp?'PERP':(r.live?'USDT':'')}</span>`},
      {k:'name',label:'Name',align:'left',fmt:r=>r.name?esc(String(r.name).slice(0,22)):'<span class="dim">not in the registry</span>',mob:false},
      {k:'last',label:'Last',fmt:r=>r.live?fmtPrice(r.last):'—'},
      {k:'chg',label:'24h %',fmt:r=>r.live?fmtPct(r.chg):'—',cls:r=>r.live?cls(r.chg):'flat'},
      {k:'cov',label:'Coverage',fmt:r=>r.cov,cls:r=>r.covCls},
      {k:'vol',label:'Quote Vol',fmt:r=>r.live?'$'+fmtCompact(r.vol):'—',mob:false},
      {k:'spread',label:'Spread bp',fmt:r=>r.live&&isFinite(r.spread)?r.spread.toFixed(1):'—',mob:false}
    ];

    /* what the registry knows about a symbol, and what that means for this screen */
    function fromRegistry(sym){
      if(!index) return {name:'',cov:'READING REGISTRY',covCls:'dim'};
      const arr=index.bySym.get(sym);
      if(!arr||!arr.length) return {name:'',cov:'NOT IN REGISTRY',covCls:'dim'};
      const a=arr[0];
      if(a.shared&&!a.leader) return {name:a.name,cov:'TICKER SHARED',covCls:'dim'};
      const venues=[];
      if(a.okx) venues.push('OKX');
      if(a.gate) venues.push('Gate');
      if(a.bitget) venues.push('Bitget');
      return {name:a.name,cov:venues.length?venues.join(' '):'PRICE ONLY',covCls:venues.length?'up':'flat'};
    }

    function rows(){
      const spot=new Map((get('spot')||[]).map(r=>[r.sym,r]));
      const perp=new Map((get('swaps')||[]).map(r=>[r.sym,r]));
      return watchList().map(sym=>{
        const s=spot.get(sym);
        if(s) return {sym,live:true,last:s.last,chg:s.chg,high:s.high,low:s.low,vol:s.vol,spread:(s.ask-s.bid)/s.ask*10000,...fromRegistry(sym)};
        const p=perp.get(sym);
        if(p) return {sym,perp:true,live:true,last:p.last,chg:p.chg,high:NaN,low:NaN,vol:p.vol,spread:NaN,...fromRegistry(sym)};
        /* no OKX row: keep the row and say so. The registry supplies the name and the reason. */
        return {sym,live:false,perp:false,last:NaN,chg:NaN,vol:NaN,spread:NaN,...fromRegistry(sym)};
      });
    }
    function paint(){
      if(dead) return;
      const rs=rows(), syms=watchList();
      const live=rs.filter(r=>r.live).length;
      const priceOnly=rs.length-live;
      /* the count is the fact, so it goes in the panel header where it cannot collide with anything.
         The keyboard hints are for a desktop and are hidden on a phone, where the header is all the
         room there is. */
      const srcEl=host.querySelector('.panel-hd .src');
      /* 9px dim grey turned "8" into something that reads as "0" on a phone. The counts are the fact,
         so on a narrow screen they go up a size and the digits go bold; the words stay quiet. */
      if(srcEl){
        const narrow=window.innerWidth<760;
        srcEl.style.fontSize=narrow?'11px':'';
        /* at 11px the count needs the room the 46% cap gives it; the title ellipsises instead,
           because a truncated count is a wrong count while a truncated title is still a title */
        srcEl.style.flex=narrow?'1 1 auto':'';
        srcEl.style.maxWidth=narrow?'none':'';
        srcEl.innerHTML=narrow
          ? `<b>${syms.length}</b> tracked · <b>${priceOnly}</b> price-only`
          : `<b>${syms.length}</b> tracked · <b>${live}</b> OKX pair${live===1?'':'s'}${priceOnly?` · <b>${priceOnly}</b> price-only`:''}`;
      }
      hEl.innerHTML=`<span class="hide-m"><b class="amber">W</b> on any table row adds or removes it · <b class="amber">ADD SOL</b> / <b class="amber">DEL SOL</b> from the command line · ENTER opens the contract</span>`;
      if(!table) table=makeTable(tblHost,{cols,rows:rs,sortKey:null,empty:'watchlist empty — type ADD BTC',onSelect:r=>ctx.nav('des',{sym:r.sym})});
      else table.setRows(rs);
      ctx.meta(`${syms.length} tracked · ${live} with venue data${priceOnly?` · ${priceOnly} price-only`:''}`);
    }
    const offs=[subscribe('spot',paint),subscribe('swaps',paint)];
    const onCh=()=>{ paint(); toast('watchlist updated',watchList().join(' · ')); };
    window.addEventListener('watch-change',onCh);
    paint();
    /* the registry is cached for hours, so this costs nothing after the first visit anywhere */
    build().then(i=>{ if(dead) return; index=i; paint(); }).catch(()=>{});
    return {destroy(){ dead=true; offs.forEach(f=>f()); window.removeEventListener('watch-change',onCh); }};
  }
};
