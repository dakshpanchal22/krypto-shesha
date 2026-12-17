/* ONE VENUE'S TAPE IS NOT THE MARKET'S TAPE.
   The delta panel said "buy - sell" over OKX prints and read like a market-wide fact. It is OKX's
   own flow: a move can be entirely local to one venue's book, and a reader who takes a single
   venue's 70% buy as the market's has learned something false. This splits one venue's prints into
   aggressive buy and sell notional so several venues can be shown side by side.
   Side by side, deliberately, and never summed: the feeds arrive with different lags, so a combined
   delta would date every print to the slowest feed - the same latency wall that killed the merged
   tape. The panel says that under the table rather than leaving the reader to assume otherwise.
   Pure, no DOM: unit-tested in node, painted by screens/flow.js. */

export function split(trades, now) {
  const t = now || Date.now();
  let buy = 0, sell = 0, n = 0, largest = 0, newest = 0, oldest = 0;
  for (const x of trades || []) {
    const px = +x.px, sz = +x.sz;
    if (!(px > 0) || !(sz > 0)) continue;
    const notional = px * sz;
    if (x.side === 'buy') buy += notional;
    else if (x.side === 'sell') sell += notional;
    else continue;
    n++;
    if (notional > largest) largest = notional;
    const ts = +x.ts || 0;
    if (ts > newest) newest = ts;
    if (!oldest || ts < oldest) oldest = ts;
  }
  const total = buy + sell;
  return {
    n, buy, sell, total,
    buyPct: total > 0 ? (buy / total) * 100 : NaN,
    delta: buy - sell,
    largest,
    ageS: newest ? Math.max(0, Math.round((t - newest) / 1000)) : NaN,
    spanS: newest && oldest ? Math.max(0, Math.round((newest - oldest) / 1000)) : NaN,
  };
}

/* TIME-BUCKETED BUY/SELL FLOW, the piece the FLOW screen was missing: a list of individual prints
   says what happened once, and a cumulative line says where the sum ended up, but neither shows the
   shape. One bar per bucket, buy above the axis and sell below it, with the running delta on the
   same axis, is what answers "which way is it going right now".
   Buckets are anchored to the newest print and run backwards, so the most recent bucket is always a
   full bucket at the right edge instead of a sliver that reads as a collapse in flow. */
export function buckets(trades, bucketMs, maxBuckets) {
  const span = bucketMs > 0 ? bucketMs : 5000;
  const list = (trades || [])
    .filter(t => t && t.px > 0 && t.sz > 0 && t.ts > 0 && (t.side === 'buy' || t.side === 'sell'))
    .sort((a, b) => a.ts - b.ts);
  if (!list.length) return [];
  const end = list[list.length - 1].ts;
  const n = Math.max(1, Math.min(maxBuckets || 30, Math.ceil((end - list[0].ts) / span) + 1));
  const start = end - (n - 1) * span;
  const rows = Array.from({ length: n }, (_, i) => ({ t: start + i * span, buy: 0, sell: 0 }));
  for (const t of list) {
    const i = Math.floor((t.ts - start) / span);
    if (i < 0 || i >= n) continue;
    const notional = t.px * t.sz;
    if (t.side === 'buy') rows[i].buy += notional;
    else rows[i].sell += notional;
  }
  let cum = 0;
  return rows.map(r => {
    const delta = r.buy - r.sell;
    cum += delta;
    return { t: r.t, buy: r.buy, sell: r.sell, delta, cum };
  });
}
