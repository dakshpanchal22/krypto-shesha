import { subscribe, get } from '../core/feeds.js?v=26';
import { panel, tile, kv } from '../ui/components.js?v=26';
import { createChart } from '../ui/chart.js?v=26';
import { fmtPrice, fmtPct, fmtCompact, fmtNum, cls, esc, pctChange } from '../core/util.js?v=26';
import * as V from '../data/venues.js?v=26';

export default {
  id:'des', title:'SECURITY DESCRIPTION',
  mount(host,ctx){
    const sym=ctx.params.sym||'BTC';
    const inst=`${sym}-USDT`;
    host.style.gridTemplateColumns='1fr 1fr 300px';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"head head head" "chart ven facts"';
    host.innerHTML=[
      panel({title:`${sym} · USDT`,src:'okx spot',inner:'<div id="d-head" class="pad">loading…</div>',cls:'p-head'}),
      panel({title:`${sym}-USDT · 1H CANDLES`,src:'okx',inner:'<div class="chart-wrap" id="d-chart"></div>'}),
      panel({title:'CROSS-VENUE',src:'gate · bitget · coinbase · kraken',inner:'<div id="d-ven" class="pad"></div>'}),
      panel({title:'PROFILE & DERIVATIVES',src:'coingecko · bitget · okx',inner:'<div id="d-facts" class="pad"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['head','chart','ven','facts'][i]; });
    const head=host.querySelector('#d-head'), ven=host.querySelector('#d-ven'), facts=host.querySelector('#d-facts');
    const chart=createChart(host.querySelector('#d-chart'));

    let spot=null;
    const paint=()=>{
      if(!spot) return;
      const cg=(get('cgtop')||new Map()).get(sym)||{};
      const f=(get('funding')||new Map()).get(sym);
      const oi=(get('oi')||new Map()).get(sym);
      head.innerHTML=`<div class="tiles" style="grid-template-columns:repeat(4,1fr)">
          ${tile('Last',`<span class="${cls(spot.chg)}">${fmtPrice(spot.last)}</span>`,`${fmtPct(spot.chg)} 24h`)}
          ${tile('24h Range',`${fmtPrice(spot.low)}–${fmtPrice(spot.high)}`,`open ${fmtPrice(spot.open)}`)}
          ${tile('Quote Volume',`$${fmtCompact(spot.vol)}`,'24h · OKX spot')}
          ${tile('Book',`${fmtPrice(spot.bid)} / ${fmtPrice(spot.ask)}`,`spread ${(((spot.ask-spot.bid)/spot.ask)*100).toFixed(3)}%`)}
        </div>`;
      facts.innerHTML=kv([
        ['Rank',cg.rank?`#${cg.rank}`:'—'],
        ['Market cap',cg.mcap?'$'+fmtCompact(cg.mcap):'—'],
        ['Fully diluted',cg.fdv?'$'+fmtCompact(cg.fdv):'—'],
        ['Circulating',cg.supply?fmtCompact(cg.supply):'—'],
        ['Max supply',cg.maxSupply?fmtCompact(cg.maxSupply):'—'],
        ['ATH',cg.ath?'$'+fmtPrice(cg.ath):'—'],
        ['From ATH',cg.athChg!=null?`<span class="${cls(cg.athChg)}">${cg.athChg.toFixed(1)}%</span>`:'—'],
        ['7d',cg.chg7!=null?`<span class="${cls(cg.chg7)}">${fmtPct(cg.chg7)}</span>`:'—'],
        ['Funding (8h)',f?`<span class="${cls(f.rate)}">${(f.rate*100).toFixed(4)}%</span>`:'—'],
        ['Next funding',f&&f.next?new Date(f.next).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'—'],
        ['Open interest',oi?'$'+fmtCompact(oi):'—'],
        ['Basis (perp−spot)',spot?(()=>{const sw=(get('swaps')||[]).find(s=>s.sym===sym);return sw?`<span class="${cls(sw.last-spot.last)}">${((sw.last/spot.last-1)*100).toFixed(3)}%</span>`:'—';})():'—']
      ]);
    };
    const paintVenues=async()=>{
      ven.innerHTML='<div class="empty">loading venues…</div>';
      const rows=await V.venuesFor(sym);
      if(!rows.length){ ven.innerHTML='<div class="empty">no cross-venue quotes for this pair</div>'; return; }
      const base=spot?spot.last:rows[0].last;
      const body=rows.map(r=>`<tr>
          <td class="sym">${esc(r.venue)}</td>
          <td class="num">${fmtPrice(r.last)}</td>
          <td class="num ${cls(r.chg)}">${fmtPct(r.chg)}</td>
          <td class="num ${cls(pctChange(r.last,base))}">${pctChange(r.last,base).toFixed(3)}%</td>
          <td class="num hide-m">${fmtPrice(r.bid)}/${fmtPrice(r.ask)}</td>
          <td class="num hide-m">$${fmtCompact(r.vol)}</td></tr>`).join('');
      const okxRow=`<tr><td class="sym">OKX</td><td class="num">${fmtPrice(spot?spot.last:base)}</td>
          <td class="num ${cls(spot?spot.chg:0)}">${fmtPct(spot?spot.chg:0)}</td><td class="num flat">—</td>
          <td class="num hide-m">${fmtPrice(spot?spot.bid:0)}/${fmtPrice(spot?spot.ask:0)}</td><td class="num hide-m">$${fmtCompact(spot?spot.vol:0)}</td></tr>`;
      ven.innerHTML=`<table><thead><tr><th style="text-align:left">Venue</th><th>Last</th><th>24h</th><th>vs OKX</th><th class="hide-m">Bid/Ask</th><th class="hide-m">Vol</th></tr></thead>
        <tbody>${okxRow}${body}</tbody></table>
        <div class="hint" style="padding:7px 9px">Same asset, different books. Wide gaps mean thin liquidity or a stale quote on the cheaper venue, not free money.</div>`;
    };
    const offSpot=subscribe('spot',rows=>{
      if(!rows) return;
      spot=rows.find(r=>r.sym===sym);
      if(!spot){ head.innerHTML=`<div class="empty err">${esc(sym)} is not an OKX USDT spot pair. Try another symbol.</div>`; return; }
      paint();
      if(!ven.dataset.loaded){ ven.dataset.loaded='1'; paintVenues(); }
    });
    const offTop=subscribe('cgtop',paint), offFund=subscribe('funding',paint), offOi=subscribe('oi',paint), offSwaps=subscribe('swaps',paint);
    V.okxCandles(inst,'1h',240).then(c=>chart.setData(c)).catch(()=>{});
    ctx.meta(`DES ${sym} · real prices, read-only`);
    return {destroy(){ offSpot();offTop();offFund();offOi();offSwaps(); chart.destroy(); }};
  }
};
