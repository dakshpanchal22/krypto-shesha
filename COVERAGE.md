# COVERAGE

What this terminal actually covers, what it only partly covers, and what it does not do at all.
Every row names the source the number comes from, the limit that comes with it, and the file that
implements it. A row is **covered** only when a real public source is behind it and the panel says
which one; **partial** means the domain is represented but with a known gap stated on the panel;
**not built** means there is nothing there yet, and the terminal must not imply otherwise.

This file is the backlog. Work down the partial rows before adding new surfaces.

Legend: `covered` · `partial` · `not built`

## Prices and venues

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | USDT spot prices, whole market | OKX `/market/tickers?instType=SPOT` | USDT pairs only; OKX is the only venue listed in bulk | `data/venues.js` `okxSpot()` |
| covered | Cross-venue quote on one asset | Gate, Bitget, Coinbase, Kraken tickers | a quote comparison, not a consolidated book; Coinbase and Kraken quote USD, not USDT | `data/venues.js` `venuesFor()` |
| covered | Candles, 1m to 1d | OKX `/market/candles` | OKX only, 300 bars per request, no other venue's candles | `data/venues.js` `okxCandles()` |
| covered | Asset-class tagging (crypto, tokenised equity, commodity) | OKX instrument `instCategory` | OKX's own classification only | `data/venues.js` `okxCategories()` |
| partial | Best-execution price across venues | derived from venue tickers | shows where the top of book is, not the size behind it; no fee, no transfer cost | `screens/des.js`, `screens/comp.js` |

## Depth and tape

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | Level-2 ladder for the selected contract | OKX `/market/books` | OKX's book only; it is one venue's view | `screens/book.js` |
| covered | Depth across venues, 1% band, imbalance, cross-venue top of book | OKX + Gate + Bitget books | USDT venues only; Coinbase and Kraken quote USD so they are excluded rather than mixed in; 1% band is a fixed choice, not a configurable one | `screens/book.js` `pullVenues()` |
| partial | Time and sales | OKX `/market/trades` | OKX only; there is no consolidated tape across venues yet | `screens/book.js`, `screens/des.js`, `screens/flow.js` |
| partial | Volume at price, cumulative delta, big prints | OKX trade prints | last 500 prints; OKX only | `screens/flow.js` |
| partial | Liquidations | Gate `/futures/usdt/liq_orders` | Gate only, and only prints Gate publishes; not a market-wide liquidation count | `data/venues.js` `gateLiquidations()` |
| not built | Consolidated tape across venues | — | would need a merged, clock-aligned print stream with a venue tag per print | — |
| not built | Book imbalance history | — | the panel shows the current snapshot only | — |

## Derivatives

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | USDT perpetuals list, last, 24h, open interest | OKX `/market/tickers?instType=SWAP`, `/public/open-interest` | OKX's contract universe and OKX's OI | `screens/deriv.js` |
| covered | Funding rate per contract | Bitget `current-fund-rate` | the table column is one venue's print; the panel below breaks the selected contract out | `screens/deriv.js` |
| covered | Funding across venues with carry | OKX, Gate, Bitget funding | three USDT venues; each venue's own interval normalised to bp per 8h; a print above 50 bp/8h is refused as a unit error | `screens/deriv.js` `loadVenues()` |
| covered | Funding history of the selected contract | OKX `funding-rate-history` | 100 prints, OKX only | `screens/deriv.js` `loadFunding()` |
| partial | Basis, perp vs spot | OKX 1h candles | one venue, one hour bars, 72h window | `screens/deriv.js` `loadBasis()` |
| partial | Open interest history | — | only the current OI snapshot; no OI change over time | `data/venues.js` `okxOpenInterest()` |
| partial | Cross-asset correlation | OKX 1h candles | six fixed majors, 72h of hourly returns, Pearson only | `screens/deriv.js` `loadCorr()` |
| not built | Dated futures curve, roll yield | — | perps only | — |

## Options

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | ATM term structure, IV by strike, open interest by strike | Deribit `get_book_summary_by_currency` | Deribit only (deepest book, but one exchange); no greeks, no surface fit, no historical IV | `screens/opt.js`, `data/venues.js` `deribitOptions()` |
| not built | Greeks, IV surface, skew over time | — | mark IV is shown; delta/gamma/vega are not computed | — |

## News

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | Headlines from three wires | Cointelegraph, CoinDesk, Decrypt RSS via rss2json | three English wires; rss2json is a third party in the path and rate-limits on its own | `data/venues.js` `news()` |
| partial | Story body | the wire's own item description | whatever the feed carries, not the full article | `screens/news.js` |
| not built | AI narration of news | — | no model call anywhere in this build; every answer on screen is computed | `core/assist.js` |

## Macro, on-chain, DeFi

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | Total market cap, volume, dominance, coin count | CoinGecko `/global` | CoinGecko's own universe | `screens/macro.js` |
| covered | Fear and greed | alternative.me | one vendor's index | `screens/macro.js` |
| covered | Bitcoin fees and mempool | mempool.space | Bitcoin only | `screens/macro.js` |
| covered | Chain TVL and total TVL history | DefiLlama `/v2/chains`, `/v2/historicalChainTvl` | DefiLlama's methodology; chain-level only, no protocol-level table | `screens/defi.js` |
| partial | On-chain activity | mempool.space only | no balances, no exchange flows, no holder data | `screens/macro.js` |
| not built | DEX pools, swap routing, liquidity depth on DEXes | — | centralised venues only | — |
| not built | Wallet balances and portfolio | — | no wallet connection of any kind | — |

## Research tools

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | Screener with filters and sort | OKX spot + perps | OKX universe | `screens/scrn.js` |
| covered | Chart engine, own canvas renderer | OKX candles | 1m to 1d, one contract at a time | `ui/chart.js`, `ui/series.js` |
| covered | Watchlist | browser local storage | per browser, not per account; move it with `SYNC` (a link carrying the state), not live sync | `core/watchlist.js`, `core/sync.js` |
| covered | Alerts on price, funding and basis | live feeds in the page | fires only while the page is open; no server-side alerting | `core/alerts.js` |
| covered | Plain-English answers about what is on screen | computed from loaded feeds | rule-based, not a language model; it answers only from data already fetched | `core/assist.js` |
| not built | Backtesting | — | no strategy tester in this build | — |
| not built | Paper trading | — | no simulated orders | — |
| not built | Export to PDF or XLSX | — | no export path | — |

## Workspace and shell

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | Command line, function keys, command palette | local | mnemonic driven; unknown commands fall back to the security screen | `app.js` |
| covered | 1/2/4/6 panel workspaces, saved layout | browser local storage | per browser, not per account | `app.js` |
| covered | Feed status: every source, its age, its error | live feed registry | reports what this page has seen, not what a server sees | `screens/status.js` |
| partial | Move your setup to another device | the link itself, no server | `SYNC` builds a link holding the watchlist, alert rules, saved screens and workspace; opening it on another device writes them there. A transfer, not live sync: change one device later and the other does not follow | `core/sync.js` |
| not built | Accounts, sign-in, live multi-device sync | — | the terminal has no server and no user accounts, so two devices cannot follow each other without one | — |
| not built | Mobile app, push notifications | — | the page works at 390px; there is no app | — |

## By design, never

- It never places an order, holds a key, or moves money.
- It never shows a number it cannot source: a panel that cannot load says so, with the venue and the reason.
- It never needs a paid key, a login, or a server to run.
- It never presents one venue's book or funding as if it were the market.
