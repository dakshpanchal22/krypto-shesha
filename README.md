# KRYPTO SHESHA — a digital assets terminal

A Bloomberg-style terminal for crypto: one dense screen, a command line you type mnemonics into,
function keys, live public market data, and nothing that can move money.

**Live:** https://dakshpanchal22.github.io/krypto-shesha/
**Terminal:** https://dakshpanchal22.github.io/krypto-shesha/terminal/

Built from zero in December 2026. Read-only by design: no wallet, no API keys, no orders.

## What it is

- **Command line first.** `BTC GP` charts Bitcoin, `BOOK ETH` shows depth, `MKT` shows the tape.
  A bare symbol opens its security page. `GO` is optional, exactly like the terminal it borrows from.
- **Function keys.** F1 HELP · F2 MKT · F3 DES · F4 GP · F5 BOOK · F6 DERIV · F7 OPT · F8 NEWS ·
  F9 SCRN · F10 WATCH · F11 DEFI · F12 MACRO.
- **Dense panels, no page scrolling.** The viewport is the screen; panels scroll inside themselves.
- **Real data only.** Every number is fetched live from a public API. Nothing is simulated.
- **Keyboard everywhere.** `/` or `Esc` jumps to the command line, `↑`/`↓` walk history, `Tab` completes.

## Screens

| Key | Screen | What it shows |
| --- | --- | --- |
| F1 | HELP | keys, commands, and an honest list of every data source |
| F2 | MKT | all OKX USDT spot pairs, movers, breadth, liquidity |
| F3 | DES | one asset: quote, cross-venue prices, chart, profile, derivatives |
| F4 | GP | candlestick chart, 1m to 1d, MA20/50/200, range position |
| F5 | BOOK | level-2 depth ladder, time & sales, book imbalance |
| F6 | DERIV | USDT perps: funding, open interest, basis vs spot |
| F7 | OPT | Deribit options: ATM term structure, IV, open interest by strike |
| F8 | NEWS | Cointelegraph, CoinDesk and Decrypt wires |
| F9 | SCRN | the whole market, filterable and sortable |
| F10 | WATCH | your own list, stored in the browser |
| F11 | DEFI | chain TVL from DefiLlama |
| F12 | MACRO | total market cap, dominance, fear & greed, bitcoin fees |

## Data sources

OKX (spot, candles, book, trades, open interest) · Bitget (funding, spot) · Gate (spot, perps) ·
Coinbase and Kraken (cross-venue majors) · Deribit (options) · CoinGecko (market cap, rank, supply,
dominance) · DefiLlama (TVL) · alternative.me (fear & greed) · mempool.space (bitcoin fees) ·
RSS wires via rss2json.

All of them are public, CORS-enabled and free. There is no backend, no key and no server to run.

## Stack

Plain ES modules, no build step, no framework: `terminal/js/core` (fetch cache, feeds, formatting),
`terminal/js/data/venues.js` (one adapter per venue), `terminal/js/ui` (panels, tables, the canvas
chart engine), `terminal/js/screens` (one module per screen). Static files served by GitHub Pages.

## Run locally

```
python3 -m http.server 8080
# then open http://localhost:8080/
```

## Honest limits

- The depth ladder is OKX's book. The DEPTH ACROSS VENUES panel under it adds OKX, Gate and Bitget,
  each measured within 1% of its own mid, with the cross-venue top of book. Coinbase and Kraken are
  left out of that comparison because they quote USD, not USDT.
- The time and sales tape is OKX prints only. There is no consolidated tape across venues yet.
- Funding is read from three venues on the DERIVATIVES screen (OKX, Gate, Bitget), each in its own
  unit and its own settlement interval, normalised to bp per 8h before they are compared. The
  perps table's Funding column is Bitget's print; open interest is OKX's, so the two columns are
  not always the same contract universe.
- Options are Deribit only (the deepest crypto options book).
- Every domain, its source, its limit and the file behind it is listed in COVERAGE.md, which is the
  backlog this build works down.
- **A slow venue is named, never hidden.** Every request carries a per-venue concurrency cap, a 20s
  timeout, backoff with jitter and honours Retry-After; a feed that fails is retried on a widening
  interval instead of at full speed. A panel with no data prints which venue is not answering and
  that it is retrying, because an empty panel with a spinner cannot be told apart from a dead feed.
- Nothing here is investment advice and nothing here can place an order.
