import { afterEach, describe, expect, it, vi } from "vitest";
import { createDemoAdapter } from "@/adapter/demo";
import { setAdapter } from "@/adapter/registry";
import {
  buildCandlesPath,
  buildCandlesUrl,
  createCTraderAdapter,
  createCTraderMarketData,
  createConfiguredCTraderAdapter,
  guessCategory,
  sanitizeCandles,
  type EventSourceLike,
} from "../../examples/ctrader-adapter/ctrader-adapter";
import { PERIODS } from "../../examples/ctrader-adapter/feed-core";

/** Stands in for the browser's EventSource, with the three ways a stream can end up. */
class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = [];

  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.readyState = 2;
  }

  /** The stream is open; the bridge has not said anything yet. */
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  emit(event: unknown): void {
    this.readyState = 1;
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  /** Dropped: the browser reconnects this by itself. */
  drop(): void {
    this.readyState = 0;
    this.onerror?.();
  }

  /** Refused, which is what a bridge that is not running looks like. */
  refuse(): void {
    this.readyState = 2;
    this.onerror?.();
  }
}

const lastStream = (): FakeEventSource => FakeEventSource.instances.at(-1)!;

function reply(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function makeSource(options: { fetchImpl?: typeof fetch; baseUrl?: string } = {}) {
  return createCTraderMarketData({
    baseUrl: options.baseUrl ?? "",
    fetchImpl: options.fetchImpl ?? vi.fn(),
    eventSourceFactory: (url) => new FakeEventSource(url),
  });
}

const SYMBOLS = [
  { name: "XAUUSD", description: "Gold vs US Dollar", digits: 2, contractSize: 100 },
  { name: "EURUSD", description: null, digits: 5, contractSize: 100_000 },
];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  FakeEventSource.instances = [];
  setAdapter(createDemoAdapter());
});

describe("timeframes and request paths", () => {
  it("serves exactly the periods the bridge can", () => {
    for (const timeframe of Object.keys(PERIODS)) {
      expect(buildCandlesPath({ symbol: "XAUUSD", timeframe })).toContain(`timeframe=${timeframe}`);
    }
    expect(buildCandlesPath({ symbol: "XAUUSD", timeframe: "2h" })).toBeNull();
  });

  it("passes the count and the paging window through", () => {
    expect(buildCandlesPath({ symbol: "XAUUSD", timeframe: "15m", limit: 300, fromMs: 1_000, toMs: 2_000 })).toBe(
      "/api/ctrader/candles?symbol=XAUUSD&timeframe=15m&limit=300&fromMs=1000&toMs=2000",
    );
    expect(buildCandlesPath({ symbol: "XAUUSD", timeframe: "15m" })).not.toContain("limit");
  });

  it("does not ask the bridge for a timeframe it cannot serve", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const source = makeSource({ fetchImpl });

    expect(await source.getCandles({ symbol: "XAUUSD", timeframe: "2h" })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("prefixes the bridge's address", () => {
    expect(buildCandlesUrl({ symbol: "XAUUSD", timeframe: "1h" }, "http://127.0.0.1:4000")).toBe(
      "http://127.0.0.1:4000/api/ctrader/candles?symbol=XAUUSD&timeframe=1h",
    );
  });

  it("streams from this origin unless told otherwise, and tolerates a trailing slash", () => {
    makeSource().connect?.();
    makeSource({ baseUrl: "http://127.0.0.1:4000/" }).connect?.();

    expect(FakeEventSource.instances.map((stream) => stream.url)).toEqual([
      "/api/ctrader/stream",
      "http://127.0.0.1:4000/api/ctrader/stream",
    ]);
  });

  it("reads the bridge's address from VITE_CTRADER_FEED_URL", () => {
    vi.stubEnv("VITE_CTRADER_FEED_URL", "http://127.0.0.1:4000");
    vi.stubGlobal("EventSource", FakeEventSource);

    createConfiguredCTraderAdapter().marketData.connect?.();

    expect(lastStream().url).toBe("http://127.0.0.1:4000/api/ctrader/stream");
  });
});

describe("guessCategory", () => {
  it("files instruments by name, and calls everything else a CFD", () => {
    expect(guessCategory("XAUUSD")).toBe("METALS");
    expect(guessCategory("xagusd")).toBe("METALS");
    expect(guessCategory("BTCUSD")).toBe("CRYPTO");
    expect(guessCategory("EURUSD")).toBe("FX");
    expect(guessCategory("usdjpy")).toBe("FX");
    expect(guessCategory("US30")).toBe("CFD");
    expect(guessCategory("EURAUD")).toBe("FX");
    expect(guessCategory("AUDXAG")).toBe("CFD");
  });
});

describe("sanitizeCandles", () => {
  it("keeps only complete bars, in time order, one per time", () => {
    const good = { time: 60, open: 2, high: 3, low: 1, close: 2.5, volume: 7 };
    expect(
      sanitizeCandles([
        { time: 120, open: 2.5, high: 3.5, low: 2, close: 3, volume: 4 },
        { time: 60, open: Number.NaN, high: 3, low: 1, close: 2, volume: 1 },
        { ...good, time: 0 },
        good,
        { time: 60, open: 2, high: 4, low: 1, close: 2.5, volume: 9 },
      ]),
    ).toEqual([
      { ...good, time: 0 },
      { time: 60, open: 2, high: 4, low: 1, close: 2.5, volume: 9 },
      { time: 120, open: 2.5, high: 3.5, low: 2, close: 3, volume: 4 },
    ]);
  });
});

describe("createCTraderMarketData", () => {
  it("maps the bridge's symbols, taking the tick size from the quoting digits, and asks once", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ symbols: SYMBOLS })) as unknown as typeof fetch;
    const source = makeSource({ fetchImpl });

    const symbols = await source.getSymbols();
    await source.getSymbols();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/api/ctrader/symbols", undefined);
    expect(symbols).toEqual([
      expect.objectContaining({
        id: "XAUUSD",
        name: "XAUUSD",
        displayName: "Gold vs US Dollar",
        category: "METALS",
        tickSize: 0.01,
        contractSize: 100,
        isActive: true,
      }),
      expect.objectContaining({ name: "EURUSD", displayName: null, category: "FX", tickSize: 0.000_01 }),
    ]);
  });

  it("asks again after a failed attempt, so the terminal's Retry can recover", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    vi.mocked(fetchImpl)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(reply({ symbols: SYMBOLS }));
    const source = makeSource({ fetchImpl });

    await expect(source.getSymbols()).rejects.toThrow(/Cannot reach the cTrader bridge/);
    expect((await source.getSymbols()).map((symbol) => symbol.name)).toEqual(["XAUUSD", "EURUSD"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns the bridge's history", async () => {
    const candle = { time: 1_700_000_040, open: 2_649.5, high: 2_650, low: 2_649, close: 2_649.9, volume: 12 };
    const fetchImpl = vi.fn().mockResolvedValue(reply({ candles: [candle] })) as unknown as typeof fetch;
    const source = makeSource({ fetchImpl });

    expect(await source.getCandles({ symbol: "XAUUSD", timeframe: "5m" })).toEqual([candle]);
    expect(fetchImpl).toHaveBeenCalledWith("/api/ctrader/candles?symbol=XAUUSD&timeframe=5m", undefined);
  });

  it("passes on the bridge's own reason when it cannot answer", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      reply({ error: "the cTrader link is refused — access token refused" }, 503),
    ) as unknown as typeof fetch;

    await expect(makeSource({ fetchImpl }).getSymbols()).rejects.toThrow(/access token refused/);
  });

  it("explains when nothing is answering behind the proxy", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      reply({ error: "never read" }, 500),
    ) as unknown as typeof fetch;
    vi.mocked(fetchImpl).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    } as unknown as Response);

    await expect(makeSource({ fetchImpl }).getSymbols()).rejects.toThrow(/is the bridge running.*npm run feed:ctrader/);
  });

  it("explains when the request cannot be made at all", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as unknown as typeof fetch;

    await expect(makeSource({ fetchImpl }).getSymbols()).rejects.toThrow(
      /Cannot reach the cTrader bridge.*Failed to fetch.*npm run feed:ctrader/,
    );
  });

  it("streams ticks and primes quotes from them", async () => {
    const source = makeSource();
    const seen: unknown[] = [];
    const unsubscribe = source.subscribe((event) => seen.push(event));

    source.connect?.();
    lastStream().open();
    lastStream().emit({ type: "status", state: "connected", environment: "demo" });
    expect(await source.getQuote?.("XAUUSD")).toBeNull();

    const tick = { type: "tick", symbol: "XAUUSD", bid: 2_649.9, ask: 2_650.1, timestamp: 1_730_000_000_000 };
    lastStream().emit(tick);
    lastStream().emit({ type: "tick", symbol: "EURUSD", bid: 1.08, ask: Number.NaN, timestamp: 1 });
    lastStream().emit({ type: "keep-alive" });
    lastStream().onmessage?.({ data: "not json" });

    expect(seen).toEqual([tick]);
    expect(await source.getQuote?.("XAUUSD")).toEqual({ symbol: "XAUUSD", bid: 2_649.9, ask: 2_650.1, timestamp: 1_730_000_000_000 });

    unsubscribe();
    lastStream().emit({ ...tick, bid: 1, ask: 2 });
    expect(seen).toHaveLength(1);
  });

  it("forwards the quote's own time and per-timeframe shifts", () => {
    const source = makeSource();
    const seen: unknown[] = [];
    const unsubscribe = source.subscribe((event) => seen.push(event));

    source.connect?.();
    lastStream().open();
    const tick = {
      type: "tick",
      symbol: "XAUUSD",
      bid: 2_649.9,
      ask: 2_650.1,
      timestamp: 1_730_000_000_000,
      quotedAt: 1_730_007_200_000,
      timeShifts: { "4h": -7_200_000, "15m": 0 },
    };
    lastStream().emit(tick);

    expect(seen).toEqual([tick]);
    unsubscribe();
  });

  it("tracks the bridge's link, not the stream's", () => {
    const source = makeSource();
    const states: string[] = [];
    source.onConnectionChange?.((state) => states.push(state));

    source.connect?.();
    lastStream().open();
    lastStream().emit({ type: "status", state: "connected" });
    lastStream().emit({ type: "status", state: "reconnecting", detail: "connection lost" });
    lastStream().emit({ type: "status", state: "connected", resync: true });

    expect(states).toEqual(["disconnected", "connecting", "connected", "reconnecting", "connected"]);
    expect(source.getConnectionState?.()).toBe("connected");
  });

  it("calls a refused token offline, and says why once", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const source = makeSource();
    const states: string[] = [];
    source.onConnectionChange?.((state) => states.push(state));

    source.connect?.();
    lastStream().emit({ type: "status", state: "refused", detail: "access token refused" });
    lastStream().emit({ type: "status", state: "refused", detail: "access token refused" });

    expect(states).toEqual(["disconnected", "connecting", "disconnected"]);
    expect(source.getConnectionState?.()).toBe("disconnected");
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith("[ctrader] bridge: access token refused");
  });

  it("treats a dropped stream as reconnecting until the bridge reports back", () => {
    const source = makeSource();
    const states: string[] = [];
    source.onConnectionChange?.((state) => states.push(state));

    source.connect?.();
    lastStream().emit({ type: "status", state: "connected" });
    lastStream().drop();
    lastStream().emit({ type: "status", state: "connected", resync: true });

    expect(states).toEqual(["disconnected", "connecting", "connected", "reconnecting", "connected"]);
  });

  it("retries by itself when the stream is refused, backing off", async () => {
    vi.useFakeTimers();
    const source = makeSource();
    source.connect?.();
    expect(FakeEventSource.instances).toHaveLength(1);

    lastStream().refuse();
    expect(source.getConnectionState?.()).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeEventSource.instances).toHaveLength(2);

    lastStream().refuse();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(FakeEventSource.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.instances).toHaveLength(3);
  });

  it("stops retrying once disconnected", async () => {
    vi.useFakeTimers();
    const source = makeSource();
    source.connect?.();
    lastStream().refuse();

    source.disconnect?.();
    const opened = FakeEventSource.instances.length;
    await vi.advanceTimersByTimeAsync(60_000);

    expect(FakeEventSource.instances).toHaveLength(opened);
    expect(source.getConnectionState?.()).toBe("disconnected");
  });

  it("closes the stream when disconnected", () => {
    const source = makeSource();
    source.connect?.();
    const stream = lastStream();

    source.disconnect?.();

    expect(stream.readyState).toBe(2);
    expect(source.getConnectionState?.()).toBe("disconnected");
  });
});

describe("createCTraderAdapter", () => {
  it("is a read-only chart: no trading gateway, so every order call is refused", async () => {
    const adapter = createCTraderAdapter({ eventSourceFactory: (url) => new FakeEventSource(url) });
    expect(adapter.name).toBe("ctrader");
    expect(adapter.trading).toBeUndefined();
    setAdapter(adapter);

    const { api } = await import("@/services/api");
    await expect(
      api.placeOrder({ accountId: "00000000-0000-4000-8000-000000000000", symbol: "XAUUSD", side: "BUY", type: "MARKET", quantity: 0.01 }),
    ).rejects.toThrow(/trading is not available/i);
    await expect(api.getMyAccounts()).rejects.toThrow(/trading is not available/i);
  });

  it("keeps drawings, templates and journal entries in this browser", async () => {
    const storage = createCTraderAdapter().storage!;
    expect(storage).toBeDefined();

    await storage.set("oc_drawings_XAUUSD", "[{}]");
    expect(await storage.get("oc_drawings_XAUUSD")).toBe("[{}]");
    await storage.remove("oc_drawings_XAUUSD");
    expect(await storage.get("oc_drawings_XAUUSD")).toBeNull();
  });
});

describe("createCTraderAdapter in the terminal", () => {
  async function charted(
    symbols: { name: string; description: string | null; digits: number }[],
    before?: string,
  ): Promise<string> {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ symbols })) as unknown as typeof fetch;
    setAdapter(createCTraderAdapter({ fetchImpl, eventSourceFactory: (url) => new FakeEventSource(url) }));

    const { useTradingStore } = await import("@/services/store");
    useTradingStore.setState({ selectedSymbol: before ?? "BTCUSD", symbols: [] });
    await useTradingStore.getState().loadSymbols();
    return useTradingStore.getState().selectedSymbol;
  }

  // The terminal starts on the demo's "BTCUSD". An adapter says what it wants
  // charted first by listing it first — this one, whatever its priority names.
  it("charts the adapter's first symbol when its list has no BTCUSD", async () => {
    expect(await charted(SYMBOLS)).toBe("XAUUSD");
  });

  it("charts the first symbol listed even when the broker offers a BTCUSD", async () => {
    expect(await charted([{ name: "XAUUSD", description: null, digits: 2 }, { name: "BTCUSD", description: null, digits: 3 }])).toBe(
      "XAUUSD",
    );
  });

  it("prefers BTC when the adapter offers it", async () => {
    expect(
      await charted([
        { name: "XAUUSD", description: null, digits: 2 },
        { name: "BTC", description: null, digits: 1 },
        { name: "EURUSD", description: null, digits: 5 },
      ]),
    ).toBe("BTC");
  });

  it("leaves alone a selection the session has already made", async () => {
    expect(await charted(SYMBOLS, "EURUSD")).toBe("EURUSD");
  });
});
