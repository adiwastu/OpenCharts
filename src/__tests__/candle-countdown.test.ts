import { describe, expect, it } from "vitest";
import {
  chartClockShiftMs,
  chartTickTimeMs,
  formatCountdown,
  getCandleBucketTime,
  nextCandleCloseMs,
} from "../pages/trading/utils.ts";

const H4 = 4 * 60 * 60_000;

describe("candle countdown timing", () => {
  it("uses the same shifted clock as 4h relabelled bars", () => {
    const now = Date.UTC(2026, 11, 16, 17, 20, 0);
    const shiftedTick = Date.UTC(2026, 11, 16, 15, 20, 0);
    const lastBarOpenSec = Date.UTC(2026, 11, 16, 8, 0, 0) / 1000;

    const shift = chartClockShiftMs(shiftedTick, now);
    expect(shift).toBe(-2 * 60 * 60_000);

    const closeAt = nextCandleCloseMs(lastBarOpenSec, H4, now + shift);
    expect(closeAt).toBe(Date.UTC(2026, 11, 16, 16, 0, 0));
    expect(formatCountdown(Math.ceil((closeAt - (now + shift)) / 1000))).toBe("40:00");
  });

  it("rounds ordinary quote latency to the feed shift minute", () => {
    const now = Date.UTC(2026, 11, 16, 17, 20, 0);
    expect(chartClockShiftMs(now - 250, now)).toBe(0);
    expect(chartClockShiftMs(now - 2 * 60 * 60_000 - 250, now)).toBe(-2 * 60 * 60_000);
    expect(chartClockShiftMs(null, now)).toBe(0);
  });

  it("advances past a stale history bar without a long loop", () => {
    const lastBarOpenSec = Date.UTC(2026, 11, 10, 8, 0, 0) / 1000;
    const now = Date.UTC(2026, 11, 16, 17, 20, 0);
    const closeAt = nextCandleCloseMs(lastBarOpenSec, H4, now);
    expect(closeAt).toBe(Date.UTC(2026, 11, 16, 20, 0, 0));
    expect(closeAt).toBeGreaterThan(now);
    expect(closeAt - now).toBeLessThanOrEqual(H4);
  });
});

describe("chart tick bucketing time", () => {
  const quotedAt = Date.UTC(2026, 11, 16, 13, 30, 0);
  const H2 = 2 * 60 * 60_000;

  it("applies this chart's shift to the quote's real time", () => {
    const tick = {
      timestamp: quotedAt + H2,
      quotedAt,
      timeShifts: { "4h": -H2, "15m": 0 },
    };
    expect(chartTickTimeMs(tick, "4h")).toBe(quotedAt - H2);
    expect(chartTickTimeMs(tick, "15m")).toBe(quotedAt);
  });

  it("keeps the 4h bucket when another client switches the global shift", () => {
    const actual = Date.UTC(2026, 11, 30, 13, 30, 0);
    const tick = {
      timestamp: actual,
      quotedAt: actual,
      timeShifts: { "4h": -H2, "15m": 0 },
    };
    const bucketOf = (ms: number) => getCandleBucketTime(ms, "4h");
    expect(bucketOf(chartTickTimeMs(tick, "4h")!)).toBe(
      Date.UTC(2026, 11, 30, 8, 0, 0) / 1000,
    );
    // The global timestamp (written by the 15m request) would have started
    // the next 4h bar four hours early and lost the forming bar's wick.
    expect(bucketOf(tick.timestamp)).toBe(Date.UTC(2026, 11, 30, 12, 0, 0) / 1000);
  });

  it("falls back to the feed's shifted timestamp when no per-timeframe value exists", () => {
    expect(chartTickTimeMs({ timestamp: quotedAt - H2 }, "4h")).toBe(quotedAt - H2);
    expect(chartTickTimeMs({ timestamp: quotedAt, quotedAt }, "4h")).toBe(quotedAt);
    expect(chartTickTimeMs({ timestamp: Number.NaN }, "4h")).toBeNull();
  });

  it("ignores a tick from another timeframe until the feed covers this chart", () => {
    expect(
      chartTickTimeMs({ timestamp: quotedAt, quotedAt, timeShifts: { "15m": 0 } }, "4h"),
    ).toBeNull();
  });
});
