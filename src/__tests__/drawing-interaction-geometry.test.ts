import { describe, expect, it } from "vitest";
import {
  cycleHit,
  hitTest,
  hitTestAll,
} from "@/lib/chart-plugins/drawing-tools/hit-test";
import { snapAngle, snapSquare } from "@/lib/chart-plugins/drawing-tools/geometry";
import { stepTimeByBars } from "@/lib/chart-plugins/drawing-tools/nudge";
import type { ResolvedEntry } from "@/lib/chart-plugins/drawing-tools/types";
import type { DrawingLine } from "@/pages/trading/constants";

function box(id: string, overrides: Partial<ResolvedEntry> = {}): ResolvedEntry {
  const d: DrawingLine = {
    id,
    type: "rectangle",
    price: 100,
    price2: 90,
    time: 1_700_000_000,
    time2: 1_700_003_600,
    color: "#000000",
  };
  return {
    d,
    x1: 100,
    y1: 100,
    x2: 300,
    y2: 200,
    state: "normal",
    ...overrides,
  };
}

describe("Shift constraints", () => {
  it("snaps a line to the nearest 45-degree direction", () => {
    const snapped = snapAngle({ x: 0, y: 0 }, { x: 100, y: 8 });
    expect(snapped.y).toBeCloseTo(0, 5);
    expect(Math.hypot(snapped.x, snapped.y)).toBeCloseTo(Math.hypot(100, 8), 5);
  });

  it("keeps the dragged quadrant when squaring a box", () => {
    expect(snapSquare({ x: 0, y: 0 }, { x: 100, y: 20 })).toEqual({ x: 100, y: 100 });
    expect(snapSquare({ x: 0, y: 0 }, { x: -30, y: -80 })).toEqual({ x: -80, y: -80 });
    expect(snapSquare({ x: 0, y: 0 }, { x: 100, y: -20 })).toEqual({ x: 100, y: -100 });
  });
});

describe("stacked-drawing hit testing", () => {
  const bottom = box("bottom", { x1: 50, y1: 50, x2: 350, y2: 250 });
  const top = box("top");

  it("normal click returns only the topmost drawing", () => {
    expect(hitTest([bottom, top], { x: 200, y: 150 })?.id).toBe("top");
  });

  it("Alt+click can walk every drawing under the cursor", () => {
    const hits = hitTestAll([bottom, top], { x: 200, y: 150 });
    expect(hits.map((hit) => hit.id)).toEqual(["top", "bottom"]);
  });

  it("Alt+click cycles top -> next -> top, and starts at the top", () => {
    const hits = hitTestAll([bottom, top], { x: 200, y: 150 });
    expect(cycleHit(hits, [])?.id).toBe("top");
    expect(cycleHit(hits, ["top"])?.id).toBe("bottom");
    expect(cycleHit(hits, ["bottom"])?.id).toBe("top");
  });
});

describe("bar-key nudge", () => {
  const friday = 1_797_000_000;
  const monday = friday + 2 * 86_400;
  const times = [friday, friday + 900, monday, monday + 900];

  it("steps to the real next bar across a weekend gap", () => {
    expect(stepTimeByBars(friday + 900, 1, times, 900)).toBe(monday);
    expect(stepTimeByBars(monday, -1, times, 900)).toBe(friday + 900);
  });

  it("falls back to the timeframe interval off-grid or past the edge", () => {
    expect(stepTimeByBars(friday + 450, 1, times, 900)).toBe(friday + 450 + 900);
    expect(stepTimeByBars(monday + 900, 2, times, 900)).toBe(monday + 900 + 2 * 900);
  });
});
