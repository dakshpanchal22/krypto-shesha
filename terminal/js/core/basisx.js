/* IS THIS VENUE'S BASIS OUT OF LINE, OR IS THE WHOLE MARKET THERE?
   The basis panel draws OKX's perp-versus-spot premium over 72 hours and cannot answer that: one
   venue's premium is either the market's premium or OKX's own dislocation, and nothing on the screen
   tells the two apart. Gate publishes its mark price and the index it settles against, so its premium
   is one request away and sits beside OKX's as a second reading.

   WHAT IS COMPARED, stated because the two numbers are built differently: OKX's series is its perp's
   last price against OKX's spot last, while Gate's is its mark price against Gate's own index. Both
   are "what the perp costs over the thing it tracks", from each venue's own books, and neither is a
   cross-venue spread. They are shown side by side, never subtracted from each other. */
import { getJSON } from './net.js?v=144';

const GATE = 'https://api.gateio.ws/api/v4';

export async function gatePremium(sym) {
  const d = await getJSON(`${GATE}/futures/usdt/tickers?contract=${sym}_USDT`, { ttl: 8000 });
  const r = (Array.isArray(d) ? d : [])[0];
  if (!r) return null;
  const mark = +r.mark_price, index = +r.index_price, last = +r.last;
  if (!(mark > 0) || !(index > 0)) return null;
  return {
    venue: 'Gate',
    mark, index, last,
    pct: (mark / index - 1) * 100,
    funding: +r.funding_rate || 0,
  };
}
