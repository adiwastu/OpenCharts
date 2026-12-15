import type { Timeframe } from "./constants.ts";

/**
 * Chart-side shape of a Telegram alert.
 *
 * The bot owns the alert: these helpers only map the chart's friendly
 * timeframe names to the bot's cTrader period strings and back.
 */

export type BotAlertKind = "price" | "candle";
export type BotAlertDirection = "above" | "below";

export interface BotAlertInput {
  kind: BotAlertKind;
  symbol: string;
  target: number;
  direction?: BotAlertDirection;
  timeframe?: string;
  note?: string;
}

export interface BotAlertResult {
  id: string;
  kind: BotAlertKind;
  symbol: string;
  target: number;
  direction: string;
  timeframe?: string;
  message: string;
  /** Chart-created alerts use the bot's --all semantics. */
  broadcast?: boolean;
}

export interface BotAlertResponse {
  ok: boolean;
  alert: BotAlertResult;
}

export interface BotAlertCancelInput {
  kind: BotAlertKind;
  id: string;
}

/** Chart timeframe -> cTrader period used by the bot's /ccalert. */
export const CHART_TO_BOT_TIMEFRAME: Record<Timeframe, string> = {
  "1m": "M1",
  "5m": "M5",
  "15m": "M15",
  "30m": "M30",
  "1h": "H1",
  "4h": "H4",
  "1d": "D1",
  "1w": "W1",
};

export const BOT_TIMEFRAME_LABEL: Record<string, string> = {
  M1: "1m",
  M5: "5m",
  M15: "15m",
  M30: "30m",
  H1: "1h",
  H4: "4h",
  D1: "1d",
  W1: "1w",
};

export const BOT_TIMEFRAME_OPTIONS = Object.entries(BOT_TIMEFRAME_LABEL).map(
  ([value, label]) => ({ value, label }),
);

export function chartTimeframeToBot(timeframe: Timeframe): string {
  return CHART_TO_BOT_TIMEFRAME[timeframe];
}

export function botTimeframeLabel(timeframe: string | undefined): string {
  return timeframe ? (BOT_TIMEFRAME_LABEL[timeframe] ?? timeframe) : "";
}
