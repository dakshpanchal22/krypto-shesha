import { subscribe } from '../core/feeds.js?v=202';
import { panel } from '../ui/components.js?v=144';
import { ago, esc } from '../core/util.js?v=144';

export default {
  id:'news', title:'NEWS WIRES',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.15fr 1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"list detail"';
    host.innerHTML=[
      panel({title:'HEADLINES · COINTELEGRAPH · COINDESK · DECRYPT',src:'rss',inner:'<div id="n-list"><div class="empty">loading wires…</div></div>'}),
      panel({title:'STORY · AS THE WIRE CARRIES IT',src:'rss content',inner:'<div class="pad" id="n-detail"><div class="empty">Select a headline.</div></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['list','detail'][i]; });
    const list=host.querySelector('#n-list'), detail=host.querySelector('#n-detail');
    let items=[], cur=null;
    list.tabIndex=0; list.dataset.kbd='list'; list.classList.add('kbd');
    function markCur(){
      const els=[...list.querySelectorAll('.news-item')];
      els.forEach((el,i)=>el.classList.toggle('cur',i===cur));
      if(cur!=null&&els[cur]) els[cur].scrollIntoView({block:'nearest'});
    }
    function select(i){
      const it=items[i];
      if(!it) return;
      cur=i; markCur();
      detail.innerHTML=`<div class="news-src">${esc(it.src)}</div>
        <div style="font-size:14px;line-height:1.4;margin:6px 0 8px">${esc(it.title)}</div>
        <div class="hint" style="margin-bottom:10px">${new Date(it.ts).toLocaleString('en-GB')} · ${ago(it.ts)} ago</div>
        <div class="hint" style="margin-bottom:6px">WIRE TEXT · ${(it.bodyChars||0).toLocaleString('en-GB')} CHARS</div>
        <div style="font-size:11.5px;line-height:1.7;color:#b9c2c8;white-space:pre-wrap">${esc(it.body||it.desc||'The feed carried no text for this item.')}</div>
        ${(it.bodyChars||0)<600?'<div class="hint" style="margin-top:8px">The wire carried a summary, not the article. The rest is at the source.</div>':''}
        <div style="margin-top:14px"><a href="${esc(it.link)}" target="_blank" rel="noopener">OPEN FULL STORY →</a></div>`;
    }
    function paint(){
      list.innerHTML=items.slice(0,60).map((it,i)=>`<div class="news-item" data-i="${i}">
        <div class="news-src">${esc(it.src)}</div>
        <div><div class="news-hl">${esc(it.title)}</div><div class="news-time">${ago(it.ts)} ago</div></div></div>`).join('')
        || '<div class="empty">no stories returned</div>';
      list.querySelectorAll('.news-item').forEach(el=>el.onclick=()=>select(+el.dataset.i));
      if(cur!=null) markCur();
      ctx.meta(`${items.length} stories · newest ${items[0]?ago(items[0].ts)+' ago':''}`);
    }
    list.addEventListener('keydown',e=>{
      if(!items.length) return;
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault(); e.stopPropagation();
        cur = cur==null ? 0 : Math.max(0,Math.min(items.length-1,cur+(e.key==='ArrowDown'?1:-1)));
        select(cur); return;
      }
      if(e.key==='Enter'&&cur!=null){
        e.preventDefault(); e.stopPropagation();
        const it=items[cur];
        if(it&&it.link) window.open(it.link,'_blank','noopener');
        return;
      }
    });
    const off=subscribe('news',d=>{ if(d&&d.length){ items=d; paint(); } });
    return {destroy(){ off(); },
      onKey(e){
        if(!items.length) return false;
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          cur = cur==null ? 0 : Math.max(0,Math.min(items.length-1,cur+(e.key==='ArrowDown'?1:-1)));
          select(cur); return true;
        }
        if(e.key==='Enter'&&cur!=null){ const it=items[cur]; if(it&&it.link) window.open(it.link,'_blank','noopener'); return true; }
        return false;
      }};
  }
};
