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
