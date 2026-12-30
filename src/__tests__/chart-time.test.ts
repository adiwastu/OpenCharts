import { TickMarkType, type UTCTimestamp } from "lightweight-charts";
import { describe, expect, it } from "vitest";
import {
  formatChartCrosshair,
  formatChartTickMark,
} from "../pages/trading/chartTime.ts";

const H2 = 2 * 60 * 60_000;
const ts = (ms: number) => (ms / 1000) as UTCTimestamp;

describe("chart WIB formatting", () => {
  it("renders intraday UTC timestamps as Jakarta time", () => {
    const timestamp = ts(Date.UTC(2026, 11, 16, 17, 20, 0));
    expect(formatChartTickMark(timestamp, TickMarkType.Time)).toBe("00:20");
    expect(formatChartTickMark(timestamp, TickMarkType.DayOfMonth)).toBe("17");
    expect(formatChartTickMark(timestamp, TickMarkType.Month)).toBe("Dec");
    expect(formatChartTickMark(timestamp, TickMarkType.Year)).toBe("2026");
    expect(formatChartCrosshair(timestamp)).toBe("17 Dec '26 00:20");
  });

  it("includes seconds for the 1m crosshair", () => {
    const timestamp = ts(Date.UTC(2026, 11, 16, 17, 20, 5));
    expect(formatChartTickMark(timestamp, TickMarkType.TimeWithSeconds)).toBe("00:20:05");
    expect(formatChartCrosshair(timestamp, 0, true)).toBe("17 Dec '26 00:20:05");
  });

  it("undoes the 4h feed relabel shift before formatting", () => {
    // Chart 08:00 is the cTrader 10:00 UTC bar after its -2h relabel.
    const chartTime = ts(Date.UTC(2026, 11, 16, 8, 0, 0));
    expect(formatChartTickMark(chartTime, TickMarkType.Time, -H2)).toBe("17:00");
    expect(formatChartCrosshair(chartTime, -H2)).toBe("16 Dec '26 17:00");
  });

  it("undoes the daily forward relabel without losing the local date", () => {
    // Chart midnight is the cTrader 22:00 UTC daily bar after its +2h relabel.
    const chartTime = ts(Date.UTC(2026, 11, 17, 0, 0, 0));
    expect(formatChartCrosshair(chartTime, H2)).toBe("17 Dec '26 05:00");
  });

  it("returns null/empty for unusable input", () => {
    expect(formatChartTickMark(Number.NaN as UTCTimestamp, TickMarkType.Time)).toBeNull();
    expect(formatChartCrosshair(Number.NaN as UTCTimestamp)).toBe("");
  });
});
