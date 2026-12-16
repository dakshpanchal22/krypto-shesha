// Deploy visibility: what build is actually served, versus what this tab is running.
//
// GitHub Pages serves index.html from a CDN cache, so a deploy can be live for minutes while the
// page in front of you keeps loading the previous build's asset URLs. That is not a caching bug in
// the terminal, it is how Pages behaves, and the fix cannot be "remember to hard-reload": a trader
// mid-move will not, and a demo cannot afford to show a stale build to a room.
//
// version.json is written by deploy.sh and fetched here with a cache-busting query, which misses
// the CDN cache and so always reports what is really deployed. If it is newer than the build this
// page is running, a banner says so. It never reloads on its own: interrupting someone mid-move is
// worse than one stale panel, so the reload is theirs to press.
const CHECK_MS = 120000;

function runningBuild(){
  const s = document.querySelector('script[type="module"][src*="app.js"]');
  const m = s && /\?v=(\d+)/.exec(s.getAttribute('src') || '');
  return m ? Number(m[1]) : null;
}

function banner(text, deployed){
  let el = document.getElementById('build-bar');
  if (!el) {
    // a button, not a line of text: the device that matters is a phone, and a phone has no F5.
    // Tapping the banner is the only instruction that reads the same on every screen.
    el = document.createElement('button');
    el.id = 'build-bar';
    el.type = 'button';
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'A newer build is deployed. Activate to load it.');
    // Styling is inline and literal, never a class and never a CSS variable: this banner reports a
    // stale page, so it has to work inside one, and a stale page also loads a stale stylesheet.
    // A rule that never applies looks exactly like a banner that never fires.
    el.style.cssText = 'position:fixed;left:8px;right:8px;bottom:34px;z-index:2147483000;background:#1a1206;border:1px solid #ff9f1a;color:#ff9f1a;font:11px/1.35 inherit;letter-spacing:.06em;padding:8px 10px;cursor:pointer;white-space:normal;text-align:center;font-family:inherit;text-transform:uppercase;border-radius:0';
    // Sit above the function-key bar rather than on top of it. At 390 the bar is two rows tall, and a
    // banner over the keys reads as a broken layout rather than as a warning. left/right also keep it
    // inside the viewport: the first version was centred with a nowrap label and measured 428px wide
    // inside a 390px window.
    const keys=[...document.querySelectorAll('footer,div,section')].filter(e=>/^F1\b/.test((e.textContent||'').trim())&&e.getBoundingClientRect().height<140&&e.getBoundingClientRect().bottom>innerHeight-140).pop();
    if(keys){ el.style.bottom=(Math.round(innerHeight-keys.getBoundingClientRect().top)+6)+'px'; }
    el.addEventListener('click', () => {
      const u = new URL(location.href);
      u.searchParams.set('build', String(el._deployed || Date.now()));
      location.replace(u.toString());
    });
    document.body.appendChild(el);
  }
  el._deployed = deployed;
  el.textContent = text;
}

async function check(){
  const mine = runningBuild();
  if (!mine) return;
  try{
    const r = await fetch('../version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const deployed = Number(j.build);
    if (!Number.isFinite(deployed)) return;
    if (deployed > mine) banner('BUILD ' + deployed + ' IS DEPLOYED · YOU ARE ON ' + mine + ' · TAP TO LOAD', deployed);
  }catch(e){ /* a missing version.json is not an error worth showing: the terminal still works */ }
}

export function watch(){
  check();
  setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
