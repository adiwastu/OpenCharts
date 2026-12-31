# OpenCharts -> Cracked Alert direct order placement (parked plan)

**Snapshot date:** 2026-12-15 (Asia/Jakarta)  
**Status:** parked, not implemented  
**Primary copy:** this file in the OpenCharts repo  

## Read this first (future agent)

This is a parked implementation plan, not a frozen specification. Code, routes,
accounts, auth choices, and the user's preferences may have changed since the
snapshot. Read the current code and git history, reconcile differences, and
update this file before implementing.

Quick prompt to reuse later:

> Read `A:\dev\opencharts\docs\OPENCHARTS_DIRECT_ORDER_PLAN.md` and implement
> direct OpenCharts -> crackedalert order placement. Treat the file as a parked
> snapshot. First re-check both repos, current git state, live versions, routes,
> and auth/account configuration; reconcile drift and update the plan. Reconfirm
> the authentication method and the live/demo scope with me before enabling live
> orders.

Do not enable live trading from a stale assumption. Get an explicit fresh
confirmation for live-account execution and for the auth model.

---

## 1. Snapshot

| Item | Snapshot value |
|---|---|
| OpenCharts repo | `A:\dev\opencharts` |
| OpenCharts remotes | `origin` = upstream `dylanpersonguy/OpenCharts` (read-only), `fork` = `adiwastu/OpenCharts` |
| OpenCharts branch | `main`, tracks `fork/main` |
| OpenCharts HEAD | `d7beadd` (`fix(alerts): move and enlarge the setup breadcrumb`) |
| OpenCharts live URL | `https://misc.saltmarshaudio.com/opencharts/` |
| Latest OpenCharts Worker build | `0a32a5f6-7fd1-4f95-b39e-439a4f53672d` |
| Cracked Alert repo | `A:\dev\crackedalert` |
| Cracked Alert remote | `origin` = `adiwastu/crackedalert` |
| Cracked Alert branch | `main` |
| Cracked Alert HEAD | `5619921` (`feat(ui): enlarge Cracked Alert panel typography`) |
| Cracked Alert live UI | `https://alert.hotland3x3.my.id/ui.html`, version `2.0.105` |
| Cracked Alert VPS repo | `/root/crackedalert` |
| Bot service | `cracked-bot` |
| Native alert iframe origin | `https://alert.hotland3x3.my.id` |
| Current alert accounts | `demo` = 47970822, `live100k` = 47971099, extra live 49484721 (verify before enabling live) |
| OpenCharts feed account | `demo` (does not determine the trade account) |

Known baseline tests at snapshot:

- OpenCharts full suite: **927 passed, 2 skipped, 1 known failure** (Windows
  CRLF test for `public/_headers` CSP). Do not chase that failure unless the
  test environment changes.
- Cracked Alert targeted contract/status tests: **73 passed**. Run the full
  suite before changing the bot; do not assume targeted coverage is complete.

User preferences to preserve:

- After each change set: verify, commit, push. OpenCharts pushes to `fork/main`;
  Cracked Alert pushes to `origin/main`.
- Never commit secrets, `.dev.vars`, credentials, tokens, or ignored deploy
  artifacts.
- Alert builder prefers **Pending**, and the chart workflow is always
  **stop loss first, then entry**.
- The alert panel must remain the native Cracked Alert iframe.
- Telegram remains a fallback and notification channel; do not remove it.
- Do not ask for cTrader re-authorization unless the grant is actually dead.
- The chart site is public as of this snapshot; confirm before putting login
  protection over the whole site.

---

## 2. Current status

### Already shipped

- Right-click chart background or drawing actions:
  - `Set as stop loss` (only while in the stop-loss step)
  - `Set as entry price` (only after SL is captured)
- Yes/No confirmation before either price is written.
- Chart keyboard shortcuts:
  - `Q` trend line, `W` long position, `E` short position, `R` rectangle,
    `F` fibonacci; the existing Alt shortcuts stay available.
  - `D` deletes the selected drawing. `A` copies the cursor price.
  - `Z` and `X` hand the cursor price to the stop-loss and entry steps.
    They keep the same step gating and Yes/No confirmation as right-click.
- Guided SL -> entry -> Pending setup bar with Reset and Cancel.
- Direction computed and shown as `LONG` or `SHORT` once both prices exist.
- Native alert iframe opens on Pending and accepts prefill patches, including
  reset/clear patches.
- Prefill patches are queued until the iframe loads.
- cTrader token handoff and feed health work.
- Server-side alert create/cancel APIs exist and are used by chart alert flows.

### Not shipped

- No trade execution endpoint. OpenCharts cannot place a trade order directly.
- No "Send pending order" button and no browser auth for order placement.
- No idempotency, audit trail, or live/demo execution gate for orders coming
  from the chart.
- No `POST /trade` (or equivalent) route on the bot HTTP server or the
  Cloudflare Worker.

The current order path ends at Copy:

```text
Chart right-click
  -> AlertCapture state (SL then entry)
  -> Cracked Alert native iframe prefill
  -> native UI builds /p --entry ... --sl ... --rr ... --risk ... --account ...
  -> user clicks Copy
  -> user pastes into Telegram
  -> cracked-bot /p handler
  -> TradingService.execute
  -> cTrader
```

The existing alert-creation path is separate and already server-side:

```text
OpenCharts chart alert -> OpenCharts Worker -> crackedalert POST /alerts -> alert store
```

Do not confuse `POST /alerts` with trade execution. It creates price/candle
alerts, not orders.

---

## 3. Existing contract that must not break

### OpenCharts bridge

`src/pages/trading/CrackedAlertEmbed.tsx` currently:

- Renders the cross-origin iframe at
  `https://alert.hotland3x3.my.id/ui.html`.
- Sends messages to the iframe with
  `type: "opencharts:cracked-alert-prefill"`, `version: 1`, and a `prefill`
  object.
- Accepts prefill fields including `source`, `symbol`, `side`, `entry`,
  `stopLoss`, `takeProfit`, `price`, `timeframe`, `notes`, `orderType`, and
  `reset`.
- Merges patches while the iframe is not loaded.
- Has **no inbound message listener** yet. Adding direct execution requires one.

`src/pages/TradingPage.tsx` owns the capture state, iframe prefill state, and
right-panel open/close state. The setup bar and confirm dialogs are rendered
there. `src/pages/trading/AlertCapture.tsx` and `alertCaptureState.ts` own the
bar and state helpers.

The iframe's current listener in `frontend/ui.html` accepts only messages from
`window.parent` and only the prefill type. Its current functions include
`chooseOrderType`, `ordCmd`, `ordReadout`, `applyOpenChartsPrefill`, and
`copy`.

### Cracked Alert HTTP server

`src/crackedalert/alert_status.py` is an in-process asyncio HTTP server. Its
current routes are roughly:

| Route | Auth | Purpose |
|---|---|---|
| `GET /alert-status` | `ALERT_STATUS_TOKEN` | Alarm state |
| `GET /orders` | `ALERT_STATUS_TOKEN` | Read-only working orders |
| `POST /ack` | `ALERT_STATUS_TOKEN` | Alarm acknowledge |
| `POST /register-fcm` | `ALERT_STATUS_TOKEN` | FCM registration |
| `POST /alerts` | `ALERT_API_TOKEN` | Create price/candle alert |
| `POST /alerts/cancel` | `ALERT_API_TOKEN` | Cancel alert |
| `GET /ctrader-token` | `ALERT_API_TOKEN` | Token broker for the OpenCharts feed |

**Critical auth pitfall in the current server:** `alert_status.py` computes
write auth with something like:

```python
write = method == "POST" and path in ("/alerts", "/alerts/cancel")
needs_api_token = write or (method == "GET" and path == "/ctrader-token")
# everything else falls through to the public ALERT_STATUS_TOKEN branch
```

If a `/trade` route is added without explicitly putting it in the write/trade
auth branch, the public status token stamped into the UI HTML could reach it.
The status token is deliberately public. Add the trade route to a dedicated
auth branch and test that the status token is rejected.

`ALERT_STATUS_TOKEN` and `ALERT_API_TOKEN` are different secrets. The first is
public in the native page, the second is server-side. Neither should be sent to
a browser for order placement.

`main.py` wires providers into the status server. `owner_chat` is the first
allowed Telegram chat; it is used for alert ownership and Telegram
notifications. Order side effects that currently depend on a Telegram chat
(smart SL guard, cancel-if-hits watch, notifications) need an owner chat when
executed from an HTTP request.

### Telegram and bot code

Relevant files and functions:

- `src/crackedalert/bot/handlers.py`
  - `parse_trade(text, is_market)` validates `/m` and `/p`.
  - `BotHandlers._trade` (~line 1426 at snapshot) parses, calls
    `self._trader.execute(args, is_market, risk_usd=args.risk_usd)`, replies,
    then handles optional smart SL and cancel-if-hits side effects.
  - `BotHandlers._attach_cc_guard` and `_set_cancel_watch` use the Telegram
    chat id and handler state.
  - `order_success_text` formats the Telegram response.
- `src/crackedalert/ctrader/trading.py`
  - `TradingService.execute` returns `(plan, symbol, result, lots)`.
  - Raises `TradeRejected` for user-facing refusals and `CTraderError` for wire
    errors.
  - Has existing live/demo gating; verify current configuration before
    relying on it.
- `src/crackedalert/main.py`
  - Wires `AlertStatusServer`, alert providers, Telegram app, and trading
    services.
  - `owner_chat = settings.allowed_chat_ids[0]`.

Do not invoke Telegram handlers with fake `Update` objects to place an order.
Extract the execution path into a Telegram-independent service.

---

## 4. Target for the first milestone

**First milestone:** place a **pending order** from the native alert panel
through an authenticated path, on a **demo account by default**, without
copy/paste to Telegram.

Recommended scope for v1:

- `/p` pending orders.
- Same semantics as Telegram `/p` for entry, SL, RR, risk, account.
- Keep the Copy button and Telegram fallback.
- Keep alert creation/cancel APIs unchanged.
- Final order confirmation is a separate modal from the SL/entry capture
  confirmations.
- Demo-only by default; live requires an explicit fresh user decision and a
  server-side allowlist.
- Market `/m`, `/later`, and other Telegram commands remain Telegram-only until
  a later phase.

Decide explicitly whether v1 includes optional `--smart-sl` and `--cancel`
fields. Recommendation: support them if the extraction can thread the owner
chat through cleanly; otherwise reject them with a clear message and keep
Copy -> Telegram as the supported path. Never silently drop these fields.

### Target flow

```text
Native alert iframe (alert origin)
  -> user clicks Send Pending
  -> iframe sends a structured trade request to parent via postMessage
  -> OpenCharts parent validates origin/source
  -> parent shows a second, final "Place this pending order?" confirmation
  -> parent calls same-origin OpenCharts Worker route with browser auth
  -> Worker authenticates the browser and calls crackedalert POST /trade
      using a server-only token
  -> crackedalert validates, enforces demo/live gates and idempotency,
      executes through the shared TradingService path
  -> result returns to parent and iframe; optionally notify the owner on Telegram
  -> cTrader order is visible via /orders
```

### Why the iframe should not call the bot directly

- The chart is on `misc.saltmarshaudio.com`; the native panel is a cross-origin
  iframe on `alert.hotland3x3.my.id`.
- The browser must not receive server-only tokens or reuse the public status
  token for writes.
- The parent already owns the OpenCharts session/auth and same-origin Worker
  access.
- Keeping order calls on the OpenCharts side also avoids putting trade
  execution into the public native page when opened standalone.

If the user later wants standalone native-UI sending, add that as a separate
auth/UI phase; do not make it public by default.

---

## 5. Auth design (main open decision)

This is the part most likely to change and the part that must be confirmed
with the user before implementation.

### Non-negotiables

- Never put `ALERT_API_TOKEN`, a new trade token, a cTrader token, or Telegram
  bot credentials in OpenCharts JS, localStorage, the iframe, or a URL query.
- Do not reuse `ALERT_STATUS_TOKEN` as browser auth for trades.
- Do not rely on Telegram chat ids as API authentication; they are not secrets
  and the browser does not know them.
- Prefer a short-lived/revocable browser session and a separate server-to-server
  token. A single shared passcode in a Worker secret is not good enough for
  live order execution.

### Recommended option A: Cloudflare Access

If the user accepts login on the site, protect the OpenCharts path with
Cloudflare Access (or path-scoped Access) and have the Worker validate the
Access JWT. Browser requests to the trade proxy are then authenticated at the
Cloudflare edge. This is the least custom auth code.

Caveats:

- Protecting only a `fetch` endpoint can lead to redirects to a login page.
  Protecting the whole OpenCharts path is simpler; confirm that the user is
  willing to lock the chart UI.
- The Worker should still validate the Access JWT, not just trust that the path
  was configured.
- The embedded iframe still goes through the parent for API calls.

### Recommended option B: pairing / one-time code

If the chart must stay public, add a pairing flow:

1. In an allowed Telegram chat, `/pair` issues a short-lived one-time code
   (or an existing bot-side equivalent).
2. The OpenCharts UI submits the code to the Worker.
3. Worker verifies it with the bot and issues an HttpOnly signed session cookie
   (or equivalent revocable session).
4. Trade requests require that session. Browser-to-Worker, Worker-to-bot uses
   the server-only token.

This requires more code and tests but keeps the chart public. Do not implement
a localStorage bearer token without an expiry/revocation story.

The chat plan called for a "pairing/login method"; the exact choice is still
open. Ask the user before building the UI around one of these.

### Server-to-server token

Add a new Worker/Bot secret, for example `TRADE_API_TOKEN`, separate from
`ALERT_API_TOKEN`. The Worker calls the bot's trade endpoint with it. Do not
expose it to the browser. If the future implementation chooses to reuse
`ALERT_API_TOKEN` internally, call that out explicitly; a separate token is
preferable because order execution is higher risk than alert CRUD.

---

## 6. Bot implementation plan

### 6.1 Extract a Telegram-independent trade executor

Create a service (for example `src/crackedalert/trade_flow.py` or a method on a
new `TradeExecutor`) with a command-text entry point:

```python
async def execute_trade_command(
    command: str,
    *,
    trader,
    settings,
    owner_chat_id: int,
    is_market: bool = False,
    pending_cc=None,
    set_cancel_watch=None,
) -> TradeOutcome
```

It should:

1. Parse with the existing `parse_trade(command, is_market)` or an equivalent
   shared parser.
2. Validate the account against `settings.accounts` and enforce server-side
   gates.
3. Call `TradingService.execute` and preserve `TradeRejected` / `CTraderError`
   behavior.
4. Return plan/symbol/result/lots plus any warnings or side-effect outcomes.
5. Be used by `BotHandlers._trade` so Telegram and HTTP paths share semantics.

Keep formatting separate:

- Telegram still sends `order_success_text(...)` / existing error cards.
- HTTP returns structured JSON and error codes.

Do not duplicate the risk math or side effects in the HTTP handler.

### 6.2 Side effects

The existing `_trade` path does more than place an order:

- `--smart-sl` may create a candle guard or queue a pending-cc guard.
- `--cancel` arms a cancel-if-hits watch.
- Telegram notifications go to the requesting chat.

For HTTP execution, use the bot's owner chat (or a clearly defined operator
chat) in place of `update.effective_chat.id`, or reject optional flags in v1.
Document which choice was made. The shared service must not call
`update.effective_message.reply_text` or depend on Telegram handler objects.

### 6.3 HTTP endpoint

Add a new route to `AlertStatusServer`, for example `POST /trade`, with a
dedicated auth branch. Do not add it as another `/alerts` write and do not leave
it in the public status-token fallback.

Suggested request for the first cut:

```json
{
  "id": "6c2b1d3e-6d8d-4f35-9b1e-1c1d0f8f7a11",
  "command": "/p --entry 3691.27 --sl 3707.347 --rr 2 --risk 0.5 --account demo"
}
```

Why a command string first: the native UI already builds `/p ...` and the bot
already has a well-tested parser. This gives parity with Telegram. Validate
the command strictly:

- Require a POST JSON object with a non-empty `id` and `command`.
- Accept only `/p` for v1 (or documented allowlist).
- Reject arbitrary commands, control characters, overlong input, unsupported
  flags, and `--all`/broadcast flags unless explicitly supported.
- Re-run `parse_trade`; never trust the UI's math or account choice.
- Enforce account allowlist and demo/live gates after parsing.

A structured payload is a later, cleaner API. If the future codebase already
has a structured command API, adapt this plan to it rather than adding a
parallel raw-command route.

Suggested response:

```json
{
  "ok": true,
  "duplicate": false,
  "order": {
    "order_id": 123456,
    "execution_type": "PENDING",
    "side": "SELL",
    "symbol": "XAUUSD",
    "account": "demo",
    "entry": 3691.27,
    "stop_loss": 3707.347,
    "take_profit": 3659.116,
    "lots": 0.05
  },
  "warnings": []
}
```

Use the actual fields available from `plan`, `result`, and `lots` in the
current code. Error mapping should be stable, for example:

- `400` invalid request/command
- `401` missing/invalid browser or server auth
- `403` account not allowed by the current gate
- `409` idempotency conflict or request in progress
- `422` trade rejected by risk/account checks
- `502` / `503` cTrader/feed unavailable

Do not return credentials, tokens, chat ids, or internal stack traces.

### 6.4 Idempotency and audit

- The UI generates one `id` when the user confirms the final placement, and
  reuses it on retry. Disable the button while in flight.
- Store request ids and results in the bot's existing SQLite database (or a
  comparable persistent store). A duplicate completed id must return the same
  order or a duplicate response, not place a second order.
- Reject the same id with a different command.
- Add an audit log row: timestamp, request id, account, action, entry/SL,
  resulting order id, outcome. Never log tokens.
- A request id alone is not a substitute for auth or server-side validation.

### 6.5 Gates

Add explicit configuration, defaulting safe:

- Trade endpoint enabled/disabled flag.
- Demo-only default.
- Allowed account list; adding a live account is an explicit config change.
- Optional max risk/burst limit for direct orders.
- Existing live-trading gate (`LIVE_TRADING_ENABLED` or current equivalent)
  remains in force; verify what it is at implementation time.

Document how to revoke access (disable endpoint, rotate session/token, disable
account).

### 6.6 Caddy

Add the route to `deploy/caddy-ui.caddyfile` (the template used by
`deploy_v2.sh`), for example:

```caddyfile
handle /trade {
    reverse_proxy 127.0.0.1:8190
}
```

Do not hand-edit only the live Caddyfile; the deploy regenerates routes from
the template. Verify after deploy that there is exactly one route.

---

## 7. OpenCharts implementation plan

### 7.1 iframe -> parent bridge

Keep the existing prefill message untouched. Add a reverse bridge for execution:

- Native iframe builds the trade request from its current fields/`ordCmd()`.
- Iframe posts a message to `window.parent`, for example:

```ts
{
  type: "opencharts:cracked-alert-trade-request",
  version: 1,
  requestId: "<uuid>",
  command: "/p --entry ... --sl ...",
}
```

- `CrackedAlertEmbed` adds a `message` listener that:
  - ignores messages whose `event.origin` is not `https://alert.hotland3x3.my.id`;
  - verifies `event.source === frameRef.current?.contentWindow`;
  - accepts only the trade-request type/version;
  - validates the payload shape before passing it upward.
- OpenCharts then handles auth and API calls. Do not forward raw server tokens
  to the iframe.
- Optional reverse message for status:
  `opencharts:cracked-alert-trade-result` with the same `requestId`, `ok`,
  order data, or error. The iframe accepts results only from
  `window.parent`.
- Existing prefill/reset behavior must keep working.

### 7.2 Native UI

- Add a Send control only when the parent bridge is available and the current
  state is a valid pending setup. Keep Copy always available.
- The Send button is the **execution** action. It must not be the same click
  that confirmed SL or entry.
- Ensure the native UI's currently optional fields are either sent correctly or
  disabled/clearly marked as Telegram-only for v1. Do not make the button look
  like it will send smart SL/cancel if the endpoint rejects them.
- Show sending/success/error state; include the broker order id on success.
- Disable duplicate clicks while a request is in flight; retain the request id
  for safe retry.
- After success, leave Reset/Cancel behavior predictable. Confirm whether the
  user wants the bar to reset automatically or stay for inspection.

### 7.3 Parent UI

- Add a final confirmation dialog (separate from
  `AlertPriceConfirmDialog`) showing:
  - direction (LONG/SHORT), account, entry, SL, RR, risk, and the exact command
  - a live/demo warning
  - Yes/No, with No as the safe default.
- Do not send on capture confirmation. The user must click Send and then
  confirm.
- Handle auth missing, 401/403, validation errors, trade rejection, timeout,
  and duplicate responses with clear messages.
- Add a `bot-trade.ts` service (or extend `bot-alerts.ts` with a separate
  function) that calls the same-origin Worker route; do not hardcode the VPS
  URL in the browser.

### 7.4 Worker

Add a same-origin route under `/opencharts/api/...` (naming to be checked
against current Worker routes), for example `/opencharts/api/trade`.

- Verify browser auth (Access JWT or pairing session, depending on the chosen
  option).
- Proxy to the bot's `/trade` with the new server-only token.
- Return JSON; keep CORS same-origin only.
- Do not use the public status token or leak the trade token.
- Add 401/403/409/422 handling tests.

Current Worker constants live in `examples/ctrader-adapter/feed-worker/src/worker.ts`
(`APP_PREFIX`, `ALERT_*_PATH`, token env vars). Preserve the existing alert
routes and token-broker behavior.

### 7.5 CSP/CORS

- Prefer same-origin Worker calls; no CSP `connect-src` change should be needed.
- If the future implementation calls the alert host directly, update the CSP in
  `public/_headers` and the iframe/Worker auth story. Do not do that casually.
- Verify both iframe directions reject unexpected origins/sources.

---

## 8. Implementation phases

### P0: Reconcile and decide

- [ ] Start with a read-only audit, for example:
  - `git -C A:\dev\opencharts status --short`
  - `git -C A:\dev\opencharts log --oneline -5`
  - `git -C A:\dev\crackedalert status --short`
  - `git -C A:\dev\crackedalert log --oneline -5`
  - compare the current HEADs against this snapshot, then read the diffs for
    the files in section 10
- [ ] Read both repos' `git status`, recent commits, versions.
- [ ] Check whether any direct-order work already exists.
- [ ] Re-read the files listed in section 10.
- [ ] Reconfirm with the user:
  - auth option (Access vs pairing vs other)
  - pending-only v1 vs also market
  - demo-only vs live accounts and risk limits
  - whether smart SL / cancel-if-hits are in v1
  - whether direct orders should also notify Telegram
- [ ] Record decisions and drift in this file's update log.

### P1: Bot execution service and endpoint

- [ ] Extract trade execution from Telegram handler into a reusable service.
- [ ] Keep Telegram behavior and tests identical.
- [ ] Add `POST /trade` with dedicated auth and strict validation.
- [ ] Add idempotency/audit/gates.
- [ ] Add Caddy route template entry.
- [ ] Tests: auth, status-token rejection, parsing, errors, duplicate id,
  demo/live gates, optional flags.

### P2: Worker auth and proxy

- [ ] Add browser auth (chosen option).
- [ ] Add Worker trade route and server-only token.
- [ ] Verify Access/session failure modes; ensure no secret reaches the bundle.
- [ ] Worker tests and manual curl tests.

### P3: Bridge and UI

- [ ] Add iframe -> parent trade request and result messages with origin/source
  validation.
- [ ] Add native Send button with state handling.
- [ ] Add final confirmation dialog in the parent.
- [ ] Keep Copy, Reset, Cancel, and prefill queue behavior intact.
- [ ] Add OpenCharts/Vitest tests.

### P4: Demo verification and rollout

- [ ] Deploy bot with trade endpoint disabled; verify existing bot/UI health.
- [ ] Enable demo-only and verify in the UI.
- [ ] Check demo order appears in `/orders` and cTrader.
- [ ] Test duplicate/idempotency, unauthorized calls, invalid account, stale
  session, timeout, and UI error states.
- [ ] Only after a fresh explicit user approval, enable live with limits.
- [ ] Monitor audit logs; verify rollback/kill switch.

### P5: Optional later work

- Market orders, `/later`, other trade commands.
- Structured JSON trade API instead of command text.
- Standalone native UI login/send.
- Additional execution permissions/roles.

Do not expand scope in P1 unless the user asks.

---

## 9. Tests to write

### Cracked Alert

- Trade service parity with Telegram command parsing.
- Existing Telegram handler tests still pass after refactor.
- HTTP:
  - missing token -> 401
  - public `ALERT_STATUS_TOKEN` cannot call `/trade` -> 401
  - invalid command/account -> 400/403/422
  - demo account accepted when enabled; live rejected by default
  - duplicate `id` does not place a second order
  - same `id` with different command rejected
  - smart SL/cancel side effects use the intended owner chat, or are rejected
  - no token values in logs/responses
- Caddy/deploy contract includes the new route exactly once.
- Frontend contract for the Send bridge and result handling.

### OpenCharts

- PostMessage parent/child origin checks (wrong origin, wrong source, wrong
  type ignored).
- Trade request payload validation.
- Send disabled until a valid completed setup.
- Final confirmation required; No makes no network call.
- Request id is stable per attempt and reused on retry.
- Error/auth states displayed; no crash.
- Existing prefill queue, Reset, Cancel, SL-first workflow tests still pass.
- Worker route auth tests and no-secret-in-bundle checks.

### End-to-end (demo first)

- Place a pending order through the UI; verify cTrader/`/orders`.
- Verify Telegram fallback still works.
- Verify direct order doesn't create an alert.
- For live, use an explicit small-risk test with fresh user approval.

Run OpenCharts `npm test` and the full Cracked Alert test suite before shipping.
The Windows CSP test failure is known; do not let other failures through.

---

## 10. Files to read before touching code

### OpenCharts

- `src/pages/TradingPage.tsx`
- `src/pages/trading/AlertCapture.tsx`
- `src/pages/trading/alertCaptureState.ts`
- `src/pages/trading/CrackedAlertEmbed.tsx`
- `src/pages/trading/ChartPanel.tsx`
- `src/pages/trading/ChartContextMenu.tsx`
- `src/pages/trading/DrawingToolsOverlay.tsx`
- `src/services/bot-alerts.ts`
- `examples/ctrader-adapter/feed-worker/src/worker.ts`
- `examples/ctrader-adapter/feed-worker/push-secrets.mjs`
- `src/__tests__/alert-capture.test.tsx`
- `src/__tests__/cracked-alert-embed.test.tsx`
- `src/__tests__/ctrader-feed-worker.test.ts`
- `public/_headers` (CSP)
- `docs/OPERATIONS.md` and `docs/SECURITY_MODEL.md` for deployment/secret
  conventions

### Cracked Alert

- `src/crackedalert/alert_status.py`
- `src/crackedalert/main.py`
- `src/crackedalert/bot/handlers.py`
- `src/crackedalert/ctrader/trading.py`
- `src/crackedalert/config.py`
- `frontend/ui.html`
- `deploy/caddy-ui.caddyfile`
- `deploy_v2.sh`
- `COMMANDS.md`
- `HANDOFF.md` (historical handoff; verify against current code)
- Tests under `tests/`, especially `test_bot_commands.py`,
  `test_alert_status.py`, `test_trading.py`, `test_frontend_contract.py`,
  `test_deploy_contract.py`

---

## 11. Drift and pitfall watchlist

1. **Auth route fallback bug**: adding `/trade` without updating the
   `needs_api_token` / dedicated auth branch could expose it to the public
   status token. Test explicitly.
2. **Token confusion**: status token (public), API token (server write for
   alerts/token broker), new trade token. Never mix them.
3. **Telegram coupling**: `_trade` currently uses Telegram objects and
   chat ids for side effects. Extract carefully.
4. **Smart SL / cancel side effects**: do not silently ignore them; bind them
   to the owner chat or reject them visibly.
5. **iframe origin/source validation**: both directions need it. The current
   iframe prefill listener checks parent source; the parent has no listener
   yet.
6. **Caddy template**: add the route to `deploy/caddy-ui.caddyfile`; deployment
   regenerates Caddy config.
7. **Worker secrets**: `ALERT_API_TOKEN` is already server-side; a new trade
   token should be separate. Verify with `wrangler secret list` or current
   deploy tooling, not by printing values.
8. **Version drift**: version conventions require bumping both
   `pyproject.toml` and `src/crackedalert/__init__.py`. At snapshot,
   `pyproject.toml` still said `2.0.102` while the runtime/UI said `2.0.105`;
   check and align both.
9. **Pending workflow may change**: the SL-first bar, Reset/Cancel, or prefill
   protocol might have evolved. Read current state; do not hardcode old
   assumptions.
10. **Live trading gates may change**: inspect `LIVE_TRADING_ENABLED`,
    account config, demo/live health, and current grant state. Never assume
    the snapshot's gate.
11. **CSP**: same-origin Worker proxy avoids CSP `connect-src` changes. If the
    implementation changes origin, update CSP and test.
12. **Cross-origin iframe standalone**: the public native page must not gain
    an unauthenticated send button. Hide/disable execution without parent auth.
13. **Account mix-up**: the feed uses `demo` 47970822; a trade command's
    account is user-selected in the native UI. Validate the account against
    server settings; don't infer from the feed.
14. **Deploy resets**: commit and push crackedalert before VPS
    `git reset --hard origin/main && ./deploy_v2.sh`, because deploy may reset
    the VPS working tree.
15. **No fake Telegram replies**: do not call bot handlers with fabricated
    updates. Refactor to shared service.

---

## 12. Definition of done for the first milestone

- A demo pending order can be placed from OpenCharts after the final explicit
  confirmation, without Telegram copy/paste.
- No unauthenticated request can place an order; the public status token is
  rejected by the trade route.
- Idempotency prevents accidental duplicate orders.
- Live accounts are off by default and require explicit configuration plus a
  fresh user confirmation.
- Existing Telegram `/p`, alert creation, token broker, and chart feed still
  work.
- Copy, Reset, Cancel, and the SL-first workflow still work.
- Audit log and kill switch exist.
- Tests cover auth, validation, duplicate ids, demo/live gates, UI errors, and
  iframe origin checks.
- This document is updated with the decisions, commits, and any drift.

---

## 13. Update log

- **2026-12-15** — Plan created and parked. Snapshot: OpenCharts `d7beadd`,
  Cracked Alert `5619921`, native UI `2.0.105`. Direct order placement is not
  implemented yet.
