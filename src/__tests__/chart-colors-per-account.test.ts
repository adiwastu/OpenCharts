import { beforeEach, describe, expect, it } from "vitest";
import {
  getChartPreferencesFromStorage,
  updateChartPreferences,
} from "../hooks/useChartPreferences.ts";
import { setDrawingAccount } from "../services/drawingAccounts.ts";

describe("per-account chart colors", () => {
  beforeEach(() => {
    localStorage.clear();
    setDrawingAccount("guest");
  });

  it("keeps Adi and Raven candle palettes separate", () => {
    setDrawingAccount("adi");
    updateChartPreferences({ candleUpColor: "#ff0000", candleBodyUpColor: "#aa0000" });
    expect(getChartPreferencesFromStorage("adi").candleUpColor).toBe("#ff0000");
    expect(getChartPreferencesFromStorage("adi").candleBodyUpColor).toBe("#aa0000");

    setDrawingAccount("raven");
    expect(getChartPreferencesFromStorage("raven").candleUpColor).toBe("");
    updateChartPreferences({ candleUpColor: "#00ff00" });
    expect(getChartPreferencesFromStorage("raven").candleUpColor).toBe("#00ff00");

    setDrawingAccount("adi");
    expect(getChartPreferencesFromStorage("adi").candleUpColor).toBe("#ff0000");
  });

  it("leaves non-color preferences global", () => {
    setDrawingAccount("adi");
    updateChartPreferences({ showGrid: false });
    setDrawingAccount("raven");
    expect(getChartPreferencesFromStorage("raven").showGrid).toBe(false);
  });
});
