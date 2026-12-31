import { useEffect } from "react";
import { Check, ChevronRight, RotateCcw, X } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import type {
  AlertCaptureField,
  AlertCaptureState,
} from "./alertCaptureState.ts";

function Step({
  number,
  label,
  active,
  complete,
}: {
  number: number;
  label: string;
  active: boolean;
  complete: boolean;
}) {
  return (
    <span className="flex items-center gap-1">
      <span
        className={cn(
          "flex h-5 w-5 items-center justify-center rounded-full border text-[11px] font-bold",
          active
            ? "border-foreground bg-foreground text-background"
            : complete
              ? "border-foreground/30 bg-foreground/10 text-foreground"
              : "border-border text-muted-foreground",
        )}
      >
        {complete ? <Check className="h-3 w-3" /> : number}
      </span>
      <span
        className={cn(
          "text-[12px] font-medium",
          active ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
    </span>
  );
}

export interface AlertCaptureBarProps {
  capture: AlertCaptureState;
  pipDigits: number;
  onReset: () => void;
  onCancel: () => void;
}

/** On-chart reminder of the SL -> entry -> pending workflow. */
export function AlertCaptureBar({
  capture,
  pipDigits,
  onReset,
  onCancel,
}: AlertCaptureBarProps) {
  const index = capture.step === "stopLoss" ? 0 : capture.step === "entry" ? 1 : 2;
  const fmt = (value: number | null) =>
    value == null ? "—" : value.toFixed(pipDigits);
  const title =
    capture.step === "stopLoss"
      ? "Putting stop loss"
      : capture.step === "entry"
        ? "Putting entry"
        : capture.side
          ? `Pending ${capture.side}`
          : "Pending order";
  const hint =
    capture.step === "stopLoss"
      ? "Press Z or right-click chart → Set as stop loss"
      : capture.step === "entry"
        ? `SL ${fmt(capture.stopLoss)} set — press X or right-click chart → Set as entry price`
        : `SL ${fmt(capture.stopLoss)} · Entry ${fmt(capture.entry)}`;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="alert-capture-bar"
      className="fixed left-1/2 top-12 z-30 hidden w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-2 rounded-lg border border-border bg-card/95 px-4 py-3 shadow-xl backdrop-blur md:flex"
    >
      <div className="flex items-center gap-2">
        <Step number={1} label="Stop loss" active={index === 0} complete={index > 0} />
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
        <Step number={2} label="Entry" active={index === 1} complete={index > 1} />
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
        <Step number={3} label="Pending" active={index === 2} complete={false} />
        {capture.step === "done" && capture.side && (
          <span
            className={cn(
              "ml-1 rounded px-2 py-0.5 text-[12px] font-bold",
              capture.side === "LONG"
                ? "bg-[#089981]/15 text-[#089981]"
                : "bg-[#f23645]/15 text-[#f23645]",
            )}
          >
            {capture.side}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-foreground">{title}</div>
          <div className="text-[12px] text-muted-foreground">{hint}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onReset}
            title="Start again from the stop loss"
            className="flex items-center gap-1 rounded border border-border px-2.5 py-1.5 text-[12px] font-medium text-foreground hover:bg-secondary"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={onCancel}
            title="Cancel this alert setup"
            className="flex items-center gap-1 rounded border border-border px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export interface AlertPriceConfirmDialogProps {
  field: AlertCaptureField;
  price: number;
  symbol: string;
  pipDigits: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Explicit yes/no gate before a right-click price is written into the builder. */
export function AlertPriceConfirmDialog({
  field,
  price,
  symbol,
  pipDigits,
  onConfirm,
  onCancel,
}: AlertPriceConfirmDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const label = field === "stopLoss" ? "stop loss" : "entry";
  const value = price.toFixed(pipDigits);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="alert-price-confirm-title"
        data-testid="alert-price-confirm"
        className="w-full max-w-[340px] rounded-lg border border-border bg-card p-3 shadow-2xl"
      >
        <div id="alert-price-confirm-title" className="text-sm font-semibold text-foreground">
          Confirm {label}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Put {label} at <span className="font-mono text-foreground">{value}</span>{" "}
          on {symbol}?
        </p>
        <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
          This fills the Cracked Alert Pending trade builder. Nothing is sent to the bot yet.
        </p>
        <div className="mt-3 flex justify-end gap-1.5">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            className="rounded border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
          >
            No
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded bg-foreground px-3 py-1.5 text-xs font-semibold text-background hover:opacity-90"
          >
            Yes
          </button>
        </div>
      </div>
    </div>
  );
}
