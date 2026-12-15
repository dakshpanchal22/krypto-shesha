import { subscribe } from '../core/feeds.js?v=16';
import { panel } from '../ui/components.js?v=16';
import { ago, esc } from '../core/util.js?v=16';

export default {
  id:'news', title:'NEWS WIRES',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.15fr 1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"list detail"';
    host.innerHTML=[
      panel({title:'HEADLINES · COINTELEGRAPH · COINDESK · DECRYPT',src:'rss',inner:'<div id="n-list"><div class="empty">loading wires…</div></div>'}),
      panel({title:'STORY',src:'',inner:'<div class="pad" id="n-detail"><div class="empty">Select a headline.</div></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['list','detail'][i]; });
    const list=host.querySelector('#n-list'), detail=host.querySelector('#n-detail');
    let items=[];
    function paint(){
      list.innerHTML=items.slice(0,60).map((it,i)=>`<div class="news-item" data-i="${i}">
        <div class="news-src">${esc(it.src)}</div>
        <div><div class="news-hl">${esc(it.title)}</div><div class="news-time">${ago(it.ts)} ago</div></div></div>`).join('')
        || '<div class="empty">no stories returned</div>';
      list.querySelectorAll('.news-item').forEach(el=>el.onclick=()=>{
        list.querySelectorAll('.news-item').forEach(x=>x.style.background='');
        el.style.background='#151b20';
        const it=items[+el.dataset.i];
        detail.innerHTML=`<div class="news-src">${esc(it.src)}</div>
          <div style="font-size:14px;line-height:1.4;margin:6px 0 8px">${esc(it.title)}</div>
          <div class="hint" style="margin-bottom:10px">${new Date(it.ts).toLocaleString('en-GB')} · ${ago(it.ts)} ago</div>
          <div style="font-size:11.5px;line-height:1.7;color:#b9c2c8">${esc(it.desc||'No summary in the feed.')}</div>
          <div style="margin-top:14px"><a href="${esc(it.link)}" target="_blank" rel="noopener">OPEN FULL STORY →</a></div>`;
      });
      ctx.meta(`${items.length} stories · newest ${items[0]?ago(items[0].ts)+' ago':''}`);
    }
    const off=subscribe('news',d=>{ if(d&&d.length){ items=d; paint(); } });
    return {destroy(){ off(); }};
  }
};
