import { esc } from '../core/util.js?v=131';
import { toggle as watchToggle } from '../core/watchlist.js?v=131';

export function el(html){ const t=document.createElement('template'); t.innerHTML=html.trim(); return t.content.firstElementChild; }

export function panel({title, src='', srcShort=null, inner='', foot='', cls=''}){
  let srcHtml='';
  if(src){
    srcHtml = srcShort===null
      ? `<span class="src">${esc(src)}</span>`
      : `<span class="src"><span class="hide-m">${esc(src)}</span><span class="qs-m">${esc(srcShort)}</span></span>`;
  }
  return `<section class="panel ${cls}">
    <div class="panel-hd"><span>${esc(title)}</span>${srcHtml}</div>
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
// Keyboard: focus the table, arrows move a row cursor, ENTER selects, W toggles the watchlist.
export function makeTable(host,{cols,rows,onSelect,rowKey,sortKey,sortDir=-1,empty='no data'}){
  let sk=sortKey, sd=sortDir, cur=null, rs=[];
  const scrollHost=host.querySelector('.tbl-scroll')||host;
  if(!host.hasAttribute('tabindex')){
    host.setAttribute('tabindex','0');
    host.dataset.kbd='table';
    host.classList.add('kbd');
  }
  function paintCur(){
    const trs=[...scrollHost.querySelectorAll('tbody tr')];
    trs.forEach(t=>t.classList.remove('cur'));
    if(cur==null||!trs.length) return;
    cur=Math.max(0,Math.min(trs.length-1,cur));
    trs[cur].classList.add('cur');
    trs[cur].scrollIntoView({block:'nearest'});
  }
  function render(){
    rs = rows.length ? (sk ? [...rows].sort((a,b)=>{
      const av=a[sk], bv=b[sk];
      if(typeof av==='string'||typeof bv==='string') return sd*String(av).localeCompare(String(bv));
      return sd*((av||0)-(bv||0));
    }) : rows) : [];
    if(!rs.length){ scrollHost.innerHTML=`<div class="empty">${esc(empty)}</div>`; return; }
    const head=cols.map(c=>`<th data-k="${c.k}" class="${(sk===c.k?(sd<0?'desc':'asc'):'')+(c.mob===false?' hide-m':'')}" style="text-align:${c.align||'right'}">${esc(c.label)}</th>`).join('');
    const body=rs.map((r,i)=>{
      if(r&&r.__group) return `<tr class="grp" data-i="${i}"><td colspan="${cols.length}">${esc(r.__group)}</td></tr>`;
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
        if(tr.classList.contains('grp')) return;
        tr.onclick=()=>{ cur=+tr.dataset.i; paintCur(); onSelect(rs[cur]); };
      });
    }
    paintCur();
  }
  host.addEventListener('keydown',e=>{
    const n=rs.length;
    if(!n) return;
    const k=e.key;
    if(k==='ArrowDown'||k==='ArrowUp'){
      e.preventDefault(); e.stopPropagation();
      cur = cur==null ? (k==='ArrowDown'?0:n-1) : cur+(k==='ArrowDown'?1:-1);
      paintCur(); return;
    }
    if(k==='Home'||k==='End'){
      e.preventDefault(); e.stopPropagation();
      cur = k==='Home'?0:n-1; paintCur(); return;
    }
    if(k==='PageDown'||k==='PageUp'){
      e.preventDefault(); e.stopPropagation();
      cur = Math.max(0,Math.min(n-1,(cur==null?0:cur)+(k==='PageDown'?10:-10)));
      paintCur(); return;
    }
    if(k==='Enter'){
      if(cur!=null&&onSelect){ e.preventDefault(); e.stopPropagation(); onSelect(rs[cur]); }
      return;
    }
    if(k==='w'||k==='W'){
      const r=cur==null?null:rs[cur];
      if(r&&r.sym){
        e.preventDefault(); e.stopPropagation();
        const on=watchToggle(r.sym);
        toast(`${r.sym} ${on?'added to':'removed from'} the watchlist`, on?'press W again to remove':'press W to add it back');
      }
      return;
    }
  });
  render();
  return {render, setRows(next){ rows=next; render(); }};
}

// Small transient confirmation, shares the alert toast container.
export function toast(title,detail=''){
  let hostEl=document.getElementById('alert-toasts');
  if(!hostEl){ hostEl=document.createElement('div'); hostEl.id='alert-toasts'; document.body.appendChild(hostEl); }
  const el=document.createElement('div');
  el.className='alert-toast';
  el.innerHTML=`<b>${esc(title)}</b>${detail?`<i>${esc(detail)}</i>`:''}`;
  hostEl.appendChild(el);
  const kill=()=>{ el.classList.add('out'); setTimeout(()=>el.remove(),350); };
  el.onclick=kill;
  setTimeout(kill,2400);
}

export function sparkline(values,w=90,h=18){
  if(!values||values.length<2) return '';
  const min=Math.min(...values), max=Math.max(...values), span=(max-min)||1;
  const pts=values.map((v,i)=>`${(i/(values.length-1)*w).toFixed(1)},${(h-((v-min)/span)*h).toFixed(1)}`).join(' ');
  const up=values[values.length-1]>=values[0];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${up?'#2fd48a':'#ff4d5f'}" stroke-width="1.2"/></svg>`;
}
