import { subscribe, get } from '../core/feeds.js?v=202';
import { panel, tile, kv } from '../ui/components.js?v=144';
import { fmtCompact, fmtPct, cls, esc } from '../core/util.js?v=144';

export default {
  id:'macro', title:'MACRO & SENTIMENT',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr 1fr 1fr';
    host.style.gridTemplateRows='auto 1fr';
    host.style.gridTemplateAreas='"head head head" "sent dom chain"';
    host.innerHTML=[
      panel({title:'MARKET-WIDE',src:'coingecko global',inner:'<div class="pad" id="mc-head">loading…</div>'}),
      panel({title:'SENTIMENT',src:'alternative.me fear & greed',inner:'<div class="pad" id="mc-sent"></div>',foot:'<span class="hide-m" id="mc-sent-foot"></span><span class="qs-m" id="mc-sent-foot-m"></span>'}),
      panel({title:'DOMINANCE & BREADTH',src:'coingecko',inner:'<div class="pad" id="mc-dom"></div>'}),
      panel({title:'BITCOIN NETWORK',src:'mempool.space',inner:'<div class="pad" id="mc-chain"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0,1].includes(i)?'p-main':'p-extra'); p.style.gridArea=['head','sent','dom','chain'][i]; });
    const head=host.querySelector('#mc-head'), sent=host.querySelector('#mc-sent'),
          dom=host.querySelector('#mc-dom'), chain=host.querySelector('#mc-chain');

    function paintGlobal(){
      const g=get('global');
      if(!g) return;
      head.innerHTML=`<div class="tiles" style="grid-template-columns:repeat(4,1fr)">
        ${tile('Total market cap','$'+fmtCompact(g.mcap),`<span class="${cls(g.chg24)}">${fmtPct(g.chg24)}</span> 24h`)}
        ${tile('24h volume','$'+fmtCompact(g.vol),'all venues')}
        ${tile('BTC dominance',g.btcDom.toFixed(1)+'%','of total cap')}
        ${tile('Coins tracked',String(g.coins),'coingecko universe')}
      </div>`;
    }
    function paintFng(){
      const f=get('fng');
      if(!f||f.value==null) return;
      const hist=(f.history||[]).slice(-30);
      const vals=hist.map(h=>h.v);
      const bars=hist.map(h=>{
        const col=h.v<25?'#ff4d5f':h.v<45?'#ff9f1a':h.v<55?'#ffcf5c':'#2fd48a';
        return `<i style="display:block;flex:1;height:${Math.max(3,h.v)}%;background:${col};opacity:.75"></i>`;
      }).join('');
      const v=f.value, col=v<25?'var(--down)':v<45?'#ff9f1a':v<55?'var(--warn)':'var(--up)';
      // Everything below is derived from the same 31-day payload this panel already fetched. Nothing new is requested,
      // and nothing is shown that the payload does not contain: the distribution lists only readings that occurred.
      const n=vals.length;
      const lo=n?Math.min(...vals):0, hi=n?Math.max(...vals):0;
      const avg=n?vals.reduce((s,x)=>s+x,0)/n:0;
      const below=n?vals.filter(x=>x<v).length:0;
      const uniq=[...new Set(vals)].sort((a,b)=>a-b);
      let bins=[];
      if(n){
        if(uniq.length<=12){ bins=uniq.map(x=>[String(x),vals.filter(y=>y===x).length]); }
        else {
          const k=8, step=(hi-lo)/k||1;
          bins=Array.from({length:k},(_,i)=>{
            const a=lo+i*step, b=i===k-1?hi:lo+(i+1)*step;
            return [Math.round(a)+'-'+Math.round(b), vals.filter(x=>x>=a&&x<=(i===k-1?hi:b)).length];
          });
        }
      }
      const peak=Math.max(1,...bins.map(b=>b[1]));
      const histRows=bins.map(([lbl,k])=>`<div style="display:flex;align-items:center;gap:8px;font-size:11px;padding:0">
          <span class="dim" style="flex:0 0 62px">${lbl}</span>
          <span class="num" style="flex:0 0 30px;text-align:right">${k} d</span>
          <span style="flex:1 1 auto"><span style="display:block;height:5px;background:#141a1e"><i style="display:block;height:5px;width:${(k/peak*100).toFixed(0)}%;background:#4a565e"></i></span></span>
        </div>`).join('');
      const labels=[...new Set(hist.map(h=>h.label).filter(Boolean))];
      const mix=labels.length===1?`<div class="hint" style="margin-top:2px">All ${n} days classified ${esc(labels[0].toLowerCase())}.</div>`:
        (labels.length>1?`<div class="hint" style="margin-top:2px">${labels.map(l=>esc(l.toLowerCase())+' '+hist.filter(h=>h.label===l).length+'d').join(' · ')}</div>`:'');
      const md=t=>{const d=new Date(t);return String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
      const span=hist.length?`<div style="display:flex;justify-content:space-between;margin-top:3px"><span class="hint">${md(hist[0].t)}</span><span class="hint">${md(hist[hist.length-1].t)}</span></div>`:'';
      sent.innerHTML=`<div style="font-size:52px;line-height:1;color:${col};font-variant-numeric:tabular-nums">${v}</div>
        <div class="hint" style="letter-spacing:.2em;margin:4px 0 10px">${esc(f.label||'')}</div>
        <div class="bar" style="height:8px"><i style="width:${v}%;background:${col}"></i></div>
        <div class="hint" style="margin:10px 0 4px">LAST ${n} DAYS · ONE BAR PER DAY</div>
        <div style="display:flex;align-items:flex-end;gap:1px;height:46px">${bars}</div>
        ${span}
        <div class="hide-m">
        <div class="hint" style="margin:12px 0 3px">DAYS AT EACH READING</div>
        ${histRows}
        ${mix}
        ${n?`<div class="hint" style="margin-top:4px">Low ${lo} · high ${hi} · average ${avg.toFixed(1)} · ${below} of ${n} days below today</div>`:''}
        </div>`;
      const foot=host.querySelector('#mc-sent-foot'), footM=host.querySelector('#mc-sent-foot-m');
      if(foot) foot.textContent=`Yesterday ${f.prev} · 0 extreme fear, 100 extreme greed · a contrarian tell at the extremes, not a signal on its own.`;
      if(footM) footM.textContent=`Yesterday ${f.prev} · 0 fear, 100 greed.`;
    }
    function paintDom(){
      const g=get('global');
      if(!g) return;
      dom.innerHTML=`<div class="hint">BTC ${g.btcDom.toFixed(1)}%</div><div class="bar" style="margin:3px 0 8px"><i style="width:${g.btcDom}%"></i></div>
        <div class="hint">ETH ${g.ethDom.toFixed(1)}%</div><div class="bar" style="margin:3px 0 8px"><i style="width:${g.ethDom}%;background:var(--teal)"></i></div>
        <div class="hint">Everything else ${(100-g.btcDom-g.ethDom).toFixed(1)}%</div>
        <div class="bar" style="margin:3px 0 12px"><i style="width:${(100-g.btcDom-g.ethDom).toFixed(1)}%;background:#4a565e"></i></div>
        ${kv([['Market cap 24h',`<span class="${cls(g.chg24)}">${fmtPct(g.chg24)}</span>`],['Volume / cap',(g.vol/g.mcap*100).toFixed(2)+'%']])}
        <div class="hint" style="margin:12px 0 4px">LARGEST BY MARKET CAP</div>
        ${[...(get('cgtop')||new Map()).values()].sort((a,b)=>(a.rank||999)-(b.rank||999)).slice(0,8)
          .map(c=>`<div style="display:flex;justify-content:space-between;font-size:11px;padding:1px 0">
            <span class="dim">#${c.rank} ${esc(c.name)}</span><span>${(c.mcap/g.mcap*100).toFixed(2)}%</span></div>`).join('')}`;
    }
    function paintFees(){
      const f=get('fees');
      if(!f) return;
      const mp=get('mempool');
      chain.innerHTML=(mp?kv([['Mempool txs',String(mp.count)],['Mempool size',fmtCompact(mp.vsize)+' vB']]):'')+kv([
        ['Fastest',f.fast+' sat/vB'],
        ['30 min',f.half+' sat/vB'],
        ['1 hour',f.hour+' sat/vB'],
        ['Economy',f.eco+' sat/vB']
      ])+`<div class="hint" style="margin-top:10px;line-height:1.7">Fees are the price of blockspace. Quiet fees mean the chain is not congested right now.</div>`;
    }
    const offs=[subscribe('global',()=>{paintGlobal();paintDom();}),subscribe('fng',paintFng),
      subscribe('fees',paintFees),subscribe('mempool',paintFees),subscribe('cgtop',paintDom)];
    return {destroy(){ offs.forEach(f=>f()); }};
  }
};
