import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRAWING_FAVORITES,
  DEFAULT_TIMEFRAME_FAVORITES,
} from "../hooks/useFavorites.ts";
import {
  DEFAULT_LINE_TEMPLATES,
  mergeDrawingTemplates,
} from "../pages/trading/drawingStyles.ts";

describe("favorite defaults", () => {
  it("ships the drawing favorites from the request", () => {
    expect(DEFAULT_DRAWING_FAVORITES).toEqual([
      "trendline",
      "rectangle",
      "long-position",
      "short-position",
      "fibonacci",
    ]);
  });

  it("ships the timeframe favorites from the request", () => {
    expect(DEFAULT_TIMEFRAME_FAVORITES).toEqual(["1m", "5m", "15m", "1h", "4h"]);
  });
});

describe("default line templates", () => {
  it("ships BoS/ChoCh presets with visibility scopes", () => {
    const byName = new Map(DEFAULT_LINE_TEMPLATES.map((template) => [template.name, template]));
    expect([...byName.keys()]).toEqual([
      "H4 BoS",
      "H4 ChoCh",
      "M5 BoS",
      "M5 ChoCh",
      "M1 BoS",
      "M1 ChoCh",
    ]);
    for (const name of ["H4 BoS", "H4 ChoCh"]) {
      expect(byName.get(name)?.visibleTimeframes).toEqual([
        "1m",
        "5m",
        "15m",
        "30m",
        "1h",
        "4h",
      ]);
    }
    for (const name of ["M5 BoS", "M5 ChoCh"]) {
      expect(byName.get(name)?.visibleTimeframes).toEqual(["1m", "5m", "15m", "30m", "1h"]);
    }
    for (const name of ["M1 BoS", "M1 ChoCh"]) {
      expect(byName.get(name)?.visibleTimeframes).toEqual(["1m", "5m", "15m"]);
    }
    for (const template of DEFAULT_LINE_TEMPLATES) {
      expect(template.text).toBe(template.name);
      expect(template.style).toMatchObject({ color: "#000000", width: 1 });
    }
  });

  it("lets saved templates with the same name override a built-in", () => {
    const merged = mergeDrawingTemplates([
      { name: "M5 BoS", style: { color: "#f6465d", width: 2 } },
    ]);
    expect(merged.filter((template) => template.name === "M5 BoS")).toHaveLength(1);
    expect(merged.find((template) => template.name === "M5 BoS")?.style.color).toBe("#f6465d");
    expect(merged).toHaveLength(DEFAULT_LINE_TEMPLATES.length);
  });
});
