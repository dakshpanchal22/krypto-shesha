import { subscribe, get } from '../core/feeds.js?v=144';
import { panel, tile, makeTable } from '../ui/components.js?v=144';
import { createSeries } from '../ui/series.js?v=144';
import { okxFundingHistory, okxCandles } from '../data/venues.js?v=144';
import { fmtPrice, fmtPct, fmtCompact, cls, esc } from '../core/util.js?v=144';

const CORR=['BTC','ETH','SOL','XRP','DOGE','BNB'];
const histCache=new Map();   // symbol -> {fund, basis, at}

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
    host.style.gridTemplateRows='1fr 1fr';
    host.style.gridTemplateAreas='"tbl fnd" "corr bas"';
    host.innerHTML=[
      panel({title:'USDT PERPETUALS · FUNDING · OPEN INTEREST',src:'okx · bitget',srcShort:'',inner:'<div class="tbl-scroll" id="dv-tbl"><div class="empty">loading perps…</div></div>'}),
      panel({cls:'dv-panel',title:`${sym} FUNDING HISTORY · PRINTS`,src:'okx funding-rate-history',srcShort:'OKX funding',
        inner:'<div class="dv-stats" id="dv-fst"></div><div class="dv-chart" id="dv-fch"></div>'}),
      panel({cls:'dv-panel',title:'CROSS-ASSET CORRELATION · 1H RETURNS',src:'okx spot · 72h',srcShort:'OKX spot',
        inner:'<div class="dv-stats" id="dv-cst"></div><div class="corr-wrap" id="dv-corr"><div class="empty">computing…</div></div>'}),
      panel({cls:'dv-panel',title:`${sym} BASIS · PERP vs SPOT`,src:'okx 1h candles',srcShort:'OKX 1h',
        inner:'<div class="dv-stats" id="dv-bst"></div><div class="dv-chart" id="dv-bch"></div>'})
    ].join('');
    const ps=[...host.querySelectorAll('.panel')];
    ['tbl','fnd','corr','bas'].forEach((a,i)=>ps[i].style.gridArea=a);
    ps[0].classList.add('p-main'); ps[1].classList.add('p-main'); ps[2].classList.add('p-extra'); ps[3].classList.add('p-extra');

    const tblHost=host.querySelector('#dv-tbl');
    const fSt=host.querySelector('#dv-fst'), cSt=host.querySelector('#dv-cst'), bSt=host.querySelector('#dv-bst');
    const corrHost=host.querySelector('#dv-corr');
    const pct3=v=>{const t=v.toFixed(3);return (t==='-0.000'?'0.000':t)+'%';};
    const fCh=createSeries(host.querySelector('#dv-fch'),{type:'bar',fmtY:pct3});
    const bCh=createSeries(host.querySelector('#dv-bch'),{type:'line',color:'#ff9f1a',fmtY:pct3});
    let table, corrMat=null, token=0;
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
      const why=bits.join(' · ');
      const noteEl=tblHost.parentElement.querySelector('.dv-why');
      if(why){ if(noteEl) noteEl.textContent=why; else { const d=document.createElement('div'); d.className='hint dv-why'; d.style.padding='5px 9px'; d.textContent=why; tblHost.after(d); } }
      else if(noteEl) noteEl.textContent='';
      const totalOi=rows.reduce((s,r)=>s+r.oi,0);
      ctx.meta(`${rows.length} perps · OI $${fmtCompact(totalOi)} · ${sym} funding + basis`);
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
        bSt.innerHTML=stat('now',last.toFixed(3)+'%',cls(last))+
          stat('72h mean',mean.toFixed(3)+'%',cls(mean))+
          stat('low',lo.toFixed(3)+'%')+stat('high',hi.toFixed(3)+'%')+
          stat('read',last>0?'perp rich':'perp cheap',cls(last));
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
      fSt.innerHTML=stat('loading','…'); bSt.innerHTML=stat('loading','…');
      loadFunding(); loadBasis();
      ctx.meta(`${sym} funding + basis history · click a contract to switch`);
    }

    const offs=[subscribe('swaps',buildTable),subscribe('spot',buildTable),subscribe('funding',buildTable),subscribe('oi',buildTable)];
    buildTable(); loadFunding(); loadBasis(); loadCorr();
    timers.push(setInterval(loadFunding,300000), setInterval(loadBasis,120000), setInterval(loadCorr,300000));
    return {
      destroy(){
        offs.forEach(f=>f());
        timers.forEach(t=>clearInterval(t));
        fCh.destroy(); bCh.destroy();
      }
    };
  }
};
