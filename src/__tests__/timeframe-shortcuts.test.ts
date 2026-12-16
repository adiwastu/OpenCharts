import { describe, expect, it } from "vitest";
import { timeframeForNumberKey } from "../pages/trading/timeframeShortcuts.ts";
import { TIMEFRAMES } from "../pages/trading/constants.ts";

describe("timeframe number shortcuts", () => {
  it("follows the visible timeframe buttons left to right", () => {
    const favorites = ["1m", "5m", "15m", "1h", "4h"] as const;
    expect(timeframeForNumberKey("1", favorites)).toBe("1m");
    expect(timeframeForNumberKey("2", favorites)).toBe("5m");
    expect(timeframeForNumberKey("3", favorites)).toBe("15m");
    expect(timeframeForNumberKey("4", favorites)).toBe("1h");
    expect(timeframeForNumberKey("5", favorites)).toBe("4h");
  });

  it("includes 30m, 1d and 1w when all timeframes are shown", () => {
    expect(timeframeForNumberKey("4", TIMEFRAMES)).toBe("30m");
    expect(timeframeForNumberKey("5", TIMEFRAMES)).toBe("1h");
    expect(timeframeForNumberKey("6", TIMEFRAMES)).toBe("4h");
    expect(timeframeForNumberKey("7", TIMEFRAMES)).toBe("1d");
    expect(timeframeForNumberKey("8", TIMEFRAMES)).toBe("1w");
  });

  it("ignores non-digit and out-of-range keys", () => {
    expect(timeframeForNumberKey("0", TIMEFRAMES)).toBeNull();
    expect(timeframeForNumberKey("9", TIMEFRAMES)).toBeNull();
    expect(timeframeForNumberKey("a", TIMEFRAMES)).toBeNull();
  });
});
