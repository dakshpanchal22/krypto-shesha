import { panel } from '../ui/components.js?v=139';

const KEYS=[
  ['F1','HELP','this page'],['F2','MKT','market monitor'],['F3','DES','security description'],
  ['F4','GP','chart'],['F5','BOOK','order book & tape'],['F6','DERIV','perps, funding, OI'],
  ['F7','OPT','deribit options'],['F8','NEWS','news wires'],['F9','SCRN','screener'],
  ['F10','WATCH','watchlist'],['F11','DEFI','chain TVL'],['F12','MACRO','sentiment & on-chain']
];
const NAVKEYS=[
  ['/  or  ctrl-K','search every contract, function and screen'],
  ['↑ ↓','move the row cursor inside a focused table'],
  ['ENTER','open the highlighted row or result'],
  ['W','add or remove the highlighted row from the watchlist'],
  ['ALT ← →','jump between workspace panels'],
  ['ALT 1-6','address a panel by number'],
  ['ALT L','cycle workspace size 1 / 2 / 4 / 6'],
  ['SPACE','cycle the chart timeframe (on GP)'],
  ['← →','walk the candles on GP, read O H L C per bar'],
  ['HOME / END','jump to the first or last bar on GP'],
  ['← →','pick a column on COMPARE, ENTER opens it'],
  ['[ ]','change the comparison window on COMPARE'],
  ['DEL','remove the highlighted alert rule (on ALRT)']
];
const CMDS=[
  ['BTC GP','chart for BTC'],['BTC DES','security page'],['BOOK ETH','depth for ETH'],
  ['OPT ETH','ETH options'],['COMP BTC ETH SOL','contracts side by side'],['ADD SOL','add to watchlist'],['DEL SOL','remove from watchlist'],
  ['MKT','whole market'],['SCRN','screener'],['NEWS','wires'],['HELP','this page'],
  ['ALRT BTC > 90000','alert: price crosses a level'],['ALRT SOL FUNDING > 0.05','alert: funding above % per settlement'],
  ['ALRT BTC OI 5','alert: open interest moves 5%'],['ALRT ETH BASIS 0.15','alert: perp basis reaches a band'],
  ['ALRT BTC MOVE 5','alert: 24h move reaches 5%'],['ALRT BTC VOL 3','alert: volume 3x the average'],
  ['ALRT BTC PRINT 500000','alert: single print over $500K']
];
const SOURCES=[
  ['OKX','spot prices, candles, order book, trades, open interest'],
  ['Bitget','funding rates, cross-venue spot'],
  ['Gate','cross-venue spot, perp contracts'],
  ['Coinbase · Kraken','cross-venue spot on majors'],
  ['Deribit','options: IV, open interest, strikes'],
  ['CoinGecko','market cap, rank, supply, dominance'],
  ['DefiLlama','chain TVL'],
  ['alternative.me','fear & greed index'],
  ['mempool.space','bitcoin fee estimates'],
  ['Cointelegraph · CoinDesk · Decrypt','headlines']
];

export default {
  id:'help', title:'HELP',
  mount(host,ctx){
    host.style.gridTemplateColumns='1fr 1fr 1.1fr';
    host.style.gridTemplateRows='1fr';
    host.style.gridTemplateAreas='"keys cmds src"';
    host.innerHTML=[
      panel({title:'FUNCTION KEYS',src:'',inner:`<div class="pad">${KEYS.map(([k,n,d])=>
        `<div style="display:grid;grid-template-columns:34px 52px 1fr;gap:8px;font-size:11.5px;padding:2px 0">
          <kbd>${k}</kbd><span class="amber">${n}</span><span class="dim">${d}</span></div>`).join('')}
        <div class="hint" style="margin-top:12px;line-height:1.8">Type any letter to jump to the command line.
        <kbd>Enter</kbd> runs a command. <kbd>↑</kbd><kbd>↓</kbd> walk your history. <kbd>Tab</kbd> completes.</div>
        <div class="hint" style="margin:14px 0 4px;letter-spacing:.18em;color:var(--amber-dim)">NO MOUSE NEEDED</div>
        ${NAVKEYS.map(([k,d])=>`<div style="display:grid;grid-template-columns:104px 1fr;gap:8px;font-size:11px;padding:2px 0">
          <kbd>${k}</kbd><span class="dim">${d}</span></div>`).join('')}</div>`}),
      panel({title:'COMMANDS',src:'mnemonic, bloomberg style',inner:`<div class="pad">${CMDS.map(([c,d])=>
        `<div style="display:grid;grid-template-columns:110px 1fr;gap:8px;font-size:11.5px;padding:2px 0">
          <span class="amber">${c}</span><span class="dim">${d}</span></div>`).join('')}
        <div class="hint" style="margin-top:12px;line-height:1.8">Any symbol works with DES, GP or BOOK. A bare symbol opens its security page.</div></div>`}),
      panel({title:'DATA SOURCES — WHAT IS REAL',src:'',inner:`<div class="pad">${SOURCES.map(([s,d])=>
        `<div style="padding:3px 0;border-bottom:1px solid #12171a"><div class="amber" style="font-size:11px">${s}</div>
        <div class="dim" style="font-size:11px;line-height:1.5">${d}</div></div>`).join('')}
        <div class="hint" style="margin-top:12px;line-height:1.8">Every number on every screen comes from a live public API.
        Nothing is simulated, and nothing here places an order or touches a wallet.</div></div>`})
    ].join('');
    host.querySelectorAll('.panel').forEach((p,i)=>{ p.classList.add([0].includes(i)?'p-main':'p-extra'); p.style.gridArea=['keys','cmds','src'][i]; });
    ctx.meta('help · keyboard first');
    return {destroy(){}};
  }
};
