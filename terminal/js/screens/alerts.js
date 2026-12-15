import { panel } from '../ui/components.js?v=78';
import { fmtPrice, esc, hhmmss, ago } from '../core/util.js?v=78';
import { rules, logEntries, addRule, removeRule, clearLog, ruleState } from '../core/alerts.js?v=78';

const KIND={price:'PRICE',funding:'FUNDING FLIP',fundlevel:'FUNDING LEVEL',vol:'VOLUME',print:'BIG PRINT',oi:'OPEN INTEREST',basis:'BASIS',move:'24H MOVE'};

export default {
  id:'alerts', title:'ALERTS',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.15fr 1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"rules log"';
    host.innerHTML=[
      panel({title:'ALERT RULES',src:'local to this browser',inner:`
        <form id="al-add" class="al-form" autocomplete="off">
          <input id="al-input" placeholder="BTC > 45000   ·   SOL FUNDING > 0.05   ·   BTC OI 5   ·   ETH BASIS 0.15   ·   BTC MOVE 5" spellcheck="false" aria-label="new alert rule"/>
          <button class="go" type="submit">ADD</button>
        </form>
        <div id="al-list" class="tbl-scroll" aria-label="alert rules"></div>
        <div class="hint kb" style="padding:2px 8px">Tab to the rules, up/down to pick, DEL to remove</div>`}),
      panel({title:'ALERT LOG',src:'fires while the terminal is open',inner:'<div id="al-log" class="tbl-scroll"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add(i===0?'p-main':'p-extra'); p.style.gridArea=['rules','log'][i]; });
    const listEl=host.querySelector('#al-list'), logEl=host.querySelector('#al-log'), form=host.querySelector('#al-add'), input=host.querySelector('#al-input');
    listEl.tabIndex=0; listEl.dataset.kbd='list'; listEl.classList.add('kbd');
    let cur=0;
    function markCur(){
      const trs=[...listEl.querySelectorAll('tbody tr')];
      if(!trs.length) return;
      cur=Math.max(0,Math.min(trs.length-1,cur));
      trs.forEach((tr,i)=>tr.classList.toggle('cur',i===cur));
      trs[cur].scrollIntoView({block:'nearest'});
    }
    function delCur(){
      const rs=rules(), r=rs[cur];
      if(!r){ ctx.meta('no rule to remove'); return; }
      removeRule(r.id);
      ctx.meta(`removed · ${r.label}`);
      paintList();
    }

    function paintList(){
      const rs=rules();
      if(!rs.length){
        listEl.innerHTML=`<div class="empty">no rules yet. type one above, or from the command line:<br><code>ALERT BTC &gt; 45000</code> · <code>ALERT ETH FUNDING</code> · <code>ALERT SOL VOL 3</code><br><code>ALERT BTC PRINT 250000</code> · <code>ALERT SOL FUNDING &gt; 0.05</code> · <code>ALERT BTC OI 5</code> · <code>ALERT ETH BASIS 0.15</code> · <code>ALERT BTC MOVE 5</code></div>`;
        return;
      }
      listEl.innerHTML=`<table><thead><tr><th>Rule</th><th>Type</th><th>State</th><th>Set</th><th></th></tr></thead><tbody>${
        rs.map(r=>{
          const st=ruleState(r.id);
          const stt=r.kind==='price'?(st.armed===false?'fired':'armed'):(st.lastFire?'fired '+ago(st.lastFire)+' ago':'watching');
          return `<tr><td class="sym">${esc(r.label)}</td><td class="dim">${KIND[r.kind]||r.kind}</td>
            <td class="${st.armed===false?'up':'dim'}">${stt}</td><td class="dim">${ago(r.at)} ago</td>
            <td><button class="al-del" data-id="${r.id}" title="remove">×</button></td></tr>`;
        }).join('')}</tbody></table>`;
      listEl.querySelectorAll('.al-del').forEach(b=>b.onclick=()=>{ removeRule(b.dataset.id); });
      markCur();
    }
    function paintLog(){
      const l=logEntries();
      if(!l.length){ logEl.innerHTML='<div class="empty">nothing has fired yet</div>'; return; }
      logEl.innerHTML=`<table><tbody>${l.slice(0,60).map(e=>`<tr><td class="dim" style="width:70px">${esc(e.clock)}</td><td>${esc(e.text)}</td></tr>`).join('')}</tbody></table>`;
    }
    form.addEventListener('submit',e=>{
      e.preventDefault();
      const v=input.value.trim(); if(!v) return;
      const r=addRule(v);
      if(!r){ ctx.meta('could not read that rule'); return; }
      input.value=''; ctx.meta(`alert set · ${r.label}`);
      paintList();
    });
    const onChange=()=>{ paintList(); paintLog(); };
    window.addEventListener('alerts-change',onChange);
    const t=setInterval(paintList,15000);
    paintList(); paintLog();
    ctx.meta(`${rules().length} rules · ${logEntries().length} fired · checked every 8s while this tab is open`);
    listEl.addEventListener('keydown',e=>{
      const n=rules().length;
      if(!n) return;
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault(); e.stopPropagation();
        cur=(cur+(e.key==='ArrowDown'?1:-1)+n)%n; markCur(); return;
      }
      if(e.key==='Delete'||e.key==='Backspace'||e.key==='d'||e.key==='D'){
        e.preventDefault(); e.stopPropagation(); delCur(); return;
      }
    });
    return {destroy(){ window.removeEventListener('alerts-change',onChange); clearInterval(t); },
      onKey(e){
        if(e.key==='Delete'||e.key==='Backspace'){ delCur(); return true; }
        return false;
      }};
  }
};
