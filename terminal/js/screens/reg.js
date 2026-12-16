import { panel, makeTable } from '../ui/components.js?v=144';
import { get, lastUpdate } from '../core/feeds.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=144';
import { build, search, top, coverage } from '../core/registry.js?v=157';

const AGE=ms=>{ if(!ms) return '—'; const s=Math.round((Date.now()-ms)/1000);
  return s<90?`${s}s`:`${Math.round(s/60)}m`; };

export default {
  id:'reg', title:'ASSET REGISTRY — EVERY ASSET, AND WHAT THE TERMINAL CAN DO WITH IT',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"reg"';
    host.innerHTML=[
      panel({title:'ASSET REGISTRY · SEARCH EVERY LISTED ASSET',src:'coingecko · okx · gate · bitget',srcShort:'registry',
        inner:'<div class="dv-stats" id="rg-st"></div>'+
              '<div class="pad" style="padding:6px 8px;display:flex;gap:8px;align-items:center;border-bottom:1px solid var(--line)">'+
                '<input id="rg-q" placeholder="search a ticker or a name — BTC, pepe, jupiter" spellcheck="false" aria-label="search the asset registry" '+
                'style="flex:1 1 auto;min-width:0;background:#0b0f12;border:1px solid var(--line);color:var(--text);padding:6px 9px;font:inherit;letter-spacing:.06em"/>'+
                '<span class="hint" id="rg-count"></span>'+
              '</div>'+
              '<div class="tbl-scroll" id="rg-tbl" style="flex:1 1 auto;min-height:0"><div class="empty">loading the registry…</div></div>'+
              '<div class="hint" id="rg-note" style="padding:5px 9px;line-height:1.55"></div>'})
    ].join('');
    const ps=[...host.querySelectorAll('.panel')];
    ps[0].style.gridArea='reg'; ps[0].classList.add('p-main');

    const stEl=host.querySelector('#rg-st'), tblEl=host.querySelector('#rg-tbl'),
          qEl=host.querySelector('#rg-q'), cntEl=host.querySelector('#rg-count'), noteEl=host.querySelector('#rg-note');
    let index=null, table=null, rows=[], mode='top';

    const venueBadges=a=>{
      const on=(name,has)=>`<span class="${has?'up':'dim'}" style="opacity:${has?1:.35}">${name}</span>`;
      return `${on('OKX',a.okx)} ${on('GATE',a.gate)} ${on('BITGET',a.bitget)}`;
    };

    function paint(list,label){
      /* a LIVE row must carry a number. When CoinGecko's priced set does not reach an asset but an
         OKX pair exists, the terminal already holds that price on its own spot feed: use it, and the
         panel's own feed age is what the reader sees for freshness. */
      const spot=get('spot')||[];
      const spotMap=new Map(spot.map(x=>[x.sym,x]));
      rows=list.map(a=>{
        const live=spotMap.get(a.sym);
        const a2=(a.price==null&&live&&live.last&&!a.shared)?{...a,price:live.last,chg:(a.chg==null?live.chg:a.chg),fromFeed:true}:a;
        return paintRow(a2);
      });
      function paintRow(a){
        const cov=coverage(a);
        const label=cov.shared?'TICKER SHARED':(cov.priceOnly?'PRICE ONLY':'LIVE');
        return {...a,rankSort:a.rank||1e9,depth:label,depthCls:cov.shared?'dim':(cov.priceOnly?'flat':'up'),
          venues:cov.shared?'ticker belongs to another coin':(cov.venues.join(' ')||'—')};
      }
      const cols=[
        {k:'rank',label:'#',fmt:r=>r.rank?String(r.rank):'—',mob:false},
        {k:'sym',label:'Ticker',align:'left',fmt:r=>`<b>${esc(r.sym)}</b>`},
        {k:'name',label:'Name',align:'left',fmt:r=>esc(String(r.name||'').slice(0,28)),mob:false},
        {k:'price',label:'Price',fmt:r=>r.price!=null?fmtPrice(r.price):'—'},
        {k:'chg',label:'24h',fmt:r=>r.chg!=null?fmtPct(r.chg):'—',cls:r=>cls(r.chg)},
        {k:'mcap',label:'Mkt cap',fmt:r=>r.mcap?'$'+fmtCompact(r.mcap):'—',mob:false},
        {k:'venues',label:'Venues',fmt:r=>r.venues,mob:false},
        {k:'depth',label:'Coverage',fmt:r=>r.depth,cls:r=>r.depthCls}
      ];
      if(!table) table=makeTable(tblEl,{cols,rows,sortKey:'rankSort',sortDir:1,rowKey:r=>r.sym+(r.id||''),onSelect:pick});
      else table.setRows(rows);
      cntEl.textContent=`${rows.length} shown${label?' · '+label:''}`;
    }

    function pick(r){
      if(!r) return;
      const cov=coverage(r);
      if(cov.candles){
        ctx.nav('des',{sym:r.sym});
        return;
      }
      /* no OKX pair means no candles and no ladder. Saying so is the whole point of the coverage
         column; drawing an empty chart instead would be the lie this terminal exists not to tell. */
      const where=cov.venues.length?cov.venues.join(' and '):'no venue this terminal reads';
      noteEl.innerHTML=`<b class="flat">${esc(r.sym)} · ${esc(r.name||'')}</b> is price-only here: listed on ${esc(where)}, with no OKX USDT pair, so this terminal has no candles and no order book for it. Its price comes from CoinGecko. Open it on ${esc(where)} to trade it.`;
      ctx.meta(`${r.sym} · price only · ${where}`);
    }

    async function boot(){
      stEl.innerHTML='<span class="dv-stat"><i>registry</i><b>fetching CoinGecko…</b></span>';
      try{
        index=await build((p,tot)=>{
          stEl.innerHTML=`<span class="dv-stat"><i>registry</i><b>market pages ${p} of ${tot}</b></span>`;
        });
      }catch(e){
        stEl.innerHTML=`<span class="dv-stat"><i>registry</i><b class="down">unavailable</b></span>`;
        tblEl.innerHTML=`<div class="empty err">the asset registry could not be built: ${esc((e&&e.message)||'no answer')}</div>`;
        return;
      }
      const v=index.venues;
      stEl.innerHTML=
        `<span class="dv-stat"><i>assets</i><b>${index.total.toLocaleString('en-US')}</b></span>`+
        `<span class="dv-stat"><i>priced</i><b>${index.priced.toLocaleString('en-US')} by market cap</b></span>`+
        `<span class="dv-stat"><i>listed</i><b>OKX ${v.okx} · Gate ${v.gate} · Bitget ${v.bitget}</b></span>`+
        `<span class="dv-stat"><i>list age</i><b>${AGE(index.at.list)}</b></span>`+
        `<span class="dv-stat"><i>prices age</i><b>${AGE(index.at.markets)}</b></span>`+
        (index.errors.length?`<span class="dv-stat"><i>note</i><b class="flat">${esc(index.errors.join(' · '))}</b></span>`:'');
      noteEl.innerHTML='Coverage is read from each venue\'s own instrument list, not inferred: <b class="up">LIVE</b> means this terminal can chart it and show its book (an OKX USDT pair exists); <b class="flat">PRICE ONLY</b> means a price exists but no venue this terminal reads lists a USDT pair, so there is nothing honest to chart. A ticker can belong to several different coins — the search lists every match with its name and rank, and never picks one for you.';
      paint(top(index,80),'top 80 by market cap');
      ctx.meta(`${index.total.toLocaleString('en-US')} assets · ${index.priced} priced · coverage from venue listings`);
    }

    qEl.addEventListener('input',()=>{
      const q=qEl.value.trim();
      if(!index){ return; }
      if(!q){ mode='top'; paint(top(index,80),'top 80 by market cap'); return; }
      mode='search';
      const found=search(index,q,80);
      if(!found.length){
        rows=[]; if(table) table.setRows([]);
        cntEl.textContent='0 shown';
        noteEl.innerHTML=`Nothing in the registry matches <b>${esc(q)}</b>. The registry holds ${index.total.toLocaleString('en-US')} assets from CoinGecko, so if it is not there the terminal cannot price it either.`;
        return;
      }
      paint(found,`matches for "${q}"`);
      const dupes=found.length>1&&found[0].sym===found[1].sym;
      if(dupes) noteEl.innerHTML=`<b class="flat">${esc(found[0].sym)}</b> is used by ${found.filter(f=>f.sym===found[0].sym).length} different coins. They are listed separately with their names and ranks — pick the one you mean. This terminal will not choose for you.`;
    });

    boot();
    return {destroy(){}};
  }
};
