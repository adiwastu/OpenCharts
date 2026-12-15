# cTrader prices in OpenCharts

Live prices and history from cTrader's Open API, in the OpenCharts terminal,
with no way to trade.

It needs a small bridge that runs on the same machine as the browser. A cTrader
access token can place orders, and anything in a `VITE_` variable is compiled
into the public bundle, so the token stays with the bridge and the browser is
handed prices only.

```
browser ── HTTP + SSE ──▶ feed-server.mjs ── WebSocket (JSON) ──▶ cTrader Open API
 (prices only)            holds the token       :5036, demo or live gateway
```

## Run it

Two terminals:

```bash
npm run feed:ctrader -- --mock         # simulated prices; needs no credentials
VITE_ADAPTER=ctrader npm run dev
```

The terminal opens on the first symbol the bridge lists (gold first, by
default), as a read-only chart. To see simulated prices is also the quickest
way to check the plumbing before getting a token.

For real prices, give the bridge credentials (below) and drop `--mock`.

The bridge needs Node 22 or newer, for its built-in `WebSocket`.

## On Cloudflare (misc.saltmarshaudio.com/opencharts/)

The same terminal is deployed at
**https://misc.saltmarshaudio.com/opencharts/** with the bridge replaced by a
Cloudflare Worker (`feed-worker/` here):

- The page is the Vite build in `feed-worker/dist`, served under its prefix.
  The `misc-router` worker (at `A:\dev\misc-router`, its own checkout)
  dispatches `/opencharts*` and `/api/ctrader*` to it, so the adapter's
  same-origin default needs no configuration.
- Prices come from one **Durable Object** running this same `FeedHub`, so
  every visitor shares a single cTrader session. It stops the session after
  five minutes with no open stream, and reopens it on the next request.
- The credentials are **Worker secrets**, pushed from the git-ignored
  credentials file by `npm run opencharts:secrets`; the browser is never told
  them. When the access token expires, refresh the file and push again.

Deploy (builds with `--mode opencharts`, base `/opencharts/`, then wrangler):

```bash
npm run opencharts:deploy
```

One Workers-specific note: a client WebSocket opened by fetch-upgrade proved
not to deliver its `open` event reliably once accepted, which left the hub
timing out on a healthy socket, so `openGateway` in
`feed-worker/src/feed-do.ts` synthesizes the hub's `onopen` from the 101
reply itself.

## Credentials

The bridge wants three values. Put them in
`examples/ctrader-adapter/ctrader-credentials.json`, which it reads by default
and git ignores:

```json
{ "clientId": "…", "clientSecret": "…", "accessToken": "…" }
```

Or use the environment instead; variables win over the file, field by field:

```bash
export CTRADER_CLIENT_ID=…            # the Open API app's id and secret
export CTRADER_CLIENT_SECRET=…
export CTRADER_ACCESS_TOKEN=…         # a current access token
# or point at another file
export CTRADER_CREDENTIALS_FILE=/path/to/credentials.json
```

Do not put any of these in a `VITE_` variable, in `.env.local`, or anywhere
the browser bundle can reach.

**Where an access token comes from.** Approving the app once in a browser
yields a one-time code, which is exchanged for a token pair:

1. Open
   `https://id.ctrader.com/my/settings/openapi/grantingaccess/?client_id=CLIENT_ID&redirect_uri=REDIRECT_URI&scope=trading&product=web`,
   sign in, and approve. The browser lands on `REDIRECT_URI?code=CODE`. The
   redirect URI must be one registered on the app; the page it lands on does
   not have to exist.
2. Within about a minute, exchange the code:

   ```bash
   node -e "fetch('https://openapi.ctrader.com/apps/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:process.argv[1],redirect_uri:process.argv[2],client_id:process.argv[3],client_secret:process.argv[4]})}).then(r=>r.json()).then(x=>console.log(x.accessToken))"
   "CODE" "REDIRECT_URI" "CLIENT_ID" "CLIENT_SECRET"
   ```

   Keep only the `accessToken`; the bridge has no use for the refresh token.

**If a bot or another program already uses the same app to trade**, do not
give this bridge that program's refresh token. cTrader's refresh tokens are
single-use — each refresh retires the previous one — so a second process
refreshing would break the first. The bridge never asks for a refresh (payload
type 2173 is not in its allowlist, and a test holds it to that) and ignores a
`refreshToken` field if the file has one. Sharing the current *access* token
rotates nothing.

When the token expires the bridge reports `refused` and retries once a minute,
so replacing it in the file is enough; it is re-read on every attempt.

## What it implements

| Contract | How |
| --- | --- |
| `getSymbols()` | `SymbolsList` (2114), then `SymbolById` (2116) in batches for the quoting digits |
| `getCandles()` | `GetTrendbars` (2137), honouring `limit`, `fromMs` and `toMs` |
| `getQuote()` | The latest tick the bridge has sent |
| `subscribe()` | Server-sent events carrying `SubscribeSpots` (2127) events |
| `connect()` / `disconnect()` | Stream lifecycle with capped backoff when the bridge is not running |
| `onConnectionChange()` | The bridge's report of the cTrader link, not merely an open stream |
| `setSymbolInterest()` | Asks the bridge to stream more symbols |
| `trading` | **Not implemented.** The terminal is a read-only chart |

## Read-only by construction

- `UPLINK_ALLOWED` in `feed-core.ts` lists every payload type the bridge will
  send: heartbeats, the two authentication handshakes, symbol metadata, spot
  subscriptions and history. `FeedHub.request` refuses anything else. Order
  placement, cancel, amend, close, logout and token refresh are not in it.
- The adapter supplies no `trading` gateway, so the terminal disables its
  submit button and rejects every order call with "trading is not available".
- By default the bridge opens its price session on a **demo** account, which
  quotes like live and holds no money. It will not touch a live account unless
  one is named in `CTRADER_ACCOUNT_ID` *and* `CTRADER_ALLOW_LIVE=1` is set.
- It listens on loopback only and answers no other origin.
- The browser is never told a credential; a test checks what it is told.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `CTRADER_ACCOUNT_ID` | first demo account | account to read prices through |
| `CTRADER_ALLOW_LIVE` | off | `1` permits a live account at all |
| `CTRADER_SYMBOLS` | every symbol | comma-separated names to list |
| `CTRADER_PRIORITY` | `XAUUSD,EURUSD,GBPUSD,USDJPY` | listed first; the first is charted |
| `CTRADER_PORT` | `3000` | which is where the dev server's `/api` proxy points |
| `CTRADER_ALIGN_BARS` | on | `0` hands the terminal cTrader's raw bar times |
| `VITE_CTRADER_FEED_URL` | same origin | only for a build with no proxy; loopback only |

## Caveats

- **Bars on 4h, 1d and 1w are relabelled, and their live quotes moved with
  them.** The terminal files live ticks into candles on a plain UTC grid. A
  broker on East-European time stamps its 4-hour bars at 22:00, 02:00, 06:00
  UTC and its daily bar at the New York close, so its bars sit between the
  terminal's lines: the live candle stalls, then turns up one place away from
  where history later puts it. The bridge moves each label to the nearer grid
  line — by at most half a period — and moves each live quote by the same
  amount, so every tick lands in its own candle. Candle shapes and their order
  are untouched; the clock positions are not exactly cTrader's.
  `CTRADER_ALIGN_BARS=0` switches both off. Bars up to an hour already sit on
  the same grid and are never moved.
- **A moved quote can delay the "Market closed" banner**, because the terminal
  judges freshness by quote time: by two hours on a daily chart, and a weekend
  can pass unannounced on a weekly one.
- **The forming candle is the terminal's own.** It is built from ticks, so its
  tick volume only appears when history is next refreshed.
- **Instrument groups are guessed from the name** — FX, metals, crypto, and
  CFD for everything else — because cTrader's symbol list carries no class.
- Only the first 40 listed symbols get live prices before one is charted, and
  charting a symbol subscribes to it.

## What the live gateway does

The bridge relies on each of these. All were learned by watching real traffic,
because the documentation does not say them and a guess would have got them
wrong.

- A `count` of *n* returns *n − 1* bars. A count of 1 returns nothing.
- Only completed bars are returned; the one that is forming never is.
- Bars up to an hour are stamped on whole UTC periods. On the account this was
  built against, 4-hour bars sit two hours past that grid and daily bars at
  22:00 UTC — 21:00 in summer, so the offset moves twice a year.
- Instruments the broker has switched off stay listed, with `enabled: false`.
- A live spot event carries bid and ask, or only the side that moved, and no
  time. Opening a subscription brings one event per symbol that also carries
  the previous session's close and a time belonging to *that* — sometimes
  years old — so the bridge times every quote by its own clock.

## Verify

```bash
npm run test -- ctrader                             # offline: bridge logic and adapter
OC_LIVE_TESTS=1 npm run test -- ctrader-live        # against a running bridge
```

The offline suite drives the bridge against `feed-mock.ts`, an in-process fake
of the gateway that speaks the same frames — including the bar count above —
and asserts on what the bridge actually sent. The live run is opt-in, like the
Binance one, so CI never fails on a missing token or a closed market. It needs
the bridge running, and an open market for its streaming checks.
