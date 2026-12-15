import { describe, expect, it } from "vitest";
import type { DrawingLine } from "../pages/trading/constants.ts";
import {
  constrainPosition,
  constrainPositionPrice,
} from "../pages/trading/positionConstraints.ts";

function position(overrides: Partial<DrawingLine> = {}): DrawingLine {
  return {
    id: "p1",
    type: "position",
    side: "long",
    price: 100,
    targetPrice: 110,
    stopPrice: 90,
    color: "#089981",
    ...overrides,
  };
}

describe("position direction constraints", () => {
  it("keeps a long target above entry and stop below", () => {
    expect(constrainPosition(position())).toMatchObject({ targetPrice: 110, stopPrice: 90 });
  });

  it("repairs an inverted long target/stop", () => {
    const repaired = constrainPosition(position({ targetPrice: 90, stopPrice: 110 }));
    expect(repaired.targetPrice).toBeGreaterThan(100);
    expect(repaired.stopPrice).toBeLessThan(100);
  });

  it("keeps a short target below entry and stop above", () => {
    const repaired = constrainPosition(
      position({ side: "short", targetPrice: 110, stopPrice: 90 }),
    );
    expect(repaired.targetPrice).toBeLessThan(100);
    expect(repaired.stopPrice).toBeGreaterThan(100);
  });

  it("clamps dragged handles to the correct side of entry", () => {
    const long = position();
    expect(constrainPositionPrice(long, "targetPrice", 95)).toBeGreaterThan(100);
    expect(constrainPositionPrice(long, "stopPrice", 105)).toBeLessThan(100);
    const short = position({ side: "short", targetPrice: 90, stopPrice: 110 });
    expect(constrainPositionPrice(short, "targetPrice", 105)).toBeLessThan(100);
    expect(constrainPositionPrice(short, "stopPrice", 95)).toBeGreaterThan(100);
  });

  it("keeps the entry inside the stop/target range", () => {
    const long = position();
    expect(constrainPositionPrice(long, "price", 120)).toBeLessThan(110);
    expect(constrainPositionPrice(long, "price", 80)).toBeGreaterThan(90);
  });
});
