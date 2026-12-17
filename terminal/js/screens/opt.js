import { panel, tile, kv } from '../ui/components.js?v=144';
import { fmtPrice, fmtCompact, cls, esc, dteLabel } from '../core/util.js?v=144';
import * as V from '../data/venues.js?v=216';

export default {
  id:'opt', title:'OPTIONS — DERIBIT',
  mount(host,ctx){
    const cur=(ctx.params.sym||'BTC').toUpperCase()==='ETH'?'ETH':'BTC';
    host.style.gridTemplateColumns='1.5fr 1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"head head" "term strikes"';
    host.innerHTML=[
      panel({title:`${cur} OPTIONS · DERIBIT`,src:'deribit public api',inner:'<div class="pad" id="o-head">loading…</div>'}),
      panel({title:'TERM STRUCTURE · ATM',src:'mark iv',inner:'<div class="tbl-scroll" id="o-term"></div>'}),
      panel({title:'OPEN INTEREST BY STRIKE',src:'all expiries',inner:'<div class="tbl-scroll" id="o-strikes"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['head','term','strikes'][i]; });
    const head=host.querySelector('#o-head'), term=host.querySelector('#o-term'), strikes=host.querySelector('#o-strikes');

    V.deribitOptions(cur).then(({index,rows})=>{
      if(!rows.length){ head.innerHTML='<div class="empty err">no option quotes returned</div>'; return; }
      const byExp=new Map();
      for(const r of rows){
        if(!byExp.has(r.expMs)) byExp.set(r.expMs,{calls:[],puts:[],oi:0,callOi:0,putOi:0,vol:0});
        const e=byExp.get(r.expMs);
        (r.type==='C'?e.calls:e.puts).push(r);
        e.oi+=r.oi; e.vol+=r.vol;
        if(r.type==='C') e.callOi+=r.oi; else e.putOi+=r.oi;
      }
      const exps=[...byExp.entries()].sort((a,b)=>a[0]-b[0]).slice(0,10);
      const totalOi=rows.reduce((s,r)=>s+r.oi,0);
      const atmIv=(e)=>{
        const cands=e.calls.length?e.calls:e.puts;
        let best=null,bd=Infinity;
        for(const c of cands){ const d=Math.abs(c.strike-index); if(d<bd){ bd=d; best=c; } }
        return best;
      };
      head.innerHTML=`<div class="tiles" style="grid-template-columns:repeat(4,1fr)">
          ${tile('Index',`$${fmtPrice(index)}`,cur+' spot index')}
          ${tile('Total OI',fmtCompact(totalOi),'contracts · all expiries')}
          ${tile('Expiries',String(byExp.size),'listed')}
          ${tile('ATM IV front',(()=>{const e=exps[0];const a=e?atmIv(e[1]):null;return a?a.iv.toFixed(1)+'%':'—';})(),'nearest expiry')}
        </div>`;
      const trows=exps.map(([ms,e])=>{
        const a=atmIv(e);
        const pc=e.callOi>0?(e.putOi/e.callOi):NaN;
        return `<tr><td class="sym">${new Date(ms).toISOString().slice(0,10)}</td>
          <td class="num">${dteLabel(ms)}</td>
          <td class="num">${a?fmtPrice(a.strike):'—'}</td>
          <td class="num amber">${a&&a.iv!=null?a.iv.toFixed(1)+'%':'—'}</td>
          <td class="num hide-m">${fmtCompact(e.callOi)}</td>
          <td class="num hide-m">${fmtCompact(e.putOi)}</td>
          <td class="num ${isFinite(pc)?(pc>1?'down':'up'):''}">${isFinite(pc)?pc.toFixed(2):'—'}</td>
          <td class="num hide-m">${fmtCompact(e.oi)}</td></tr>`;
      }).join('');
      term.innerHTML=`<table><thead><tr><th style="text-align:left">Expiry</th><th>DTE</th><th>ATM strike</th><th>ATM IV</th>
        <th class="hide-m">Call OI</th><th class="hide-m">Put OI</th><th>P/C</th><th class="hide-m">Total OI</th></tr></thead><tbody>${trows}</tbody></table>
        <div class="hint" style="padding:7px 9px">IV is the market's priced-in future move. High IV means options are expensive, usually before a known event.</div>`;

      const byStrike=new Map();
      for(const r of rows){ byStrike.set(r.strike,(byStrike.get(r.strike)||0)+r.oi); }
      const ranked=[...byStrike.entries()].sort((a,b)=>b[1]-a[1]);
      // Fill the panel with real strikes rather than an arbitrary cut: measure the caption and header, show as many of the
      // ranked strikes as fit, then drop rows until the table no longer scrolls. No gap, no scroll, nothing invented.
      strikes.innerHTML=`<div class="hint" id="o-cover" style="padding:7px 9px 5px">&nbsp;</div>
        <table><thead><tr><th>Strike</th><th>vs index</th><th>OI</th><th style="width:34%"></th></tr></thead><tbody id="o-sb"></tbody></table>`;
      const tb=strikes.querySelector('#o-sb'), cov=strikes.querySelector('#o-cover');
      const peak=ranked.length?ranked[0][1]:1;
      const paint=(list)=>{
        tb.innerHTML=list.map(([k,oi])=>{
          const dist=(k/index-1)*100;
          return `<tr><td class="num">${fmtPrice(k)}</td><td class="num ${cls(dist)}">${dist.toFixed(1)}%</td>
            <td class="num">${fmtCompact(oi)}</td>
            <td style="width:34%"><div class="bar"><i style="width:${Math.min(100,oi/peak*100).toFixed(0)}%"></i></div></td></tr>`;
        }).join('');
        const oi=list.reduce((s,e)=>s+e[1],0);
        const sh=totalOi>0?oi/totalOi*100:0;
        cov.textContent=`${list.length} of ${ranked.length} strikes · carrying ${sh.toFixed(1)}% of all open interest · ranked by OI, listed by strike`;
      };
      tb.innerHTML='<tr><td class="num">probe</td><td></td><td></td><td></td></tr>';
      const rowH=tb.querySelector('tr').getBoundingClientRect().height||22;
      const headH=strikes.querySelector('thead').getBoundingClientRect().height||17;
      const fit=Math.max(6,Math.floor(((strikes.clientHeight||440)-headH)/rowH));
      let list=ranked.slice(0,Math.min(fit,ranked.length)).sort((x,y)=>y[0]-x[0]);
      paint(list);
      let guard=0;
      while(list.length>6&&strikes.scrollHeight>strikes.clientHeight+1&&guard++<60){
        list=list.slice(0,-1);
        paint(list);
      }
      ctx.meta(`${cur} options · ${rows.length} instruments · index $${fmtPrice(index)}`);
    }).catch(e=>{ head.innerHTML='<div class="empty err">deribit options unavailable</div>'; });
    ctx.meta(`${cur} options · deribit`);
    return {destroy(){}};
  }
};
