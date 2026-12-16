// Feed pipeline status: every source the terminal knows, its venue, refresh rate, age and last error.
import { healthList, refresh, subscribe } from '../core/feeds.js?v=126';
import { panel, tile, makeTable, toast } from '../ui/components.js?v=126';
import { fmtCompact, esc } from '../core/util.js?v=126';

const VENUE={
  spot:'OKX · spot tickers', swaps:'OKX · swap tickers', funding:'Bitget · funding rates',
  oi:'OKX · open interest', global:'CoinGecko · global', cgtop:'CoinGecko · top coins',
  fng:'alternative.me · fear & greed', fees:'mempool.space · fee estimates',
  mempool:'mempool.space · mempool', chains:'DefiLlama · chain TVL',
  llamatotal:'DefiLlama · total TVL', news:'RSS wires · rss2json'
};

export default {
  id:'status', title:'FEED STATUS',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"s" "t"';
    host.innerHTML=[
      panel({title:'PIPELINE',src:'live sources',cls:'p-tf',inner:'<div class="pad" id="st-tiles"></div>'}),
      panel({title:'EVERY SOURCE',src:'enter on a row re-reads it now',cls:'p-main',inner:
        `<div class="tbl-scroll" id="st-tbl"><div class="empty">reading the pipeline…</div></div>
         <div class="hint" style="padding:4px 9px">green inside its refresh window · amber running late · red failing · dim never used on this screen</div>`})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add(i===1?'p-main':'p-extra'); p.style.gridArea=['s','t'][i]; });
    const tiles=host.querySelector('#st-tiles'), tblHost=host.querySelector('#st-tbl');
    let table;

    const ago=ms=>{
      if(ms==null) return '—';
      if(ms<1000) return 'now';
      const s=Math.round(ms/1000);
      if(s<60) return s+'s ago';
      const m=Math.round(s/60);
      if(m<60) return m+'m ago';
      return Math.round(m/60)+'h ago';
    };
    const state=r=>{
      if(r.idle) return ['idle','never used'];
      if(r.err&&!r.ok) return ['down','failing'];
      if(r.err) return ['late','stale after an error'];
      if(r.age==null) return ['idle','waiting'];
      if(r.ttl&&r.age>r.ttl*3) return ['late','running late'];
      return ['live','live'];
    };

    function paint(){
      const list=healthList(true);
      const live=list.filter(r=>!r.idle&&!r.err).length;
      const late=list.filter(r=>!r.idle&&r.err&&r.ok).length;
      const down=list.filter(r=>!r.idle&&r.err&&!r.ok).length;
      const idle=list.filter(r=>r.idle).length;
      tiles.innerHTML=`<div class="tiles" style="grid-template-columns:1fr 1fr 1fr 1fr">
        ${tile('Sources',String(list.length),'in the catalogue')}
        ${tile('Live',`<span class="up">${live}</span>`,'updated in window')}
        ${tile('Late',`<span style="color:var(--warn)">${late}</span>`,'holding older data')}
        ${tile('Down',`<span class="down">${down}</span>`,`${idle} unused`)}
      </div>`;
      const rows=list.map(r=>{
        const [st,note]=state(r);
        return {...r, state:st, note, venue:VENUE[r.name]||r.name, every:r.ttl?Math.round(r.ttl/1000)+'s':'—', ageText:r.idle?'never':ago(r.age)};
      });
      const cols=[
        {k:'name',label:'Source',align:'left',fmt:r=>`<b>${esc(r.name.toUpperCase())}</b>`},
        {k:'venue',label:'Venue',align:'left',fmt:r=>`<span class="dim">${esc(r.venue)}</span>`,mob:false},
        {k:'every',label:'Every',fmt:r=>r.every},
        {k:'ageText',label:'Updated',fmt:r=>r.ageText},
        {k:'state',label:'State',fmt:r=>`<span class="${r.state==='live'?'up':r.state==='down'?'down':r.state==='late'?'warn':'dim'}">${esc(r.state)}</span>`},
        {k:'err',label:'Last error',align:'left',fmt:r=>r.err?`<span class="down">${esc(r.err.slice(0,60))}</span>`:'<span class="dim">none</span>',mob:false}
      ];
      if(!table) table=makeTable(tblHost,{cols,rows,sortKey:null,onSelect:r=>{
        try{ refresh(r.name); toast(`re-reading ${r.name}`); }catch(e){}
        setTimeout(paint,1200);
      }});
      else table.setRows(rows);
      ctx.meta(`${list.length} sources · ${live} live · ${late} late · ${down} down`);
    }

    paint();
    const timer=setInterval(paint,2000);
    const offs=['spot','swaps','funding','oi'].map(n=>subscribe(n,()=>paint()));
    return {destroy(){ clearInterval(timer); offs.forEach(f=>f&&f()); }};
  }
};
