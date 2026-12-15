/**
 * An in-process stand-in for cTrader's Open API gateway.
 *
 * It speaks the same JSON frames as the real one — the same payload types,
 * field names, scaled integers and low-plus-delta bars — so the bridge's whole
 * session can be exercised without credentials, and tests can assert on
 * exactly what it put on the wire. `feed-server.mjs --mock` uses it to run the
 * terminal end to end when no token is configured.
 *
 * The prices are a seeded random walk around round numbers. They are not
 * market data, and the bridge labels the link "mock" so nothing pretends
 * otherwise.
 *
 * Unlike the real gateway it records every frame it is sent and answers
 * unknown ones with an error, rather than refusing them: a filter here would
 * hide precisely what the tests look for.
 */

import { PERIODS, PT, type UplinkFactory, type UplinkHost, type UplinkSocket } from "./feed-core.ts";

const PRICE_SCALE = 100_000;
const LATENCY_MS = 5;
/** How far back the previous session's time is on the event that opens a subscription. */
const STALE_SESSION_MS = 126_230_400_000;

/** Accounts the mock's access token reaches. Both ids are made up. */
export const MOCK_ACCOUNTS = [
  { ctidTraderAccountId: 90_000_001, isLive: false, traderLogin: 5_100_001 },
  { ctidTraderAccountId: 90_000_002, isLive: true, traderLogin: 5_100_002 },
] as const;

/** The only client credentials and token the mock accepts. */
export const MOCK_CREDENTIALS = {
  clientId: "mock-client-id",
  clientSecret: "mock-client-secret",
  accessToken: "mock-access-token",
} as const;

export interface MockSymbol {
  symbolId: number;
  symbolName: string;
  description: string;
  digits: number;
  /** Where the broker lists it; lower comes first. */
  sortingNumber: number;
  /** Centre of the random walk. */
  price: number;
  spread: number;
  /** Units per lot, in hundredths: a hundred thousand euro is 10 000 000. */
  lotSize: number;
  enabled?: boolean;
}

const LOT = 10_000_000;

const DEFAULT_SYMBOLS: MockSymbol[] = [
  { symbolId: 2, symbolName: "EURUSD", description: "Euro vs US Dollar", digits: 5, sortingNumber: 1, price: 1.08, spread: 0.000_07, lotSize: LOT },
  { symbolId: 3, symbolName: "GBPUSD", description: "British Pound vs US Dollar", digits: 5, sortingNumber: 2, price: 1.27, spread: 0.000_1, lotSize: LOT },
  { symbolId: 4, symbolName: "USDJPY", description: "US Dollar vs Japanese Yen", digits: 3, sortingNumber: 3, price: 151.2, spread: 0.01, lotSize: LOT },
  { symbolId: 1, symbolName: "XAUUSD", description: "Gold vs US Dollar", digits: 2, sortingNumber: 40, price: 2_650, spread: 0.2, lotSize: 10_000 },
  { symbolId: 7, symbolName: "XAGUSD", description: "Silver vs US Dollar", digits: 3, sortingNumber: 41, price: 30.5, spread: 0.01, lotSize: 5_000 },
  { symbolId: 5, symbolName: "US30", description: "US 30 Index", digits: 1, sortingNumber: 60, price: 44_000, spread: 2, lotSize: 100 },
  { symbolId: 6, symbolName: "NAS100", description: "US Tech 100 Index", digits: 2, sortingNumber: 61, price: 20_000, spread: 1.2, lotSize: 100 },
  { symbolId: 8, symbolName: "OLDCALL", description: "A symbol the broker has switched off", digits: 4, sortingNumber: 90, price: 1.5, spread: 0.001, lotSize: LOT, enabled: false },
];

export interface MockGatewayOptions {
  /** How often subscribed symbols tick. Default 250ms. */
  tickIntervalMs?: number;
  /**
   * Offset 4-hour, daily and weekly bars from the UTC grid, the way a broker
   * on East-European time does. Default true.
   */
  brokerTimeBars?: boolean;
  /** Refuse the access token, as an expired one would be. Default false. */
  rejectToken?: boolean;
  /**
   * Let a one-sided event cross the other side, as a sloppy feed might. Off by
   * default: a real book never has a bid above the ask.
   */
  sloppySides?: boolean;
  /** Seed for the price walk, so runs are repeatable. */
  seed?: number;
}

export interface MockFrame {
  clientMsgId?: string;
  payloadType: number;
  payload: Record<string, unknown>;
}

export interface MockGateway {
  /** Hand this to `FeedHub` as `openUplink`. */
  connect: UplinkFactory;
  /** Every frame received from the bridge, oldest first. */
  readonly received: MockFrame[];
  /** Gateways the bridge has connected to, oldest first. */
  readonly hosts: UplinkHost[];
  /** Symbol ids with a live price subscription on the current link. */
  subscribed(): number[];
  /** Drop the link the way the gateway does; subscriptions die with it. */
  drop(): void;
}

interface Link {
  host: UplinkHost;
  client: UplinkSocket;
  closed: boolean;
  appAuthenticated: boolean;
  accountId: number | null;
  spots: Set<number>;
}

/** A 32-bit hash of a few integers, mapped to [0, 1). Deterministic across runs. */
function unit(...parts: number[]): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    hash = Math.imul(hash ^ (part | 0), 0x9e3779b1);
    hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  }
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4_294_967_296;
}

function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const MINUTES_BY_PERIOD = new Map(
  Object.values(PERIODS).map((spec) => [spec.period, spec.minutes] as const),
);

/** Where a bar's open minute sits relative to the UTC grid. */
function barOffset(period: string, brokerTime: boolean): number {
  if (!brokerTime) return 0;
  if (period === "H4") return 60;
  if (period === "D1") return 1_320;
  if (period === "W1") return 5_640;
  return 0;
}

export function createMockGateway(options: MockGatewayOptions = {}): MockGateway {
  const tickIntervalMs = options.tickIntervalMs ?? 250;
  const brokerTime = options.brokerTimeBars ?? true;
  const symbols = DEFAULT_SYMBOLS;
  const byId = new Map(symbols.map((symbol) => [symbol.symbolId, symbol] as const));
  const random = mulberry32(options.seed ?? 7);
  const walk = new Map(symbols.map((symbol) => [symbol.symbolId, symbol.price] as const));
  /** The last bid and ask sent for each symbol, in wire units. */
  const books = new Map<number, { bid: number; ask: number }>();
  const received: MockFrame[] = [];
  const hosts: UplinkHost[] = [];
  const links: Link[] = [];
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  // Counts events across intervals, so the one-sided events below rotate
  // through symbols rather than always landing on the same one.
  let eventsSent = 0;

  const closeOf = (symbol: MockSymbol, minutes: number, index: number): number => {
    const a = unit(symbol.symbolId, minutes, index, 1);
    const b = unit(symbol.symbolId, minutes, index, 2);
    return symbol.price * (1 + 0.004 * ((a + b) - 1));
  };

  /** One completed bar, encoded the way the gateway encodes it. */
  const wireBar = (symbol: MockSymbol, period: string, index: number): Record<string, unknown> => {
    const minutes = MINUTES_BY_PERIOD.get(period) ?? 1;
    const open = closeOf(symbol, minutes, index - 1);
    const close = closeOf(symbol, minutes, index);
    const high = Math.max(open, close) + symbol.price * 0.001 * unit(symbol.symbolId, minutes, index, 3);
    const low = Math.min(open, close) - symbol.price * 0.001 * unit(symbol.symbolId, minutes, index, 4);
    const lowTicks = Math.round(low * PRICE_SCALE);
    return {
      volume: 20 + Math.floor(80 * unit(symbol.symbolId, minutes, index, 6)),
      period,
      low: lowTicks,
      deltaOpen: Math.round(open * PRICE_SCALE) - lowTicks,
      deltaClose: Math.round(close * PRICE_SCALE) - lowTicks,
      deltaHigh: Math.round(high * PRICE_SCALE) - lowTicks,
      utcTimestampInMinutes: index * minutes + barOffset(period, brokerTime),
    };
  };

  const trendbars = (payload: Record<string, unknown>): Record<string, unknown>[] => {
    const symbol = byId.get(Number(payload.symbolId));
    const period = String(payload.period);
    const minutes = MINUTES_BY_PERIOD.get(period);
    if (!symbol || minutes === undefined) return [];
    const offset = barOffset(period, brokerTime);
    // Completed bars only, as on the real gateway: none is forming. And like
    // it, one fewer than the count asked for.
    const last = Math.floor((Math.floor(Number(payload.toTimestamp) / 60_000) - offset) / minutes) - 1;
    const wanted = Math.max(0, Math.min(3_000, Number(payload.count) || 3_000) - 1);
    const bars: Record<string, unknown>[] = [];
    for (let index = last - wanted + 1; index <= last; index += 1) {
      bars.push(wireBar(symbol, period, index));
    }
    return bars;
  };

  const send = (link: Link, frame: { clientMsgId?: string; payloadType: number; payload: unknown }): void => {
    if (link.closed) return;
    const data = JSON.stringify(frame);
    setTimeout(() => {
      if (!link.closed) link.client.onmessage?.(data);
    }, LATENCY_MS);
  };

  const reply = (
    link: Link,
    requestId: string | undefined,
    payloadType: number,
    payload: unknown,
  ): void => send(link, { clientMsgId: requestId, payloadType, payload });

  const refuse = (link: Link, requestId: string | undefined, errorCode: string, description: string): void =>
    reply(link, requestId, PT.ERROR_RES, { errorCode, description });

  const stopTicks = (): void => {
    if (tickTimer === null) return;
    clearInterval(tickTimer);
    tickTimer = null;
  };

  const ensureTicks = (): void => {
    if (tickTimer !== null) return;
    tickTimer = setInterval(() => {
      const link = links.find((candidate) => !candidate.closed);
      if (!link || link.accountId === null) return;
      for (const symbolId of link.spots) {
        const symbol = byId.get(symbolId);
        if (!symbol) continue;
        walk.set(symbolId, (walk.get(symbolId) ?? symbol.price) + (random() - 0.5) * symbol.price * 0.000_2);
        const mid = walk.get(symbolId) ?? symbol.price;
        let bid = Math.round((mid - symbol.spread / 2) * PRICE_SCALE);
        let ask = Math.round((mid + symbol.spread / 2) * PRICE_SCALE);
        const book = books.get(symbolId);
        // Like the real gateway, the event that opens a subscription is whole.
        const opening = book === undefined;
        // Every third live event carries only the side that moved, as the real ones do.
        const side = opening ? 0 : eventsSent % 3;
        if (!opening) eventsSent += 1;
        if (side !== 0 && book) {
          // The side that is not sent is the one last sent. It must not cross
          // the side that is — nor end up tighter than the usual spread.
          const spreadTicks = Math.round(symbol.spread * PRICE_SCALE);
          if (side === 1 && !options.sloppySides) ask = Math.max(ask, book.bid + spreadTicks);
          if (side === 2 && !options.sloppySides) bid = Math.min(bid, book.ask - spreadTicks);
          bid = side === 1 ? book.bid : bid;
          ask = side === 2 ? book.ask : ask;
        }
        books.set(symbolId, { bid, ask });
        send(link, {
          payloadType: PT.SPOT_EVENT,
          payload: {
            ctidTraderAccountId: link.accountId,
            symbolId,
            ...(side === 1 ? {} : { bid }),
            ...(side === 2 ? {} : { ask }),
            // And it also describes the previous session, with a time of its own
            // that is not the quote's. Live events carry no time at all.
            ...(opening
              ? { sessionClose: Math.round(symbol.price * PRICE_SCALE), timestamp: Date.now() - STALE_SESSION_MS }
              : {}),
          },
        });
      }
    }, tickIntervalMs);
  };

  const onFrame = (link: Link, data: string): void => {
    if (link.closed) return;
    let frame: { clientMsgId?: string; payloadType?: unknown; payload?: unknown };
    try {
      frame = JSON.parse(data) as typeof frame;
    } catch {
      return;
    }
    const payloadType = Number(frame.payloadType);
    const payload =
      typeof frame.payload === "object" && frame.payload !== null
        ? (frame.payload as Record<string, unknown>)
        : {};
    const requestId = frame.clientMsgId;
    received.push({ clientMsgId: requestId, payloadType, payload });

    if (payloadType === PT.HEARTBEAT) return; // an event, not a request: no reply
    if (payloadType === PT.APPLICATION_AUTH_REQ) {
      if (payload.clientId === MOCK_CREDENTIALS.clientId && payload.clientSecret === MOCK_CREDENTIALS.clientSecret) {
        link.appAuthenticated = true;
        reply(link, requestId, 2101, {});
      } else {
        refuse(link, requestId, "InvalidClient", "Client id or secret is not recognized");
      }
      return;
    }
    if (!link.appAuthenticated) {
      refuse(link, requestId, "NotAuthorized", "Application is not authorized");
      return;
    }
    const tokenOk = !options.rejectToken && payload.accessToken === MOCK_CREDENTIALS.accessToken;

    if (payloadType === PT.ACCOUNTS_BY_TOKEN_REQ) {
      if (!tokenOk) return refuse(link, requestId, "InvalidAccessToken", "Access token is invalid or expired");
      reply(link, requestId, 2150, { accessToken: payload.accessToken, ctidTraderAccount: MOCK_ACCOUNTS });
      return;
    }
    if (payloadType === PT.ACCOUNT_AUTH_REQ) {
      const accountId = Number(payload.ctidTraderAccountId);
      const account = MOCK_ACCOUNTS.find((candidate) => candidate.ctidTraderAccountId === accountId);
      // Each gateway only serves its own kind of account.
      if (!tokenOk) return refuse(link, requestId, "InvalidAccessToken", "Access token is invalid or expired");
      if (!account || account.isLive !== (link.host === "live")) {
        return refuse(link, requestId, "NotAuthorized", "Trading account is not authorized");
      }
      link.accountId = accountId;
      reply(link, requestId, 2103, { ctidTraderAccountId: accountId });
      return;
    }
    if (link.accountId === null) {
      refuse(link, requestId, "NotAuthorized", "Trading account is not authorized");
      return;
    }
    const accountId = link.accountId;

    switch (payloadType) {
      case PT.SYMBOLS_LIST_REQ:
        reply(link, requestId, 2115, {
          ctidTraderAccountId: accountId,
          symbol: symbols.map((symbol) => ({
            symbolId: symbol.symbolId,
            symbolName: symbol.symbolName,
            ...(symbol.enabled === false ? {} : { enabled: true }),
            description: symbol.description,
            sortingNumber: symbol.sortingNumber,
          })),
        });
        return;
      case PT.SYMBOL_BY_ID_REQ: {
        const ids = Array.isArray(payload.symbolId) ? payload.symbolId.map(Number) : [];
        reply(link, requestId, 2117, {
          ctidTraderAccountId: accountId,
          symbol: ids.filter((id) => byId.has(id)).map((symbolId) => ({
            symbolId,
            digits: byId.get(symbolId)?.digits ?? 5,
            pipPosition: Math.max(0, (byId.get(symbolId)?.digits ?? 5) - 1),
            lotSize: byId.get(symbolId)?.lotSize ?? 100,
          })),
        });
        return;
      }
      case PT.SUBSCRIBE_SPOTS_REQ: {
        const ids = (Array.isArray(payload.symbolId) ? payload.symbolId.map(Number) : []).filter((id) => byId.has(id));
        for (const id of ids) link.spots.add(id);
        ensureTicks();
        reply(link, requestId, 2128, { ctidTraderAccountId: accountId, subscribedSymbolId: ids });
        return;
      }
      case PT.GET_TRENDBARS_REQ:
        reply(link, requestId, 2138, { period: payload.period, trendbar: trendbars(payload) });
        return;
      default:
        refuse(link, requestId, "UNSUPPORTED_MESSAGE", `Payload type ${payloadType} is not supported`);
    }
  };

  return {
    connect(host) {
      hosts.push(host);
      let link!: Link;
      const client: UplinkSocket = {
        send: (data) => {
          if (link.closed) throw new Error("socket is closed");
          setTimeout(() => onFrame(link, data), LATENCY_MS);
        },
        close: () => {
          if (link.closed) return;
          link.closed = true;
          stopTicks();
          setTimeout(() => client.onclose?.(), LATENCY_MS);
        },
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      link = { host, client, closed: false, appAuthenticated: false, accountId: null, spots: new Set() };
      links.push(link);
      setTimeout(() => {
        if (!link.closed) client.onopen?.();
      }, LATENCY_MS);
      return client;
    },
    received,
    hosts,
    subscribed: () => {
      const link = links.find((candidate) => !candidate.closed);
      return link ? [...link.spots] : [];
    },
    drop() {
      links.find((candidate) => !candidate.closed)?.client.close();
    },
  };
}
