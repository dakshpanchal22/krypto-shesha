import { panel } from '../ui/components.js?v=107';
import { fmtPrice, esc, ago, fmtCompact, hhmmss } from '../core/util.js?v=107';
import { rules, logEntries, addRule, removeRule, clearLog, ruleState, updateRule, setEnabled, resetRule, ruleShort, ruleText, testRule, parseRule } from '../core/alerts.js?v=107';
import { subscribe } from '../core/feeds.js?v=107';

/* one table drives the builder, the preview and the rule rows */
const KINDS=[
  {v:'price',    t:'PRICE',        op:['>','<'], val:true,  unit:'',  ph:'45000'},
  {v:'fundlevel',t:'FUNDING',      op:['>','<'], val:true,  unit:'%', ph:'0.05'},
  {v:'funding',  t:'FUNDING FLIP', op:[],        val:false, unit:'',  ph:''},
  {v:'oi',       t:'OI MOVE',      op:[],        val:true,  unit:'%', ph:'5'},
  {v:'basis',    t:'BASIS',        op:['>','<','\u00b1'], val:true, unit:'%', ph:'0.15'},
  {v:'move',     t:'24H MOVE',     op:[],        val:true,  unit:'%', ph:'5'},
  {v:'vol',      t:'VOLUME',       op:[],        val:true,  unit:'\u00d7', ph:'3'},
  {v:'print',    t:'BIG PRINT',    op:[],        val:true,  unit:'$', ph:'250000'}
];
const kindOf=v=>KINDS.find(k=>k.v===v)||KINDS[0];
const NUM_KEYS={oi:'pct',move:'pct',vol:'mult',print:'level'};
const valOf=r=>r.level!=null?r.level:(r.pct!=null?r.pct:(r.mult!=null?r.mult:''));

function textFrom(sym,kind,op,val){
  const s=String(sym||'').trim().toUpperCase().replace(/\s+/g,'');
  const v=String(val||'').trim().replace(/[^0-9.\-]/g,'');
  if(!s) return '';
  if(kind==='funding') return `${s} FUNDING`;
  if(!v) return '';
  if(kind==='price') return `${s} ${op||'>'} ${v}`;
  if(kind==='fundlevel') return `${s} FUNDING ${op||'>'} ${v}`;
  if(kind==='basis') return op==='\u00b1'?`${s} BASIS ${v}`:`${s} BASIS ${op||'>'} ${v}`;
  if(kind==='oi') return `${s} OI ${v}`;
  if(kind==='move') return `${s} MOVE ${v}`;
  if(kind==='vol') return `${s} VOL ${v}`;
  if(kind==='print') return `${s} PRINT ${v}`;
  return `${s} ${v}`;
}

export default {
  id:'alerts', title:'ALERTS',
  mount(host,ctx){
    host.style.gridTemplateColumns='1.25fr 1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"rules log"';
    host.innerHTML=[
      panel({title:'ALERT RULES',src:'stored in this browser · engine runs while the tab is open',srcShort:'local',inner:`
        <div class="al-build" id="al-build">
          <input id="al-sym" class="al-f" list="al-syms" placeholder="BTC" spellcheck="false" aria-label="symbol"/>
          <datalist id="al-syms"></datalist>
          <select id="al-kind" class="al-f" aria-label="condition">${KINDS.map(k=>`<option value="${k.v}">${k.t}</option>`).join('')}</select>
          <select id="al-op" class="al-f" aria-label="operator"><option value=">">&gt;</option><option value="<">&lt;</option><option value="\u00b1">\u00b1</option></select>
          <input id="al-val" class="al-f" placeholder="45000" inputmode="decimal" spellcheck="false" aria-label="level"/>
          <button class="go" id="al-set" type="button">SET</button>
        </div>
        <div class="al-note"><span id="al-note">price alert · crosses when the last OKX spot price passes the level</span><button class="chip al-test" id="al-test" type="button" title="check this rule against live data now">TEST</button></div>
        <div class="al-typed">
          <input id="al-input" placeholder="or type a rule · BTC &gt; 45000 · SOL FUNDING · ETH BASIS 0.15" spellcheck="false" aria-label="new alert rule in text"/>
          <button class="go" id="al-add-btn" type="button">ADD</button>
        </div>
        <div class="al-listhd"><span>SYMBOL</span><span>RULE</span><span>STATE</span><span></span><span></span></div>
        <div id="al-list" class="tbl-scroll" aria-label="alert rules"></div>`}),
      panel({title:'ALERT LOG',src:'fires while the terminal is open',srcShort:'this tab',inner:`
        <div class="al-logbar"><button class="chip" id="al-clear">CLEAR</button><span class="hint" id="al-count"></span></div>
        <div id="al-log" class="tbl-scroll fade-b"></div>`})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add(i===0?'p-main':'p-extra'); p.style.gridArea=['rules','log'][i]; });

    const listEl=host.querySelector('#al-list'), logEl=host.querySelector('#al-log');
    const symEl=host.querySelector('#al-sym'), kindEl=host.querySelector('#al-kind'), opEl=host.querySelector('#al-op'), valEl=host.querySelector('#al-val');
    const setBtn=host.querySelector('#al-set'), noteEl=host.querySelector('#al-note');
    const input=host.querySelector('#al-input'), addBtn=host.querySelector('#al-add-btn');
    const countEl=host.querySelector('#al-count'), symList=host.querySelector('#al-syms');
    const testBtn=host.querySelector('#al-test');
    listEl.tabIndex=0; listEl.dataset.kbd='list'; listEl.classList.add('kbd');
    let cur=0, editId=null;

    function say(text,cls=''){ noteEl.className=cls; noteEl.textContent=text; }
    function paintOps(){
      const k=kindOf(kindEl.value);
      opEl.hidden=!k.op.length;
      opEl.innerHTML=k.op.map(o=>`<option value="${o}">${o}</option>`).join('')||'<option value=">">&gt;</option>';
      if(k.op.length>1&&k.op.includes('>')) opEl.value='>';
      valEl.hidden=!k.val;
      valEl.placeholder=k.ph;
      valEl.value='';
      preview();
    }
    function preview(){
      const k=kindOf(kindEl.value);
      const txt=textFrom(symEl.value,kindEl.value,opEl.value,valEl.value);
      if(!txt){ say(editId?'editing · change a field and press UPDATE':`${k.t.toLowerCase()} rule · ${k.val?'set a level':'no level needed'}`, 'dim'); return; }
      const r=parseRule(txt);
      if(!r){ say(`cannot read “${txt}” yet`,'warn'); return; }
      say(`${r.label}  ·  = ALERT ${ruleText(r)}`);
    }
    function startEdit(r){
      editId=r.id;
      symEl.value=r.sym; kindEl.value=r.kind;
      const k=kindOf(r.kind);
      opEl.hidden=!k.op.length;
      opEl.innerHTML=k.op.map(o=>`<option value="${o}">${o}</option>`).join('')||'<option value=">">&gt;</option>';
      opEl.value=r.op&&k.op.includes(r.op)?r.op:k.op[0]||'>';
      valEl.hidden=!k.val;
      valEl.placeholder=k.ph;
      valEl.value=k.val?String(valOf(r)):'';
      setBtn.textContent='UPDATE';
      say(`editing ${ruleText(r)} · UPDATE saves it, ESC leaves it alone`);
      paintList();
      symEl.focus();
    }
    function endEdit(){
      editId=null; setBtn.textContent='SET'; valEl.value='';
      preview(); paintList();
    }

    function rowHtml(r){
      const sh=ruleShort(r), st=ruleState(r.id);
      let state, cls='dim';
      if(r.off){ state='paused'; }
      else if(st.fired&&st.lastFire){ state='fired '+hhmmss(st.lastFire); cls='up'; }
      else if(st.fired){ state='true since arming'; }
      else if(st.lastFire){ state='fired '+hhmmss(st.lastFire); cls='up'; }
      else state='watching';
      return `<div class="al-row${editId===r.id?' editing':''}" data-id="${r.id}" role="button" tabindex="-1" aria-label="${esc(r.label)}">
        <span class="al-sym">${esc(r.sym)}</span>
        <span class="al-rule"><span class="al-cond">${esc(sh.cond)}</span> <b class="al-lvl">${esc(sh.level)}</b>${sh.unit?` <i class="al-unit">${esc(sh.unit)}</i>`:''}</span>
        <span class="al-state ${cls}">${esc(state)}</span>
        <button class="al-ic al-tog" data-id="${r.id}" title="${r.off?'resume':'pause'}" aria-label="${r.off?'resume':'pause'}">${r.off?'\u25b6':'\u2016'}</button>
        <button class="al-ic al-del" data-id="${r.id}" title="remove" aria-label="remove">\u00d7</button>
      </div>`;
    }
    function paintList(){
      const rs=rules();
      if(!rs.length){
        listEl.innerHTML=`<div class="empty">no rules yet.<br>Pick a symbol, a condition and a level above, or type one.<br>
          <code>ALERT BTC &gt; 45000</code> · <code>ALERT ETH FUNDING</code> · <code>ALERT SOL VOL 3</code><br>
          <code>ALERT BTC PRINT 250000</code> · <code>ALERT SOL FUNDING &gt; 0.05</code> · <code>ALERT BTC OI 5</code></div>`;
        return;
      }
      listEl.innerHTML=rs.map(rowHtml).join('');
      listEl.querySelectorAll('.al-row').forEach(row=>row.onclick=()=>{ const r=rules().find(x=>x.id===row.dataset.id); if(r) startEdit(r); });
      listEl.querySelectorAll('.al-tog').forEach(b=>b.onclick=e=>{ e.stopPropagation(); const r=rules().find(x=>x.id===b.dataset.id); if(!r) return; setEnabled(r.id,!!r.off); ctx.meta(r.off?`resumed · ${r.sym}`:`paused · ${r.sym}`); });
      listEl.querySelectorAll('.al-del').forEach(b=>b.onclick=e=>{ e.stopPropagation(); const r=rules().find(x=>x.id===b.dataset.id); if(!r) return; removeRule(r.id); if(editId===r.id) endEdit(); ctx.meta(`removed · ${r.sym}`); });
      const trs=[...listEl.querySelectorAll('.al-row')];
      cur=Math.max(0,Math.min(trs.length-1,cur));
      trs.forEach((tr,i)=>tr.classList.toggle('cur',i===cur));
    }
    function paintLog(){
      const l=logEntries();
      countEl.textContent=l.length?`${l.length} fired · newest first`:'nothing fired yet';
      if(!l.length){ logEl.innerHTML='<div class="empty">nothing has fired yet</div>'; return; }
      logEl.innerHTML=`<table><tbody>${l.slice(0,60).map(e=>`<tr><td class="dim" style="width:66px;text-align:left">${esc(e.clock)}</td><td style="text-align:left">${esc(e.text)}</td></tr>`).join('')}</tbody></table>`;
    }

    function commit(){
      const txt=textFrom(symEl.value,kindEl.value,opEl.value,valEl.value);
      if(!txt){ say('pick a symbol and a level first','warn'); symEl.focus(); return; }
      const r=parseRule(txt);
      if(!r){ say(`cannot read “${txt}” · a symbol and a number are needed`,'warn'); return; }
      if(editId){
        const u=updateRule(editId,txt);
        if(!u){ say('could not save that change','warn'); return; }
        ctx.meta(`updated · ${u.label}`);
        endEdit();
      } else {
        const a=addRule(txt);
        if(!a){ say('could not set that rule','warn'); return; }
        ctx.meta(`alert set · ${a.label}`);
        say(`${a.label} · set`);
      }
      paintList();
    }
    function commitText(){
      const v=input.value.trim(); if(!v) return;
      const r=addRule(v);
      if(!r){ say(`cannot read “${v}” · try BTC > 45000 or SOL FUNDING`,'warn'); return; }
      input.value=''; ctx.meta(`alert set · ${r.label}`); say(`${r.label} · set`); paintList();
    }
    async function runTest(){
      const txt=textFrom(symEl.value,kindEl.value,opEl.value,valEl.value);
      const r=txt?parseRule(txt):null;
      if(!r){ say('nothing to test yet · set a symbol and a level','warn'); return; }
      say('testing against live data…','dim');
      const t=await testRule(r);
      say(t.text,t.ok?'':'warn');
    }

    setBtn.onclick=commit;
    testBtn.onclick=runTest;
    addBtn.onclick=commitText;
    input.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); commitText(); } });
    [symEl,valEl].forEach(el=>el.addEventListener('input',preview));
    [kindEl,opEl].forEach(el=>el.addEventListener('change',()=>{ if(el===kindEl) paintOps(); else preview(); }));
    [symEl,valEl,input].forEach(el=>el.addEventListener('keydown',e=>{
      if(e.key==='Enter'){ e.preventDefault(); el===input?commitText():commit(); }
      if(e.key==='Escape'&&editId){ e.preventDefault(); endEdit(); }
      if(e.key==='t'&&e.ctrlKey){ e.preventDefault(); runTest(); }
    }));
    host.querySelector('#al-clear').onclick=()=>{ clearLog(); ctx.meta('alert log cleared'); };

    const onChange=()=>{ paintList(); paintLog(); };
    window.addEventListener('alerts-change',onChange);
    const offSpot=subscribe('spot',rows=>{
      if(!Array.isArray(rows)||!rows.length) return;
      symList.innerHTML=rows.slice(0,120).map(r=>`<option value="${esc(r.sym)}"></option>`).join('');
    });
    const t=setInterval(paintList,15000);
    paintOps(); paintList(); paintLog();
    ctx.meta(`${rules().length} rules · ${logEntries().length} fired · checked every 8s while this tab is open`);
    listEl.addEventListener('keydown',e=>{
      const n=rules().length; if(!n) return;
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault(); e.stopPropagation();
        cur=(cur+(e.key==='ArrowDown'?1:-1)+n)%n;
        [...listEl.querySelectorAll('.al-row')].forEach((tr,i)=>tr.classList.toggle('cur',i===cur));
        return;
      }
      if(e.key==='Enter'){ e.preventDefault(); e.stopPropagation(); const r=rules()[cur]; if(r) startEdit(r); return; }
      if(e.key==='Delete'||e.key==='Backspace'||e.key==='d'||e.key==='D'){
        e.preventDefault(); e.stopPropagation(); const r=rules()[cur]; if(r){ removeRule(r.id); if(editId===r.id) endEdit(); }
      }
    });
    return {destroy(){ window.removeEventListener('alerts-change',onChange); clearInterval(t); offSpot(); },
      onKey(e){
        if(e.key==='Delete'||e.key==='Backspace'){ const r=rules()[cur]; if(r){ removeRule(r.id); if(editId===r.id) endEdit(); return true; } }
        return false;
      }};
  }
};
