import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_POSITION_SNAP,
  POSITION_SNAP_LEVELS,
  positionSnapLabel,
  positionSnapPx,
  readPositionSnap,
  writePositionSnap,
} from "../pages/trading/positionSnap.ts";

describe("position handle snap", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("offers four strengths with Light as the default", () => {
    expect(POSITION_SNAP_LEVELS.map((level) => level.id)).toEqual([
      "off",
      "light",
      "medium",
      "strong",
    ]);
    expect(DEFAULT_POSITION_SNAP).toBe("light");
    expect(positionSnapLabel(DEFAULT_POSITION_SNAP)).toBe("Light");
  });

  it("uses progressively wider pixel radii", () => {
    expect(positionSnapPx("off")).toBe(0);
    expect(positionSnapPx("light")).toBe(6);
    expect(positionSnapPx("medium")).toBe(12);
    expect(positionSnapPx("strong")).toBe(20);
  });

  it("persists the chosen strength", () => {
    expect(readPositionSnap()).toBe("light");
    writePositionSnap("medium");
    expect(readPositionSnap()).toBe("medium");
    writePositionSnap("off");
    expect(readPositionSnap()).toBe("off");
  });
});
