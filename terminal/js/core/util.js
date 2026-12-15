// formatting + tiny helpers
export const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export const isNum=v=>typeof v==='number'&&isFinite(v);

export function fmtPrice(v){
  if(!isNum(v)) return '—';
  const a=Math.abs(v);
  if(a>=1000) return v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  if(a>=1) return v.toFixed(4);
  if(a>=0.01) return v.toFixed(5);
  if(a>=0.0001) return v.toFixed(7);
  return v.toPrecision(4);
}
export function fmtCompact(v){
  if(!isNum(v)) return '—';
  const a=Math.abs(v);
  if(a>=1e12) return (v/1e12).toFixed(2)+'T';
  if(a>=1e9) return (v/1e9).toFixed(2)+'B';
  if(a>=1e6) return (v/1e6).toFixed(2)+'M';
  if(a>=1e3) return (v/1e3).toFixed(1)+'K';
  return v.toFixed(2);
}
/* a spread printed as a percentage of price rounds to 0.000% on anything liquid:
   show the absolute gap and its size in basis points instead */
export function fmtSpread(bid,ask){
  if(!isNum(bid)||!isNum(ask)||ask<=0||bid<=0) return '\u2014';
  const abs=ask-bid, bps=abs/ask*1e4;
  const a=Math.abs(abs);
  const absTxt=abs.toFixed(a>=1?2:a>=0.01?3:5);
  const bpsTxt=bps<1?bps.toFixed(2):bps.toFixed(1);
  return `${absTxt} \u00b7 ${bpsTxt} bp`;
}
/* order sizes: never round a real size down to zeros */
export function fmtSz(v){
  if(!isNum(v)) return '\u2014';
  const a=Math.abs(v);
  return a>=1?v.toFixed(3):a>=0.01?v.toFixed(4):a>=0.0001?v.toFixed(6):v.toFixed(8);
}
export function fmtPct(v,d=2){ if(!isNum(v)) return '—'; const z=Math.abs(v)<0.5*Math.pow(10,-d)?0:v; return (z>0?'+':'')+z.toFixed(d)+'%'; }
export function fmtNum(v,d=0){ if(!isNum(v)) return '—'; return v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}); }
export const cls=v=>!isNum(v)?'flat':v>0?'up':v<0?'down':'flat';
export const signCls=v=>cls(v);
export function ago(ts){
  if(!ts) return '';
  const s=Math.max(0,(Date.now()-ts)/1000);
  if(s<60) return Math.floor(s)+'s';
  if(s<3600) return Math.floor(s/60)+'m';
  if(s<86400) return Math.floor(s/3600)+'h';
  return Math.floor(s/86400)+'d';
}
export function hhmmss(ts){ const d=new Date(ts); return d.toTimeString().slice(0,8); }
export function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
export function pctChange(cur,open){ if(!isNum(cur)||!isNum(open)||open===0) return NaN; return (cur/open-1)*100; }

export function lsGet(key,fallback){
  try{ const raw=localStorage.getItem(key); return raw?JSON.parse(raw):fallback; }catch(e){ return fallback; }
}
export function lsSet(key,val){ try{ localStorage.setItem(key,JSON.stringify(val)); }catch(e){} }

export function debounce(fn,ms){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a),ms); }; }
export function fmtUsd(v){ return isNum(v)?'$'+fmtCompact(v):'—'; }
export function dteLabel(ms){
  const d=Math.ceil((ms-Date.now())/86400000);
  if(d<=0) return 'expired';
  if(d<1) return '<1d';
  return d+'d';
}
export function normalizeSymbol(raw){
  if(!raw) return '';
  let s=String(raw).toUpperCase().trim().replace(/[^A-Z0-9]/g,'');
  for(const q of ['USDT','USDC','USD','PERP','SWAP']){ if(s.length>q.length&&s.endsWith(q)){ s=s.slice(0,-q.length); break; } }
  return s;
}
