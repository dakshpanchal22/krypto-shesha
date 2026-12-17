/* THE SMOKE TEST, as a file rather than a thing I retype in a browser console.
   Run it on the live terminal from the address bar's console, or from the browser tooling:
     const t = await import('./smoke.js'); t.run();
   It asserts against what a reader can actually see - the rendered rows - not against the panel's
   own opinion of its data. Order and CUM moved here from book.js for exactly that reason. */
import { checkRenderedLadder } from '../terminal/js/core/laddercheck.js?v=203';

const q = s => document.querySelector(s);
const qa = s => [...document.querySelectorAll(s)];
const txt = e => (e && e.textContent || '').trim();
const rows = sel => qa(sel + ' .book-row').map(r => {
  const c = [...r.children].filter(x => !x.classList.contains('depth'));
  return { px: txt(c[0]), sz: txt(c[1]), cum: txt(c[2]) };
});

export function run() {
  const out = { at: new Date().toISOString(), build: (q('script[src*="app.js"]') || {}).src || '', checks: [], fails: [] };
  const ok = (name, cond, detail) => {
    out.checks.push({ name, pass: !!cond, detail: detail || '' });
    if (!cond) out.fails.push(name + (detail ? ': ' + detail : ''));
  };

  ok('page has no "panel failed"', !/panel failed/i.test(document.body.innerText));
  ok('at least one cell mounted', qa('.cell').length > 0, qa('.cell').length + ' cells');

  const asks = rows('.book-asks'), bids = rows('.book-bids');
  if (asks.length || bids.length) {
    ok('ladder has rows on both sides', asks.length > 0 && bids.length > 0, asks.length + ' asks / ' + bids.length + ' bids');
    const breaks = checkRenderedLadder(asks, bids);
    ok('rendered ladder obeys price order and CUM monotonicity', breaks.length === 0, breaks.slice(0, 3).join(' | '));
    ok('every CUM cell carries a dollar sign', [...asks, ...bids].every(r => r.cum.indexOf('$') === 0),
      [...asks, ...bids].slice(0, 2).map(r => r.cum).join(' '));
  }

  const warn = q('#warn');
  out.banner = warn && !warn.hidden ? txt(warn) : '';
  ok('a visible banner names a cause rather than a number', !out.banner || /NOT ANSWERING|SAVED DATA|REDUCED RATE|SLOW|DOWN/i.test(out.banner), out.banner);

  const budget = (typeof window.__ksBudget === 'function') ? window.__ksBudget() : null;
  if (budget) ok('daily budget counter is inside its ceiling', budget.used <= budget.cap, budget.used + '/' + budget.cap);

  out.pass = out.fails.length === 0;
  console.table(out.checks);
  if (!out.pass) console.warn('SMOKE FAILURES', out.fails);
  return out;
}
