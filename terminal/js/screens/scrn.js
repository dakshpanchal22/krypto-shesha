import { subscribe, get } from '../core/feeds.js?v=143';
import { panel, makeTable, toast } from '../ui/components.js?v=143';
import { fmtPrice, fmtPct, fmtCompact, cls, esc, lsGet, lsSet } from '../core/util.js?v=143';

const SAVED='ks.screens';
const PRESETS=[
  {id:'all',   label:'ALL',      sort:'vol',  dir:-1, note:'by quote volume'},
  {id:'gain',  label:'GAINERS',  sort:'chg',  dir:-1, note:'24h change, best first'},
  {id:'lose',  label:'LOSERS',   sort:'chg',  dir: 1, note:'24h change, worst first'},
  {id:'vol',   label:'VOLUME',   sort:'vol',  dir:-1, note:'most traded'},
  {id:'fundp', label:'FUNDING +',sort:'rate', dir:-1, note:'longs pay the most'},
  {id:'fundn', label:'FUNDING -',sort:'rate', dir: 1, note:'shorts pay the most'},
  {id:'oi',    label:'OPEN INT', sort:'oi',   dir:-1, note:'most open interest'},
  {id:'basis', label:'BASIS',    sort:'basis',dir:-1, note:'perp richest to spot'}
];
const MINS=[[0,'ANY'],[1e6,'> $1M'],[1e7,'> $10M'],[1e8,'> $100M']];

function savedScreens(){
  const v=lsGet(SAVED,[]);
  return Array.isArray(v)?v.filter(s=>s&&s.preset):[];
}

export default {
  id:'scrn', title:'SCREENER',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"t"';
    host.innerHTML=[
      panel({title:'SCREENER · SPOT + PERPS',src:'okx · bitget · live',cls:'p-main',inner:`
        <div class="scrn-top">
          <button class="chip" id="s-more" aria-expanded="false">FILTERS</button>
          <span class="scrn-summ" id="s-summ"></span>
        </div>
        <div class="scrn-bar">
          <span class="hint">QUERY</span>
          <input id="s-q" placeholder="BTC, SOL, USDT…" spellcheck="false" aria-label="filter by symbol"/>
          <span class="scrn-chips" id="s-presets"></span>
        </div>
        <div class="scrn-bar">
          <span class="hint">ASSET</span>
          <span class="scrn-chips" id="s-assets"></span>
          <span class="hint" style="margin-left:10px">MIN VOL</span>
          <span class="scrn-chips" id="s-mins"></span>
          <span class="hint" style="margin-left:auto" id="s-n"></span>
          <button class="chip" id="s-save" title="save this screen">SAVE SCREEN</button>
        </div>
        <div class="scrn-bar" id="s-savedbar" hidden>
          <span class="hint">SAVED</span>
          <span class="scrn-chips" id="s-saved"></span>
        </div>
        <div class="tbl-scroll" id="s-tbl"><div class="empty">reading spot, perps, funding and open interest…</div></div>`})
    ].join('');
    host.querySelector('.panel').style.gridArea='t';

    const q=host.querySelector('#s-q'), tblHost=host.querySelector('#s-tbl'), nEl=host.querySelector('#s-n');
    const presEl=host.querySelector('#s-presets'), minEl=host.querySelector('#s-mins');
    const assetEl=host.querySelector('#s-assets');
    const savedBar=host.querySelector('#s-savedbar'), savedEl=host.querySelector('#s-saved');
    const saveBtn=host.querySelector('#s-save');
    const moreBtn=host.querySelector('#s-more'), summEl=host.querySelector('#s-summ');
    const panelEl=host.querySelector('.panel');
    moreBtn.onclick=()=>{
      const open=panelEl.classList.toggle('scrn-open');
      moreBtn.setAttribute('aria-expanded',open?'true':'false');
    };

    const wanted=(ctx&&ctx.params&&ctx.params.preset)||'';
    let preset=PRESETS.some(p=>p.id===wanted)?wanted:'all', minVol=0, filter='', table, all=[], asset='crypto';
    const ASSETS=[['crypto','CRYPTO'],['equity','STOCKS'],['commodity','GOLD'],['all','ALL']];

    const cols=[
      {k:'sym',label:'Contract',align:'left',fmt:r=>esc(r.sym)+`<span class="q">${r.perp?'PERP':'SPOT'}</span>`+(r.cls!=='crypto'?`<span class="tagx">${r.cls==='equity'?'STOCK':'GOLD'}</span>`:'')},
      {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
      {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
      {k:'vol',label:'Quote Vol',fmt:r=>'$'+fmtCompact(r.vol)},
      {k:'rate',label:'Funding',fmt:r=>isFinite(r.rate)?r.rate.toFixed(4)+'%'+`<span class="iv">${isFinite(r.ivl)?r.ivl:8}h</span>`:'—',cls:r=>cls(r.rate)},
      {k:'ann',label:'Ann.',fmt:r=>isFinite(r.ann)?r.ann.toFixed(0)+'%':'—',cls:r=>cls(r.ann),mob:false},
      {k:'oi',label:'Open interest',fmt:r=>r.oi?'$'+fmtCompact(r.oi):'—',mob:false},
      {k:'basis',label:'Basis',fmt:r=>isFinite(r.basis)?r.basis.toFixed(3)+'%':'—',cls:r=>cls(r.basis),mob:false},
      {k:'range',label:'24h range',fmt:r=>isFinite(r.range)?r.range.toFixed(1)+'%':'—',mob:false}
    ];

    function buildRows(){
      const spot=new Map((get('spot')||[]).map(r=>[r.sym,r]));
      const swaps=new Map((get('swaps')||[]).map(r=>[r.sym,r]));
      const fund=get('funding')||new Map(), oi=get('oi')||new Map();
      const out=[];
      for(const s of new Set([...spot.keys(),...swaps.keys()])){
        const sp=spot.get(s), sw=swaps.get(s), f=fund.get(s);
        const rate=f?f.rate*100:NaN;
        out.push({
          sym:s, perp:!!sw, cls:sp?(sp.cls||'crypto'):(sw?(sw.cls||'crypto'):'crypto'),
          last:sp?sp.last:(sw?sw.last:NaN),
          chg:sp?sp.chg:(sw?sw.chg:NaN),
          vol:(sp?sp.vol:0)+(sw?sw.vol:0),
          rate, ivl:f&&isFinite(f.ivl)&&f.ivl>0?f.ivl:8, ann:isFinite(rate)?rate*(24/(f&&isFinite(f.ivl)&&f.ivl>0?f.ivl:8))*365:NaN,
          oi:oi.get(s)||0,
          basis:(sp&&sw)?(sw.last/sp.last-1)*100:NaN,
          range:sp&&sp.low>0?((sp.high-sp.low)/sp.low*100):(sw&&sw.low>0?((sw.high-sw.low)/sw.low*100):NaN)
        });
      }
      return out;
    }
    function currentPreset(){ return PRESETS.find(p=>p.id===preset)||PRESETS[0]; }
    function view(){
      const f=filter.trim().toUpperCase();
      let rs=all.filter(r=>(!f||r.sym.includes(f))&&r.vol>=minVol&&(asset==='all'||r.cls===asset));
      const p=currentPreset();
      if(p.id==='gain') rs=rs.filter(r=>r.chg>0);
      if(p.id==='lose') rs=rs.filter(r=>r.chg<0);
      if(p.id==='fundp') rs=rs.filter(r=>isFinite(r.rate)&&r.rate>0);
      if(p.id==='fundn') rs=rs.filter(r=>isFinite(r.rate)&&r.rate<0);
      if(p.id==='oi') rs=rs.filter(r=>r.oi>0);
      if(p.id==='basis') rs=rs.filter(r=>isFinite(r.basis));
      return rs;
    }
    function paintPresets(){
      presEl.innerHTML=PRESETS.map(p=>`<button class="chip${p.id===preset?' on':''}" data-p="${p.id}">${esc(p.label)}</button>`).join('');
      presEl.querySelectorAll('button').forEach(b=>b.onclick=()=>{ preset=b.dataset.p; paintPresets(); render(); });
      minEl.innerHTML=MINS.map(([v,l])=>`<button class="chip${v===minVol?' on':''}" data-v="${v}">${esc(l)}</button>`).join('');
      minEl.querySelectorAll('button').forEach(b=>b.onclick=()=>{ minVol=+b.dataset.v; paintPresets(); render(); });
      assetEl.innerHTML=ASSETS.map(([v,l])=>`<button class="chip${v===asset?' on':''}" data-a="${v}">${esc(l)}</button>`).join('');
      assetEl.querySelectorAll('button').forEach(b=>b.onclick=()=>{ asset=b.dataset.a; paintPresets(); render(); });
    }
    function paintSaved(){
      const list=savedScreens();
      savedBar.hidden=!list.length;
      savedEl.innerHTML=list.map((s,i)=>`<button class="chip" data-i="${i}">${esc(s.name)}</button><button class="chip del" data-del="${i}" title="delete">x</button>`).join('');
      savedEl.querySelectorAll('button[data-i]').forEach(b=>b.onclick=()=>{
        const s=savedScreens()[+b.dataset.i];
        if(!s) return;
        preset=s.preset; minVol=s.minVol||0; filter=s.q||''; q.value=filter;
        paintPresets(); render(); toast('screen loaded',s.name);
      });
      savedEl.querySelectorAll('button[data-del]').forEach(b=>b.onclick=()=>{
        const list=savedScreens(); list.splice(+b.dataset.del,1); lsSet(SAVED,list); paintSaved(); toast('screen deleted');
      });
    }
    let lastKey='';
    function render(){
      const p=currentPreset(), rs=view();
      nEl.textContent=`${rs.length} of ${all.filter(r=>asset==='all'||r.cls===asset).length} · ${p.note}`;
      const pool=all.filter(r=>asset==='all'||r.cls===asset).length;
      summEl.textContent=`${asset==='all'?'ALL ASSETS':asset==='equity'?'STOCKS':asset==='commodity'?'GOLD':'CRYPTO'} · ${p.label}${minVol?' · >'+fmtCompact(minVol):''}${filter?' · '+filter.toUpperCase():''} · ${rs.length} of ${pool}`;
      if(!table||p.id!==lastKey){
        table=makeTable(tblHost,{cols,rows:rs,sortKey:p.sort,sortDir:p.dir,empty:'nothing matches those filters',onSelect:r=>ctx.nav('des',{sym:r.sym})});
        lastKey=p.id;
      } else table.setRows(rs);
      ctx.meta(`SCREENER · ${rs.length} of ${all.filter(r=>asset==='all'||r.cls===asset).length} · ${asset} · ${p.note}`);
    }
    q.oninput=()=>{ filter=q.value; render(); };
    saveBtn.onclick=()=>{
      const p=currentPreset();
      const name=`${p.label}${minVol?' >'+fmtCompact(minVol):''}${filter?' '+filter.toUpperCase():''}`;
      const list=savedScreens().filter(s=>s.name!==name);
      list.push({name,preset,minVol,q:filter});
      lsSet(SAVED,list.slice(-8)); paintSaved(); toast('screen saved',name);
    };

    paintPresets(); paintSaved();
    const rebuild=()=>{ all=buildRows(); if(all.length) render(); };
    const offs=[subscribe('spot',rebuild),subscribe('swaps',rebuild),subscribe('funding',rebuild),subscribe('oi',rebuild)];
    rebuild();
    return {destroy(){ offs.forEach(f=>f()); }};
  }
};
