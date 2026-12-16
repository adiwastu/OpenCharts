import { describe, expect, it } from "vitest";
import {
  chartClockShiftMs,
  formatCountdown,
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
