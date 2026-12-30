/**
 * Read-only cTrader price bridge — the protocol logic.
 *
 * A cTrader access token can place orders, so it must never reach the browser.
 * A small local process (`feed-server.mjs`) therefore owns the connection to
 * cTrader's Open API and publishes prices to the terminal over HTTP + SSE.
 * This module is that process's brain. It uses no Node API on purpose: it
 * type-checks under the browser's TypeScript config and can be driven against
 * an in-process fake of the gateway (`feed-mock.ts`) in tests.
 *
 * It is market-data only by construction. The only frames it will ever put on
 * the wire are the payload types in UPLINK_ALLOWED: heartbeats, the two
 * authentication handshakes, symbol metadata, spot subscriptions and history.
 * Nothing that creates, amends or closes an order exists in this file, the
 * refresh token is never requested or used, and a live account is not touched
 * unless the operator opts in.
 *
 * Wire facts are taken from Spotware's published .proto files and from a
 * production client that speaks this same JSON-over-WebSocket protocol:
 *   - one request in flight at a time; the gateway drops requests that overlap
 *   - an application-level heartbeat at least every 10 seconds
 *   - prices are integers scaled by 100 000
 *   - a trendbar is a low plus unsigned deltas, stamped in whole minutes
 */

// ── wire constants ──────────────────────────────────────────────────────────

/** cTrader Open API payload types, by their ProtoOA names. */
export const PT = {
  HEARTBEAT: 51,
  APPLICATION_AUTH_REQ: 2100,
  ACCOUNT_AUTH_REQ: 2102,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOL_BY_ID_REQ: 2116,
  SUBSCRIBE_SPOTS_REQ: 2127,
  SPOT_EVENT: 2131,
  GET_TRENDBARS_REQ: 2137,
  ERROR_RES: 2142,
  TOKEN_INVALIDATED_EVENT: 2147,
  CLIENT_DISCONNECT_EVENT: 2148,
  ACCOUNTS_BY_TOKEN_REQ: 2149,
} as const;

/**
 * Every payload type this bridge may send to cTrader — and nothing else.
 *
 * Order placement (2106), cancel (2108), amend (2109–2110), close (2111),
 * account logout (2162) and token refresh (2173) are deliberately absent, and
 * `FeedHub.request` refuses anything not listed here. A test asserts both.
 */
export const UPLINK_ALLOWED: ReadonlySet<number> = new Set<number>([
  PT.HEARTBEAT,
  PT.APPLICATION_AUTH_REQ,
  PT.ACCOUNT_AUTH_REQ,
  PT.SYMBOLS_LIST_REQ,
  PT.SYMBOL_BY_ID_REQ,
  PT.SUBSCRIBE_SPOTS_REQ,
  PT.GET_TRENDBARS_REQ,
  PT.ACCOUNTS_BY_TOKEN_REQ,
]);

export function isUplinkAllowed(payloadType: number): boolean {
  return UPLINK_ALLOWED.has(payloadType);
}

/** JSON mode listens on 5036; demo and live accounts live on different gateways. */
export const UPLINK_HOSTS: Readonly<Record<UplinkHost, string>> = {
  demo: "wss://demo.ctraderapi.com:5036",
  live: "wss://live.ctraderapi.com:5036",
};

/** The terminal's timeframes, mapped to cTrader trendbar periods. */
export const PERIODS: Readonly<Record<string, Readonly<PeriodSpec>>> = {
  "1m": { period: "M1", minutes: 1 },
  "5m": { period: "M5", minutes: 5 },
  "15m": { period: "M15", minutes: 15 },
  "30m": { period: "M30", minutes: 30 },
  "1h": { period: "H1", minutes: 60 },
  "4h": { period: "H4", minutes: 240 },
  "1d": { period: "D1", minutes: 1_440 },
  "1w": { period: "W1", minutes: 10_080 },
};

const HEARTBEAT_MS = 8_000; // the gateway drops a socket that is silent for 10s
const REQUEST_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;
const REFUSED_RETRY_MS = 60_000;
const SESSION_KICK_MIN_MS = 30_000;
const READY_WAIT_MS = 20_000;
const PRICE_SCALE = 100_000;
const MAX_TRENDBARS = 3_000; // the most the gateway will hand back, however large the count
const SYMBOL_BATCH = 200;
const SPOT_BATCH = 50;
const MAX_SPOT_SYMBOLS = 200;
const GRID_SAMPLE_BARS = 120;
const GRID_SAMPLE_MIN = 20;
const TICK_SHIFT_SAMPLE = 5;
const DEFAULT_SPOT_PREVIEW = 40;

// ── shapes shared with the browser adapter ──────────────────────────────────

export interface FeedCredentials {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  /** Account whose price session to open. Default: the first non-live account the token reaches. */
  accountId?: number;
}

/**
 * `refused` means cTrader (or the bridge's own live-account rule) turned the
 * session down and retrying quickly cannot help: bad client credentials, an
 * expired or revoked access token, an account the token cannot see.
 */
export type FeedState = "idle" | "connecting" | "connected" | "reconnecting" | "refused";

export interface FeedSymbol {
  name: string;
  description: string | null;
  /** Decimal places the instrument is quoted in; `10 ** -digits` is its tick size. */
  digits: number;
  /** Units of the base asset in one lot, as the broker defines it (100 for an ounce-of-gold lot). */
  contractSize: number;
}

export interface FeedCandle {
  /** Bar open time, unix seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Tick volume, as cTrader reports it. */
  volume: number;
}

export interface FeedStatus {
  type: "status";
  state: FeedState;
  /** What the bridge is doing, or why it stopped. Never contains credentials. */
  detail?: string;
  environment?: "demo" | "live" | "mock";
  /** True when the link came back after a gap, so cached history should be refetched. */
  resync?: boolean;
}

export interface FeedTick {
  type: "tick";
  symbol: string;
  bid: number;
  ask: number;
  /**
   * When the terminal should file this quote, unix ms. For a symbol charted on
   * 4h or longer that is its own time moved by as much as its bar labels were
   * (see `alignBarMinutes`), so each live tick lands in the candle it belongs
   * to. Otherwise it is the quote's own time.
   */
  timestamp: number;
  /** When the bridge received the quote, unix ms. Live spot events carry no time of their own. */
  quotedAt: number;
  /**
   * Per-timeframe bar-label shifts, unix ms. A shared stream serves charts on
   * different timeframes, so the receiver must pick its own instead of relying
   * on the single `timestamp` above (which follows the last history request).
   */
  timeShifts?: Record<string, number>;
}

export type FeedEvent = FeedStatus | FeedTick;

export interface CandlesQuery {
  symbol: string;
  timeframe: string;
  /** Most recent N bars inside the window. Default 500. */
  limit?: number;
  /** Inclusive lower bound, unix ms. */
  fromMs?: number;
  /** Exclusive upper bound, unix ms. Default now. */
  toMs?: number;
}

// ── transport seam ──────────────────────────────────────────────────────────

export type UplinkHost = "demo" | "live";

/** The slice of a WebSocket the hub needs; `feed-server.mjs` wraps Node's. */
export interface UplinkSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((data: string) => void) | null;
  onclose: (() => void) | null;
  onerror: ((message: string) => void) | null;
}

/**
 * A socket, or a promise of one. Node's WebSocket constructor is synchronous;
 * a Workers client socket arrives through an async fetch upgrade, so the hub
 * takes either.
 */
export type UplinkFactory = (host: UplinkHost) => UplinkSocket | Promise<UplinkSocket>;

export interface FeedHubOptions {
  /** Read on every connection attempt, so a corrected token file is picked up. */
  getCredentials: () => FeedCredentials;
  openUplink: UplinkFactory;
  /** Publish only these symbols (case-insensitive). Default: every symbol the account offers. */
  symbols?: readonly string[];
  /** Symbols to list first; the terminal charts the first one. */
  priority?: readonly string[];
  /** How many listed symbols get a live price before any is charted. Default 40. */
  spotPreviewCount?: number;
  /**
   * Relabel bars onto the terminal's UTC grid when the broker's bars are
   * offset from it (see `alignBarMinutes`). Default true.
   */
  alignBars?: boolean;
  /** Opt in to opening a price session on a live account. Default false. */
  allowLive?: boolean;
  /** What status events should call the environment, when it is not a real one. */
  environmentLabel?: "mock";
  log?: (line: string) => void;
}

export class CTraderError extends Error {
  constructor(
    readonly code: string,
    description?: string,
  ) {
    super(description ? `${code}: ${description}` : code);
    this.name = "CTraderError";
  }

  /** The gateway's wording for an account session it ended server-side. */
  get sessionLost(): boolean {
    return /trading account is not authorized/i.test(this.message);
  }
}

// ── pure helpers (exported for tests) ───────────────────────────────────────

export interface DecodedBar {
  minutes: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface PeriodSpec {
  readonly period: string;
  readonly minutes: number;
}

/** A repeated protobuf field arrives as an array of objects — or is absent. */
function asObjects(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
  );
}

/** JSON mode sends 64-bit fields as numbers; tolerate strings and absent fields. */
function toInt(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return Number.NaN;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** A field the gateway omits (protobuf JSON drops zero values) counts as zero. */
function intOr(value: unknown, fallback: number): number {
  const parsed = toInt(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Undo the wire encoding: prices are `low` plus unsigned deltas, all scaled. */
export function decodeTrendbar(raw: unknown): DecodedBar | null {
  if (typeof raw !== "object" || raw === null) return null;
  const bar = raw as Record<string, unknown>;
  const low = toInt(bar.low);
  const minutes = toInt(bar.utcTimestampInMinutes);
  if (!Number.isFinite(low) || !Number.isFinite(minutes)) return null;
  return {
    minutes,
    open: (low + intOr(bar.deltaOpen, 0)) / PRICE_SCALE,
    high: (low + intOr(bar.deltaHigh, 0)) / PRICE_SCALE,
    low: low / PRICE_SCALE,
    close: (low + intOr(bar.deltaClose, 0)) / PRICE_SCALE,
    volume: Math.max(0, intOr(bar.volume, 0)),
  };
}

/**
 * Relabel a bar onto the grid the terminal merges live ticks on.
 *
 * The chart buckets ticks by flooring unix time in UTC, so a history bar that
 * opens somewhere else — a 4-hour bar on a broker whose day starts in EET, a
 * daily bar stamped at the New York close — never matches the bar a tick is
 * merged into: the live candle stalls, then a phantom candle appears. Moving
 * each label to the nearest line of the terminal's grid removes that, at the
 * cost of shifting bar boundaries by at most half a period. Candle shapes and
 * their order are untouched.
 *
 * `gridOffsetMinutes` is where the broker's bars sit between two grid lines.
 */
export function alignBarMinutes(
  minutes: number,
  periodMinutes: number,
  gridOffsetMinutes = 0,
): number {
  const index = Math.floor((minutes - gridOffsetMinutes) / periodMinutes);
  const previous = index * periodMinutes;
  // A grid sitting in the later half of the bucket is nearer the next line.
  return gridOffsetMinutes * 2 <= periodMinutes ? previous : previous + periodMinutes;
}

/**
 * Work out where a broker's bars sit relative to the terminal's grid: the most
 * common remainder, which regular bars share and the odd first-tick-after-a-gap
 * bar does not. Periods up to an hour always land on whole minutes, so they
 * need no estimate. Too few bars to tell returns null.
 */
export function estimateGridOffset(
  bars: readonly Pick<DecodedBar, "minutes">[],
  periodMinutes: number,
): number | null {
  if (periodMinutes <= 60) return 0;
  if (bars.length < GRID_SAMPLE_MIN) return null;
  const counts = new Map<number, number>();
  for (const bar of bars) {
    const offset = ((bar.minutes % periodMinutes) + periodMinutes) % periodMinutes;
    counts.set(offset, (counts.get(offset) ?? 0) + 1);
  }
  let best = 0;
  let bestCount = -1;
  for (const [offset, count] of counts) {
    if (count > bestCount) {
      best = offset;
      bestCount = count;
    }
  }
  return best;
}

/**
 * How far to move a symbol's live quotes in time, in ms, so that the terminal
 * files each under the label `alignBarMinutes` gives the bar it falls in.
 *
 * Relabelling history is only half the job: the terminal buckets a live tick
 * by its own clock, so on a grid the broker offsets, a tick would otherwise
 * land one candle away from where history later puts it. Moving the tick by
 * the same amount as its bar's label puts it exactly there.
 *
 * Taken from the most recent bars, because a broker's grid moves twice a year
 * with daylight saving. Null when there are no bars to go on.
 */
export function tickShiftMs(
  bars: readonly Pick<DecodedBar, "minutes">[],
  periodMinutes: number,
  gridOffsetMinutes: number,
): number | null {
  if (periodMinutes <= 60) return 0;
  const counts = new Map<number, number>();
  for (const bar of bars.slice(-TICK_SHIFT_SAMPLE)) {
    const shift = alignBarMinutes(bar.minutes, periodMinutes, gridOffsetMinutes) - bar.minutes;
    counts.set(shift, (counts.get(shift) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestCount = 0;
  for (const [shift, count] of counts) {
    if (count > bestCount) {
      best = shift;
      bestCount = count;
    }
  }
  return best === null ? null : best * 60_000;
}

// ── the hub ─────────────────────────────────────────────────────────────────

interface SymbolRecord {
  id: number;
  name: string;
  description: string | null;
  sorting: number;
  digits: number | null;
  lotSize: number | null;
  /** Shown to the terminal and allowed to stream ticks. */
  listed: boolean;
}

interface ReachableAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
}

interface WireFrame {
  payloadType?: number | string;
  payload?: unknown;
  clientMsgId?: string;
}

interface PendingRequest {
  id: string;
  resolve: (payload: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

type Timer = ReturnType<typeof setTimeout>;

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface FeedSnapshot {
  state: FeedState;
  detail: string | null;
  environment: "demo" | "live" | "mock" | null;
  accountId: number | null;
  symbols: number;
  spotSymbols: string[];
}

export class FeedHub {
  private readonly getCredentials: () => FeedCredentials;
  private readonly openUplink: UplinkFactory;
  private readonly only: Set<string> | null;
  private readonly priority: string[];
  private readonly spotPreviewCount: number;
  private readonly alignBars: boolean;
  private readonly allowLive: boolean;
  private readonly environmentLabel: "mock" | undefined;
  private readonly log: (line: string) => void;
  private readonly listeners = new Set<(event: FeedEvent) => void>();

  private running = false;
  private state: FeedState = "idle";
  private detail: string | null = null;
  private lastStatus: FeedStatus = { type: "status", state: "idle" };
  private environment: "demo" | "live" | "mock" | null = null;
  private accountId: number | null = null;

  private socket: UplinkSocket | null = null;
  private preferredHost: UplinkHost = "demo";
  private everConnected = false;
  private failures = 0;
  private retryTimer: Timer | null = null;
  private connectTimer: Timer | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private lastKickAt = 0;

  private sequence = 0;
  private pending: PendingRequest | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private all: SymbolRecord[] = [];
  private byId = new Map<number, SymbolRecord>();
  private listed: SymbolRecord[] = [];
  private symbolsLoaded = false;
  private loadingSymbols: Promise<void> | null = null;

  private spotWanted = new Set<number>();
  private spotSubscribed = new Set<number>();
  private flushingSpots = false;
  private quotes = new Map<number, { bid: number; ask: number }>();
  private gridOffsets = new Map<string, number>();
  /** Per symbol: what to add to a live quote's time so it files under its bar's label. */
  private tickShifts = new Map<number, number>();
  /** Per symbol and chart timeframe: the alignment shift computed for its bars. */
  private tickShiftsByTimeframe = new Map<number, Record<string, number>>();

  constructor(options: FeedHubOptions) {
    this.getCredentials = options.getCredentials;
    this.openUplink = options.openUplink;
    this.only = options.symbols?.length
      ? new Set(options.symbols.map((name) => name.trim().toUpperCase()).filter(Boolean))
      : null;
    this.priority = (options.priority ?? []).map((name) => name.trim().toUpperCase());
    this.spotPreviewCount = Math.max(0, options.spotPreviewCount ?? DEFAULT_SPOT_PREVIEW);
    this.alignBars = options.alignBars ?? true;
    this.allowLive = options.allowLive ?? false;
    this.environmentLabel = options.environmentLabel;
    this.log = options.log ?? (() => {});
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;
    this.openSession();
  }

  stop(): void {
    this.running = false;
    this.clearRetry();
    this.clearConnectTimer();
    this.stopHeartbeat();
    this.failPending(new CTraderError("DISCONNECTED", "bridge stopped"));
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.spotSubscribed.clear();
    if (this.state !== "idle") this.setState("idle");
  }

  onEvent(listener: (event: FeedEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The most recent status, so a late subscriber starts from the right state. */
  get status(): FeedStatus {
    return this.lastStatus;
  }

  snapshot(): FeedSnapshot {
    return {
      state: this.state,
      detail: this.detail,
      environment: this.environment,
      accountId: this.accountId,
      symbols: this.listed.length,
      spotSymbols: [...this.spotWanted].map((id) => this.byId.get(id)?.name ?? String(id)),
    };
  }

  // ── requests from the terminal ────────────────────────────────────────────

  async symbols(): Promise<FeedSymbol[]> {
    await this.awaitReady();
    await this.ensureSymbols();
    return this.listed.map((record) => ({
      name: record.name,
      description: record.description,
      digits: this.digitsOf(record),
      contractSize: this.contractSizeOf(record),
    }));
  }

  async candles(query: CandlesQuery): Promise<FeedCandle[]> {
    const spec = PERIODS[query.timeframe];
    if (!spec) return [];
    await this.awaitReady();
    await this.ensureSymbols();

    const record = this.findSymbol(query.symbol);
    const accountId = this.accountId;
    if (!record) throw new Error(`cTrader does not offer a symbol named "${query.symbol}"`);
    if (accountId === null) throw new Error("cTrader link is down");
    this.wantSpots(record.id);

    const limit = Math.min(
      MAX_TRENDBARS,
      Math.max(1, Math.floor(query.limit ?? 500) || 1),
    );
    const toMs = Math.floor(query.toMs ?? Date.now());
    const key = `${record.id}:${spec.period}`;

    // 4-hour and longer bars may not sit on the terminal's grid. Learn where
    // this broker puts them once, from a wide sample, so every page of history
    // is relabelled the same way however few bars it returns.
    if (this.alignBars && spec.minutes > 60 && !this.gridOffsets.has(key)) {
      const sample = await this.request(PT.GET_TRENDBARS_REQ, {
        ctidTraderAccountId: accountId,
        symbolId: record.id,
        period: spec.period,
        toTimestamp: toMs,
        count: GRID_SAMPLE_BARS,
      });
      const offset = estimateGridOffset(this.decodeAll(sample), spec.minutes);
      if (offset !== null) this.gridOffsets.set(key, offset);
    }

    const reply = await this.request(PT.GET_TRENDBARS_REQ, {
      ctidTraderAccountId: accountId,
      symbolId: record.id,
      period: spec.period,
      toTimestamp: toMs,
      // The gateway hands back one bar fewer than the count asked for — a
      // count of 1 returns nothing — so ask for one more than is wanted.
      count: Math.min(MAX_TRENDBARS, limit + 1),
    });

    // From here on, live quotes for this symbol are filed under these labels.
    const bars = this.decodeAll(reply);
    const gridOffset = this.gridOffsets.get(key) ?? 0;
    const shift = this.alignBars ? tickShiftMs(bars, spec.minutes, gridOffset) : 0;
    this.tickShifts.set(record.id, shift ?? 0);
    this.tickShiftsByTimeframe.set(record.id, {
      ...(this.tickShiftsByTimeframe.get(record.id) ?? {}),
      [query.timeframe]: shift ?? 0,
    });

    return this.toCandles(bars, spec, gridOffset, query, limit);
  }

  /** Stream live prices for these symbols too, without charting them. */
  async watch(names: readonly string[]): Promise<string[]> {
    await this.awaitReady();
    await this.ensureSymbols();
    const watched: string[] = [];
    for (const name of names) {
      const record = this.findSymbol(name);
      if (!record) continue;
      this.wantSpots(record.id);
      watched.push(record.name);
    }
    return watched;
  }

  // ── session ───────────────────────────────────────────────────────────────

  private openSession(): void {
    if (!this.running) return;
    this.clearRetry();
    this.setState(
      this.everConnected ? "reconnecting" : "connecting",
      this.failures ? `attempt ${this.failures + 1}` : null,
    );

    let credentials: FeedCredentials;
    try {
      credentials = this.getCredentials();
    } catch (error) {
      this.refuse(`credentials could not be read: ${describe(error)}`);
      return;
    }
    const missing = (["clientId", "clientSecret", "accessToken"] as const).filter(
      (field) => !credentials[field]?.trim(),
    );
    if (missing.length > 0) {
      this.refuse(`${missing.join(", ")} missing — see examples/ctrader-adapter/README.md`);
      return;
    }

    const host = this.preferredHost;
    let opening: UplinkSocket | Promise<UplinkSocket>;
    try {
      opening = this.openUplink(host);
    } catch (error) {
      this.scheduleReconnect(`could not open a connection to ${UPLINK_HOSTS[host]}: ${describe(error)}`);
      return;
    }
    if (opening instanceof Promise) {
      // A Workers client socket arrives through an async fetch upgrade.
      opening.then(
        (socket) => this.attachSocket(socket, credentials, host),
        (error: unknown) => {
          this.scheduleReconnect(`could not open a connection to ${UPLINK_HOSTS[host]}: ${describe(error)}`);
        },
      );
      return;
    }
    this.attachSocket(opening, credentials, host);
  }

  /** Wire the session handlers; shared by the sync (Node) and async (Workers) uplinks. */
  private attachSocket(socket: UplinkSocket, credentials: FeedCredentials, host: UplinkHost): void {
    if (!this.running) {
      // The hub stopped while the socket was being opened.
      socket.close();
      return;
    }
    this.socket = socket;
    let opened = false;

    socket.onopen = () => {
      opened = true;
      this.clearConnectTimer();
      void this.establish(socket, credentials);
    };
    socket.onmessage = (data) => {
      if (socket === this.socket) this.onFrame(data);
    };
    socket.onerror = (message) => this.log(`uplink error: ${message}`);
    socket.onclose = () => {
      this.clearConnectTimer();
      // Closed because we replaced or stopped it; that path cleans up itself.
      if (socket !== this.socket) return;
      this.socketClosed(opened);
    };

    this.connectTimer = setTimeout(() => {
      if (socket === this.socket) {
        this.log(`no answer from ${UPLINK_HOSTS[host]} within ${CONNECT_TIMEOUT_MS}ms`);
        socket.close();
      }
    }, CONNECT_TIMEOUT_MS);
  }

  /** Application auth, then find an account, then open a price session on it. */
  private async establish(socket: UplinkSocket, credentials: FeedCredentials): Promise<void> {
    let step = "application auth";
    try {
      await this.request(PT.APPLICATION_AUTH_REQ, {
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret,
      });

      step = "access token";
      const reply = await this.request(PT.ACCOUNTS_BY_TOKEN_REQ, {
        accessToken: credentials.accessToken,
      });
      if (socket !== this.socket) return;

      const reachable = this.reachableAccounts(reply);
      step = "account";
      const account = this.chooseAccount(reachable, credentials.accountId);
      const host: UplinkHost = account.isLive ? "live" : "demo";
      if (host !== this.preferredHost) {
        this.preferredHost = host;
        this.log(`account ${account.ctidTraderAccountId} is ${host}; reopening on that gateway`);
        this.replaceSocket();
        return;
      }

      step = `account ${account.ctidTraderAccountId}`;
      await this.request(PT.ACCOUNT_AUTH_REQ, {
        ctidTraderAccountId: account.ctidTraderAccountId,
        accessToken: credentials.accessToken,
      });
      if (socket !== this.socket) return;

      this.accountId = account.ctidTraderAccountId;
      this.environment = this.environmentLabel ?? host;
      const resync = this.everConnected;
      this.everConnected = true;
      this.failures = 0;
      this.startHeartbeat();
      this.setState("connected", null, resync);
      void this.flushSpots();
      void this.ensureSymbols().catch((error: unknown) => {
        this.log(`symbols unavailable: ${describe(error)}`);
      });
    } catch (error) {
      if (socket !== this.socket) return; // superseded or stopped; that path reports
      this.failSession(error, step);
    }
  }

  private reachableAccounts(reply: Record<string, unknown>): ReachableAccount[] {
    const accounts: ReachableAccount[] = [];
    for (const raw of asObjects(reply.ctidTraderAccount)) {
      const id = toInt(raw.ctidTraderAccountId);
      if (Number.isInteger(id) && id > 0) {
        accounts.push({ ctidTraderAccountId: id, isLive: raw.isLive === true });
      }
    }
    return accounts;
  }

  /**
   * Which account to read prices through. Default is the first demo account:
   * it carries no money and quotes exactly like live. A live account is used
   * only when named and opted into.
   */
  private chooseAccount(reachable: ReachableAccount[], requested?: number): ReachableAccount {
    if (reachable.length === 0) {
      throw new CTraderError("NO_ACCOUNT", "the access token reaches no trading account");
    }
    if (requested !== undefined) {
      const named = reachable.find((account) => account.ctidTraderAccountId === requested);
      if (!named) {
        throw new CTraderError(
          "ACCOUNT_NOT_FOUND",
          `account ${requested} is not reachable with this access token`,
        );
      }
      if (named.isLive && !this.allowLive) {
        throw new CTraderError(
          "LIVE_ACCOUNT",
          `account ${requested} is live; set CTRADER_ALLOW_LIVE=1 to read prices through it`,
        );
      }
      return named;
    }
    const demo = reachable.find((account) => !account.isLive);
    if (demo) return demo;
    throw new CTraderError(
      "NO_DEMO_ACCOUNT",
      "the access token reaches no demo account; name one with CTRADER_ACCOUNT_ID " +
        "and set CTRADER_ALLOW_LIVE=1 to read prices through a live account",
    );
  }

  private socketClosed(everOpened: boolean): void {
    this.socket = null;
    this.stopHeartbeat();
    this.failPending(new CTraderError("DISCONNECTED", "the connection to cTrader was lost"));
    this.spotSubscribed.clear();
    if (!this.running) return;
    this.scheduleReconnect(everOpened ? "connection to cTrader lost" : "cTrader unreachable");
  }

  private scheduleReconnect(detail: string): void {
    const delay = Math.min(MAX_BACKOFF_MS, 1_000 * 2 ** this.failures);
    this.failures += 1;
    this.setState(
      this.everConnected ? "reconnecting" : "connecting",
      `${detail}; retrying in ${Math.round(delay / 1_000)}s`,
    );
    this.clearRetry();
    this.retryTimer = setTimeout(() => this.openSession(), delay);
  }

  /** The gateway said no. Tell the browser, back off, and try again in a minute. */
  private failSession(error: unknown, step: string): void {
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.stopHeartbeat();
    this.spotSubscribed.clear();

    if (error instanceof CTraderError && error.code !== "TIMEOUT" && error.code !== "DISCONNECTED") {
      this.refuse(`${step} refused — ${error.message}`);
      return;
    }
    this.scheduleReconnect(`${step} failed: ${describe(error)}`);
  }

  private refuse(detail: string): void {
    this.setState("refused", detail);
    this.clearRetry();
    this.retryTimer = setTimeout(() => this.openSession(), REFUSED_RETRY_MS);
  }

  /** Drop the current socket and open a fresh session on the preferred gateway. */
  private replaceSocket(): void {
    const socket = this.socket;
    this.socket = null;
    this.failPending(new CTraderError("DISCONNECTED", "session replaced"));
    this.stopHeartbeat();
    this.spotSubscribed.clear();
    socket?.close();
    this.openSession();
  }

  /**
   * cTrader can end an account session while the socket stays open; every
   * account request then fails with the same line. Drop the socket so the
   * session is reopened, but not faster than once per half minute.
   */
  private kickSession(): void {
    const now = Date.now();
    if (now - this.lastKickAt < SESSION_KICK_MIN_MS) return;
    this.lastKickAt = now;
    this.log("cTrader ended the account session; reconnecting");
    this.failSession(
      new CTraderError("DISCONNECTED", "cTrader ended the account session"),
      "session",
    );
  }

  private isReady(): boolean {
    return this.socket !== null && this.accountId !== null && this.state === "connected";
  }

  private async awaitReady(): Promise<void> {
    if (this.isReady()) return;
    const stalled = (): Error =>
      new Error(`the cTrader link is ${this.state}${this.detail ? ` — ${this.detail}` : ""}`);
    if (this.state === "refused" || this.state === "idle") throw stalled();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`timed out waiting for the cTrader link (${this.state})`));
      }, READY_WAIT_MS);
      const off = this.onEvent((event) => {
        if (event.type !== "status") return;
        if (event.state === "connected") {
          clearTimeout(timer);
          off();
          resolve();
        } else if (event.state === "refused" || event.state === "idle") {
          clearTimeout(timer);
          off();
          reject(stalled());
        }
      });
    });
  }

  // ── request/response ──────────────────────────────────────────────────────

  /** One request in flight at a time; the gateway drops the second of two. */
  private request(
    payloadType: number,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (!isUplinkAllowed(payloadType)) {
      return Promise.reject(
        new CTraderError("REFUSED_BY_BRIDGE", `payload type ${payloadType} is not market data`),
      );
    }
    const result = this.queue.then(
      () => this.sendAndWait(payloadType, payload),
      () => this.sendAndWait(payloadType, payload),
    );
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result.catch((error: unknown) => {
      if (error instanceof CTraderError && error.sessionLost) this.kickSession();
      throw error;
    });
  }

  private sendAndWait(
    payloadType: number,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const socket = this.socket;
    if (!socket) return Promise.reject(new CTraderError("DISCONNECTED", "cTrader link is down"));
    if (this.pending) {
      return Promise.reject(new CTraderError("BUSY", "another request is already in flight"));
    }
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = `opencharts-${++this.sequence}`;
      const timer = setTimeout(() => {
        if (this.pending?.id !== id) return;
        this.clearPending();
        reject(new CTraderError("TIMEOUT", `no reply to payload type ${payloadType}`));
      }, REQUEST_TIMEOUT_MS);
      this.pending = { id, resolve, reject, timer };
      try {
        socket.send(JSON.stringify({ clientMsgId: id, payloadType, payload }));
      } catch (error) {
        this.clearPending();
        reject(error instanceof Error ? error : new CTraderError("SEND_FAILED", describe(error)));
      }
    });
  }

  private clearPending(): void {
    if (!this.pending) return;
    clearTimeout(this.pending.timer);
    this.pending = null;
  }

  private failPending(error: Error): void {
    const pending = this.pending;
    this.clearPending();
    pending?.reject(error);
  }

  private onFrame(data: string): void {
    let frame: WireFrame;
    try {
      frame = JSON.parse(data) as WireFrame;
    } catch {
      this.log("ignored a frame that was not JSON");
      return;
    }
    const type = Number(frame.payloadType);
    const payload =
      typeof frame.payload === "object" && frame.payload !== null
        ? (frame.payload as Record<string, unknown>)
        : {};

    if (frame.clientMsgId && this.pending?.id === frame.clientMsgId) {
      const pending = this.pending;
      this.clearPending();
      if (type === PT.ERROR_RES) {
        pending.reject(
          new CTraderError(text(payload.errorCode) || "ERROR", text(payload.description) || undefined),
        );
      } else {
        pending.resolve(payload);
      }
      return;
    }

    if (type === PT.SPOT_EVENT) {
      this.onSpot(payload);
    } else if (type === PT.TOKEN_INVALIDATED_EVENT) {
      this.failSession(
        new CTraderError("TOKEN_INVALIDATED", "cTrader invalidated the access token"),
        "access token",
      );
    } else if (type === PT.CLIENT_DISCONNECT_EVENT) {
      this.failSession(
        new CTraderError("DISCONNECTED", "cTrader closed the connection"),
        "session",
      );
    } else if (type === PT.ERROR_RES) {
      this.log(`cTrader error: ${text(payload.errorCode)} ${text(payload.description)}`.trim());
    }
  }

  /**
   * A spot event may carry only the side that moved; keep both and wait for a
   * pair. One side can also move before the other is reported, so a pair whose
   * sides have crossed is held back until they agree again: the terminal should
   * never be shown a bid above the ask.
   */
  private onSpot(payload: Record<string, unknown>): void {
    const record = this.byId.get(toInt(payload.symbolId));
    if (!record?.listed) return;
    const quote = this.quotes.get(record.id) ?? { bid: Number.NaN, ask: Number.NaN };
    if (payload.bid !== undefined) quote.bid = toInt(payload.bid) / PRICE_SCALE;
    if (payload.ask !== undefined) quote.ask = toInt(payload.ask) / PRICE_SCALE;
    this.quotes.set(record.id, quote);
    if (!(quote.bid > 0) || !(quote.ask > 0) || quote.bid > quote.ask) return;

    // A live spot event carries no time of its own. The ones that do carry a
    // `timestamp` open a subscription and describe the previous session, whose
    // close can be years back — so the quote is timed by this clock instead.
    const quotedAt = Date.now();
    const timeShifts = this.tickShiftsByTimeframe.get(record.id);
    this.emit({
      type: "tick",
      symbol: record.name,
      bid: quote.bid,
      ask: quote.ask,
      timestamp: quotedAt + (this.tickShifts.get(record.id) ?? 0),
      quotedAt,
      ...(timeShifts ? { timeShifts } : {}),
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.isReady()) return;
      try {
        this.socket?.send(JSON.stringify({ payloadType: PT.HEARTBEAT, payload: {} }));
      } catch (error) {
        this.log(`heartbeat failed: ${describe(error)}`);
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer === null) return;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private clearRetry(): void {
    if (this.retryTimer === null) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private clearConnectTimer(): void {
    if (this.connectTimer === null) return;
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  // ── symbols ───────────────────────────────────────────────────────────────

  private ensureSymbols(): Promise<void> {
    if (this.symbolsLoaded) return Promise.resolve();
    if (this.loadingSymbols) return this.loadingSymbols;
    const accountId = this.accountId;
    if (accountId === null) return Promise.reject(new Error("cTrader link is down"));

    const loading = this.loadSymbols(accountId).then(
      () => {
        this.symbolsLoaded = true;
        this.offerPreviewQuotes();
      },
      (error: unknown) => {
        throw new Error(`cTrader symbol list unavailable: ${describe(error)}`);
      },
    );
    // Clear the latch only once it has settled, so a failed load is retried.
    this.loadingSymbols = loading.finally(() => {
      this.loadingSymbols = null;
    });
    return this.loadingSymbols;
  }

  private async loadSymbols(accountId: number): Promise<void> {
    const listing = await this.request(PT.SYMBOLS_LIST_REQ, { ctidTraderAccountId: accountId });
    const items = asObjects(listing.symbol);
    // A broker keeps instruments it has switched off — delisted stocks, mostly
    // — in the list with `enabled: false`; the real gateway says so explicitly.
    // Leave them out. Only if a gateway never populated the field at all is
    // everything listed instead, since then nothing can be told apart.
    const reportsEnabled = items.some((item) => item.enabled === true);
    const all: SymbolRecord[] = [];
    for (const item of items) {
      const id = toInt(item.symbolId);
      const name = text(item.symbolName).trim();
      if (!Number.isInteger(id) || id <= 0 || name === "") continue;
      all.push({
        id,
        name,
        description: text(item.description).trim() || null,
        sorting: intOr(item.sortingNumber, 0),
        digits: null,
        lotSize: null,
        // With a filter, list what was asked for even if the broker disabled
        // trading on it; its prices are still worth charting.
        listed: this.only ? this.only.has(name.toUpperCase()) : !reportsEnabled || item.enabled === true,
      });
    }
    this.all = all;
    this.byId = new Map(all.map((record) => [record.id, record]));

    const rank = new Map(this.priority.map((name, index) => [name, index]));
    this.listed = all
      .filter((record) => record.listed)
      .sort(
        (a, b) =>
          (rank.get(a.name.toUpperCase()) ?? this.priority.length) -
            (rank.get(b.name.toUpperCase()) ?? this.priority.length) ||
          a.sorting - b.sorting ||
          a.name.localeCompare(b.name),
      );
    if (this.only) {
      const missing = [...this.only].filter(
        (name) => !this.listed.some((record) => record.name.toUpperCase() === name),
      );
      if (missing.length > 0) this.log(`not offered by this account: ${missing.join(", ")}`);
    }

    // Prices, digits and limits live in the full symbol, not the light one.
    const ids = this.listed.map((record) => record.id);
    for (let start = 0; start < ids.length; start += SYMBOL_BATCH) {
      const detail = await this.request(PT.SYMBOL_BY_ID_REQ, {
        ctidTraderAccountId: accountId,
        symbolId: ids.slice(start, start + SYMBOL_BATCH),
      });
      for (const item of asObjects(detail.symbol)) {
        const record = this.byId.get(toInt(item.symbolId));
        if (!record) continue;
        record.digits = toInt(item.digits);
        record.lotSize = toInt(item.lotSize);
      }
    }
    this.log(
      `${this.listed.length} symbols available` +
        (this.listed.length < this.all.length ? ` (${this.all.length} offered in total)` : ""),
    );
  }

  private digitsOf(record: SymbolRecord): number {
    const digits = record.digits;
    return typeof digits === "number" && Number.isInteger(digits) && digits >= 0 && digits <= 8
      ? digits
      : 5;
  }

  /** The gateway states a lot in hundredths of a unit; a hundred thousand euro is 10 000 000. */
  private contractSizeOf(record: SymbolRecord): number {
    const lotSize = record.lotSize;
    return typeof lotSize === "number" && Number.isFinite(lotSize) && lotSize > 0 ? lotSize / 100 : 1;
  }

  private findSymbol(name: string): SymbolRecord | undefined {
    const wanted = name.trim().toUpperCase();
    return this.all.find((record) => record.name.toUpperCase() === wanted);
  }

  // ── live prices ───────────────────────────────────────────────────────────

  private wantSpots(symbolId: number): void {
    if (this.spotWanted.size >= MAX_SPOT_SYMBOLS && !this.spotWanted.has(symbolId)) return;
    this.spotWanted.add(symbolId);
    void this.flushSpots();
  }

  /** Prices for the top of the watchlist, so it is alive before anything is charted. */
  private offerPreviewQuotes(): void {
    for (const record of this.listed.slice(0, this.spotPreviewCount)) this.spotWanted.add(record.id);
    void this.flushSpots();
  }

  private async flushSpots(): Promise<void> {
    if (this.flushingSpots || !this.isReady()) return;
    this.flushingSpots = true;
    try {
      for (;;) {
        if (!this.isReady()) return;
        const accountId = this.accountId;
        if (accountId === null) return;
        const missing = [...this.spotWanted]
          .filter((id) => !this.spotSubscribed.has(id))
          .slice(0, SPOT_BATCH);
        if (missing.length === 0) return;
        await this.request(PT.SUBSCRIBE_SPOTS_REQ, {
          ctidTraderAccountId: accountId,
          symbolId: missing,
        });
        for (const id of missing) this.spotSubscribed.add(id);
        this.log(`live prices on: ${missing.map((id) => this.byId.get(id)?.name ?? id).join(", ")}`);
      }
    } catch (error) {
      this.log(`spot subscription failed: ${describe(error)}`);
    } finally {
      this.flushingSpots = false;
    }
  }

  // ── history ───────────────────────────────────────────────────────────────

  private decodeAll(reply: Record<string, unknown>): DecodedBar[] {
    const bars: DecodedBar[] = [];
    for (const raw of Array.isArray(reply.trendbar) ? reply.trendbar : []) {
      const bar = decodeTrendbar(raw);
      if (bar) bars.push(bar);
    }
    return bars;
  }

  private toCandles(
    bars: readonly DecodedBar[],
    spec: PeriodSpec,
    gridOffset: number,
    query: CandlesQuery,
    limit: number,
  ): FeedCandle[] {
    // The gateway may stamp a bar with its first tick's minute, so two can
    // collide once relabelled; the later record wins.
    const byTime = new Map<number, FeedCandle>();
    for (const bar of bars) {
      if (!(bar.minutes > 0)) continue;
      const minutes = this.alignBars
        ? alignBarMinutes(bar.minutes, spec.minutes, gridOffset)
        : bar.minutes;
      byTime.set(minutes, {
        time: minutes * 60,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    }
    const fromMs = query.fromMs ?? Number.NEGATIVE_INFINITY;
    const toMs = query.toMs === undefined ? Number.POSITIVE_INFINITY : Math.floor(query.toMs);
    return [...byTime.values()]
      .sort((a, b) => a.time - b.time)
      .filter((candle) => candle.time * 1000 >= fromMs && candle.time * 1000 < toMs)
      .slice(-limit);
  }

  // ── events ────────────────────────────────────────────────────────────────

  private setState(state: FeedState, detail: string | null = null, resync = false): void {
    this.state = state;
    this.detail = detail;
    const label = this.environment === null ? "" : ` [${this.environment}]`;
    this.log(`link ${state}${detail ? ` — ${detail}` : ""}${label}`);
    const status: FeedStatus = { type: "status", state };
    if (detail) status.detail = detail;
    if (this.environment) status.environment = this.environment;
    if (resync) status.resync = true;
    this.lastStatus = status;
    this.emit(status);
  }

  private emit(event: FeedEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        this.log(`a listener threw: ${describe(error)}`);
      }
    }
  }
}
