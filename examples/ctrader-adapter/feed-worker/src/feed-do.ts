/**
 * The singleton Durable Object behind the deployed terminal.
 *
 * It holds the one cTrader session (the same `FeedHub` the local bridge runs)
 * and fans its prices out to every open terminal over server-sent events. One
 * session in total, however many visitors: they share its subscriptions
 * instead of multiplying them.
 *
 * The cTrader credentials are Worker secrets (`push-secrets.mjs` pushes them).
 * Read-only by construction: the hub's frame allowlist has no order, amend,
 * cancel, close, logout or token-refresh message, and a test holds it to that.
 *
 * Lifecycle: the hub starts on the first request that wants it, and an alarm
 * stops it again once no stream has been open for a while, so an idle page
 * holds no cTrader session at all.
 */

import {
  FeedHub,
  PERIODS,
  UPLINK_HOSTS,
  type CandlesQuery,
  type FeedCredentials,
  type FeedHubOptions,
  type UplinkHost,
  type UplinkSocket,
} from "../../feed-core.ts";

/**
 * Name of the one Durable Object instance; every visitor shares it.
 *
 * Bump this when the feed's in-memory cTrader session must start on newly
 * deployed code. A running Durable Object keeps its old code across a Worker
 * deployment until evicted, so without a new name a hidden change such as
 * per-timeframe tick shifts would not reach the live stream immediately.
 */
export const FEED_DO_NAME = "opencharts-feed-v8";

const PRIORITY = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"] as const;
const MAX_BODY_CHARS = 64 * 1024;
const KEEPALIVE_MS = 15_000;
/** How long an idle object (no open stream) keeps its cTrader session. */
const IDLE_STOP_MS = 5 * 60_000;
/** Private crackedalert broker; returns the bot's current access token. */
const TOKEN_BROKER_URL = "https://alert.hotland3x3.my.id/ctrader-token";
const TOKEN_BROKER_CACHE_MS = 60_000;
const TOKEN_BROKER_RETRY_MS = 15_000;

type Timer = ReturnType<typeof setTimeout>;

export interface FeedWorkerEnv {
  readonly CTRADER_CLIENT_ID?: string;
  readonly CTRADER_CLIENT_SECRET?: string;
  readonly CTRADER_ACCESS_TOKEN?: string;
  readonly CTRADER_ACCOUNT_ID?: string;
  /** Write API token for the crackedalert token broker. */
  readonly ALERT_API_TOKEN?: string;
}

/** What the DO gets from the runtime. */
export interface DurableObjectScope {
  readonly storage: {
    setAlarm(time: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
}

interface GatewaySocket {
  accept(): void;
  send(data: string): void;
  close(): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: () => void): void;
  addEventListener(type: "error", listener: () => void): void;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * Credentials straight from the Worker secrets. `accessToken` can be
 * overridden with the current token pulled from crackedalert, so a token
 * rotation does not require a Worker secret update or a new DO name.
 */
export function credentialsFromEnv(
  env: FeedWorkerEnv,
  accessToken = env.CTRADER_ACCESS_TOKEN ?? "",
): FeedCredentials {
  const accountId = Number(env.CTRADER_ACCOUNT_ID);
  return {
    clientId: env.CTRADER_CLIENT_ID ?? "",
    clientSecret: env.CTRADER_CLIENT_SECRET ?? "",
    accessToken,
    accountId: Number.isInteger(accountId) && accountId > 0 ? accountId : undefined,
  };
}

/**
 * `/opencharts/foo` → `/foo`; the exact prefix → `/`; anything else → null.
 * The built app references its assets with the prefix, so it is stripped here
 * rather than baked out of the build.
 */
export function stripAppPrefix(pathname: string, prefix = "/opencharts"): string | null {
  if (pathname === prefix) return "/";
  if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  return null;
}

/** `?limit=&fromMs=&toMs=` — an error string for anything the hub would reject. */
export function optionalNumber(params: URLSearchParams, name: string): number | undefined | string {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return `"${name}" must be a number`;
  return parsed;
}

/** Validate a candles query the way the local bridge does. Null means: serve it. */
export function candlesQueryError(params: URLSearchParams): string | null {
  const symbol = params.get("symbol")?.trim() ?? "";
  if (symbol === "") return '"symbol" is required';
  const timeframe = params.get("timeframe") ?? "";
  if (!Object.hasOwn(PERIODS, timeframe)) {
    return `"timeframe" must be one of ${Object.keys(PERIODS).join(", ")}`;
  }
  const limit = optionalNumber(params, "limit");
  if (typeof limit === "string") return limit;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    return '"limit" must be a positive whole number';
  }
  const fromMs = optionalNumber(params, "fromMs");
  if (typeof fromMs === "string") return fromMs;
  const toMs = optionalNumber(params, "toMs");
  if (typeof toMs === "string") return toMs;
  return null;
}

/**
 * A Workers client WebSocket: opened by upgrading a fetch, presented as the
 * plain socket the hub expects. cTrader speaks JSON text frames only.
 */
async function openGateway(host: UplinkHost): Promise<UplinkSocket> {
  // Workers upgrade an https:// request; the hub's hosts are wss://.
  const url = UPLINK_HOSTS[host].replace(/^wss:/, "https:");
  const upgraded = await fetch(url, { headers: { Upgrade: "websocket" } });
  const ws = (upgraded as Response & { webSocket?: GatewaySocket | null }).webSocket;
  if (!ws) throw new Error(`the gateway did not upgrade (${upgraded.status})`);
  ws.accept();

  // The 101 reply IS the open, and it can precede the hub's handler being
  // attached (the runtime's own open event is not reliably delivered after
  // this point), so the hub's onopen is synthesized on assignment instead of
  // wired to an event.
  let closed = false;
  let onopen: (() => void) | null = null;
  let onmessage: ((data: string) => void) | null = null;
  let onclose: (() => void) | null = null;
  let onerror: ((message: string) => void) | null = null;
  ws.addEventListener("message", (event) => {
    if (typeof event.data === "string") onmessage?.(event.data);
  });
  ws.addEventListener("close", () => {
    closed = true;
    onclose?.();
  });
  // Workers sockets report failure by closing; error events may never fire.
  ws.addEventListener("error", () => onerror?.("websocket error"));
  return {
    send(data: string): void {
      ws.send(data);
    },
    close(): void {
      closed = true;
      try {
        ws.close();
      } catch {
        // Already closing or closed; the hub learns that from onclose.
      }
    },
    set onopen(handler: (() => void) | null) {
      onopen = handler;
      if (handler !== null) {
        queueMicrotask(() => {
          if (!closed) onopen?.();
        });
      }
    },
    set onmessage(handler: ((data: string) => void) | null) {
      onmessage = handler;
    },
    set onclose(handler: (() => void) | null) {
      onclose = handler;
    },
    set onerror(handler: ((message: string) => void) | null) {
      onerror = handler;
    },
  };
}

export class CTraderFeed {
  private hub: FeedHub | null = null;
  private startedAt = 0;
  private readers = 0;
  private credentialsKey = "";
  private accessToken = "";
  private brokerToken: string | null = null;
  private brokerFetchedAt = 0;
  private brokerPending: Promise<string | null> | null = null;
  private tokenSource: "broker" | "secret" = "secret";

  constructor(
    private readonly state: DurableObjectScope,
    private readonly env: FeedWorkerEnv,
  ) {
    this.accessToken = env.CTRADER_ACCESS_TOKEN ?? "";
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      if (route === "GET /api/ctrader/stream") return this.stream(request);
      if (request.method === "OPTIONS") return new Response(null, { status: 204 });

      if (route === "GET /api/ctrader/health") {
        const hub = await this.readyHub();
        return json({
          ok: hub.snapshot().state === "connected",
          runtime: "workers",
          tokenSource: this.tokenSource,
          ...hub.snapshot(),
          uptimeSec: Math.round((Date.now() - this.startedAt) / 1_000),
        });
      }
      if (url.pathname === "/api/ctrader" || url.pathname === "/api/ctrader/") {
        return json({
          name: "OpenCharts cTrader price feed",
          note: "Market data only: this feed cannot place, change or close orders.",
          endpoints: [
            "GET /api/ctrader/stream",
            "GET /api/ctrader/symbols",
            "GET /api/ctrader/candles?symbol=&timeframe=&limit=&fromMs=&toMs=",
            "POST /api/ctrader/subscribe",
            "GET /api/ctrader/health",
          ],
        });
      }
      if (route === "GET /api/ctrader/symbols") {
        const hub = await this.readyHub();
        return json({ symbols: await hub.symbols() });
      }
      if (route === "GET /api/ctrader/candles") {
        const problem = candlesQueryError(url.searchParams);
        if (problem) return json({ error: problem }, 400);
        const query: CandlesQuery = {
          symbol: url.searchParams.get("symbol")?.trim() ?? "",
          timeframe: url.searchParams.get("timeframe") ?? "",
        };
        const limit = optionalNumber(url.searchParams, "limit");
        if (typeof limit === "number") query.limit = limit;
        const fromMs = optionalNumber(url.searchParams, "fromMs");
        if (typeof fromMs === "number") query.fromMs = fromMs;
        const toMs = optionalNumber(url.searchParams, "toMs");
        if (typeof toMs === "number") query.toMs = toMs;
        return json({ candles: await (await this.readyHub()).candles(query) });
      }
      if (route === "POST /api/ctrader/subscribe") {
        let body: unknown;
        try {
          const text = await request.text();
          if (text.length > MAX_BODY_CHARS) return json({ error: "request body is too large" }, 400);
          body = JSON.parse(text || "{}");
        } catch (error) {
          return json({ error: `body is not JSON: ${describe(error)}` }, 400);
        }
        const symbols = Array.isArray((body as { symbols?: unknown })?.symbols)
          ? ((body as { symbols: unknown[] }).symbols as unknown[]).filter(
              (name): name is string => typeof name === "string",
            )
          : [];
        return json({ watched: await (await this.readyHub()).watch(symbols) });
      }
      if (url.pathname.startsWith("/api/ctrader")) {
        return json({ error: `No such endpoint: ${url.pathname}` }, 404);
      }
      return json({ error: "Not found" }, 404);
    } catch (error) {
      // The hub's messages are written for the browser and never carry credentials.
      return json({ error: describe(error) }, 503);
    }
  }

  /** No stream has been open for a while: let the cTrader session go. */
  async alarm(): Promise<void> {
    if (this.readers === 0) this.hub?.stop();
  }

  /** The hub, started: every API request is taken as a sign of life. */
  private async readyHub(): Promise<FeedHub> {
    const hub = await this.ensureHub();
    hub.start();
    return hub;
  }

  private async ensureHub(): Promise<FeedHub> {
    const refused = this.hub?.snapshot().state === "refused";
    const brokerToken = await this.brokerAccessToken(refused);
    const accessToken = brokerToken ?? this.env.CTRADER_ACCESS_TOKEN ?? "";
    this.accessToken = accessToken;
    this.tokenSource = brokerToken ? "broker" : "secret";
    // A live broker token can change under us. Drop the old hub so the next
    // connection uses the fresh token instead of waiting for an expiry.
    if (this.hub && this.credentialsKey !== accessToken) {
      this.hub.stop();
      this.hub = null;
    }
    if (this.hub) return this.hub;
    this.credentialsKey = accessToken;
    this.startedAt = Date.now();
    const options: FeedHubOptions = {
      getCredentials: () => credentialsFromEnv(this.env, this.accessToken),
      openUplink: (host) => openGateway(host),
      priority: [...PRIORITY],
      log: (line) => console.log(`[ctrader-feed] ${line}`),
    };
    this.hub = new FeedHub(options);
    return this.hub;
  }

  /**
   * Pull the bot's current access token from crackedalert. Cached for five
   * minutes normally; a refused session forces a retry at most every 15s.
   * Any failure falls back to the existing Worker secret, so a flaky broker
   * can never take the feed down by itself.
   */
  private async brokerAccessToken(force: boolean): Promise<string | null> {
    if (!this.env.ALERT_API_TOKEN) return null;
    const age = Date.now() - this.brokerFetchedAt;
    if (this.brokerToken && age < (force ? TOKEN_BROKER_RETRY_MS : TOKEN_BROKER_CACHE_MS)) {
      return this.brokerToken;
    }
    if (this.brokerPending) return this.brokerPending;
    this.brokerPending = (async (): Promise<string | null> => {
      try {
        const response = await fetch(TOKEN_BROKER_URL, {
          headers: { "x-alert-api-token": this.env.ALERT_API_TOKEN ?? "" },
        });
        if (!response.ok) return this.brokerToken;
        const body = (await response.json()) as { accessToken?: unknown };
        if (typeof body.accessToken === "string" && body.accessToken.trim()) {
          this.brokerToken = body.accessToken.trim();
          this.brokerFetchedAt = Date.now();
          return this.brokerToken;
        }
      } catch {
        // Keep the last good token; the Worker secret remains the fallback.
      }
      return this.brokerToken;
    })().finally(() => {
      this.brokerPending = null;
    });
    return this.brokerPending;
  }

  /**
   * Server-sent events: the hub's status first, then its events, with comment
   * keep-alives so no proxy in between idles the stream closed.
   */
  private async stream(request: Request): Promise<Response> {
    const hub = await this.readyHub();
    this.readers += 1;
    void this.state.storage.deleteAlarm().catch(() => {});

    let done = false;
    let teardown: (() => void) | null = null;
    const finish = (): void => {
      if (done) return;
      done = true;
      teardown?.();
      this.readerLeft();
    };

    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        let off: (() => void) | null = null;
        let keepAlive: Timer | null = null;
        const cleanup = (): void => {
          off?.();
          off = null;
          if (keepAlive !== null) clearInterval(keepAlive);
          keepAlive = null;
        };
        teardown = cleanup;

        const write = (text: string): void => {
          if (done) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            // The reader is gone; finish() stops the rest.
            finish();
          }
        };
        const close = (): void => {
          cleanup();
          finish();
          try {
            controller.close();
          } catch {
            // Already closed by the runtime.
          }
        };

        request.signal.addEventListener("abort", close);
        write("retry: 2000\n\n");
        write(`data: ${JSON.stringify(hub.status)}\n\n`);
        off = hub.onEvent((event) => write(`data: ${JSON.stringify(event)}\n\n`));
        keepAlive = setInterval(() => write(": keep-alive\n\n"), KEEPALIVE_MS);
      },
      cancel: () => finish(),
    });
    return new Response(body, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }

  private readerLeft(): void {
    this.readers = Math.max(0, this.readers - 1);
    if (this.readers === 0) {
      void this.state.storage.setAlarm(Date.now() + IDLE_STOP_MS).catch(() => {});
    }
  }
}
