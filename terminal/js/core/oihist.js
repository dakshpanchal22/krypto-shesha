/* OPEN INTEREST OVER TIME, not just its size now. Rising OI with a rising price is new money taking
   the trade; the same move on falling OI is positions being closed. The DERIV table shows the current
   snapshot and cannot say which of those is happening.

   WHERE THIS COMES FROM, and why not OKX: OKX publishes an hourly OI series at
   /api/v5/rubik/stat/contracts/open-interest-volume, but that path is not in our proxy's allowlist
   and the browser's direct call to it is refused, so it is not reachable from the page. Gate's
   contract_stats carries open interest per contract per hour and answers both through the proxy and
   directly, so the series is Gate's BTC_USDT perpetual and the panel says so.

   UNITS: Gate reports open interest in contracts, and a contract is not one coin. The USD figure is
   contracts x quanto_multiplier x mark price, with the multiplier read from Gate's own contract
   registry rather than assumed. If the multiplier cannot be read, the row carries NaN and the panel
   says unavailable instead of printing a number that is off by four orders of magnitude. */
import { getJSON } from './net.js?v=144';

const GATE = 'https://api.gateio.ws/api/v4';

export async function gateOiHistory(sym, hours = 48) {
  const pair = `${sym}_USDT`;
  const [stats, contracts] = await Promise.all([
    getJSON(`${GATE}/futures/usdt/contract_stats?contract=${pair}&interval=1h&limit=${hours}`, { ttl: 300000 }),
    getJSON(`${GATE}/futures/usdt/contracts`, { ttl: 3600000 }),
  ]);
  const c = (Array.isArray(contracts) ? contracts : []).find(x => x.name === pair);
  const mult = c ? +c.quanto_multiplier || 0 : 0;
  const rows = (Array.isArray(stats) ? stats : [])
    .map(r => {
      const contractsQty = +r.open_interest;
      const mark = +r.mark_price;
      return {
        t: (+r.time || 0) * 1000,
        contracts: contractsQty,
        mark,
        oiUsd: mult > 0 && contractsQty > 0 && mark > 0 ? contractsQty * mult * mark : NaN,
      };
    })
    .filter(r => r.t > 0)
    .sort((a, b) => a.t - b.t);
  return { rows: rows.slice(-hours), mult, pair };
}
