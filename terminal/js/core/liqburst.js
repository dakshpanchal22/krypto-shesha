/* WHEN THE LIQUIDATIONS HAPPENED, not just how many.
   The counter says "16 GATE LIQ IN 5M", which is true and useless on its own: sixteen inside four
   seconds four minutes ago and sixteen spread evenly are the same number and completely different
   events. This finds the densest run inside the window - the cluster - and reports its size, its
   span and how long ago it ended, so the panel can say "16 IN 5M · BURST 9 IN 3S 240S AGO" instead
   of leaving the reader to infer a market event from an average.
   A cluster is only reported when it is a cluster: at least MIN_COUNT liquidations inside SPAN_MS,
   and it has to be more than a third of everything in the window, because two quiet fills three
   seconds apart are not a liquidation cascade. */
export const SPAN_MS = 10000;
export const MIN_COUNT = 3;

export function burstOf(liqs, now) {
  const t = now || Date.now();
  const rows = (liqs || []).filter(l => l && l.ts > 0).map(l => l.ts).sort((a, b) => a - b);
  if (rows.length < MIN_COUNT) return null;
  let best = null;
  for (let i = 0; i < rows.length; i++) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] - rows[i] <= SPAN_MS) j++;
    const count = j - i + 1;
    if (count >= MIN_COUNT && (!best || count > best.count)) {
      best = { count: count, spanMs: rows[j] - rows[i], endedAt: rows[j] };
    }
  }
  if (!best) return null;
  if (best.count * 3 < rows.length) return null;
  return {
    count: best.count,
    spanS: Math.max(1, Math.round(best.spanMs / 1000)),
    agoS: Math.max(0, Math.round((t - best.endedAt) / 1000)),
  };
}
