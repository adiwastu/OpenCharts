// ── Trading Page Constants ────────────────────────────────────────────────────

export const TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

/**
 * Master switch for session replay (HUD + scrubber). Backed by the demo replay
 * provider in services/demo/replay.ts: the buffer is the bundled 1m history for
 * the charted symbol and the transport state is broadcast on the same channel
 * the real backend used.
 */
export const REPLAY_ENABLED = true;

export const CHART_COLORS = {
  dark: {
    background: "#0b0e14",
    text: "#9298a5",
    grid: "#151923",
    crosshair: "#555c68",
    up: "#0ecb81",
    down: "#f6465d",
    candleBodyUp: "#0ecb81",
    candleBodyDown: "#f6465d",
    candleBorderUp: "#0ecb81",
    candleBorderDown: "#f6465d",
    candleWickUp: "#0ecb81",
    candleWickDown: "#f6465d",
    volumeUp: "rgba(14, 203, 129, 0.18)",
    volumeDown: "rgba(246, 70, 93, 0.18)",
    bidLine: "rgba(148, 163, 184, 0.28)",
    askLine: "rgba(148, 163, 184, 0.28)",
    bidLabelBg: "#3a4150",
    askLabelBg: "#3a4150",
    bidLabelText: "#d7dbe3",
    askLabelText: "#d7dbe3",
    watermark: "rgba(255, 255, 255, 0.03)",
    lastPriceUp: "#0ecb81",
    lastPriceDown: "#f6465d",
    orderLine: "#f0b90b",
    positionLong: "#0ecb81",
    positionShort: "#f6465d",
    tpLine: "#0ecb81",
    slLine: "#f6465d",
  },
  light: {
    background: "#ffffff",
    text: "#5d6068",
    grid: "#f0f2f5",
    crosshair: "#999",
    up: "#0ecb81",
    down: "#f6465d",
    // Light defaults: hollow white up candles, solid black down candles.
    // Body, border and wick stay separate so each can be overridden.
    candleBodyUp: "#ffffff",
    candleBodyDown: "#000000",
    candleBorderUp: "#000000",
    candleBorderDown: "#000000",
    candleWickUp: "#000000",
    candleWickDown: "#000000",
    volumeUp: "rgba(14, 203, 129, 0.25)",
    volumeDown: "rgba(246, 70, 93, 0.25)",
    bidLine: "rgba(107, 114, 128, 0.25)",
    askLine: "rgba(107, 114, 128, 0.25)",
    bidLabelBg: "#e5e7eb",
    askLabelBg: "#e5e7eb",
    bidLabelText: "#4b5563",
    askLabelText: "#4b5563",
    watermark: "rgba(0, 0, 0, 0.03)",
    lastPriceUp: "#0ecb81",
    lastPriceDown: "#f6465d",
    orderLine: "#f0b90b",
    positionLong: "#0ecb81",
    positionShort: "#f6465d",
    tpLine: "#0ecb81",
    slLine: "#f6465d",
  },
};

export type ChartColors = (typeof CHART_COLORS)["dark"];

/**
 * Per-user color overrides (Chart Settings → Colors). Empty string = use the
 * theme default. Keys map 1:1 onto `ChartColors` fields via COLOR_OVERRIDE_MAP.
 */
export interface ChartColorOverrides {
  colorBackground: string;
  colorGrid: string;
  colorScaleText: string;
  colorCrosshair: string;
  colorBidLine: string;
  colorAskLine: string;
  colorPositionLong: string;
  colorPositionShort: string;
  colorOrderLine: string;
  colorTpLine: string;
  colorSlLine: string;
  /** Body fill; empty = the legacy single candle colour, else the theme. */
  candleBodyUpColor: string;
  candleBodyDownColor: string;
  /** Border stroke; empty = the legacy single candle colour, else the theme. */
  candleBorderUpColor: string;
  candleBorderDownColor: string;
  /** Wick stroke; empty = the legacy single candle colour, else the theme. */
  candleWickUpColor: string;
  candleWickDownColor: string;
  /** Legacy one-colour-for-everything candle setting, kept for saved prefs. */
  candleUpColor: string;
  candleDownColor: string;
}

const COLOR_OVERRIDE_MAP: ReadonlyArray<[keyof ChartColorOverrides, keyof ChartColors]> = [
  ["colorBackground", "background"],
  ["colorGrid", "grid"],
  ["colorScaleText", "text"],
  ["colorCrosshair", "crosshair"],
  ["colorBidLine", "bidLine"],
  ["colorAskLine", "askLine"],
  ["colorPositionLong", "positionLong"],
  ["colorPositionShort", "positionShort"],
  ["colorOrderLine", "orderLine"],
  ["colorTpLine", "tpLine"],
  ["colorSlLine", "slLine"],
  // Legacy first, then the split body colours override it for the body only.
  ["candleUpColor", "candleBodyUp"],
  ["candleDownColor", "candleBodyDown"],
  ["candleBodyUpColor", "candleBodyUp"],
  ["candleBodyDownColor", "candleBodyDown"],
  ["candleBorderUpColor", "candleBorderUp"],
  ["candleBorderDownColor", "candleBorderDown"],
  ["candleWickUpColor", "candleWickUp"],
  ["candleWickDownColor", "candleWickDown"],
];

/** Theme colors with the user's non-empty overrides applied on top. */
export function mergeChartColors(
  theme: ChartColors,
  overrides: Partial<ChartColorOverrides>,
): ChartColors {
  const merged = { ...theme };
  for (const [overrideKey, themeKey] of COLOR_OVERRIDE_MAP) {
    const value = overrides[overrideKey];
    if (value) merged[themeKey] = value;
  }

  // Border and wick fall back to the legacy single candle colour when one is
  // saved, otherwise to the theme default for that part. They deliberately do
  // not follow a body-only override; the three parts are independent now.
  const legacyUp = overrides.candleUpColor;
  const legacyDown = overrides.candleDownColor;
  merged.candleBorderUp = overrides.candleBorderUpColor || legacyUp || theme.candleBorderUp;
  merged.candleBorderDown =
    overrides.candleBorderDownColor || legacyDown || theme.candleBorderDown;
  merged.candleWickUp = overrides.candleWickUpColor || legacyUp || theme.candleWickUp;
  merged.candleWickDown = overrides.candleWickDownColor || legacyDown || theme.candleWickDown;

  return merged;
}

/**
 * Armable tools. Some are placement-only aliases that commit a different stored
 * `type`: "ray"/"extended" store a "trendline" with extend flags;
 * "long-position"/"short-position" store a "position" with `side`; "measure" is
 * a transient gesture that never commits.
 */
export type DrawingTool =
  | "none"
  | "trendline"
  | "horizontal"
  | "horizontal-ray"
  | "fibonacci"
  | "rectangle"
  | "vertical"
  | "ray"
  | "extended"
  | "channel"
  | "text"
  | "fibextension"
  | "ellipse"
  | "arrow"
  | "triangle"
  | "position"
  | "long-position"
  | "short-position"
  | "measure";

/** Stored drawing kinds (excludes placement-only aliases). */
export type DrawingType = Exclude<
  DrawingTool,
  "none" | "ray" | "extended" | "long-position" | "short-position" | "measure"
>;

export type DrawingLineStyle = "solid" | "dashed" | "dotted";

/** Magnet snapping mode: off, weak (snap within a few px), or strong (always). */
export type MagnetMode = "none" | "weak" | "strong";

export interface DrawingLine {
  id: string;
  type: DrawingType;
  price: number;
  price2?: number;
  time?: number;
  time2?: number;
  /** Third anchor — parallel-channel offset line. */
  price3?: number;
  time3?: number;
  color: string;
  // v2 style/behavior fields — all optional so v1 drawings load unchanged
  /** Line width in px (default 2). */
  width?: number;
  lineStyle?: DrawingLineStyle;
  /** Locked drawings can be selected but not moved or resized. */
  locked?: boolean;
  /** Trendline only: extend the line to the pane edges. */
  extendLeft?: boolean;
  extendRight?: boolean;
  /** Hidden drawings stay in the object tree but don't render or hit-test. */
  hidden?: boolean;
  /** Render order — higher draws on top. Defaults to creation order. */
  zIndex?: number;
  /** Timeframe the drawing was created on (used by legacy visibility "tf"). */
  createdTf?: string;
  /** Legacy: "all" (default) shows on every timeframe; "tf" only on createdTf. */
  visibility?: "all" | "tf";
  /**
   * Explicit per-timeframe visibility chosen in Drawing settings. When present
   * it overrides the legacy visibility/createdTf pair. Undefined/empty = all.
   */
  visibleTimeframes?: Timeframe[];
  // ── Styling depth (Tier 4) ──
  /** Fill colour for shapes / channel / fib bands (defaults to `color`). */
  fillColor?: string;
  /** Fill opacity 0–1 (defaults per drawing kind). */
  fillOpacity?: number;
  /** Arrowheads on line ends (trendline / arrow). */
  arrowStart?: boolean;
  arrowEnd?: boolean;
  /** Text content + size for text/callout drawings and attachable labels. */
  text?: string;
  fontSize?: number;
  /** Bold / italic styling for text drawings. */
  bold?: boolean;
  italic?: boolean;
  /** Optional text-box background (text drawings). */
  textBg?: boolean;
  textBgColor?: string;
  /** Optional text-box border (text drawings). */
  textBorder?: boolean;
  textBorderColor?: string;
  /** Custom fibonacci levels (fractions); defaults applied when absent. */
  fibLevels?: number[];
  // ── Position tool (long/short risk-reward) ──
  side?: "long" | "short";
  /** Stop-loss price (position tool). */
  stopPrice?: number;
  /** Take-profit price (position tool). */
  targetPrice?: number;
  /** % of account equity risked — drives size/$ readout (default 1). */
  riskPct?: number;
  // ── Price alerts on lines ──
  /** When set, this line carries an alert. */
  alertEnabled?: boolean;
  alertMessage?: string;
  /**
   * Where the alert lives. Omitted = legacy in-browser alert; "bot" = the
   * Telegram alert created through the bot API, with the line as its marker.
   */
  alertDelivery?: "local" | "bot";
  /** "price" (touch) or "candle" (closed-bar close above/below). */
  alertKind?: "price" | "candle";
  /** Bot timeframe for candle alerts, e.g. "M15". */
  alertTimeframe?: string;
  /** Candle-close direction. */
  alertDirection?: "above" | "below";
  /** Bot alert id, used to cancel the server-side alert when the line goes. */
  remoteAlertId?: string;
}

/** Swatch palette for the floating drawing toolbar (TradingView-style). */
export const DRAWING_COLORS = [
  "#2196F3",
  "#f0b90b",
  "#0ecb81",
  "#f6465d",
  "#9c27b0",
  "#ff9800",
  "#787b86",
  "#ffffff",
] as const;

export const DRAWING_WIDTHS = [1, 2, 3, 4] as const;

/** Timeframe interval in milliseconds */
export const TF_INTERVAL_MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "30m": 30 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
  "1w": 7 * 24 * 60 * 60_000,
};

export const KNOWN_CURRENCIES = [
  "EUR",
  "USD",
  "GBP",
  "JPY",
  "AUD",
  "NZD",
  "CAD",
  "CHF",
  "CNY",
  "HKD",
  "SGD",
  "SEK",
  "NOK",
  "MXN",
  "ZAR",
  "TRY",
  "PLN",
  "CZK",
  "HUF",
  "DKK",
];

export interface NewsOverlayConfig {
  enabled: boolean;
  lineColor: string;
  showPast: boolean;
  showFuture: boolean;
  showHigh: boolean;
  showMedium: boolean;
  showLow: boolean;
}

export interface EconomicEvent {
  time: string;
  currency: string;
  impact: "low" | "medium" | "high";
  event: string;
  forecast?: string;
  previous?: string;
  actual?: string;
}

/**
 * Placeholder economic events for the fallback calendar view. The default
 * calendar is TradingView's live widget; this table is what the toggle shows
 * when that is turned off, and is labelled as sample data in the UI.
 */
export const MOCK_EVENTS: EconomicEvent[] = [
  {
    time: "08:30",
    currency: "USD",
    impact: "high",
    event: "Non-Farm Payrolls",
    forecast: "180K",
    previous: "175K",
  },
  {
    time: "10:00",
    currency: "USD",
    impact: "medium",
    event: "ISM Manufacturing PMI",
    forecast: "49.8",
    previous: "49.2",
  },
  {
    time: "14:00",
    currency: "EUR",
    impact: "high",
    event: "ECB Interest Rate Decision",
    forecast: "4.50%",
    previous: "4.50%",
  },
  {
    time: "08:00",
    currency: "GBP",
    impact: "medium",
    event: "GDP m/m",
    forecast: "0.2%",
    previous: "0.1%",
  },
  {
    time: "21:30",
    currency: "JPY",
    impact: "low",
    event: "Unemployment Rate",
    forecast: "2.5%",
    previous: "2.5%",
  },
  { time: "15:30", currency: "USD", impact: "high", event: "FOMC Statement" },
  {
    time: "02:00",
    currency: "CNY",
    impact: "medium",
    event: "CPI y/y",
    forecast: "0.3%",
    previous: "0.2%",
  },
];

