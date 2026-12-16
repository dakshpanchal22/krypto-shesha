// Cross-device state, without a server.
//
// The terminal has no backend, no key and no accounts (README, "no backend, no key and no server to
// run"), so the watchlist, the alert rules, the saved screens and the workspace layout live in this
// browser and nowhere else. That is fine until the same terminal has to look the same on a laptop, a
// phone and a projector: then per-browser state is three different products.
//
// The honest way to fix that with no server is to carry the state itself in a link. SYNC builds a
// link that contains the state, opening it on another device writes that state there. Nothing leaves
// the page: no request, no account, no key. What it is not is live sync, and it says so.

const MAP={w:'ks.watch',a:'ks.alerts',s:'ks.screens',ws:'ks.ws'};
const V=1;

function b64(str){
  const bytes=new TextEncoder().encode(str);
  let s='';
  for(let i=0;i<bytes.length;i++) s+=String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function unb64(str){
  const s=String(str||'').replace(/-/g,'+').replace(/_/g,'/');
  const bin=atob(s);
  const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* everything the user has set up, and nothing that is a cache: the registry snapshots are large and
   rebuild themselves from the venues, so they stay behind */
export function snapshot(){
  const out={v:V,t:Date.now()};
  for(const k in MAP){
    try{ const raw=localStorage.getItem(MAP[k]); if(raw!=null) out[k]=JSON.parse(raw); }catch(e){}
  }
  return out;
}
export function encode(snap){ return b64(JSON.stringify(snap)); }
export function decode(code){
  try{
    const o=JSON.parse(unb64(code));
    return (o&&typeof o==='object')?o:null;
  }catch(e){ return null; }
}
export function apply(snap){
  if(!snap||snap.v!==V) return {ok:false,reason:'not a state code from this terminal'};
  const keys=[];
  for(const k in MAP){
    if(!(k in snap)) continue;
    try{ localStorage.setItem(MAP[k],JSON.stringify(snap[k])); keys.push(k); }catch(e){}
  }
  return {
    ok:keys.length>0, keys,
    watch:Array.isArray(snap.w)?snap.w.length:0,
    alerts:Array.isArray(snap.a)?snap.a.length:0,
    screens:Array.isArray(snap.s)?snap.s.length:0
  };
}
export function link(){
  const code=encode(snapshot());
  const u=new URL(location.href);
  u.search='';
  u.hash='';
  u.searchParams.set('sync',code);
  return u.toString();
}
/* runs before anything reads the stored state, so a link can set the workspace as well as the list */
export function takeFromUrl(){
  let u;
  try{ u=new URL(location.href); }catch(e){ return null; }
  const code=u.searchParams.get('sync');
  if(!code) return null;
  const res=apply(decode(code));
  try{
    u.searchParams.delete('sync');
    history.replaceState(null,'',u.pathname+(u.search||'')+(u.hash||''));
  }catch(e){}
  return res;
}
