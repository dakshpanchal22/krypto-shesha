import { esc } from '../core/util.js?v=13';

export function el(html){ const t=document.createElement('template'); t.innerHTML=html.trim(); return t.content.firstElementChild; }

export function panel({title, src='', inner='', foot='', cls=''}){
  return `<section class="panel ${cls}">
    <div class="panel-hd"><span>${esc(title)}</span>${src?`<span class="src">${esc(src)}</span>`:''}</div>
    <div class="panel-bd">${inner}</div>
    ${foot?`<div class="panel-foot">${foot}</div>`:''}
  </section>`;
}

export function tile(label,val,sub='',valCls=''){
  return `<div class="tile"><div class="lbl">${esc(label)}</div>
    <div class="val ${valCls}">${val}</div>${sub?`<div class="sub">${sub}</div>`:''}</div>`;
}

export function kv(pairs){
  return `<dl class="kv">${pairs.map(([k,v,cls])=>`<dt>${esc(k)}</dt><dd class="${cls||''}">${v}</dd>`).join('')}</dl>`;
}

// Generic sortable table. rows are objects; cols: {k,label,fmt,cls,align}
export function makeTable(host,{cols,rows,onSelect,rowKey,sortKey,sortDir=-1,empty='no data'}){
  let sk=sortKey, sd=sortDir;
  const scrollHost=host.querySelector('.tbl-scroll')||host;
  function render(){
    if(!rows.length){ scrollHost.innerHTML=`<div class="empty">${esc(empty)}</div>`; return; }
    let rs=rows;
    if(sk){
      rs=[...rows].sort((a,b)=>{
        const av=a[sk], bv=b[sk];
        if(typeof av==='string'||typeof bv==='string') return sd*String(av).localeCompare(String(bv));
        return sd*((av||0)-(bv||0));
      });
    }
    const head=cols.map(c=>`<th data-k="${c.k}" class="${(sk===c.k?(sd<0?'desc':'asc'):'')+(c.mob===false?' hide-m':'')}" style="text-align:${c.align||'right'}">${esc(c.label)}</th>`).join('');
    const body=rs.map((r,i)=>{
      const tds=cols.map(c=>{
        const raw=c.fmt?c.fmt(r):r[c.k];
        const cls=(c.cls?(typeof c.cls==='function'?c.cls(r):c.cls):'')+(c.align==='left'||c===cols[0]?'':' num');
        return `<td class="${cls}${c.mob===false?' hide-m':''}" style="text-align:${c.align||'right'}">${raw}</td>`;
      }).join('');
      const key=rowKey?esc(String(rowKey(r))):i;
      return `<tr data-key="${key}" data-i="${i}">${tds}</tr>`;
    }).join('');
    const st=scrollHost.scrollTop;
    scrollHost.innerHTML=`<div class="tbl-scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    scrollHost.scrollTop=st;
    scrollHost.querySelectorAll('th').forEach(th=>th.onclick=()=>{
      const k=th.dataset.k;
      if(sk===k) sd=-sd; else { sk=k; sd=-1; }
      render();
    });
    if(onSelect){
      scrollHost.querySelectorAll('tbody tr').forEach(tr=>{
        tr.onclick=()=>{ const r=rs[+tr.dataset.i]; scrollHost.querySelectorAll('tbody tr').forEach(x=>x.classList.remove('sel')); tr.classList.add('sel'); onSelect(r); };
      });
    }
  }
  render();
  return {render, setRows(next){ rows=next; render(); }};
}

export function sparkline(values,w=90,h=18){
  if(!values||values.length<2) return '';
  const min=Math.min(...values), max=Math.max(...values), span=(max-min)||1;
  const pts=values.map((v,i)=>`${(i/(values.length-1)*w).toFixed(1)},${(h-((v-min)/span)*h).toFixed(1)}`).join(' ');
  const up=values[values.length-1]>=values[0];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${up?'#2fd48a':'#ff4d5f'}" stroke-width="1.2"/></svg>`;
}
