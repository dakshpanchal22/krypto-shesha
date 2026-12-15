import { panel } from '../ui/components.js?v=24';
import { fmtPrice, esc, hhmmss, ago } from '../core/util.js?v=24';
import { rules, logEntries, addRule, removeRule, clearLog, ruleState } from '../core/alerts.js?v=24';

const KIND={price:'PRICE',funding:'FUNDING',vol:'VOLUME',print:'BIG PRINT'};

export default {
  id:'alerts', title:'ALERTS',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.15fr 1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"rules log"';
    host.innerHTML=[
      panel({title:'ALERT RULES',src:'local to this browser',inner:`
        <form id="al-add" class="al-form" autocomplete="off">
          <input id="al-input" placeholder="BTC > 45000   ·   ETH FUNDING   ·   SOL VOL 3   ·   BTC PRINT 250000" spellcheck="false" aria-label="new alert rule"/>
          <button class="go" type="submit">ADD</button>
        </form>
        <div id="al-list" class="tbl-scroll"></div>`}),
      panel({title:'ALERT LOG',src:'fires while the terminal is open',inner:'<div id="al-log" class="tbl-scroll"></div>'})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add(i===0?'p-main':'p-extra'); p.style.gridArea=['rules','log'][i]; });
    const listEl=host.querySelector('#al-list'), logEl=host.querySelector('#al-log'), form=host.querySelector('#al-add'), input=host.querySelector('#al-input');

    function paintList(){
      const rs=rules();
      if(!rs.length){
        listEl.innerHTML=`<div class="empty">no rules yet. type one above, or from the command line:<br><code>ALERT BTC &gt; 45000</code> · <code>ALERT ETH FUNDING</code> · <code>ALERT SOL VOL 3</code> · <code>ALERT BTC PRINT 250000</code></div>`;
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
    return {destroy(){ window.removeEventListener('alerts-change',onChange); clearInterval(t); }};
  }
};
