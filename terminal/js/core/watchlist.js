// The user's curated watchlist: add/remove from any table row, stored in this browser.
import { lsGet, lsSet } from './util.js?v=124';

const KEY='ks.watch';
const DEFAULT=['BTC','ETH','SOL','XRP','DOGE','BNB'];

export function list(){
  const v=lsGet(KEY,DEFAULT);
  return Array.isArray(v)?v.map(s=>String(s).toUpperCase()).filter(Boolean):[...DEFAULT];
}
export function has(sym){ return list().includes(String(sym).toUpperCase()); }
export function add(sym){
  const s=String(sym||'').toUpperCase(); if(!s) return list();
  const l=list(); if(!l.includes(s)) l.push(s);
  save(l); return l;
}
export function remove(sym){
  const s=String(sym||'').toUpperCase();
  const l=list().filter(x=>x!==s);
  save(l); return l;
}
export function toggle(sym){
  if(has(sym)){ remove(sym); return false; }
  add(sym); return true;
}
function save(l){
  lsSet(KEY,l);
  window.dispatchEvent(new CustomEvent('watch-change',{detail:l}));
}
