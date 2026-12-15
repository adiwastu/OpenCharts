/**
 * Cracked Alert — command builders.
 *
 * The bot takes slash commands in Telegram (`/m`, `/p`, `/later`, `/alert`,
 * `/ccalert`, `/ocancel`). The panel's whole job is composing those strings,
 * so the builders are pure functions and live apart from the UI: the exact
 * flag order and wording come from the bot's own command-builder page
 * (`crackedalert/frontend/ui.html`), and tests pin the output.
 */

export const ACCOUNT_OPTIONS = ["live100k", "demo"] as const;
export const RISK_OPTIONS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;
export const RR_OPTIONS = [1, 2, 3, 4] as const;
/** Timeframes accepted by `--smart-sl`. */
export const SMART_TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1"] as const;
/** Timeframes accepted by `/ccalert`. */
export const ALERT_TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"] as const;
export const NOTE_PRESETS = ["ChoCh", "BoS", "LTF ChoCh", "LTF BoS"] as const;

export type SmartTimeframe = (typeof SMART_TIMEFRAMES)[number];
export type AlertTimeframe = (typeof ALERT_TIMEFRAMES)[number];
export type AlertDirection = "above" | "below";
export type AlertMode = "price" | "candle" | "ocancel";

export interface TradeSettings {
  orderType: "market" | "pending";
  account: string;
  /** Percent of the account risked at the original stop. */
  risk: number;
  rr: number;
  /** Let the bot widen the stop to fit the broker's minimum distance. */
  widen: boolean;
}

export const DEFAULT_TRADE_SETTINGS: TradeSettings = {
  orderType: "market",
  account: "live100k",
  risk: 0.5,
  rr: 2,
  widen: false,
};

export interface TradeFields {
  entry: string;
  stopLoss: string;
  /** Optional soft stop: close when a candle CLOSES past this level. */
  smartStop: string;
  smartTimeframe: SmartTimeframe;
  /** Pending orders only: cancel if price touches this before the fill. */
  cancelPrice: string;
}

export interface LaterFields {
  /** "HH:MM" on the user's clock. */
  time: string;
  bandLow: string;
  bandHigh: string;
  entry: string;
  stopLoss: string;
  smartStop: string;
  smartTimeframe: SmartTimeframe;
  cancelPrice: string;
}

export interface PriceAlertFields {
  price: string;
  notes: string;
  broadcast: boolean;
}

export interface CandleAlertFields {
  timeframe: AlertTimeframe;
  price: string;
  direction: AlertDirection;
  symbol: string;
  notes: string;
  broadcast: boolean;
}

export interface CancelConditionFields {
  orderId: string;
  price: string;
}

export interface WorkingOrder {
  id: number | string;
  symbol?: string | null;
  side?: string | null;
  volume?: number | string | null;
  price?: number | string | null;
  sl?: number | string | null;
  tp?: number | string | null;
  extra?: string | null;
  /** Present when the bot is watching a cancel condition on this order. */
  cancel_level?: number | null;
}

export interface WorkingOrdersAccount {
  orders: WorkingOrder[];
  error: string | null;
}

export interface WorkingOrdersPayload {
  accounts: Record<string, WorkingOrdersAccount>;
  error?: string;
}

export interface Readout {
  tone: "info" | "warn";
  text: string;
}

const none = (value: string): boolean => value.trim().length === 0;

/** `/m …` or `/p …` — the bot infers the side from the stop. */
export function buildTradeCommand(settings: TradeSettings, fields: TradeFields): string | null {
  const stopLoss = fields.stopLoss.trim();
  const entry = fields.entry.trim();
  if (!stopLoss) return null;

  const parts =
    settings.orderType === "market"
      ? ["/m", "--sl", stopLoss]
      : entry
        ? ["/p", "--entry", entry, "--sl", stopLoss]
        : null;
  if (!parts) return null;

  parts.push(
    "--widen",
    settings.widen ? "y" : "n",
    "--rr",
    String(settings.rr),
    "--risk",
    String(settings.risk),
    "--account",
    settings.account,
  );

  const cancelPrice = fields.cancelPrice.trim();
  if (settings.orderType === "pending" && cancelPrice) parts.push("--cancel", cancelPrice);

  const smartStop = fields.smartStop.trim();
  if (smartStop) parts.push("--smart-sl", smartStop, fields.smartTimeframe);

  return parts.join(" ");
}

/**
 * `/later …` — a one-shot scheduled pending order. Account, risk, R:R and
 * widen are shared with the trade card, exactly as the bot's page does it.
 */
export function buildLaterCommand(settings: TradeSettings, fields: LaterFields): string | null {
  const time = fields.time.trim();
  const bandLow = fields.bandLow.trim();
  const bandHigh = fields.bandHigh.trim();
  const entry = fields.entry.trim();
  const stopLoss = fields.stopLoss.trim();
  if (!time || !bandLow || !bandHigh || !entry || !stopLoss) return null;

  const low = Number(bandLow);
  const high = Number(bandHigh);
  // A band with low >= high can never fire; refuse to hand over a dead order.
  if (!Number.isFinite(low) || !Number.isFinite(high) || low >= high) return null;

  const parts = [
    "/later",
    "--time",
    time,
    "--band-low",
    bandLow,
    "--band-high",
    bandHigh,
    "p",
    "--entry",
    entry,
    "--sl",
    stopLoss,
    "--widen",
    settings.widen ? "y" : "n",
    "--rr",
    String(settings.rr),
    "--risk",
    String(settings.risk),
    "--account",
    settings.account,
  ];

  const cancelPrice = fields.cancelPrice.trim();
  if (cancelPrice) parts.push("--cancel", cancelPrice);

  const smartStop = fields.smartStop.trim();
  if (smartStop) parts.push("--smart-sl", smartStop, fields.smartTimeframe);

  return parts.join(" ");
}

export function buildPriceAlertCommand(fields: PriceAlertFields): string | null {
  const price = fields.price.trim();
  if (!price) return null;
  const parts = ["/alert", "--price", price];
  const notes = fields.notes.trim();
  if (notes) parts.push("--notes", notes);
  if (fields.broadcast) parts.push("--all");
  return parts.join(" ");
}

export function buildCandleAlertCommand(fields: CandleAlertFields): string | null {
  const price = fields.price.trim();
  if (!price) return null;
  const symbol = fields.symbol.trim() || "XAUUSD";
  const parts = [
    "/ccalert",
    "--tf",
    fields.timeframe,
    "--price",
    price,
    "--dir",
    fields.direction,
    "--symbol",
    symbol,
  ];
  const notes = fields.notes.trim();
  if (notes) parts.push("--notes", notes);
  if (fields.broadcast) parts.push("--all");
  return parts.join(" ");
}

export function buildCancelConditionCommand(fields: CancelConditionFields): string | null {
  const orderId = fields.orderId.trim();
  const price = fields.price.trim();
  if (!orderId || !price) return null;
  return `/ocancel --id ${orderId} --price ${price}`;
}

/**
 * The smart-stop explainer under the trade form. Same arithmetic as the bot's
 * page: risk scales with the distance to the soft stop versus the broker stop.
 */
export function tradeReadout(settings: TradeSettings, fields: TradeFields): Readout | null {
  const stopLoss = Number(fields.stopLoss);
  const smartStop = Number(fields.smartStop);
  const entry = Number(fields.entry);
  const cancelPrice = Number(fields.cancelPrice);

  let text = "";

  if (!none(fields.stopLoss) && !none(fields.smartStop) && Number.isFinite(stopLoss) && Number.isFinite(smartStop)) {
    if (settings.orderType === "pending" && Number.isFinite(entry)) {
      const distance = Math.abs(entry - stopLoss);
      const softDistance = Math.abs(entry - smartStop);
      if (distance > 0) {
        text = `Risk at smart SL: ${(settings.risk * (softDistance / distance)).toFixed(2)}% (${settings.risk}% at original SL)`;
      }
    } else if (settings.orderType === "market") {
      text = "Risk at smart SL depends on the live fill (the bot reports it)";
    }

    if (text) {
      text += ` — closes the position when a ${fields.smartTimeframe} candle CLOSES past ${
        fields.smartStop.trim()
      } (BUY: below / SELL: above). The broker-side SL stays at your original level.`;
    }
  }

  if (
    settings.orderType === "pending" &&
    !none(fields.cancelPrice) &&
    Number.isFinite(cancelPrice) &&
    cancelPrice > 0
  ) {
    text += `${text ? " — " : ""}Cancel if price hits ${fields.cancelPrice.trim()} before the order fills.`;
  }

  return text ? { tone: "info", text } : null;
}

/** The "next check" explainer under the scheduled-order form. */
export function laterReadout(fields: LaterFields, now: Date = new Date()): Readout | null {
  const time = fields.time.trim();
  const bandLow = Number(fields.bandLow);
  const bandHigh = Number(fields.bandHigh);
  if (!time || none(fields.bandLow) || none(fields.bandHigh)) return null;
  if (!Number.isFinite(bandLow) || !Number.isFinite(bandHigh)) return null;

  if (bandLow >= bandHigh) {
    return { tone: "warn", text: "Band low must be below band high." };
  }

  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return null;

  const hours = Number(match[1] ?? "");
  const minutes = Number(match[2] ?? "");
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  // Under 30s away counts as tomorrow: the bot only schedules future checks.
  if (target.getTime() <= now.getTime() + 30_000) target.setDate(target.getDate() + 1);

  return {
    tone: "info",
    text: `Next check: ${target.toLocaleString()} — fires only if price is between ${fields.bandLow.trim()} and ${fields.bandHigh.trim()}; one shot, then done.`,
  };
}

/** `fmtP` from the bot page: no trailing zeroes, at most two decimals. */
export function formatOrderNumber(value: number | string | null | undefined): string {
  if (value == null || value === "") return "–";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return String(value);
  return parsed.toFixed(2).replace(/\.?0+$/, "");
}

/** How many working orders the payload holds, across accounts. */
export function countWorkingOrders(payload: WorkingOrdersPayload | null): number {
  if (!payload) return 0;
  return Object.values(payload.accounts).reduce((total, account) => total + account.orders.length, 0);
}

/** The panel-wide count for the tab badge, capped so it cannot overflow. */
export function formatOrderCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}
