import { describe, expect, it } from "vitest";
import type { DrawingLine } from "../pages/trading/constants.ts";
import {
  defaultVisibleTimeframes,
  drawingTimeframeLabel,
  drawingTimeframes,
  isDrawingVisibleOnTimeframe,
} from "../pages/trading/drawingVisibility.ts";

function drawing(overrides: Partial<DrawingLine> = {}): DrawingLine {
  return {
    id: "d1",
    type: "rectangle",
    price: 3500,
    color: "#2196F3",
    ...overrides,
  };
}

describe("drawing timeframe visibility", () => {
  it("shows an unscoped drawing on every timeframe", () => {
    const d = drawing();
    expect(drawingTimeframes(d)).toBeNull();
    expect(drawingTimeframeLabel(d)).toBe("");
    for (const tf of ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"] as const) {
      expect(isDrawingVisibleOnTimeframe(d, tf)).toBe(true);
    }
  });

  it("keeps the legacy only-created-timeframe behaviour", () => {
    const d = drawing({ visibility: "tf", createdTf: "15m" });
    expect(drawingTimeframes(d)).toEqual(["15m"]);
    expect(isDrawingVisibleOnTimeframe(d, "15m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "1h")).toBe(false);
  });

  it("honours an explicit mixed timeframe list", () => {
    const d = drawing({ visibleTimeframes: ["5m", "15m", "30m"] });
    expect(drawingTimeframes(d)).toEqual(["5m", "15m", "30m"]);
    expect(drawingTimeframeLabel(d)).toBe("5m 15m 30m");
    expect(isDrawingVisibleOnTimeframe(d, "5m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "15m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "30m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "1h")).toBe(false);
    expect(isDrawingVisibleOnTimeframe(d, "1d")).toBe(false);
  });

  it("keeps globally hidden drawings hidden on every timeframe", () => {
    const d = drawing({ visibleTimeframes: ["5m"], hidden: true });
    expect(isDrawingVisibleOnTimeframe(d, "5m")).toBe(false);
  });

  it("treats an empty explicit list as the legacy/default scope", () => {
    expect(drawingTimeframes(drawing({ visibleTimeframes: [] }))).toBeNull();
  });

  it("gives new drawings the current timeframe and lower ones", () => {
    expect(defaultVisibleTimeframes("1m")).toEqual(["1m"]);
    expect(defaultVisibleTimeframes("15m")).toEqual(["1m", "5m", "15m"]);
    expect(defaultVisibleTimeframes("4h")).toEqual([
      "1m",
      "5m",
      "15m",
      "30m",
      "1h",
      "4h",
    ]);
    expect(defaultVisibleTimeframes("1w")).toEqual([
      "1m",
      "5m",
      "15m",
      "30m",
      "1h",
      "4h",
      "1d",
      "1w",
    ]);
  });

  it("hides a new drawing above its creation timeframe", () => {
    const d = drawing({
      createdTf: "15m",
      visibleTimeframes: defaultVisibleTimeframes("15m"),
    });
    expect(isDrawingVisibleOnTimeframe(d, "1m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "5m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "15m")).toBe(true);
    expect(isDrawingVisibleOnTimeframe(d, "30m")).toBe(false);
    expect(isDrawingVisibleOnTimeframe(d, "1h")).toBe(false);
    expect(isDrawingVisibleOnTimeframe(d, "4h")).toBe(false);
  });
});
