import type {
  CandleRequest,
  ConnectionState,
  MarketDataSource,
  MarketEvent,
  OpenChartsAdapter,
  Quote,
  Unsubscribe,
} from "../../src/adapter/types.ts";
import { safeStorage } from "../../src/lib/safe-storage.ts";
import type { Candle, Symbol } from "../../src/services/schemas.ts";
import type { FeedCandle, FeedEvent, FeedSymbol, FeedStatus } from "./feed-core.ts";

/**
 * A price-only OpenCharts adapter for cTrader.
 *
 * It talks to a bridge that runs on the same machine (`feed-server.mjs`), which
 * holds the cTrader credentials and the connection to the Open API. The browser
 * only ever receives prices: the bridge has no way to place an order, and this
 * adapter implements no `trading` gateway, so the terminal runs as a read-only
 * chart and refuses every order call.
 *
 * History comes over HTTP; live prices arrive on one server-sent-events stream,
 * which the browser reconnects on its own. In development both go through the
 * dev server's `/api` proxy, so nothing needs configuring; set
 * `VITE_CTRADER_FEED_URL` for a build that has no proxy.
 *
 * Two details worth copying:
 *   - The bridge's status, not the stream's, is the connection state. An open
 *     stream only means the bridge is running; cTrader may still be refusing
 *     the token.
 *   - `EventSource` retries a dropped stream itself but gives up on a refused
 *     one — a bridge that is not running yet — so that case is retried here.
 */

const BASE_PATH = "/api/ctrader";
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 10_000;
const INTEREST_DEBOUNCE_MS = 500;

/** `EventSource.CLOSED`: the browser will not retry a stream that ended this way. */
const CLOSED = 2;

/**
 * OpenCharts timeframes this adapter serves. A test keeps it in step with the
 * bridge's period table.
 */
const TIMEFRAMES = new Set(["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]);

const MAJOR_CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"]);

/**
 * cTrader does not publish an instrument class in the symbol list, so the
 * watchlist's grouping is a best guess from the name. It is a display label
 * only; anything unrecognised is filed under CFD.
 */
export function guessCategory(name: string): "FX" | "METALS" | "CRYPTO" | "CFD" {
  const upper = name.toUpperCase();
  if (/^(XAU|XAG|XPT|XPD)/.test(upper)) return "METALS";
  if (/^(BTC|ETH|SOL|XRP|ADA|DOGE|LTC|BNB|LINK|AVAX|DOT|UNI|ATOM|XLM|TRX)/.test(upper)) {
    return "CRYPTO";
  }
  if (upper.length === 6 && MAJOR_CURRENCIES.has(upper.slice(0, 3)) && MAJOR_CURRENCIES.has(upper.slice(3))) {
    return "FX";
  }
  return "CFD";
}

/** The slice of `EventSource` the source needs, so tests can supply one. */
export interface EventSourceLike {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

export interface CTraderAdapterOptions {
  /**
   * Where the bridge listens. Empty means this origin, which is the dev
   * server's proxy in development.
   */
  baseUrl?: string;
  /** Injected in tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected in tests; defaults to the browser's EventSource. */
  eventSourceFactory?: (url: string) => EventSourceLike;
}

export function createCTraderMarketData(options: CTraderAdapterOptions = {}): MarketDataSource {
  const base = (options.baseUrl ?? "").replace(/\/+$/, "");
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  const handlers = new Set<(event: MarketEvent) => void>();
  const stateListeners = new Set<(state: ConnectionState) => void>();
  const quotes = new Map<string, Quote>();
  const interest = new Set<string>();

  let state: ConnectionState = "disconnected";
  let source: EventSourceLike | null = null;
  let stopped = true; // no retries until connect() is called
  let everConnected = false;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let interestTimer: ReturnType<typeof setTimeout> | null = null;
  let symbolsRequest: Promise<Symbol[]> | null = null;
  let lastComplaint: string | null = null;

  const setState = (next: ConnectionState): void => {
    if (state === next) return;
    state = next;
    for (const listener of [...stateListeners]) {
      try {
        listener(next);
      } catch (err) {
        console.error("[ctrader] connection listener threw", err);
      }
    }
  };

  const emit = (event: MarketEvent): void => {
    for (const handler of [...handlers]) {
      try {
        handler(event);
      } catch (err) {
        console.error("[ctrader] subscriber threw", err);
      }
    }
  };

  /** Report each distinct refusal once; the bridge repeats it every minute. */
  const complain = (detail: string | null): void => {
    if (detail === lastComplaint) return;
    lastComplaint = detail;
    if (detail !== null) console.error(`[ctrader] bridge: ${detail}`);
  };

  const where = (): string => base || (typeof window === "undefined" ? "" : window.location.origin);

  const getJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
    let response: Response;
    try {
      response = await doFetch(`${base}${BASE_PATH}${path}`, init);
    } catch (err) {
      const reason = err instanceof Error && err.message ? ` (${err.message})` : "";
      throw new Error(
        `Cannot reach the cTrader bridge${where() ? ` at ${where()}` : ""}${reason}. ` +
          "Start it with: npm run feed:ctrader",
      );
    }
    if (!response.ok) {
      let reason = `HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) reason = body.error;
      } catch {
        // No JSON body: not the bridge answering. That is what a dev-server
        // proxy reports when nothing is listening behind it.
        reason += " — is the bridge running? Start it with: npm run feed:ctrader";
      }
      throw new Error(`cTrader bridge: ${reason}`);
    }
    return (await response.json()) as T;
  };

  const scheduleRetry = (): void => {
    const delay = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** retries);
    retries += 1;
    setState("reconnecting");
    retryTimer = setTimeout(open, delay);
  };

  const onStatus = (status: FeedStatus): void => {
    switch (status.state) {
      case "connected":
        everConnected = true;
        retries = 0;
        complain(null);
        setState("connected");
        return;
      case "connecting":
        setState(everConnected ? "reconnecting" : "connecting");
        return;
      case "reconnecting":
        setState("reconnecting");
        return;
      default: // refused, or stopped: the bridge will say when that changes
        complain(status.detail ?? status.state);
        setState("disconnected");
    }
  };

  const onEvent = (raw: unknown): void => {
    const event = raw as FeedEvent;
    if (event?.type === "tick" && typeof event.symbol === "string") {
      if (![event.bid, event.ask, event.timestamp].every(Number.isFinite)) return;
      quotes.set(event.symbol, { symbol: event.symbol, bid: event.bid, ask: event.ask, timestamp: event.timestamp });
      emit({
        type: "tick",
        symbol: event.symbol,
        bid: event.bid,
        ask: event.ask,
        timestamp: event.timestamp,
        ...(typeof event.quotedAt === "number" ? { quotedAt: event.quotedAt } : {}),
        ...(event.timeShifts ? { timeShifts: event.timeShifts } : {}),
      });
    } else if (event?.type === "status") {
      onStatus(event);
    }
  };

  function open(): void {
    if (source) return;
    setState(everConnected ? "reconnecting" : "connecting");
    const factory =
      options.eventSourceFactory ??
      ((url: string): EventSourceLike => {
        if (typeof globalThis.EventSource === "undefined") {
          throw new Error("This browser does not support server-sent events.");
        }
        return new globalThis.EventSource(url) as unknown as EventSourceLike;
      });
    let stream: EventSourceLike;
    try {
      stream = factory(`${base}${BASE_PATH}/stream`);
    } catch (err) {
      complain(err instanceof Error ? err.message : String(err));
      setState("disconnected");
      return;
    }
    source = stream;
    // The bridge announces the real link state in its first event.
    stream.onopen = () => {
      retries = 0;
    };
    stream.onmessage = (message) => {
      try {
        onEvent(JSON.parse(message.data));
      } catch {
        // A malformed frame is not worth tearing the stream down for.
      }
    };
    stream.onerror = () => {
      if (stream.readyState !== CLOSED) {
        // Dropped: EventSource reconnects by itself.
        setState("reconnecting");
        return;
      }
      // Refused, which is what a bridge that is not running looks like.
      source = null;
      if (stopped) {
        setState("disconnected");
        return;
      }
      scheduleRetry();
    };
  }

  return {
    getSymbols: () => {
      // Cache the list, never a failure: the terminal's Retry must be able to
      // ask again once the bridge is up.
      symbolsRequest ??= getJson<{ symbols: FeedSymbol[] }>("/symbols")
        .then((body) => body.symbols.map(toSymbol))
        .catch((error: unknown) => {
          symbolsRequest = null;
          throw error;
        });
      return symbolsRequest;
    },

    getCandles: async (request: CandleRequest): Promise<Candle[]> => {
      const query = buildCandlesQuery(request);
      if (!query) return [];
      const body = await getJson<{ candles: FeedCandle[] }>(`/${query}`);
      return sanitizeCandles(body.candles);
    },

    getQuote: (symbol: string) => Promise.resolve(quotes.get(symbol) ?? null),

    subscribe: (handler: (event: MarketEvent) => void): Unsubscribe => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },

    connect: () => {
      stopped = false;
      open();
    },

    disconnect: () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (interestTimer) clearTimeout(interestTimer);
      retryTimer = null;
      interestTimer = null;
      source?.close();
      source = null;
      setState("disconnected");
    },

    getConnectionState: () => state,

    onConnectionChange: (listener) => {
      stateListeners.add(listener);
      listener(state);
      return () => {
        stateListeners.delete(listener);
      };
    },

    // The terminal does not call this yet; it is how a host would ask for
    // prices on more symbols than it charts.
    setSymbolInterest: (symbols: string[]) => {
      for (const symbol of symbols) interest.add(symbol);
      if (interestTimer) clearTimeout(interestTimer);
      interestTimer = setTimeout(() => {
        interestTimer = null;
        const wanted = [...interest];
        interest.clear();
        if (wanted.length === 0) return;
        void getJson<{ watched: string[] }>("/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ symbols: wanted }),
        }).catch((err: unknown) => console.warn("[ctrader] could not widen price subscriptions", err));
      }, INTEREST_DEBOUNCE_MS);
    },
  };
}

/**
 * OpenCharts request → the bridge's candles query, without the base path.
 * Null for a timeframe the bridge cannot serve.
 */
export function buildCandlesQuery(request: CandleRequest): string | null {
  if (!TIMEFRAMES.has(request.timeframe)) return null;
  const params = new URLSearchParams({ symbol: request.symbol, timeframe: request.timeframe });
  if (request.limit !== undefined) params.set("limit", String(Math.floor(request.limit)));
  if (request.fromMs !== undefined) params.set("fromMs", String(Math.floor(request.fromMs)));
  if (request.toMs !== undefined) params.set("toMs", String(Math.floor(request.toMs)));
  return `candles?${params.toString()}`;
}

/** The same, as a path on this origin. */
export function buildCandlesPath(request: CandleRequest): string | null {
  const query = buildCandlesQuery(request);
  return query === null ? null : `${BASE_PATH}/${query}`;
}

/** The same, as the URL the browser requests. */
export function buildCandlesUrl(request: CandleRequest, baseUrl = ""): string | null {
  const path = buildCandlesPath(request);
  return path === null ? null : `${baseUrl}${path}`;
}

function toSymbol(feed: FeedSymbol): Symbol {
  const tickSize = 10 ** -feed.digits;
  return {
    id: feed.name,
    name: feed.name,
    displayName: feed.description,
    category: guessCategory(feed.name),
    contractSize: feed.contractSize > 0 ? feed.contractSize : 1,
    tickSize,
    tickValue: tickSize,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  };
}

/** The chart needs finite numbers and strictly rising times; enforce both here. */
export function sanitizeCandles(candles: readonly FeedCandle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const raw of candles) {
    if (![raw.time, raw.open, raw.high, raw.low, raw.close, raw.volume].every(Number.isFinite)) continue;
    byTime.set(raw.time, {
      time: raw.time,
      open: raw.open,
      high: raw.high,
      low: raw.low,
      close: raw.close,
      volume: raw.volume,
    });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * cTrader prices, and nothing else. With no `trading` gateway the terminal is
 * a read-only chart and rejects order calls with a clear reason. Drawings,
 * templates and journal entries stay in this browser's localStorage, as they
 * do in the demo.
 */
export function createCTraderAdapter(options: CTraderAdapterOptions = {}): OpenChartsAdapter {
  return {
    name: "ctrader",
    marketData: createCTraderMarketData(options),
    storage: {
      get: (key: string) => safeStorage.getItem(key),
      set: (key: string, value: string) => {
        safeStorage.setItem(key, value);
      },
      remove: (key: string) => {
        safeStorage.removeItem(key);
      },
    },
  };
}

/** What the hosted app needs: the adapter, pointed at the configured bridge. */
export function createConfiguredCTraderAdapter(): OpenChartsAdapter {
  return createCTraderAdapter({ baseUrl: import.meta.env.VITE_CTRADER_FEED_URL ?? "" });
}
