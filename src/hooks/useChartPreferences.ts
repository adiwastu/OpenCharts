import { useEffect, useState } from "react";
import type { MagnetMode } from "../pages/trading/constants.ts";
import { useAuthStore } from "../services/store.tsx";
import {
  type DrawingAccount,
  getDrawingAccount,
  useDrawingAccount,
} from "../services/drawingAccounts.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import {
  readTraderPrefs as readScopedTraderPrefs,
  writeTraderPrefs as writeScopedTraderPrefs,
} from "./useTraderPreferences.ts";

export interface ChartPreferences {
  showBidLine: boolean;
  showAskLine: boolean;
  overlayPositionsOnChart: boolean;
  /** Snap drawing anchors to nearby candle O/H/L/C values. */
  drawingMagnet: boolean;
  /** Magnet mode: off / weak (snap near) / strong (always snap to OHLC). */
  magnetMode: MagnetMode;
  /** Keep the drawing tool armed after each placement. */
  stayInDrawingMode: boolean;
  /** Plugin IDs that are currently active (persisted across page loads). */
  activePlugins: string[];
  // ── Appearance (Chart Settings dialog) ──
  /** Legacy hex override for up candles; empty string = theme default. */
  candleUpColor: string;
  /** Legacy hex override for down candles; empty string = theme default. */
  candleDownColor: string;
  /** Body fill overrides; empty = legacy candle colour, else theme. */
  candleBodyUpColor: string;
  candleBodyDownColor: string;
  /** Border stroke overrides; empty = legacy candle colour, else theme. */
  candleBorderUpColor: string;
  candleBorderDownColor: string;
  /** Wick stroke overrides; empty = legacy candle colour, else theme. */
  candleWickUpColor: string;
  candleWickDownColor: string;
  // ── Color overrides (Chart Settings → Colors; empty = theme default) ──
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
  // ── Chart templates ──
  /** Name of the template the chart currently tracks ("" = none). */
  activeChartTemplate: string;
  /** Auto-save settings changes back to the active template. */
  chartTemplateAutosave: boolean;
  showWicks: boolean;
  showCandleBorders: boolean;
  showGrid: boolean;
  showCountdown: boolean;
  showOhlcLegend: boolean;
  // ── Challenge-aware overlays ──
  /** Master switch for rule-derived price lines (daily loss / max DD / target). */
  challengeOverlay: boolean;
  challengeDailyLossLine: boolean;
  challengeMaxDrawdownLine: boolean;
  challengeProfitTargetLine: boolean;
}

type TraderPrefs = Record<string, string>;

const CHART_PREFS_UPDATED_EVENT = "chart-preferences-updated";

const DEFAULT_CHART_PREFS: ChartPreferences = {
  showBidLine: true,
  showAskLine: true,
  overlayPositionsOnChart: true,
  drawingMagnet: false,
  magnetMode: "none",
  stayInDrawingMode: false,
  activePlugins: [],
  candleUpColor: "",
  candleDownColor: "",
  candleBodyUpColor: "",
  candleBodyDownColor: "",
  candleBorderUpColor: "",
  candleBorderDownColor: "",
  candleWickUpColor: "",
  candleWickDownColor: "",
  colorBackground: "",
  colorGrid: "",
  colorScaleText: "",
  colorCrosshair: "",
  colorBidLine: "",
  colorAskLine: "",
  colorPositionLong: "",
  colorPositionShort: "",
  colorOrderLine: "",
  colorTpLine: "",
  colorSlLine: "",
  activeChartTemplate: "",
  chartTemplateAutosave: false,
  showWicks: true,
  showCandleBorders: true,
  showGrid: true,
  showCountdown: true,
  showOhlcLegend: true,
  challengeOverlay: false,
  challengeDailyLossLine: false,
  challengeMaxDrawdownLine: false,
  challengeProfitTargetLine: false,
};

/** Boolean preference keys read straight through `toBool` with their default. */
const BOOL_PREF_KEYS = [
  "showBidLine",
  "showAskLine",
  "overlayPositionsOnChart",
  "drawingMagnet",
  "stayInDrawingMode",
  "showWicks",
  "showCandleBorders",
  "showGrid",
  "showCountdown",
  "showOhlcLegend",
  "challengeOverlay",
  "challengeDailyLossLine",
  "challengeMaxDrawdownLine",
  "challengeProfitTargetLine",
  "chartTemplateAutosave",
] as const;

/** String preference keys stored raw (empty string allowed). */
const STRING_PREF_KEYS = [
  "candleUpColor",
  "candleDownColor",
  "candleBodyUpColor",
  "candleBodyDownColor",
  "candleBorderUpColor",
  "candleBorderDownColor",
  "candleWickUpColor",
  "candleWickDownColor",
  "colorBackground",
  "colorGrid",
  "colorScaleText",
  "colorCrosshair",
  "colorBidLine",
  "colorAskLine",
  "colorPositionLong",
  "colorPositionShort",
  "colorOrderLine",
  "colorTpLine",
  "colorSlLine",
  "activeChartTemplate",
] as const;

/**
 * Preference keys captured in a chart template snapshot — appearance, colors
 * and overlay choices. Deliberately excludes input behavior (magnet, stay-in-
 * drawing-mode) and the template bookkeeping keys themselves.
 */
export const TEMPLATE_PREF_KEYS = [
  "showBidLine",
  "showAskLine",
  "overlayPositionsOnChart",
  "showWicks",
  "showCandleBorders",
  "showGrid",
  "showCountdown",
  "showOhlcLegend",
  "challengeOverlay",
  "challengeDailyLossLine",
  "challengeMaxDrawdownLine",
  "challengeProfitTargetLine",
  "candleUpColor",
  "candleDownColor",
  "candleBodyUpColor",
  "candleBodyDownColor",
  "candleBorderUpColor",
  "candleBorderDownColor",
  "candleWickUpColor",
  "candleWickDownColor",
  "colorBackground",
  "colorGrid",
  "colorScaleText",
  "colorCrosshair",
  "colorBidLine",
  "colorAskLine",
  "colorPositionLong",
  "colorPositionShort",
  "colorOrderLine",
  "colorTpLine",
  "colorSlLine",
] as const;

export type TemplatePrefKey = (typeof TEMPLATE_PREF_KEYS)[number];

/** Colors that follow the active drawing profile (Adi / Raven / Guest). */
const ACCOUNT_COLOR_KEYS = [
  "candleUpColor",
  "candleDownColor",
  "candleBodyUpColor",
  "candleBodyDownColor",
  "candleBorderUpColor",
  "candleBorderDownColor",
  "candleWickUpColor",
  "candleWickDownColor",
  "colorBackground",
  "colorGrid",
  "colorScaleText",
  "colorCrosshair",
  "colorBidLine",
  "colorAskLine",
  "colorPositionLong",
  "colorPositionShort",
  "colorOrderLine",
  "colorTpLine",
  "colorSlLine",
] as const satisfies readonly (keyof ChartPreferences)[];

type AccountColorKey = (typeof ACCOUNT_COLOR_KEYS)[number];
type AccountColorOverrides = Partial<Record<AccountColorKey, string>>;

function accountColorsKey(account: DrawingAccount): string {
  return `oc_chart_colors_${account}`;
}

function readAccountColorOverrides(account: DrawingAccount): AccountColorOverrides {
  const stored = safeStorage.getJSON<Record<string, unknown>>(accountColorsKey(account), {});
  const colors: AccountColorOverrides = {};
  for (const key of ACCOUNT_COLOR_KEYS) {
    if (typeof stored[key] === "string") colors[key] = stored[key];
  }
  return colors;
}

function writeAccountColorOverrides(
  account: DrawingAccount,
  patch: AccountColorOverrides,
): void {
  if (Object.keys(patch).length === 0) return;
  const stored = safeStorage.getJSON<Record<string, unknown>>(accountColorsKey(account), {});
  safeStorage.setJSON(accountColorsKey(account), { ...stored, ...patch });
}

function toMagnetMode(input: string | undefined): MagnetMode | undefined {
  return input === "weak" || input === "strong" || input === "none" ? input : undefined;
}

function readTraderPrefs(): TraderPrefs {
  const userId = useAuthStore.getState().user?.id;
  return readScopedTraderPrefs(userId);
}

function dispatchChartPrefsUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CHART_PREFS_UPDATED_EVENT));
}

function toBool(input: string | undefined, fallback: boolean): boolean {
  if (input == null) return fallback;
  if (input === "true") return true;
  if (input === "false") return false;
  return fallback;
}

function toStringArray(input: string | undefined, fallback: string[]): string[] {
  if (input == null) return fallback;
  try {
    const parsed = JSON.parse(input);
    return Array.isArray(parsed) ? (parsed as string[]) : fallback;
  } catch {
    return fallback;
  }
}

export function getChartPreferencesFromStorage(
  account: DrawingAccount = getDrawingAccount(),
): ChartPreferences {
  const prefs = readTraderPrefs();
  const result = { ...DEFAULT_CHART_PREFS };
  for (const key of BOOL_PREF_KEYS) {
    result[key] = toBool(prefs[key], DEFAULT_CHART_PREFS[key]);
  }
  for (const key of STRING_PREF_KEYS) {
    result[key] = prefs[key] ?? DEFAULT_CHART_PREFS[key];
  }
  // Chart colors are per drawing profile; Guest gets its own local palette.
  const accountColors = readAccountColorOverrides(account);
  for (const key of ACCOUNT_COLOR_KEYS) {
    if (accountColors[key] !== undefined) result[key] = accountColors[key];
  }
  // Migrate the old boolean magnet flag to the tri-state when unset.
  result.magnetMode =
    toMagnetMode(prefs.magnetMode) ?? (toBool(prefs.drawingMagnet, false) ? "weak" : "none");
  result.activePlugins = toStringArray(prefs.activePlugins, DEFAULT_CHART_PREFS.activePlugins);
  return result;
}

export function updateChartPreferences(patch: Partial<ChartPreferences>): TraderPrefs {
  const next: TraderPrefs = { ...readTraderPrefs() };
  const colorPatch: AccountColorOverrides = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) continue;
    if (ACCOUNT_COLOR_KEYS.includes(key as AccountColorKey) && typeof value === "string") {
      colorPatch[key as AccountColorKey] = value;
    } else {
      // Strings store raw; booleans/arrays serialise to "true"/"false"/JSON —
      // the exact formats toBool/toStringArray parse back.
      next[key] = typeof value === "string" ? value : JSON.stringify(value);
    }
  }

  const userId = useAuthStore.getState().user?.id;
  writeScopedTraderPrefs(next, userId);
  writeAccountColorOverrides(getDrawingAccount(), colorPatch);
  dispatchChartPrefsUpdated();
  return next;
}

export function notifyChartPreferencesUpdated(): void {
  dispatchChartPrefsUpdated();
}

export function useChartPreferences(): ChartPreferences {
  const userId = useAuthStore((s) => s.user?.id);
  const drawingAccount = useDrawingAccount();
  const [prefs, setPrefs] = useState<ChartPreferences>(() =>
    getChartPreferencesFromStorage(drawingAccount),
  );

  useEffect(() => {
    const refresh = () => setPrefs(getChartPreferencesFromStorage(drawingAccount));
    // The auth user and drawing profile resolve after first paint; re-read the
    // scoped prefs so a stale read cannot leave colors/SNAP out of sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(getChartPreferencesFromStorage(drawingAccount));
    window.addEventListener("storage", refresh);
    window.addEventListener(CHART_PREFS_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(CHART_PREFS_UPDATED_EVENT, refresh);
    };
  }, [userId, drawingAccount]);

  // One-shot drawing is the default. Older builds persisted the pencil-menu
  // "stay in drawing mode" flag; clear that stale true once so a completed
  // line/rectangle returns to the cursor instead of arming another placement.
  // This runs after the listener above so the reset also refreshes this hook.
  useEffect(() => {
    const resetKey = "oc_one_shot_drawing_reset_v3";
    try {
      if (localStorage.getItem(resetKey) === "1") return;
      localStorage.setItem(resetKey, "1");
    } catch {
      return;
    }
    if (getChartPreferencesFromStorage().stayInDrawingMode) {
      updateChartPreferences({ stayInDrawingMode: false });
    }
  }, []);

  return prefs;
}
