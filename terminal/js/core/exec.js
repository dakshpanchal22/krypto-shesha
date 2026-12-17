/* WHAT A TRADE COSTS, not what the last print was.
   A cross-venue table built from tickers answers "where is the price" and not "where would I trade".
   A venue can print the best last price and still be the worst place to buy, because the size behind
   its top level is small: the reader compares two prints, picks the lower one, and pays more than the
   other venue would have charged. So the table walks each venue's visible book for one fixed notional
   and prints the average fill it would get, plus what that costs in basis points against a reference
   price. Fees and transfer cost are still outside the number, and the panel says so underneath.
   Pure functions with no DOM: the same walk is unit-tested in node and painted by screens/des.js. */

export const REF_USD = 10000;

/* levels are [price, size] pairs for ONE side of one book, in base-asset size, best price first.
   Returns the average fill for `usd`, how much of it the visible book could fill, and how many
   levels it took. `complete:false` means the book ran out before the notional did, which is a fact
   the reader has to see: a price for a partially filled order is not a price for the whole order. */
export function walkUsd(levels, usd) {
  if (!Array.isArray(levels) || !levels.length || !(usd > 0)) return null;
  let need = usd, cost = 0, qty = 0, used = 0;
  for (const lv of levels) {
    const px = +lv[0], sz = +lv[1];
    if (!(px > 0) || !(sz > 0)) continue;
    const avail = px * sz;
    const take = Math.min(need, avail);
    if (take <= 0) continue;
    cost += take;
    qty += take / px;
    need -= take;
    used++;
    if (need <= 1e-9) break;
  }
  if (!(qty > 0)) return null;
  return { avgPx: cost / qty, filled: cost, levels: used, complete: need <= 1e-9 };
}

/* basis points of `px` against `ref`, the way the panel prints them: positive means this venue
   costs more than the reference. */
export function bps(px, ref) {
  if (!(px > 0) || !(ref > 0)) return NaN;
  return (px / ref - 1) * 10000;
}
