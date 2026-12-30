import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FeedHub,
  PERIODS,
  PT,
  UPLINK_ALLOWED,
  alignBarMinutes,
  decodeTrendbar,
  estimateGridOffset,
  isUplinkAllowed,
  tickShiftMs,
  type FeedEvent,
  type FeedHubOptions,
  type FeedStatus,
  type FeedTick,
} from "../../examples/ctrader-adapter/feed-core";
import {
  MOCK_ACCOUNTS,
  MOCK_CREDENTIALS,
  createMockGateway,
  type MockGateway,
  type MockGatewayOptions,
} from "../../examples/ctrader-adapter/feed-mock";

/**
 * The cTrader price bridge, driven against an in-process fake of the gateway.
 *
 * The point of these tests is the guarantee the bridge exists for: it reads
 * prices and cannot do anything else. So they look at the frames that actually
 * left the bridge, not only at what it reports.
 */

const HOUR = 60;
const DAY = 1_440;

let hub: FeedHub;
let gateway: MockGateway;
let events: FeedEvent[];

function start(options: Partial<FeedHubOptions> = {}, mock: MockGatewayOptions = {}): void {
  gateway = createMockGateway(mock);
  events = [];
  hub = new FeedHub({
    getCredentials: () => ({ ...MOCK_CREDENTIALS }),
    openUplink: gateway.connect,
    priority: ["XAUUSD"],
    spotPreviewCount: 0,
    ...options,
  });
  hub.onEvent((event) => {
    events.push(event);
  });
  hub.start();
}

/** Advance fake time until the promise settles, so every hop of the wire plays out. */
async function settles<T>(promise: Promise<T>): Promise<T> {
  let pending = true;
  const watched = promise.then(
    (value: T) => {
      pending = false;
      return value;
    },
    (error: unknown) => {
      pending = false;
      throw error;
    },
  );
  // A rejection that lands while time is still playing out must not look unhandled.
  watched.catch(() => {});
  for (let hop = 0; hop < 2_000 && pending; hop += 1) {
    await vi.advanceTimersByTimeAsync(5);
  }
  if (pending) throw new Error("it never settled");
  return watched;
}

const states = (): string[] =>
  events.filter((event): event is FeedStatus => event.type === "status").map((event) => event.state);

const ticks = (): FeedTick[] => events.filter((event): event is FeedTick => event.type === "tick");

const sentTypes = (): number[] => gateway.received.map((frame) => frame.payloadType);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  hub?.stop();
  vi.useRealTimers();
});

describe("what the bridge is allowed to send", () => {
  it("is heartbeats, authentication, symbol metadata, spot subscriptions and history — nothing more", () => {
    expect([...UPLINK_ALLOWED].sort((a, b) => a - b)).toEqual([51, 2100, 2102, 2114, 2116, 2127, 2137, 2149]);
  });

  it("excludes everything that trades, logs out or refreshes a token", () => {
    const refused = {
      newOrder: 2106,
      cancelOrder: 2108,
      amendOrder: 2109,
      amendPositionSlTp: 2110,
      closePosition: 2111,
      reconcile: 2124,
      accountLogout: 2162,
      refreshToken: 2173,
    };
    for (const [name, payloadType] of Object.entries(refused)) {
      expect(isUplinkAllowed(payloadType), name).toBe(false);
      expect(UPLINK_ALLOWED.has(payloadType), name).toBe(false);
    }
  });

  it("stays inside that list through a whole session", async () => {
    start({ spotPreviewCount: 3 });
    await settles(hub.symbols());
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "5m", limit: 20 }));
    await settles(hub.watch(["EURUSD"]));
    await vi.advanceTimersByTimeAsync(8_100); // one heartbeat

    // Authentication x3, metadata x2, one subscription, one page of history, one heartbeat.
    expect(gateway.received.length).toBeGreaterThanOrEqual(8);
    for (const frame of gateway.received) {
      expect(UPLINK_ALLOWED.has(frame.payloadType), `payload type ${frame.payloadType}`).toBe(true);
    }
    // …and each thing it is for did happen.
    expect(sentTypes()).toEqual(
      expect.arrayContaining([PT.APPLICATION_AUTH_REQ, PT.ACCOUNTS_BY_TOKEN_REQ, PT.ACCOUNT_AUTH_REQ,
        PT.SYMBOLS_LIST_REQ, PT.SYMBOL_BY_ID_REQ, PT.SUBSCRIBE_SPOTS_REQ, PT.GET_TRENDBARS_REQ, PT.HEARTBEAT]),
    );
  });

  it("sends the access token in the two authentication frames only", async () => {
    start();
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "15m", limit: 5 }));
    const carrying = gateway.received.filter((frame) =>
      JSON.stringify(frame).includes(MOCK_CREDENTIALS.accessToken),
    );
    expect(carrying.length).toBeGreaterThan(0);
    for (const frame of carrying) {
      expect([PT.ACCOUNTS_BY_TOKEN_REQ, PT.ACCOUNT_AUTH_REQ]).toContain(frame.payloadType);
    }
  });

  it("never tells the browser a credential", async () => {
    start({ spotPreviewCount: 3 });
    await settles(hub.symbols());
    await settles(hub.watch(["EURUSD"]));
    await vi.advanceTimersByTimeAsync(700);

    const told = JSON.stringify(events);
    for (const secret of Object.values(MOCK_CREDENTIALS)) expect(told).not.toContain(secret);
  });
});

describe("decodeTrendbar", () => {
  it("undoes the low-plus-deltas encoding", () => {
    expect(
      decodeTrendbar({
        volume: 57,
        period: "M5",
        low: 264_987_500,
        deltaOpen: 1_250,
        deltaClose: 2_100,
        deltaHigh: 3_000,
        utcTimestampInMinutes: 29_487_135,
      }),
    ).toEqual({
      minutes: 29_487_135,
      open: 2_649.8875,
      high: 2_649.905,
      low: 2_649.875,
      close: 2_649.896,
      volume: 57,
    });
  });

  it("reads a field the gateway leaves out as zero, and rejects a bar with no price", () => {
    expect(decodeTrendbar({ low: 1_000_000, utcTimestampInMinutes: 5 })).toEqual({
      minutes: 5,
      open: 10,
      high: 10,
      low: 10,
      close: 10,
      volume: 0,
    });
    expect(decodeTrendbar({ utcTimestampInMinutes: 5 })).toBeNull();
    expect(decodeTrendbar("nonsense")).toBeNull();
  });
});

describe("alignBarMinutes", () => {
  it("leaves a bar that already sits on the grid alone", () => {
    expect(alignBarMinutes(29_487_120, 15)).toBe(29_487_120);
  });

  it("floors a bar stamped with a later first tick", () => {
    expect(alignBarMinutes(29_487_132, 15)).toBe(29_487_120);
  });

  it("moves an offset broker grid to the nearer of the two lines", () => {
    const four = 12_286 * 240; // a 4-hour bar one hour past the grid
    expect(alignBarMinutes(four + HOUR, 240, HOUR)).toBe(four);

    const day = 29_487 * DAY; // a daily bar stamped 22:00 UTC
    expect(alignBarMinutes(day + 22 * HOUR, DAY, 22 * HOUR)).toBe(day + DAY);

    const week = 4_188 * 7 * DAY; // weekly bars, further from the line behind
    expect(alignBarMinutes(week + 94 * HOUR, 7 * DAY, 94 * HOUR)).toBe(week + 7 * DAY);
  });

  it("always lands on a grid line, whichever side the broker's grid falls", () => {
    for (const [period, offset] of [
      [240, 60],
      [240, 120],
      [240, 180],
      [DAY, 21 * HOUR],
      [DAY, 22 * HOUR],
      [7 * DAY, 93 * HOUR],
    ] as const) {
      for (let index = 100; index < 110; index += 1) {
        const label = alignBarMinutes(index * period + offset, period, offset);
        expect(label % period, `${period}m at ${offset}m`).toBe(0);
        expect(Math.abs(label - (index * period + offset))).toBeLessThanOrEqual(period / 2);
      }
    }
  });
});

describe("estimateGridOffset", () => {
  it("reads the offset regular bars share and ignores the odd first tick", () => {
    const bars = Array.from({ length: 40 }, (_, index) => ({ minutes: index * 240 + 60 }));
    bars[7] = { minutes: 7 * 240 + 65 };
    expect(estimateGridOffset(bars, 240)).toBe(60);
  });

  it("needs no estimate up to an hour, and will not guess from a handful of bars", () => {
    expect(estimateGridOffset([{ minutes: 61 }], 60)).toBe(0);
    expect(estimateGridOffset([{ minutes: 61 }], 240)).toBeNull();
  });
});

describe("tickShiftMs", () => {
  it("leaves quotes alone up to an hour", () => {
    expect(tickShiftMs([{ minutes: 29_487_121 }], 60, 0)).toBe(0);
    expect(tickShiftMs([], 240, 60)).toBeNull();
  });

  it("moves quotes exactly as far as their bar's label moved", () => {
    // 4-hour bars an hour past the grid are labelled an hour earlier; so are their ticks.
    expect(tickShiftMs([{ minutes: 12_286 * 240 + HOUR }], 240, HOUR)).toBe(-HOUR * 60_000);
    // Daily bars at 22:00 UTC are labelled at the following midnight: two hours later.
    expect(tickShiftMs([{ minutes: 29_487 * DAY + 22 * HOUR }], DAY, 22 * HOUR)).toBe(2 * HOUR * 60_000);
  });

  it("puts every shifted quote in its own bar's bucket", () => {
    for (const [period, offset] of [
      [240, 60],
      [240, 120],
      [DAY, 21 * HOUR],
      [DAY, 22 * HOUR],
      [7 * DAY, 94 * HOUR],
    ] as const) {
      const bars = Array.from({ length: 8 }, (_, index) => ({ minutes: (29_000 + index) * period + offset }));
      const shift = tickShiftMs(bars, period, offset) ?? Number.NaN;
      for (const bar of bars.slice(1)) {
        // A quote anywhere inside a bar, moved by the shift, lands on that bar's label.
        for (const minutesIn of [0, Math.floor(period / 2), period - 1]) {
          const quote = bar.minutes + minutesIn + shift / 60_000;
          expect(Math.floor(quote / period) * period, `${period}m at +${minutesIn}`).toBe(
            alignBarMinutes(bar.minutes, period, offset),
          );
        }
      }
    }
  });

  it("follows the grid the latest bars are on, not the one before a daylight-saving change", () => {
    const today = 29_487; // a day index
    const bars = [
      ...Array.from({ length: 6 }, (_, index) => ({ minutes: (today - 20 + index) * DAY + 21 * HOUR })),
      ...Array.from({ length: 5 }, (_, index) => ({ minutes: (today - 6 + index) * DAY + 22 * HOUR })),
    ];
    // Learned from the wider history, the grid was three hours short of midnight.
    expect(tickShiftMs(bars, DAY, 21 * HOUR)).toBe(2 * HOUR * 60_000);
  });
});

describe("FeedHub session", () => {
  it("authenticates, picks the demo account, and opens a price session on the demo gateway", async () => {
    start();
    await settles(hub.symbols());

    expect(hub.snapshot()).toMatchObject({
      state: "connected",
      environment: "demo",
      accountId: MOCK_ACCOUNTS[0].ctidTraderAccountId,
    });
    expect(gateway.hosts).toEqual(["demo"]);
    expect(states()).toEqual(["connecting", "connected"]);
  });

  it("announces its state to whoever is listening", async () => {
    start();
    const late: FeedStatus[] = [];
    await settles(hub.symbols());
    hub.onEvent((event) => {
      if (event.type === "status") late.push(event);
    });
    expect(hub.status.state).toBe("connected");
    expect(hub.status.environment).toBe("demo");
    expect(late).toEqual([]); // a late subscriber is caught up from `status`, not replayed
  });

  it("lists the priority symbol first, and skips what the broker switched off", async () => {
    start();
    const symbols = await settles(hub.symbols());

    expect(symbols.map((symbol) => symbol.name).slice(0, 4)).toEqual(["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"]);
    expect(symbols.map((symbol) => symbol.name)).not.toContain("OLDCALL");
    expect(symbols).toHaveLength(7);
    // As the broker defines a lot: a hundred ounces of gold, a hundred thousand euro.
    expect(symbols.find((symbol) => symbol.name === "XAUUSD")).toEqual({
      name: "XAUUSD",
      description: "Gold vs US Dollar",
      digits: 2,
      contractSize: 100,
    });
    expect(symbols.find((symbol) => symbol.name === "EURUSD")?.contractSize).toBe(100_000);
  });

  it("limits the list to the symbols asked for", async () => {
    start({ symbols: ["xauusd", "us30"] });
    const symbols = await settles(hub.symbols());
    expect(symbols.map((symbol) => symbol.name).sort()).toEqual(["US30", "XAUUSD"]);
    expect(symbols.find((symbol) => symbol.name === "US30")?.digits).toBe(1);
  });

  it("refuses a request while the token is refused, saying why", async () => {
    start({}, { rejectToken: true });
    await vi.advanceTimersByTimeAsync(100);

    expect(hub.snapshot().state).toBe("refused");
    await expect(hub.symbols()).rejects.toThrow(/access token refused.*InvalidAccessToken/);
  });

  it("says which credentials are missing instead of connecting", async () => {
    start({ getCredentials: () => ({ clientId: "", clientSecret: "", accessToken: "" }) });
    await vi.advanceTimersByTimeAsync(100);

    expect(hub.snapshot().state).toBe("refused");
    expect(hub.snapshot().detail ?? "").toMatch(/clientId, clientSecret, accessToken missing/);
    expect(gateway.hosts).toEqual([]);
  });
});

describe("FeedHub history", () => {
  it("returns bars oldest first, in seconds, and the count asked for", async () => {
    start();
    const candles = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "5m", limit: 12 }));

    expect(candles).toHaveLength(12);
    const times = candles.map((candle) => candle.time);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const candle of candles) {
      expect(candle.time).toBeLessThan(1e11);
      expect(candle.time % 300).toBe(0);
      expect(candle.high).toBeGreaterThanOrEqual(Math.max(candle.open, candle.close));
      expect(candle.low).toBeLessThanOrEqual(Math.min(candle.open, candle.close));
      expect(candle.volume).toBeGreaterThan(0);
    }
  });

  it("asks the gateway for one more bar than it wants, because the gateway returns one fewer", async () => {
    start();
    // On the live gateway a count of 1 comes back empty, so this was a blank chart.
    const single = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1m", limit: 1 }));

    expect(single).toHaveLength(1);
    const asked = gateway.received.find((frame) => frame.payloadType === PT.GET_TRENDBARS_REQ);
    expect(asked?.payload.count).toBe(2);
  });

  it("still returns at most the count asked for, never more", async () => {
    start();
    const seven = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1m", limit: 7 }));
    expect(seven).toHaveLength(7);
  });

  it("pages backwards inside the window the chart asks for", async () => {
    start();
    const toMs = Date.now();
    const all = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "5m", limit: 12, toMs }));
    const cutoff = all[8]!.time;

    const older = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "5m", limit: 8, toMs: cutoff * 1000 }));
    expect(older).toEqual(all.slice(0, 8));

    const windowed = await settles(
      hub.candles({ symbol: "XAUUSD", timeframe: "5m", limit: 12, fromMs: all[2]!.time * 1000, toMs: cutoff * 1000 }),
    );
    expect(windowed).toEqual(all.slice(2, 8));

    const shallow = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "5m", limit: 3, toMs: cutoff * 1000 }));
    expect(shallow).toEqual(all.slice(5, 8));
  });

  it("serves every timeframe the terminal has, and nothing else", async () => {
    expect(Object.keys(PERIODS)).toEqual(["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]);

    start();
    await settles(hub.symbols());
    const before = gateway.received.length;
    expect(await settles(hub.candles({ symbol: "XAUUSD", timeframe: "2h" }))).toEqual([]);
    expect(gateway.received).toHaveLength(before);
  });

  it("fails plainly for a symbol the account does not offer", async () => {
    start();
    await expect(settles(hub.candles({ symbol: "NOPEUSD", timeframe: "1m" }))).rejects.toThrow(/does not offer/);
  });

  it("relables 4-hour and daily bars onto the terminal's grid, one period apart", async () => {
    start();
    const toMs = Date.now();
    const fourHourly = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 80, toMs }));
    const daily = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1d", limit: 40, toMs }));

    for (const [candles, period] of [
      [fourHourly, 240 * 60],
      [daily, DAY * 60],
    ] as const) {
      expect(candles.length).toBeGreaterThan(30);
      for (const candle of candles) expect(candle.time % period).toBe(0);
      for (let index = 1; index < candles.length; index += 1) {
        expect(candles[index]!.time - candles[index - 1]!.time).toBe(period);
      }
    }
  });

  it("labels a one-bar page exactly as a wide page labels its last bar", async () => {
    start();
    const toMs = Date.now();
    const wide = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 60, toMs }));
    const page = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 1, toMs }));

    expect(page).toHaveLength(1);
    expect(page[0]).toEqual(wide.at(-1));
  });

  it("learns a broker's grid once per symbol and period", async () => {
    start();
    const historyRequests = (): number => sentTypes().filter((type) => type === PT.GET_TRENDBARS_REQ).length;

    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 20 }));
    expect(historyRequests()).toBe(2); // a sample to learn the grid, then the page

    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 20 }));
    expect(historyRequests()).toBe(3);

    await settles(hub.candles({ symbol: "EURUSD", timeframe: "4h", limit: 20 }));
    expect(historyRequests()).toBe(5);
  });

  it("hands over cTrader's own bar times when alignment is switched off", async () => {
    start({ alignBars: false });
    const candles = await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 30 }));

    expect(candles).toHaveLength(30);
    for (const candle of candles) expect(candle.time % (240 * 60)).toBe(HOUR * 60);
    expect(sentTypes().filter((type) => type === PT.GET_TRENDBARS_REQ)).toHaveLength(1);
  });
});

describe("FeedHub live prices", () => {
  it("subscribes to a symbol when it is charted, and streams ticks for it", async () => {
    start();
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1m", limit: 5 }));
    await vi.advanceTimersByTimeAsync(1_100);

    expect(gateway.subscribed()).toEqual([1]);
    const seen = ticks();
    expect(seen.length).toBeGreaterThan(3);
    for (const tick of seen) {
      expect(tick.symbol).toBe("XAUUSD");
      expect(tick.ask).toBeGreaterThan(tick.bid);
      expect(tick.bid).toBeGreaterThan(2_500);
      expect(tick.timestamp).toBeGreaterThan(0);
      expect(tick.timestamp).toBeLessThanOrEqual(Date.now());
    }
  });

  it("times quotes by its own clock, whatever time the gateway puts on an event", async () => {
    start();
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1m", limit: 5 }));
    await vi.advanceTimersByTimeAsync(300);

    // The event opening the subscription is stamped with the previous session's
    // time, four years back. Taken as the quote's, the first tick would be too.
    expect(ticks().length).toBeGreaterThan(0);
    for (const tick of ticks()) {
      expect(tick.quotedAt).toBeGreaterThan(1_700_000_000_000);
      expect(tick.quotedAt).toBeLessThanOrEqual(Date.now());
      expect(tick.timestamp).toBe(tick.quotedAt);
    }
  });

  it("never publishes half a quote", async () => {
    start();
    await settles(hub.candles({ symbol: "EURUSD", timeframe: "1m", limit: 5 }));
    await vi.advanceTimersByTimeAsync(2_000);

    expect(ticks().length).toBeGreaterThan(0);
    for (const tick of ticks()) {
      expect(tick.bid).toBeGreaterThan(0);
      expect(tick.ask).toBeGreaterThan(0);
      expect(Number.isFinite(tick.bid) && Number.isFinite(tick.ask)).toBe(true);
    }
  });

  it("never publishes a crossed one, even from a feed whose sides cross", async () => {
    start({}, { sloppySides: true });
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1m", limit: 5 }));
    await vi.advanceTimersByTimeAsync(3_000);

    expect(ticks().length).toBeGreaterThan(0);
    for (const tick of ticks()) expect(tick.ask).toBeGreaterThanOrEqual(tick.bid);
  });

  it("files a charted symbol's live quotes under its bar labels on 4h and longer", async () => {
    start();
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "4h", limit: 5 }));
    await vi.advanceTimersByTimeAsync(1_100);
    expect(ticks().length).toBeGreaterThan(2);
    // The fake's 4-hour bars sit an hour past the grid, and are labelled an hour earlier.
    for (const tick of ticks()) {
      expect(tick.quotedAt).toBeGreaterThan(0);
      expect(tick.timestamp).toBe(tick.quotedAt - HOUR * 60_000);
      expect(tick.timeShifts?.["4h"]).toBe(-HOUR * 60_000);
    }

    // Its daily bars are stamped 22:00 UTC and labelled at the following midnight.
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1d", limit: 5 }));
    events.length = 0;
    await vi.advanceTimersByTimeAsync(1_100);
    for (const tick of ticks()) {
      expect(tick.timestamp).toBe(tick.quotedAt + 2 * HOUR * 60_000);
      expect(tick.timeShifts?.["4h"]).toBe(-HOUR * 60_000);
      expect(tick.timeShifts?.["1d"]).toBe(2 * HOUR * 60_000);
    }

    // Back on a short timeframe, and on symbols that are not charted, quotes keep
    // their own time. The switch lands when that history arrives, not when it is
    // asked for: until then the chart is still showing the old bars.
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "15m", limit: 5 }));
    events.length = 0;
    await vi.advanceTimersByTimeAsync(1_100);
    for (const tick of ticks()) {
      expect(tick.timestamp).toBe(tick.quotedAt);
      expect(tick.timeShifts?.["15m"]).toBe(0);
      expect(tick.timeShifts?.["4h"]).toBe(-HOUR * 60_000);
    }
  });

  it("gives the top of the watchlist prices before anything is charted", async () => {
    start({ spotPreviewCount: 2 });
    await settles(hub.symbols());
    await vi.advanceTimersByTimeAsync(600);

    expect(gateway.subscribed().sort()).toEqual([1, 2]);
    expect(new Set(ticks().map((tick) => tick.symbol))).toEqual(new Set(["XAUUSD", "EURUSD"]));
  });

  it("adds prices for symbols it is asked to watch, and ignores names it does not know", async () => {
    start();
    expect(await settles(hub.watch(["eurusd", "NOPEUSD"]))).toEqual(["EURUSD"]);
    await vi.advanceTimersByTimeAsync(100);

    expect(gateway.subscribed()).toEqual([2]);
  });

  it("does not forward prices for a symbol that was filtered out of the list", async () => {
    start({ symbols: ["XAUUSD"] });
    // The bridge will still fetch history for anything the account offers.
    await settles(hub.candles({ symbol: "EURUSD", timeframe: "1m", limit: 5 }));
    await vi.advanceTimersByTimeAsync(1_100);

    expect(gateway.subscribed()).toEqual([2]);
    expect(ticks()).toEqual([]);
  });
});

describe("FeedHub recovery", () => {
  it("re-authenticates and re-subscribes after the gateway drops the link, and flags a resync", async () => {
    start();
    await settles(hub.candles({ symbol: "XAUUSD", timeframe: "1m", limit: 5 }));
    await vi.advanceTimersByTimeAsync(200);
    events.length = 0;

    gateway.drop();
    await vi.advanceTimersByTimeAsync(100);
    expect(hub.snapshot().state).toBe("reconnecting");
    expect(ticks()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1_200);
    expect(hub.snapshot().state).toBe("connected");
    expect(gateway.hosts).toEqual(["demo", "demo"]);
    expect(gateway.subscribed()).toEqual([1]);
    const back = events.find((event) => event.type === "status" && event.state === "connected");
    expect(back).toMatchObject({ resync: true });
  });

  it("waits for a request made while the link is down", async () => {
    start();
    await settles(hub.symbols());
    gateway.drop();
    await vi.advanceTimersByTimeAsync(100);

    const symbols = settles(hub.symbols());
    await vi.advanceTimersByTimeAsync(1_200);
    expect((await symbols).length).toBe(7);
  });

  it("backs off when a refused token is the problem, and never asks for a refresh", async () => {
    start({}, { rejectToken: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(hub.snapshot().state).toBe("refused");

    const sent = gateway.received.length;
    await vi.advanceTimersByTimeAsync(50_000);
    expect(gateway.received).toHaveLength(sent);

    await vi.advanceTimersByTimeAsync(11_000); // one retry a minute later
    expect(gateway.received.length).toBeGreaterThan(sent);
    expect(sentTypes()).not.toContain(2173);
    expect(hub.snapshot().state).toBe("refused");
  });

  it("picks up corrected credentials on the next attempt", async () => {
    let credentials = { ...MOCK_CREDENTIALS, accessToken: "expired" };
    start({ getCredentials: () => credentials });
    await vi.advanceTimersByTimeAsync(200);
    expect(hub.snapshot().state).toBe("refused");

    credentials = { ...MOCK_CREDENTIALS };
    await vi.advanceTimersByTimeAsync(61_000);

    expect(hub.snapshot().state).toBe("connected");
  });

  it("closes the link when stopped", async () => {
    start();
    await settles(hub.symbols());

    hub.stop();
    await vi.advanceTimersByTimeAsync(100);

    expect(hub.snapshot().state).toBe("idle");
    expect(gateway.subscribed()).toEqual([]);
    expect(states().at(-1)).toBe("idle");
  });
});

describe("FeedHub account choice", () => {
  const live = MOCK_ACCOUNTS[1].ctidTraderAccountId;

  it("will not open a live account unless that is opted into", async () => {
    start({ getCredentials: () => ({ ...MOCK_CREDENTIALS, accountId: live }) });
    await vi.advanceTimersByTimeAsync(200);

    expect(hub.snapshot().state).toBe("refused");
    expect(hub.snapshot().detail ?? "").toMatch(/is live/);
    expect(gateway.received.some((frame) => frame.payloadType === PT.ACCOUNT_AUTH_REQ)).toBe(false);
  });

  it("moves to the live gateway for a live account when it is opted into", async () => {
    start({ getCredentials: () => ({ ...MOCK_CREDENTIALS, accountId: live }), allowLive: true });
    await settles(hub.symbols());

    expect(hub.snapshot()).toMatchObject({ state: "connected", environment: "live" });
    expect(gateway.hosts).toEqual(["demo", "live"]);
  });

  it("refuses an account the token cannot see", async () => {
    start({ getCredentials: () => ({ ...MOCK_CREDENTIALS, accountId: 123 }) });
    await vi.advanceTimersByTimeAsync(200);

    expect(hub.snapshot().state).toBe("refused");
    expect(hub.snapshot().detail ?? "").toMatch(/not reachable/);
  });
});
