import type { CandlestickData, Time } from "lightweight-charts";
import type { CandleData } from "../../lib/indicators.ts";
import { KNOWN_CURRENCIES } from "./constants.ts";
import type { Timeframe } from "./constants.ts";

/** Derive pip (decimal) precision from symbolInfo.tickSize or symbol name */
export function getPipDigits(
  symbolInfo?: { tickSize?: number | string },
  symbolName?: string,
): number {
  const symbolDecimals = _symbolNameDecimals(symbolName);
  if (symbolInfo?.tickSize) {
    const s = String(symbolInfo.tickSize);
    const tickDecimals = s.includes(".")
      ? s.split(".")[1]!.replace(/0+$/, "").length || s.split(".")[1]!.length
      : 0;
    // Use the higher of tick-derived or symbol-name-derived so forex pairs
    // (tickSize=0.0001) still show 5 decimal places instead of 4.
    return Math.max(tickDecimals, symbolDecimals, 2);
  }
  return symbolDecimals;
}

function _symbolNameDecimals(symbolName?: string): number {
  if (!symbolName) return 5;
  const n = symbolName.toUpperCase();
  if (n.includes("JPY") || n.includes("XAU") || n.includes("GOLD")) return 3;
  if (n.includes("BTC") || n.includes("ETH")) return 2;
  if (n.includes("US30") || n.includes("SPX") || n.includes("NAS") || n.includes("DAX")) return 2;
  return 5;
}

/** Get the minMove for lightweight-charts priceFormat from pip digits */
export function getMinMove(pipDigits: number): number {
  return Number((1 / Math.pow(10, pipDigits)).toFixed(pipDigits + 1));
}

/** Parse timestamp to unix seconds */
export function toUnixSeconds(ts: number | string | Date): number {
  if (typeof ts === "number") return ts > 1e12 ? Math.floor(ts / 1000) : ts;
  return Math.floor(new Date(ts).getTime() / 1000);
}

/** Normalise a numeric timestamp to unix milliseconds (accepts seconds or ms) */
export function toUnixMs(ts: number): number {
  return ts > 1e12 ? ts : ts * 1000;
}

/**
 * The cTrader feed relabels 4h+ bars onto the chart's UTC grid and shifts
 * live ticks by the same amount so ticks land in the bar they belong to.
 * The countdown has to use that same shifted clock, otherwise it measures
 * shifted bar labels against unshifted wall time (4h XAUUSD was 2h off).
 *
 * The feed's shift is whole minutes; rounding the observed tick offset also
 * removes ordinary quote latency from the estimate.
 */
export function chartClockShiftMs(
  tickTimestampMs: number | null,
  wallNowMs: number,
): number {
  if (tickTimestampMs === null || !Number.isFinite(tickTimestampMs)) return 0;
  const shift = Math.round((tickTimestampMs - wallNowMs) / 60_000) * 60_000;
  return shift === 0 ? 0 : shift;
}

/**
 * Convert a live quote to the timestamp of the bar it belongs in for
 * `timeframe`, unix ms.
 *
 * A feed can relabel 4h+ bars onto the chart's UTC grid and serve several
 * charts from one stream. When it sends the quote's real time plus a shift for
 * each timeframe it has served, use THIS chart's shift; otherwise another
 * chart requesting a different timeframe can move this chart's ticks into the
 * wrong bucket and reset the forming bar's high/low. Older feeds that only
 * send the already-shifted `timestamp` keep working through the fallback.
 */
export function chartTickTimeMs(
  tick: {
    timestamp?: number;
    quotedAt?: number;
    timeShifts?: Record<string, number>;
  },
  timeframe: string,
): number | null {
  if (typeof tick.quotedAt === "number" && Number.isFinite(tick.quotedAt)) {
    const shift = tick.timeShifts?.[timeframe];
    if (typeof shift === "number" && Number.isFinite(shift)) {
      return toUnixMs(tick.quotedAt) + shift;
    }
    // The feed tracks shifts per timeframe. If it sent a map that does not
    // cover this chart yet, this tick predates the chart's first history
    // request — using its global timestamp could jump the forming bar.
    if (tick.timeShifts) return null;
  }
  if (typeof tick.timestamp !== "number" || !Number.isFinite(tick.timestamp)) return null;
  return toUnixMs(tick.timestamp);
}

/**
 * Which previously painted bar history must keep after `series.setData`.
 *
 * Feeds such as cTrader return closed bars only, so the in-progress bar is
 * painted solely from ticks. When history lands, keep that bar if history has
 * not reached it yet; otherwise drop it so a stale tick-built bar cannot
 * override a fresher historical one.
 */
export function formingBarAfterHistory<T extends { time: number | Time }>(
  previous: T | null,
  paintedLast: T | null,
): T | null {
  if (!previous) return null;
  if (paintedLast && Number(previous.time) <= Number(paintedLast.time)) return null;
  return previous;
}

/** Next bar close strictly after `nowMs` for a bar opened at `lastBarOpenSec`. */
export function nextCandleCloseMs(
  lastBarOpenSec: number,
  intervalMs: number,
  nowMs: number,
): number {
  const firstClose = lastBarOpenSec * 1000 + intervalMs;
  if (firstClose > nowMs) return firstClose;
  const periods = Math.ceil((nowMs - firstClose + 1) / intervalMs);
  return firstClose + periods * intervalMs;
}

/** Convert candles for indicator lib */
export function toIndicatorCandles(candles: CandlestickData<Time>[]): CandleData[] {
  return candles.map((c) => ({
    time: c.time as number,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: 0,
  }));
}

/** Format seconds remaining as M:SS or H:MM:SS */
export function formatCountdown(totalSec: number): string {
  if (totalSec <= 0) return "0:00";
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = Math.floor(totalSec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Extract currency codes from a symbol name */
export function extractCurrencies(symbol: string): string[] {
  const upper = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  const found: string[] = [];
  for (const c of KNOWN_CURRENCIES) {
    if (upper.includes(c)) found.push(c);
  }
  if (found.length === 0 && upper.length >= 6) {
    found.push(upper.slice(0, 3), upper.slice(3, 6));
  }
  return [...new Set(found)];
}

/** Return the candle-bucket start (unix seconds) for a given timestamp */
export function getCandleBucketTime(timestampMs: number, tf: Timeframe): number {
  const SEC = 1000;
  const intervals: Record<Timeframe, number> = {
    "1m": 60 * SEC,
    "5m": 5 * 60 * SEC,
    "15m": 15 * 60 * SEC,
    "30m": 30 * 60 * SEC,
    "1h": 60 * 60 * SEC,
    "4h": 4 * 60 * 60 * SEC,
    "1d": 24 * 60 * 60 * SEC,
    "1w": 7 * 24 * 60 * 60 * SEC,
  };
  const ms = intervals[tf];
  return Math.floor((Math.floor(timestampMs / ms) * ms) / 1000);
}
