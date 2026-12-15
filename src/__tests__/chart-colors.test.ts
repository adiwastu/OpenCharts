import { describe, expect, it } from "vitest";
import { CHART_COLORS, mergeChartColors } from "@/pages/trading/constants";

/**
 * Candle body, border and wick are independently colourable. The legacy
 * one-colour setting (`candleUpColor` / `candleDownColor`) still paints all
 * three until a specific part overrides it.
 *
 * The general `up` / `down` tokens stay green/red for position lines and
 * indicator histograms, so a candle-only override must not touch them.
 */

const theme = CHART_COLORS.dark;

describe("mergeChartColors candle parts", () => {
  it("uses the theme for every candle part when nothing is overridden", () => {
    const colors = mergeChartColors(theme, {});
    expect(colors.candleBodyUp).toBe(theme.candleBodyUp);
    expect(colors.candleBodyDown).toBe(theme.candleBodyDown);
    expect(colors.candleBorderUp).toBe(theme.candleBorderUp);
    expect(colors.candleBorderDown).toBe(theme.candleBorderDown);
    expect(colors.candleWickUp).toBe(theme.candleWickUp);
    expect(colors.candleWickDown).toBe(theme.candleWickDown);
    expect(colors.up).toBe(theme.up);
    expect(colors.down).toBe(theme.down);
  });

  it("keeps the legacy single candle colour on body, border and wick", () => {
    const colors = mergeChartColors(theme, {
      candleUpColor: "#123456",
      candleDownColor: "#abcdef",
    });
    expect(colors.candleBodyUp).toBe("#123456");
    expect(colors.candleBorderUp).toBe("#123456");
    expect(colors.candleWickUp).toBe("#123456");
    expect(colors.candleBodyDown).toBe("#abcdef");
    expect(colors.candleBorderDown).toBe("#abcdef");
    expect(colors.candleWickDown).toBe("#abcdef");
    // The general up/down colours are not candle colours.
    expect(colors.up).toBe(theme.up);
    expect(colors.down).toBe(theme.down);
  });

  it("lets body, border and wick be set independently", () => {
    const colors = mergeChartColors(theme, {
      candleBodyUpColor: "#111111",
      candleBorderUpColor: "#222222",
      candleWickUpColor: "#333333",
      candleBodyDownColor: "#444444",
      candleBorderDownColor: "#555555",
      candleWickDownColor: "#666666",
    });
    expect(colors.candleBodyUp).toBe("#111111");
    expect(colors.candleBorderUp).toBe("#222222");
    expect(colors.candleWickUp).toBe("#333333");
    expect(colors.candleBodyDown).toBe("#444444");
    expect(colors.candleBorderDown).toBe("#555555");
    expect(colors.candleWickDown).toBe("#666666");
  });

  it("does not repaint the border or wick when only the body changes", () => {
    const colors = mergeChartColors(theme, { candleBodyUpColor: "#111111" });
    expect(colors.candleBodyUp).toBe("#111111");
    expect(colors.candleBorderUp).toBe(theme.candleBorderUp);
    expect(colors.candleWickUp).toBe(theme.candleWickUp);
  });

  it("prefers a split body override over the legacy colour", () => {
    const colors = mergeChartColors(theme, {
      candleUpColor: "#123456",
      candleBodyUpColor: "#654321",
    });
    expect(colors.candleBodyUp).toBe("#654321");
    expect(colors.candleBorderUp).toBe("#123456");
    expect(colors.candleWickUp).toBe("#123456");
  });

  it("makes light mode hollow white up candles and solid black down candles", () => {
    const light = CHART_COLORS.light;
    const colors = mergeChartColors(light, {});
    expect(colors.candleBodyUp).toBe("#ffffff");
    expect(colors.candleBodyDown).toBe("#000000");
    expect(colors.candleBorderUp).toBe("#000000");
    expect(colors.candleBorderDown).toBe("#000000");
    expect(colors.candleWickUp).toBe("#000000");
    expect(colors.candleWickDown).toBe("#000000");
    // Position lines and indicator histograms keep their green/red tokens.
    expect(colors.up).toBe(light.up);
    expect(colors.down).toBe(light.down);
  });

  it("keeps a dark-theme wick override independent", () => {
    const colors = mergeChartColors(theme, { candleWickDownColor: "#010203" });
    expect(colors.candleWickDown).toBe("#010203");
    expect(colors.candleWickUp).toBe(theme.candleWickUp);
  });
});
