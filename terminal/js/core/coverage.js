// One rule, in one place: an asset the terminal has no venue pair for may not be charted, booked or
// depth-tabled anywhere. Venues list the pairs they list; everything else is a price and nothing more.
//
// Every panel that draws market structure asks this module first. It is deliberately one function so
// a panel added later inherits the rule instead of having to remember it, and so there is exactly one
// definition of "we can show this" in the whole app.
import { get } from './feeds.js?v=144';
import { loadVenues } from './registry.js?v=157';
import { esc } from './util.js?v=144';

const NOTES={
  okx:'candles and the order book in this terminal are OKX data, so a USDT pair on OKX is what makes them possible'
};

/* What the terminal can actually do with one symbol.
   Two witnesses, and either one is enough for a yes:
     1. the venue instrument lists the registry already holds (cached for six hours, no request here)
     2. the live spot feed, which is proof by the fact that a ticker is arriving for it right now
   A no needs both witnesses to be silent, so a cold registry cache cannot blank a panel. */
export async function support(sym){
  const S=String(sym||'').toUpperCase();
  const spot=get('spot')||[];
  const onFeed=spot.some(r=>r.sym===S);
  /* the fast path, and the common one: a ticker arriving on the live spot feed IS an OKX pair, so
     there is nothing to look up. Only a symbol the feed does not carry costs a venue-list read, which
     keeps this rule off the critical path of the busiest screen in the terminal. */
  if(onFeed) return {sym:S,listed:{okx:true,gate:false,bitget:false},venues:['OKX'],
    canChart:true,canBook:true,priceOnly:false,known:true};
  let ven=null;
  try{ ven=await loadVenues(); }catch(e){ ven=null; }
  const listed={
    okx:onFeed||!!(ven&&ven.okx&&ven.okx.indexOf(S)>=0),
    gate:!!(ven&&ven.gate&&ven.gate.indexOf(S)>=0),
    bitget:!!(ven&&ven.bitget&&ven.bitget.indexOf(S)>=0)
  };
  const venues=[];
  if(listed.okx) venues.push('OKX');
  if(listed.gate) venues.push('Gate');
  if(listed.bitget) venues.push('Bitget');
  return {
    sym:S,
    listed,
    venues,
    canChart:listed.okx,          // the chart engine reads OKX candles
    canBook:listed.okx,           // the ladder reads OKX's book
    priceOnly:!listed.okx,
    known:!!ven||onFeed
  };
}

/* The panel a chart or a book screen shows instead of an empty grid.
   An empty grid is indistinguishable from a slow feed, so it is never drawn: the screen states what
   the asset is, what the terminal can see of it, and where it can be traded. */
export function mountPriceOnly(host,ctx,sym,c){
  host.innerHTML=priceOnlyHtml(sym,c);
  host.querySelectorAll('[data-nav]').forEach(b=>{
    b.onclick=()=>ctx.nav(b.dataset.nav, b.dataset.sym?{sym:b.dataset.sym}:undefined);
  });
}

export function priceOnlyHtml(sym,c){
  const where=c.venues.length?c.venues.join(' and '):'no venue this terminal reads';
  const body=`
    <div style="height:100%;display:flex;flex-direction:column;justify-content:center;align-items:stretch;padding:16px 18px">
      <div style="max-width:880px;margin:0 auto;width:100%">
        <div class="tiles" style="grid-template-columns:repeat(3,1fr);margin-bottom:12px">
          <div class="tile"><div class="lbl">Venue pairs read</div>
            <div class="val" style="font-size:15px">${c.venues.length}</div>
            <div class="sub">${c.venues.length?'OKX pair exists':'so there is nothing to chart'}</div></div>
          <div class="tile"><div class="lbl">Listed on</div><div class="val" style="font-size:15px">${esc(where)}</div>
            <div class="sub">${c.listed.okx?'OKX pair exists':'no OKX USDT pair'}</div></div>
          <div class="tile"><div class="lbl">Chart and book</div><div class="val" style="font-size:15px">NOT AVAILABLE</div>
            <div class="sub">nothing to draw, so nothing is drawn</div></div>
        </div>
        <div class="hint" style="line-height:1.8;font-size:11px">
          <b>${esc(sym)}</b> has no OKX USDT pair, and ${esc(NOTES.okx)}.
          ${c.venues.length
            ? `It trades on ${esc(where)}, so the price exists, but this terminal cannot show its candles, its book or its depth without a venue feed it does not read.`
            : `No venue this terminal reads lists a USDT pair for it, so all it has here is a price.`}
          Its price is in ASSETS, where CoinGecko's snapshot is joined to the coin id rather than to the
          ticker, so the number there belongs to this asset and not to a neighbour with the same ticker.
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
          <button class="chip" data-nav="reg" style="min-height:34px;padding:0 14px;display:inline-flex;align-items:center;gap:6px">ASSETS <i style="font-style:normal;color:var(--dim2)">every asset, with its coverage verdict</i></button>
          <button class="chip" data-nav="mkt" style="min-height:34px;padding:0 14px;display:inline-flex;align-items:center;gap:6px">MARKETS <i style="font-style:normal;color:var(--dim2)">pairs that have venue data</i></button>
        </div>
      </div>
    </div>`;
  return `<section class="panel p-main" style="grid-area:1/1/-1/-1">
    <div class="panel-hd"><span>${esc(sym)} · NO VENUE PAIR</span><span class="src">coverage rule</span></div>
    <div class="panel-bd" style="padding:0">${body}</div></section>`;
}
