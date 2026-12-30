import { describe, expect, it } from "vitest";
import { formingBarAfterHistory } from "../pages/trading/utils.ts";

const H4 = 4 * 60 * 60;
const bar = (time: number, low: number) => ({
  time,
  open: 100,
  high: 100,
  low,
  close: 100,
});

describe("forming bar after a history refresh", () => {
  it("keeps the tick-built bar when history stops at the previous close", () => {
    const forming = bar(1_800_000_000, 97.5);
    const historical = bar(1_799_985_600, 98);
    expect(formingBarAfterHistory(forming, historical)).toBe(forming);
  });

  it("does not let a tick-built bar override a newer historical bar", () => {
    const forming = bar(1_800_000_000, 97.5);
    const historical = bar(1_800_000_000, 96);
    expect(formingBarAfterHistory(forming, historical)).toBeNull();
    expect(formingBarAfterHistory(forming, bar(1_800_014_400, 96))).toBeNull();
  });

  it("returns nothing when there was no forming bar", () => {
    expect(formingBarAfterHistory(null, null)).toBeNull();
  });

  it("preserves the accumulated low/high of the forming bar", () => {
    const forming = bar(1_800_000_000, 97.5);
    const kept = formingBarAfterHistory(forming, bar(1_800_000_000 - H4, 98));
    expect(kept).toBe(forming);
    expect(kept?.low).toBe(97.5);
  });
});
