# COVERAGE

What this terminal actually covers, what it only partly covers, and what it does not do at all.
Every row names the source the number comes from, the limit that comes with it, and the file that
implements it. A row is **covered** only when a real public source is behind it and the panel says
which one; **partial** means the domain is represented but with a known gap stated on the panel;
**not built** means there is nothing there yet, and the terminal must not imply otherwise.

This file is the backlog. Work down the partial rows before adding new surfaces.

Legend: `covered` · `partial` · `not built`

## State: what lives in your browser, and how it moves

The terminal has no server, so anything it remembers lives in this browser's local storage. That is
fine until the same terminal has to look the same on a laptop, a phone and a projector, so the list
below is the register of what is *yours* and what is a *cache*. `SYNC` carries only the first kind.

| Key | What it is | Carried by `SYNC` | Why |
| --- | --- | --- | --- |
| `ks.watch` | the watchlist | yes | it is the screen the demo depends on being identical everywhere |
| `ks.alerts` | alert rules | yes | a rule is a decision the user made, not a fact about this browser |
| `ks.screens` | saved screens | yes | same |
| `ks.ws` | workspace layout and the command in each panel | yes | the projector should open on the same layout as the laptop |
| `ks.alertlog` | alerts that fired here | no | a record of this browser's session, not a setting |
| `ks.alertstate.<rule>` | per-rule last-fired state | no | carrying it could suppress a fire on the other device or repeat one |
| `ks.hist`, `ks.recent` | command history, recent symbols | no | convenience, and it would grow the link without changing what the screen shows |
| `ks.reg.list`, `ks.reg.markets.v2`, `ks.reg.venues.v1` | CoinGecko coin list, price snapshot, venue instrument lists | no | they rebuild from the public source on their own and would make the link enormous |

The rule for anything added later: if it changes what a screen shows and only the user could have set
it, it is state and belongs in the map in `core/sync.js`; if it can be rebuilt from a public source,
it is a cache and stays behind.

One thing in this terminal is deliberately *not* in local storage and is worth naming here so nobody
adds it: the deployed build number lives in `version.json` at the repo root, written by `deploy.sh` on
every bump. `core/build.js` reads the build this tab is running from the module script's own `?v=`,
fetches `version.json` with a cache-busting query, and if the deployed build is higher shows a banner
the user can tap to load it. GitHub Pages serves `index.html` from a CDN cache, so a deploy can be
live for minutes while the open tab keeps the previous build's asset URLs; that is the defect this
mechanism exists for, and it never reloads on its own because interrupting someone mid-move is worse
than one stale panel.

## Worked example: an asset the venues do not list, end to end

XMR (Monero) is the case that produced most of the rules in this file, because it is in CoinGecko's
list, priced, ranked 15, and listed on no OKX USDT pair. Following it through the terminal:

1. **`ADD XMR`** resolves exactly, or not at all. An exact OKX ticker wins; otherwise the registry's
   coin whose ticker is exactly `XMR` wins (Monero, rank 15, no OKX pair); otherwise a unique name
   match. Prefix neighbours are offered but labelled `DIFFERENT COIN` or `OKX PREFIX MATCH`, and an
   ambiguous ticker returns the choices and adds nothing. The status line names the coin it resolved
   to, because the old code silently took `XMRVLUSDT` for `XMR`. (`app.js` `resolveWatch`)
2. **The WATCH row** takes its verdict from the registry, not from a guess: `PRICE ONLY`, with the
   price only when CoinGecko actually has one for that coin id. (`screens/watch.js`, `core/registry.js` `coverage()`)
3. **`XMR DES`** asks `core/coverage.js` `support('XMR')` before it draws anything. Two witnesses:
   the venue instrument lists the registry holds, and the live spot feed. Either one saying yes is a
   yes, so a cold cache cannot blank a panel; both saying no is a no.
4. **What the screen does with a no:** it mounts the price-only panel instead of an empty grid, which
   is indistinguishable from a slow feed. Three facts, stated plainly: venue pairs read (0), listed on
   (no venue this terminal reads), chart and book (NOT AVAILABLE). Two buttons, ASSETS and MARKETS,
   because the useful next move is the registry or the wider market, not an empty chart.
5. **What is still shown, and where it comes from:** price, market cap and rank from CoinGecko's
   snapshot joined on the coin id, never on the ticker, with the age of the snapshot. The header strip
   reads `NO OKX PAIR` rather than `OKX SPOT`, and the funding line names the venue that printed it.
6. **What is refused:** no candles, no ladder, no depth table, no imbalance, no spread. The rule is
   one function in one file so a panel added later inherits it rather than having to remember it.

Honest gap, and the reason it is written down: the shared rule is enforced where a screen draws
structure from the coverage check, which today is DES and GP. Opening `BOOK` or `FLOW` directly on a
symbol the venues do not list still asks the venue for that pair and shows its error or empty state
rather than the price-only panel. The fix is the same call in those two screens, not a new rule.

## Prices and venues

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | USDT spot prices, whole market | OKX `/market/tickers?instType=SPOT` | USDT pairs only; OKX is the only venue listed in bulk | `data/venues.js` `okxSpot()` |
| covered | Cross-venue quote on one asset | Gate, Bitget, Coinbase, Kraken tickers | a quote comparison, not a consolidated book; Coinbase and Kraken quote USD, not USDT | `data/venues.js` `venuesFor()` |
| covered | Candles, 1m to 1d | OKX `/market/candles` | OKX only, 300 bars per request, no other venue's candles | `data/venues.js` `okxCandles()` |
| covered | Asset-class tagging (crypto, tokenised equity, commodity) | OKX instrument `instCategory` | OKX's own classification only | `data/venues.js` `okxCategories()` |
| partial | Best-execution price across venues | each venue's own order book, walked for a fixed $10K | DES shows the average fill for buying $10K on each venue and what that costs in basis points against OKX's mid, so a venue with the best last print and two dollars behind it reads as expensive rather than cheap. Still outside the number: fees, transfer cost and the depth past 20 levels, and Coinbase and Kraken quote USD rather than USDT. COMPARE still compares symbols on ticker prices, not venues on depth | `core/exec.js`, `data/venues.js` `venueBooks()`, `screens/des.js` |

## Depth and tape

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | Level-2 ladder for the selected contract | OKX `/market/books` | OKX's book only; it is one venue's view | `screens/book.js` |
| covered | Depth across venues, 1% band, imbalance, cross-venue top of book | OKX + Gate + Bitget books | USDT venues only; Coinbase and Kraken quote USD so they are excluded rather than mixed in; 1% band is a fixed choice, not a configurable one | `screens/book.js` `pullVenues()` |
| removed | Merged tape (was: prints and liquidations in one list) | OKX `/market/trades` for prints, Gate `/futures/usdt/liq_orders` for liquidations | **Removed 17 Dec, and the reason is the point.** Gate's feed lags the print feed by 12 to 16 seconds and the tape window is 10 seconds, so a liquidation that has just arrived carries a trade time already older than the window: it can never appear inside it, by construction, however the rows are merged. The merge was right about the data and wrong about the latency. Widening the window cannot fix it either: at six prints a second a window long enough to outrun a 16s lag needs sixty or more rows, which the panel does not fit. What replaced it: the panel is now titled `PRINTS · LAST 10S` and claims only what it can show. The forced exits get their own always-visible strip in the panel footer, the last four, each with side, price, notional and age, where a 16 second lag is an age rather than a filter. The `N GATE LIQ IN 5M` counter stays as the summary. Do not rebuild the merge without first fixing the latency. | `screens/book.js` `renderTape()` |
| partial | Volume at price, cumulative delta, big prints | OKX trade prints; taker-side prints from Gate, Coinbase and Kraken | the footprint and the delta line are still OKX alone over its last 500 prints. The four tapes are shown side by side, each with its own print count, buy share and the age of its newest print, and they are deliberately never summed: the feeds arrive with different lags, so one blended delta would date every print to the slowest of them, and Coinbase and Kraken quote USD rather than USDT. Still not built: the time-bucketed buy/sell strip | `core/flowagg.js`, `data/venues.js` `venueTrades()`, `screens/flow.js` |
| not built | Time-bucketed buy/sell delta strip | — | at this print rate a list of individual prints is noise, not flow. What answers "which way is it going" is one bar per few seconds of aggressive buy versus sell with cumulative delta on the same axis. A row here, not a new surface before the demo | — |
| partial | Liquidations | Gate `/futures/usdt/liq_orders` | Gate only, and only prints Gate publishes; not a market-wide liquidation count. Shows WHEN the last liquidation was, not when the last CLUSTER was: sixteen in a four-second burst and nothing since reads on screen as one old entry | `data/venues.js` `gateLiquidations()`, `screens/book.js` |
| not built | Consolidated tape across venues | — | not answered: the merged tape was removed on 17 Dec, so what exists is an OKX-only print tape with a Gate liquidation strip, and its prints come from OKX alone: a second venue's prints would be needed before this row can move | — |
| not built | Book imbalance history | — | the panel shows the current snapshot only | — |
| covered | Price-only assets opened straight on BOOK or FLOW | `core/coverage.js` `support()` | BOOK and FLOW now ask the shared rule before drawing, stop polling when the answer is no, and mount the same price-only panel DES and GP use (v168). Verified on `XMR BOOK` at 390, 1280 and 1440 | `screens/book.js`, `screens/flow.js`, `core/coverage.js` |

## Derivatives

| Status | Domain | Source | Limit | File |
| --- | --- | --- | --- | --- |
| covered | USDT perpetuals list, last, 24h, open interest | OKX `/market/tickers?instType=SWAP`, `/public/open-interest` | OKX's contract universe and OKX's OI | `screens/deriv.js` |
| covered | Funding rate per contract | Bitget `current-fund-rate` | the table column is one venue's print; the panel below breaks the selected contract out | `screens/deriv.js` |
| covered | Funding across venues with carry | OKX, Gate, Bitget funding | three USDT venues; each venue's own interval normalised to bp per 8h; a print above 50 bp/8h is refused as a unit error | `screens/deriv.js` `loadVenues()` |
| covered | Funding history of the selected contract | OKX `funding-rate-history` | 100 prints, OKX only | `screens/deriv.js` `loadFunding()` |
| partial | Basis, perp vs spot | OKX 1h candles; Gate's mark and index | the 72h series is OKX only, hourly bars: perp last against OKX spot last. Gate adds its current mark-against-index premium beside it, so a premium that is OKX's own can be told apart from one the market shares - but Gate's is a different construction and has no history here, and the two are never subtracted from each other | `screens/deriv.js` `loadBasis()`, `core/basisx.js` |
| partial | Open interest history | Gate `contract_stats`, hourly | the DERIV panel now charts 48 hourly buckets for the Gate BTC_USDT perpetual and prints the level, the change, and the high and low, so a move on rising OI reads differently from the same move on falling OI. Still one venue's book, and still not the market's: USD is contracts x quanto_multiplier x mark, read from Gate's own contract registry. OKX's own hourly series exists but its path is not in our proxy's allowlist and the browser cannot reach it directly | `core/oihist.js`, `screens/deriv.js` |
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
| partial | Story body | the wire's own RSS item as rss2json returns it | measured 17 Dec on all three wires: rss2json's free tier returns a teaser, not the article - 150 characters from Cointelegraph and 170 from CoinDesk in the same pass, and nothing longer behind them. The panel now prints the character count it received and says in words that the wire carried a summary, so a teaser reads as a teaser instead of as a page that failed to load. Closing this needs the publisher's own page fetched through the proxy, which needs those hosts added to the Worker allowlist and raises the question of whether we should be re-serving their article text | `data/venues.js` `news()`, `screens/news.js` |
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
| covered | Liquidation strip in the ladder cell | same Gate feed as the prints panel | one line above the F-key bar in the single-cell layout, rendered by the same function from the same array in the same pass as the prints footer, so the two cells cannot disagree; in multi-cell layouts it is absent, because the prints panel is on screen with the same line | `screens/book.js` `liqStripHTML()` |

## By design, never

- It never places an order, holds a key, or moves money.
- It never shows a number it cannot source: a panel that cannot load says so, with the venue and the reason.
- It never needs a paid key, a login, or a server to run.
- It never presents one venue's book or funding as if it were the market.

## What the checks prove, and what is still wrong

Written down at the end of the build night so the next person does not have to rediscover it. Each line is a fact with a source, not an intention.

- **The ladder is correct, and two readers had misread it.** A guard now checks price order and CUM monotonicity on every paint and marks the ladder when either breaks. Over eight samples it never fired. Asks accumulate from the mid outward and the deepest ask draws at the top, so the ask CUM column correctly falls down the screen. A column that is right and reads as wrong is the same failure as one that is wrong and reads as right, from the other side, and only one of those gets caught in review.
- **Two numbers about one thing come from one source.** The liquidation counter, the strip in the prints panel and the strip in the ladder cell all draw from the same 300,000ms window, sorted by the age they print rather than the timestamp they were computed from. A refresh between ordering and painting had already put the entries out of sequence once.
- **A price is not a cost, and a ticker is not a book.** The cross-venue table printed each venue's
  last price, which invites the reader to buy on the venue printing lowest. That venue can be the
  expensive one: its top level may hold two dollars. The table now walks each venue's visible book
  for $10K and prints the average fill and its basis points against OKX's mid. The walk is a pure
  function so it can be tested without a browser, and it reports an incomplete fill rather than
  quoting a price for an order the book could not fill.
- **A burst is not a rate.** The counter says how many liquidations happened in five minutes; it cannot say whether they were spread out or arrived in one second. That distinction is the most interesting thing on the panel when it happens and nothing on screen states it.
- **The merged tape is not coming back.** Gate's liquidation feed lags the print feed by 12 to 16 seconds and the tape window is 10, so a liquidation can never fall inside it. That is latency, not a merge bug, and rebuilding it will hit the same wall.
- **Layout changes are debounced, not defended.** A burst of layout taps collapses into one render 140ms after the last tap, so the workspace is torn down once instead of four times while four sets of async panel mounts are in flight. Measured after tapping 1-2-4-6 at 190ms intervals: six cells, 336px bodies, horizontal overflow 0 on all six.
- **A panel needs the class its layout shows.** Hiding the other panels and giving the tape the grid area left an empty cell, because the phone layout only shows the panel carrying `.p-main`. Visible-but-unmeasurable is the same family as present-but-unstyled: both look like nothing happened.
- **`deploy-gate.sh` can fail on a cached HEAD.** It hashes served bytes against the working copy and refuses a head that does not exist, but its HEAD lookup goes through the commits API, which can serve a stale answer and report a false mismatch. It errs toward failing, which is the right direction, and it has no cache-buster on that request.
- **Deploys are not instant.** GitHub Pages serves `index.html` from a CDN cache and took two to five minutes to show a new build tonight. `version.json?t=<epoch>` is the only reliable way to know what is deployed; reading the page's own build badge is not.
- **The deploy path is the web upload page.** There is no token in the environment and `git push` cannot authenticate, so every file is committed as base64 of the exact local bytes and hashed back against the served copy at the commit before anything is claimed.
- **A mis-pathed upload is a live regression.** Uploading without the target directory put three files at the repo root and overwrote the cover page with a terminal shell, because the upload page creates files wherever it is pointed. Every deploy now names the directory in the URL and checks the root tree afterwards.

## The deploy path, and the ceiling above it

- **The deploy path cannot tell two files apart by name, so it must never be asked to.** Two modules
  are called `alerts.js`, one in `js/core` and one in `js/screens`. The upload helper named its
  staged script after the basename, so the second replaced the first and for about a minute the
  terminal served the screens module where the core one belonged, refusing to start with "does not
  provide an export named `addRule`". The file was restored inside the minute, but every browser
  that had loaded it kept the broken copy under its old cache-buster, so the real repair was to bump
  that import past the poisoned URL. `tools/deploy.py` now keys every staged script on the full
  relative path, refuses a destination that is not in the working tree, and refuses to stage two
  sources with the same basename unless told explicitly. A deploy tool that can silently swap one
  module for another is worse than a slow one: it fails quietly and the failure looks like a bug in
  whatever got clobbered.
- **A cache-buster that is not bumped is a second copy of the module, not a cache hit.** `venues.js`
  was imported as `?v=144` by some modules and `?v=146` by others, so the browser ran two instances
  with two caches and fetched every feed that crossed the boundary twice. It cost every user double
  traffic and looked like nothing at all. One version string per module, bumped whenever its
  contents change.
- **The free plan has a hard daily ceiling and a long-lived tab walks into it.** The account gets
  100,000 Worker requests a day, shared by every Worker on it. Measured cost of one open tab: about
  6,200 requests an hour, of which the ladder at 1.2s and the tape at 2.5s are 72% and the ticker
  strip at 3s is under 2%. Eight hours is comfortable; twenty-four hours is 126,000 to 149,000 at
  any strip interval, which is over the ceiling. When the ceiling is hit Cloudflare stops invoking
  the Worker and answers every request itself with error 1027 until 00:00 UTC. The client sees a
  cross-origin failure with no CORS headers, which is indistinguishable from a blocked venue, so it
  tries the direct call, then falls back to saved data with its age. The board degrades honestly but
  the banner blames the venue rather than the quota, and that misattribution is the part to fix
  before anyone leaves this open on a desk for a day.
- **A venue WebSocket cannot be passed through a Worker on this account.** Tested three ways in one
  session: a direct browser socket to OKX opened and delivered messages, so the venue and the
  network were fine; the same socket through a Worker returning the 101 closed immediately with code
  1006 on port 8443, and again on 443 when OKX announced 8443's retirement. The failure is in the
  Worker-to-venue leg. The only shape that would hold the venue socket in our own runtime is a
  Durable Object, which spends about 85% of the free day's duration allowance on one instrument and
  exceeds the request ceiling on a busy channel. So streaming is not available on the free plan and
  polling is the transport. This was tried properly and it does not work; it is not an unbuilt idea.

