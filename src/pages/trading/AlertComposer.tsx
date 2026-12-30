import {
  AlertTriangle,
  Bell,
  CandlestickChart,
  Loader2,
  Send,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils.ts";
import type { BotAlertInput } from "./alerts.ts";
import {
  BOT_TIMEFRAME_OPTIONS,
  botTimeframeLabel,
  chartTimeframeToBot,
} from "./alerts.ts";
import type { Timeframe } from "./constants.ts";

/**
 * Compact "new alert" composer for the chart.
 *
 * Alerts are created on the Cracked Alert bot, so they fire once through
 * Telegram even when this tab is closed. The chart only draws the level and
 * its badge.
 */

export interface AlertComposerProps {
  x: number;
  y: number;
  symbol: string;
  timeframe: Timeframe;
  price: number;
  pipDigits: number;
  tick?: { bid: number; ask: number; timestamp: number };
  onClose: () => void;
  onSubmit: (input: BotAlertInput) => Promise<void>;
}

type Kind = BotAlertInput["kind"];
type Direction = "above" | "below";

export function AlertComposer({
  x,
  y,
  symbol,
  timeframe,
  price,
  pipDigits,
  tick,
  onClose,
  onSubmit,
}: AlertComposerProps) {
  const mid = tick ? (tick.bid + tick.ask) / 2 : null;
  const [kind, setKind] = useState<Kind>("price");
  const [priceInput, setPriceInput] = useState(() => price.toFixed(pipDigits));
  const [direction, setDirection] = useState<Direction>(() =>
    mid != null && price < mid ? "below" : "above",
  );
  const [botTimeframe, setBotTimeframe] = useState(() => chartTimeframeToBot(timeframe));
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  const priceValue = Number(priceInput);
  const priceValid = Number.isFinite(priceValue) && priceValue > 0;
  const timeframeLabel = botTimeframeLabel(botTimeframe);
  const previewPrice = priceValid ? priceValue.toFixed(pipDigits) : "the price";
  const preview =
    kind === "candle"
      ? `Alert me when a ${timeframeLabel} candle closes ${direction} ${previewPrice}.`
      : `Alert me when ${symbol} touches ${previewPrice}.`;

  // Keep the panel inside the viewport. Its height changes when the candle
  // fields appear, so `kind` is part of the re-clamp.
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - rect.width - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - rect.height - 8)),
    });
  }, [x, y, kind]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, submitting]);

  const submit = async () => {
    if (!priceValid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        kind,
        symbol,
        target: priceValue,
        direction: kind === "candle" ? direction : undefined,
        timeframe: kind === "candle" ? botTimeframe : undefined,
        note: note.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the alert.");
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={() => !submitting && onClose()} />
      <div
        ref={panelRef}
        style={{ left: pos.x, top: pos.y }}
        className="fixed z-50 max-h-[calc(100vh-16px)] w-[330px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-border bg-card/95 shadow-2xl backdrop-blur-xl"
        role="dialog"
        aria-label="Add alert"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-start justify-between gap-2 border-b border-border px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-warning/10 text-warning">
                <Bell className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">New alert</div>
                <div className="mt-0.5 truncate text-[9px] text-muted-foreground">
                  {symbol}, all chats
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => !submitting && onClose()}
              aria-label="Close alert composer"
              className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3 p-3">
            <label className="block">
              <span className="mb-1 flex items-baseline justify-between text-[9px] font-medium text-muted-foreground">
                <span>Price</span>
                {mid != null && (
                  <span className="font-mono tabular-nums">live {mid.toFixed(pipDigits)}</span>
                )}
              </span>
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={priceInput}
                onChange={(event) => setPriceInput(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Alert price"
                autoFocus
                className="h-8 w-full px-2 py-0 font-mono text-xs tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
            </label>

            <div>
              <div className="mb-1 text-[9px] font-medium text-muted-foreground">Type</div>
              <div className="grid grid-cols-2 gap-1.5">
                <TypeCard
                  active={kind === "price"}
                  icon={<Bell className="h-3.5 w-3.5" />}
                  label="Price alert"
                  hint="Touches the level"
                  onClick={() => setKind("price")}
                />
                <TypeCard
                  active={kind === "candle"}
                  icon={<CandlestickChart className="h-3.5 w-3.5" />}
                  label="Candle close"
                  hint="Closes above or below"
                  onClick={() => setKind("candle")}
                />
              </div>
            </div>

            {kind === "candle" && (
              <>
                <div>
                  <div className="mb-1 text-[9px] font-medium text-muted-foreground">
                    Direction
                  </div>
                  <div className="flex rounded-md border border-border bg-input p-0.5">
                    {(["above", "below"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setDirection(value)}
                        aria-pressed={direction === value}
                        className={cn(
                          "flex-1 rounded px-2 py-1 text-[10px] font-semibold transition-colors",
                          direction === value
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Closes {value}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block">
                  <span className="mb-1 block text-[9px] font-medium text-muted-foreground">
                    Timeframe
                  </span>
                  <select
                    value={botTimeframe}
                    onChange={(event) => setBotTimeframe(event.target.value)}
                    aria-label="Alert timeframe"
                    className="h-7 w-full px-1.5 py-0 text-[10.5px]"
                  >
                    {BOT_TIMEFRAME_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                        {option.value === chartTimeframeToBot(timeframe) ? " (chart)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            <label className="block">
              <span className="mb-1 block text-[9px] font-medium text-muted-foreground">
                Comment (optional)
              </span>
              <input
                type="text"
                value={note}
                onChange={(event) => setNote(event.target.value.slice(0, 400))}
                placeholder="e.g. BoS retest, news reaction"
                aria-label="Alert comment"
                className="h-7 w-full px-2 py-0 text-[11px]"
              />
            </label>

            <div className="rounded-md border border-border bg-secondary/40 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
              {priceValid ? preview : "Enter a price to set the alert."}
            </div>

            {error && (
              <div className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-[10px] leading-snug text-destructive">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <p className="flex items-center gap-1.5 text-[9px] text-muted-foreground">
              <Send className="h-2.5 w-2.5" />
              Broadcast to all subscribed chats. Fires once.
            </p>
          </div>

          <div className="flex items-center justify-end gap-1.5 border-t border-border px-3 py-2">
            <button
              type="button"
              onClick={() => !submitting && onClose()}
              className="rounded px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!priceValid || submitting}
              className="flex items-center gap-1.5 rounded bg-primary px-3 py-1 text-[10px] font-semibold text-primary-foreground transition-opacity disabled:opacity-40"
            >
              {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
              {submitting ? "Sending…" : "Set alert"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

function TypeCard({
  active,
  icon,
  label,
  hint,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex flex-col items-start gap-1 rounded-md border px-2 py-1.5 text-left transition-colors",
        active
          ? "border-primary/60 bg-primary/10"
          : "border-border hover:bg-secondary",
      )}
    >
      <span className={cn("flex items-center gap-1 text-[10px] font-semibold", active ? "text-primary" : "text-foreground")}>
        {icon}
        {label}
      </span>
      <span className="text-[9px] leading-tight text-muted-foreground">{hint}</span>
    </button>
  );
}
