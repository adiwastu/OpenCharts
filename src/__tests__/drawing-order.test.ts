import { describe, expect, it } from "vitest";
import type { DrawingLine } from "@/pages/trading/constants";
import {
  nextZIndex,
  normalizeDrawingOrder,
  sortByZ,
} from "@/pages/trading/drawingOrder";

function drawing(id: string, zIndex?: number): DrawingLine {
  return {
    id,
    type: "horizontal",
    price: 100,
    color: "#000000",
    ...(zIndex !== undefined ? { zIndex } : {}),
  };
}

describe("drawing visual order", () => {
  it("sorts by explicit zIndex", () => {
    expect(
      sortByZ([drawing("front", 5), drawing("back", 1), drawing("middle", 3)]).map((d) => d.id),
    ).toEqual(["back", "middle", "front"]);
  });

  it("gives newly loaded legacy drawings explicit top-to-bottom slots", () => {
    const normalized = normalizeDrawingOrder([
      drawing("legacy-a"),
      drawing("explicit-front", 99),
      drawing("legacy-b"),
    ]);
    expect(normalized.map((d) => [d.id, d.zIndex])).toEqual([
      ["legacy-a", 1],
      ["legacy-b", 2],
      ["explicit-front", 3],
    ]);
  });

  it("puts a newly created drawing above an object brought to front", () => {
    const fronted = drawing("fronted", 10);
    expect(nextZIndex([drawing("legacy"), fronted])).toBe(11);
  });
});
