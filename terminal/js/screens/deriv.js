import { subscribe, get } from '../core/feeds.js?v=202';
import { panel, tile, makeTable } from '../ui/components.js?v=144';
import { createSeries } from '../ui/series.js?v=144';
import { okxFundingHistory, okxCandles } from '../data/venues.js?v=216';
import { gateOiHistory } from '../core/oihist.js?v=214';
import { gatePremium } from '../core/basisx.js?v=215';
import { getJSON } from '../core/net.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=144';

const CORR=['BTC','ETH','SOL','XRP','DOGE','BNB'];
const histCache=new Map();   // symbol -> {fund, basis, at}

/* ---------- funding across venues ----------
   Three venues publish the same quantity with different settlement periods, so the raw number is
   NOT comparable across them. Each adapter names its own unit and interval; the conversion happens
   once, in normalize(), so a venue can never be converted by field name by mistake.
   All three publish a decimal fraction of price per settlement (checked against the venues' own
   published figures): bp = rate x 10000, and to compare venues, bp per 8h = rate x 10000 x 8/interval.
   Delta is not used here: it publishes percent, not a fraction, and converting it with the same
   x10000 would overstate it 100x. */
const VNAME={okx:'OKX',gate:'Gate',bitget:'Bitget'};
const FX={
  okx: async sym=>{
    const d=await getJSON(`https://www.okx.com/api/v5/public/funding-rate?instId=${sym}-USDT-SWAP`,{ttl:60000});
    const r=(d.data||[])[0];
    if(!r) return {venue:'OKX',missing:'no '+sym+'-USDT-SWAP swap'};
    const gap=(+r.nextFundingTime-+r.fundingTime)/3600000;
    // OKX's fundingTime is the settlement this period pays at, nextFundingTime the one after:
    // the countdown has to use fundingTime or every OKX row reads one whole period late.
    return {venue:'OKX',unit:'fraction',raw:+r.fundingRate,ivl:gap>0?gap:8,next:+r.fundingTime||0};
  },
  gate: async sym=>{
    const r=await getJSON(`https://api.gateio.ws/api/v4/futures/usdt/contracts/${sym}_USDT`,{ttl:60000});
    if(!r||r.funding_rate==null) return {venue:'Gate',missing:'no '+sym+'_USDT perp'};
    const ivl=(+r.funding_interval||28800)/3600;
    return {venue:'Gate',unit:'fraction',raw:+r.funding_rate,ivl:ivl>0?ivl:8,next:(+r.funding_next_apply||0)*1000};
  },
  bitget: async sym=>{
    const d=await getJSON(`https://api.bitget.com/api/v2/mix/market/current-fund-rate?symbol=${sym}USDT&productType=USDT-FUTURES`,{ttl:60000});
    const r=(d.data||[])[0];
    if(!r) return {venue:'Bitget',missing:'no '+sym+'USDT perp'};
    const ivl=+r.fundingRateInterval>0?+r.fundingRateInterval:8;
    return {venue:'Bitget',unit:'fraction',raw:+r.fundingRate,ivl,next:+r.nextUpdate||0};
  }
};
/* 50 bp per 8h is about 55% a year. Above that the print is a unit error, not a market: the
   terminal refuses to publish it rather than pass a 100x reading into a carry calculation. */
const BP_CEIL=50;
function normalize(v){
  if(!v||v.missing||!isFinite(v.raw)) return v;
  const ivl=v.ivl>0?v.ivl:8;
  const bp=v.raw*10000;            // bp per settlement, in that venue's own interval
  const bp8=bp*8/ivl;              // bp per 8h: the only figure comparable across venues
  const ann=bp*(24/ivl)*365/100;   // percent a year
  return {...v,ivl,bp,bp8,ann,unitError:Math.abs(bp8)>BP_CEIL};
}
function median(a){
  const s=[...a].sort((x,y)=>x-y);
  if(!s.length) return NaN;
  const m=s.length>>1;
  return s.length%2?s[m]:(s[m-1]+s[m])/2;
}
function fmtDur(ms){
  const m=Math.max(0,Math.round(ms/60000));
  const h=Math.floor(m/60), mm=m%60;
  return h?`${h}h ${String(mm).padStart(2,'0')}m`:`${mm}m`;
}

function pearson(a,b){
  const n=Math.min(a.length,b.length);
  if(n<8) return NaN;
  let sa=0,sb=0;
  for(let i=0;i<n;i++){ sa+=a[i]; sb+=b[i]; }
  const ma=sa/n, mb=sb/n;
  let num=0,da=0,db=0;
  for(let i=0;i<n;i++){ const x=a[i]-ma, y=b[i]-mb; num+=x*y; da+=x*x; db+=y*y; }
  return (da>0&&db>0)?num/Math.sqrt(da*db):NaN;
}
function stat(label,val,clsName=''){
  return `<span class="dv-stat"><i>${esc(label)}</i><b class="${clsName}">${val}</b></span>`;
}

export default {
  id:'deriv', title:'DERIVATIVES — PERPS, FUNDING, BASIS, CORRELATION',
  mount(host,ctx){
    let sym=(ctx.params.sym||'BTC').toUpperCase();
    host.style.gridTemplateColumns='1.2fr 1fr';
    host.style.gridTemplateRows='1fr 1fr 0.9fr';
    host.style.gridTemplateAreas='"tbl fnd" "corr bas" "ven oi"';
    host.innerHTML=[
      panel({title:'USDT PERPETUALS · FUNDING · OPEN INTEREST',src:'okx · bitget',srcShort:'',inner:'<div class="tbl-scroll" id="dv-tbl"><div class="empty">loading perps…</div></div>'}),
      panel({cls:'dv-panel',title:`${sym} FUNDING HISTORY · PRINTS`,src:'okx funding-rate-history',srcShort:'OKX funding',
        inner:'<div class="dv-stats" id="dv-fst"></div><div class="dv-chart" id="dv-fch"></div>'}),
      panel({cls:'dv-panel',title:'CROSS-ASSET CORRELATION · 1H RETURNS',src:'okx spot · 72h',srcShort:'OKX spot',
        inner:'<div class="dv-stats" id="dv-cst"></div><div class="corr-wrap" id="dv-corr"><div class="empty">computing…</div></div>'}),
      panel({cls:'dv-panel',title:`${sym} BASIS · PERP vs SPOT`,src:'okx 1h candles',srcShort:'OKX 1h',
        inner:'<div class="dv-stats" id="dv-bst"></div><div class="dv-chart" id="dv-bch"></div><div class="hint" id="dv-bnote" style="padding:2px 10px 6px"></div>'}),
      panel({cls:'dv-panel',title:`${sym} FUNDING ACROSS VENUES · CARRY`,src:'okx · gate · bitget',srcShort:'3 venues',
        inner:'<div class="dv-stats" id="dv-vst"></div><div class="tbl-scroll" id="dv-vtbl" style="flex:1 1 auto;min-height:0"><div class="empty">reading three venues…</div></div>'}),
      panel({cls:'dv-panel',title:`${sym} PERP OPEN INTEREST · 48H`,src:'gate contract_stats, hourly',srcShort:'Gate hourly',
        inner:'<div class="dv-stats" id="dv-ost"></div><div class="dv-chart" id="dv-och"></div><div class="hint" id="dv-onote" style="padding:2px 10px 6px"></div>'})
    ].join('');
    const ps=[...host.querySelectorAll('.panel')];
    ['tbl','fnd','corr','bas','ven','oi'].forEach((a,i)=>ps[i].style.gridArea=a);
    ps[0].classList.add('p-main'); ps[1].classList.add('p-main'); ps[2].classList.add('p-extra'); ps[3].classList.add('p-extra'); ps[4].classList.add('p-extra'); ps[5].classList.add('p-extra');

    const tblHost=host.querySelector('#dv-tbl');
    const fSt=host.querySelector('#dv-fst'), cSt=host.querySelector('#dv-cst'), bSt=host.querySelector('#dv-bst');
    const corrHost=host.querySelector('#dv-corr');
    const vSt=host.querySelector('#dv-vst'), vHost=host.querySelector('#dv-vtbl');
    const oSt=host.querySelector('#dv-ost'), oNote=host.querySelector('#dv-onote');
    const pct3=v=>{const t=v.toFixed(3);return (t==='-0.000'?'0.000':t)+'%';};
    const fCh=createSeries(host.querySelector('#dv-fch'),{type:'bar',fmtY:pct3});
    const bCh=createSeries(host.querySelector('#dv-bch'),{type:'line',color:'#ff9f1a',fmtY:pct3});
    const oCh=createSeries(host.querySelector('#dv-och'),{type:'line',color:'#8ab4ff',fmtY:v=>'$'+fmtCompact(v)});
    let table, corrMat=null, token=0, vToken=0;
    const timers=[];

    /* ---- perps table ---- */
    function buildTable(){
      const swaps=get('swaps')||[], spot=get('spot')||[];
      const fund=get('funding')||new Map(), oi=get('oi')||new Map();
      if(!swaps.length) return;
      const spotMap=new Map(spot.map(r=>[r.sym,r]));
      const rows=swaps.map(s=>{
        const sp=spotMap.get(s.sym), f=fund.get(s.sym);
        const rate=f?f.rate*100:NaN;
        return {
          sym:s.sym, last:s.last, chg:s.chg, vol:s.vol,
          oi:oi.get(s.sym)||0, rate, ivl:f&&isFinite(f.ivl)&&f.ivl>0?f.ivl:8,
          ann:isFinite(rate)?rate*(24/(f&&isFinite(f.ivl)&&f.ivl>0?f.ivl:8))*365:NaN,
          next:f?f.next:0,
          basis:sp?((s.last/sp.last-1)*100):NaN
        };
      }).filter(r=>r.oi>0||r.vol>0);
      const cols=[
        {k:'sym',label:'Contract',align:'left',fmt:r=>esc(r.sym)+'<span class="q">&nbsp;PERP</span>'},
        {k:'last',label:'Last',fmt:r=>fmtPrice(r.last)},
        {k:'chg',label:'24h %',fmt:r=>fmtPct(r.chg),cls:r=>cls(r.chg)},
        {k:'rate',label:'Funding',fmt:r=>isFinite(r.rate)?r.rate.toFixed(4)+'%'+`<span class="iv">${isFinite(r.ivl)?r.ivl:8}h</span>`:'—',cls:r=>cls(r.rate)},
        {k:'ann',label:'Ann.',fmt:r=>isFinite(r.ann)?r.ann.toFixed(1)+'%':'—',cls:r=>cls(r.ann),mob:false},
        {k:'next',label:'Next',fmt:r=>r.next?new Date(r.next).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'—',mob:false},
        {k:'oi',label:'Open interest',fmt:r=>'$'+fmtCompact(r.oi),mob:false},
        {k:'basis',label:'Basis',fmt:r=>isFinite(r.basis)?r.basis.toFixed(3)+'%':'—',cls:r=>cls(r.basis),mob:false},
        {k:'vol',label:'Vol',fmt:r=>'$'+fmtCompact(r.vol),mob:false}
      ];
      if(!table) table=makeTable(tblHost,{cols,rows,sortKey:'oi',onSelect:r=>setSym(r.sym)});
      else table.setRows(rows);
      // say why a column is mostly blank instead of leaving the reader to guess
      const noSpot=rows.filter(r=>!isFinite(r.basis)).length;
      const noFund=rows.filter(r=>!isFinite(r.rate)).length;
      const bits=[];
      if(noSpot) bits.push(`${noSpot} of ${rows.length} perps have no OKX spot pair, so Basis stays blank for them`);
      if(noFund) bits.push(`${noFund} have no funding print from Bitget`);
      bits.push('the Funding column is Bitget\'s print; the panel below breaks the selected contract out across venues');
      const why=bits.join(' · ');
      const noteEl=tblHost.parentElement.querySelector('.dv-why');
      if(why){ if(noteEl) noteEl.textContent=why; else { const d=document.createElement('div'); d.className='hint dv-why'; d.style.padding='5px 9px'; d.textContent=why; tblHost.after(d); } }
      else if(noteEl) noteEl.textContent='';
      const totalOi=rows.reduce((s,r)=>s+r.oi,0);
      ctx.meta(`${rows.length} perps · OI $${fmtCompact(totalOi)} · ${sym} funding + basis`);
    }

    /* ---- funding across venues ---- */
    async function loadVenues(){
      const my=++vToken;
      const names=['okx','gate','bitget'];
      const settled=await Promise.all(names.map(async n=>{
        try{ return normalize(await FX[n](sym)); }
        catch(e){ return {venue:VNAME[n],missing:'feed failed: '+(e&&e.message?e.message:'no answer')}; }
      }));
      if(my!==vToken) return;
      const live=settled.filter(v=>v&&!v.missing&&isFinite(v.bp));
      const usable=live.filter(v=>!v.unitError);
      const errs=settled.filter(v=>v&&v.unitError);
      const missing=settled.filter(v=>v&&v.missing);
      const bp8s=usable.map(v=>v.bp8);
      const med=median(bp8s);
      const lo=bp8s.length?Math.min(...bp8s):NaN;
      const hi=bp8s.length?Math.max(...bp8s):NaN;
      const spread=bp8s.length>1?hi-lo:NaN;
      const carry=isFinite(spread)?spread/100*(24/8)*365:NaN;   // % a year from long the cheap leg, short the rich one
      const cheapest=usable.length?usable.reduce((a,b)=>b.bp8<a.bp8?b:a):null;
      const richest=usable.length?usable.reduce((a,b)=>b.bp8>a.bp8?b:a):null;

      const stats=[];
      if(isFinite(med)) stats.push(stat('median',(med>=0?'+':'')+med.toFixed(2)+' bp / 8h',cls(med)));
      if(isFinite(spread)) stats.push(stat('spread',spread.toFixed(2)+' bp / 8h'));
      if(isFinite(carry)) stats.push(stat('carry a year',(carry>=0?'+':'')+carry.toFixed(1)+'%',cls(carry)));
      if(cheapest&&richest&&cheapest!==richest&&isFinite(spread)&&spread>0.05)
        stats.push(stat('trade',`long ${esc(cheapest.venue)} / short ${esc(richest.venue)}`));
      stats.push(stat('reporting',`${live.length} of 3`));
      const note=[...missing.map(v=>v.missing),...errs.map(v=>`${v.venue} print of ${v.bp8.toFixed(0)} bp / 8h would annualise to ${v.ann.toFixed(0)}%, treated as a unit error and left out`)].join(' · ');
      if(note) stats.push(`<span class="dv-stat"><i>note</i><b class="flat">${esc(note)}</b></span>`);
      vSt.innerHTML=stats.join('');

      const rowFor=v=>{
        if(!v||v.missing) return `<tr><td style="text-align:left" class="dim">${esc(v?v.venue:'—')} <span class="dim">${esc(v?v.missing:'no answer')}</span></td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
        const nextTxt=v.next>Date.now()?fmtDur(v.next-Date.now()):'—';
        const flag=v.unitError?' <span class="down">unit error</span>':'';
        return `<tr><td style="text-align:left">${esc(v.venue)}${flag}</td>
          <td class="num ${cls(v.bp)}">${(v.bp>=0?'+':'')+v.bp.toFixed(2)}</td>
          <td class="num">${v.ivl}h</td>
          <td class="num ${cls(v.bp8)}">${(v.bp8>=0?'+':'')+v.bp8.toFixed(2)}</td>
          <td class="num ${cls(v.ann)}">${(v.ann>=0?'+':'')+v.ann.toFixed(1)}%</td>
          <td class="num">${nextTxt}</td></tr>`;
      };
      vHost.innerHTML=`<table><thead><tr>
        <th style="text-align:left">Venue</th><th>bp / settlement</th><th>Interval</th>
        <th>bp / 8h</th><th>Annualised</th><th>Next settlement</th>
      </tr></thead><tbody>${settled.map(rowFor).join('')}</tbody></table>
      <div class="hint" style="padding:5px 9px;line-height:1.55">${isFinite(spread)&&spread>0.05
        ? `Long ${esc(cheapest.venue)} at ${(cheapest.bp8>=0?'+':'')+cheapest.bp8.toFixed(2)} bp / 8h and short ${esc(richest.venue)} at ${(richest.bp8>=0?'+':'')+richest.bp8.toFixed(2)} bp / 8h collects ${spread.toFixed(2)} bp / 8h in funding, about ${carry.toFixed(1)}% a year before fees, spread and price risk. Both legs move with ${esc(sym)}, so the position is a funding bet, not a directional one.`
        : 'Venues agree closely, so there is no funding carry worth the two legs here.'}
        <br/><span class="dim">bp = rate × 10 000 · compared at 8h: rate × 10 000 × 8 / interval. The intervals differ by venue, so the % per settlement column is not comparable across venues; the bp / 8h column is.</span></div>`;
    }

    /* ---- open interest over time ----
       One source for every number in this panel: the statistics series supplies the line, the level,
       the change and the timestamp, so the panel cannot contradict itself. It is labelled "all
       contracts" because OKX's series pools USDT-margined and coin-margined BTC while the table's
       Open interest column above is the USDT swap alone. */
    async function loadOi(){
      const ccy=sym;
      try{
        const got=await gateOiHistory(ccy,48);
        const rows=(got.rows||[]).filter(r=>isFinite(r.oiUsd));
        if(ccy!==sym) return;
        if(!rows.length){ oSt.innerHTML=stat('open interest','unavailable'); oNote.textContent=''; return; }
        const first=rows[0], last=rows[rows.length-1];
        const chg=last.oiUsd-first.oiUsd, pct=first.oiUsd>0?chg/first.oiUsd*100:NaN;
        const hi=Math.max(...rows.map(r=>r.oiUsd)), lo=Math.min(...rows.map(r=>r.oiUsd));
        oCh.setData(rows.map(r=>({t:r.t,v:r.oiUsd})));
        oSt.innerHTML=stat('now','$'+fmtCompact(last.oiUsd))+
          stat(`${rows.length}h change`,(chg>=0?'+':'-')+'$'+fmtCompact(Math.abs(chg)),cls(chg))+
          stat('change %',isFinite(pct)?(pct>=0?'+':'')+pct.toFixed(2)+'%':'—',cls(pct))+
          stat('high','$'+fmtCompact(hi))+
          stat('low','$'+fmtCompact(lo));
        const asOf=new Date(last.t);
        const perContract=got.mult>0?got.mult:'?';
        oNote.textContent=`${got.pair} on Gate, hourly buckets, newest ${asOf.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})} · USD = contracts x ${perContract} x mark, the multiplier read from Gate's contract registry. Gate's book only, so it is not the market's open interest and not the OKX column above`;
      }catch(e){ oSt.innerHTML=stat('open interest','unavailable'); oNote.textContent=''; }
    }

    /* ---- funding history ---- */
    async function loadFunding(){
      const my=token;
      try{
        const rows=await okxFundingHistory(`${sym}-USDT-SWAP`,100);
        if(my!==token||!rows.length) return;
        const pts=rows.map(r=>({t:r.t,v:r.rate*100}));
        fCh.setData(pts);
        // the print spacing is the contract's settlement period, not always 8h: read it off the prints
        const gaps=[]; for(let i=1;i<pts.length;i++) gaps.push((pts[i].t-pts[i-1].t)/3600000);
        gaps.sort((a,b)=>a-b);
        const ivl=gaps.length?Math.round(gaps[Math.floor(gaps.length/2)]):8;
        const last=pts[pts.length-1];
        const now=last.v, nowT=last.t;
        const day=86400000;
        const week=pts.filter(p=>p.t>=nowT-7*day), month=pts.filter(p=>p.t>=nowT-30*day);
        const avg=a=>a.reduce((s,p)=>s+p.v,0)/a.length;
        const cum=month.reduce((s,p)=>s+p.v,0);
        const spanD=month.length?Math.round((nowT-month[0].t)/day):0;
        const hd=host.querySelectorAll('.panel')[1].querySelector('.panel-hd span');
        if(hd) hd.textContent=`${sym} FUNDING HISTORY · ${ivl}H PRINTS`;
        fSt.innerHTML=stat('now',now.toFixed(4)+'%',cls(now))+
          stat('period',ivl+'h')+
          stat('7d avg',week.length?avg(week).toFixed(4)+'%':'—',week.length?cls(avg(week)):'')+
          stat(`${spanD}d cum`,(cum>=0?'+':'')+cum.toFixed(3)+'%',cls(cum))+
          stat('prints',String(pts.length))+
          stat('cost to hold a long',(cum>=0?'paid ':'earned ')+Math.abs(cum).toFixed(3)+'%');
      }catch(e){ fSt.innerHTML=stat('funding history','unavailable'); }
    }

    /* ---- basis history ---- */
    async function loadBasis(){
      const my=token;
      try{
        const [perp,spot]=await Promise.all([okxCandles(`${sym}-USDT-SWAP`,'1h',72),okxCandles(`${sym}-USDT`,'1h',72)]);
        if(my!==token) return;
        const sp=new Map(spot.map(c=>[c.t,c.c]));
        const pts=perp.filter(c=>sp.has(c.t)).map(c=>({t:c.t,v:(c.c/sp.get(c.t)-1)*100}));
        if(!pts.length){ bSt.innerHTML=stat('basis','no overlapping bars'); return; }
        bCh.setData(pts);
        const vals=pts.map(p=>p.v);
        const last=vals[vals.length-1];
        const lo=Math.min(...vals), hi=Math.max(...vals);
        const mean=vals.reduce((s,v)=>s+v,0)/vals.length;
        /* A second venue's premium, so "OKX perp is cheap" can be told apart from "every perp is
           cheap". Gate's is built from its mark and its own index, not from OKX's spot, so the two
           are shown side by side and never subtracted from each other. */
        let other=null;
        try{ other=await gatePremium(sym); }catch(e){ other=null; }
        if(my!==token) return;
        bSt.innerHTML=stat('now',last.toFixed(3)+'%',cls(last))+
          stat('72h mean',mean.toFixed(3)+'%',cls(mean))+
          stat('low',lo.toFixed(3)+'%')+stat('high',hi.toFixed(3)+'%')+
          stat('read',last>0?'perp rich':'perp cheap',cls(last))+
          stat('gate',other?other.pct.toFixed(3)+'%':'—',other?cls(other.pct):'');
        const bNote=host.querySelector('#dv-bnote');
        if(bNote) bNote.textContent=other
          ? `OKX: perp last vs OKX spot last. Gate: mark vs Gate's own index (${other.index.toFixed(1)}), a different construction from a different book - the two sit beside each other and are not subtracted.`
          : 'OKX only: Gate did not answer for this pair.';
      }catch(e){ bSt.innerHTML=stat('basis','unavailable'); }
    }

    /* ---- cross-asset correlation ---- */
    async function loadCorr(){
      try{
        const series=await Promise.all(CORR.map(async s=>{
          const c=await okxCandles(`${s}-USDT`,'1h',72);
          return {s, r:c.slice(1).map((x,i)=>Math.log(x.c/c[i].c))};
        }));
        const n=Math.min(...series.map(x=>x.r.length));
        const R=series.map(x=>x.r.slice(-n));
        corrMat=CORR.map((_,i)=>CORR.map((__,j)=>i===j?1:pearson(R[i],R[j])));
        const avg=(()=>{ let s=0,c=0; for(let i=0;i<CORR.length;i++) for(let j=i+1;j<CORR.length;j++){ s+=corrMat[i][j]; c++; } return s/c; })();
        cSt.innerHTML=stat('window',`${n} hourly bars`)+stat('pairs',String(CORR.length*(CORR.length-1)/2))+
          stat('avg corr',avg.toFixed(2),avg>0.7?'up':'dim')+stat('read',avg>0.7?'one trade, not six':'spread out');
        renderCorr();
      }catch(e){ corrHost.innerHTML='<div class="empty">correlation unavailable</div>'; }
    }
    function renderCorr(){
      if(!corrMat){ corrHost.innerHTML='<div class="empty">computing…</div>'; return; }
      const cell=(v,i,j)=>{
        if(i===j) return '<td class="dim" style="opacity:.5">1.00</td>';
        const c=!isFinite(v)?'dim':v>=0.7?'up':v<=0.15?'down':'dim';
        const op=isFinite(v)?(0.5+Math.abs(v)*0.5).toFixed(2):'0.4';
        return `<td class="${c}" style="opacity:${op}">${isFinite(v)?v.toFixed(2):'—'}</td>`;
      };
      corrHost.innerHTML=`<table class="corr"><thead><tr><th></th>${CORR.map(s=>`<th>${s}</th>`).join('')}</tr></thead>
        <tbody>${CORR.map((s,i)=>`<tr><td>${s}</td>${CORR.map((_,j)=>cell(corrMat[i][j],i,j)).join('')}</tr>`).join('')}</tbody></table>
        <div class="hint" style="margin-top:6px;line-height:1.6">1.00 moves in lockstep, 0 unrelated, negative opposite. Hourly returns over the last 72 hours.</div>`;
    }

    /* ---- symbol switching ---- */
    function setSym(next){
      if(!next||next===sym) return;
      sym=next; token++;
      const ps2=[...host.querySelectorAll('.panel')];
      ps2[1].querySelector('.panel-hd span').textContent=`${sym} FUNDING HISTORY · PRINTS`;
      ps2[3].querySelector('.panel-hd span').textContent=`${sym} BASIS · PERP vs SPOT`;
      ps2[4].querySelector('.panel-hd span').textContent=`${sym} FUNDING ACROSS VENUES · CARRY`;
      ps2[5].querySelector('.panel-hd span').textContent=`OKX ${sym} OPEN INTEREST · ALL CONTRACTS · 48H`;
      fSt.innerHTML=stat('loading','…'); bSt.innerHTML=stat('loading','…'); vSt.innerHTML=stat('loading','…'); oSt.innerHTML=stat('loading','…');
      vHost.innerHTML='<div class="empty">reading three venues…</div>';
      loadFunding(); loadBasis(); loadVenues(); loadOi();
      ctx.meta(`${sym} funding + basis history · click a contract to switch`);
    }

    const offs=[subscribe('swaps',buildTable),subscribe('spot',buildTable),subscribe('funding',buildTable),subscribe('oi',buildTable)];
    buildTable(); loadFunding(); loadBasis(); loadCorr(); loadVenues(); loadOi();
    timers.push(setInterval(loadFunding,300000), setInterval(loadBasis,120000), setInterval(loadCorr,300000), setInterval(loadVenues,120000), setInterval(loadOi,300000));
    return {
      destroy(){
        offs.forEach(f=>f());
        timers.forEach(t=>clearInterval(t));
        fCh.destroy(); bCh.destroy(); oCh.destroy();
      }
    };
  }
};
