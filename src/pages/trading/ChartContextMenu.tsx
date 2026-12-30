import {
  Bell,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  ListTree,
  RotateCcw,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Target,
  Trash2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils.ts";
import type { Timeframe } from "./constants.ts";
import {
  type BotAlertDirection,
  type BotAlertKind,
  botTimeframeLabel,
  chartTimeframeToBot,
} from "./alerts.ts";

// ── Chart context menu (TradingView-style right-click menu) ──────────────────
// Rendered by ChartPanel at the cursor position when the user right-clicks
// empty chart space (right-clicks on a drawing open the drawing menu instead).

export interface QuickAlertInput {
  kind: BotAlertKind;
  direction?: BotAlertDirection;
  timeframe: string;
  price: number;
  note?: string;
}

export interface ChartContextMenuProps {
  x: number;
  y: number;
  /** Open the alert submenu immediately (used by drawing right-clicks). */
  initialView?: "root" | "alert";
  /** Price under the cursor (null when the click landed off the price scale). */
  price: number | null;
  pipDigits: number;
  symbol: string;
  timeframe: Timeframe;
  drawingsCount: number;
  indicatorsCount: number;
  onClose: () => void;
  onResetView: () => void;
  onCopyPrice: (price: number) => void;
  /** Quick alert from the submenu: already has a kind, timeframe and price. */
  onQuickAlert: (input: QuickAlertInput) => void;
  /** Open the full composer at the click position. */
  onCustomizeAlert: (price: number, anchor: { x: number; y: number }) => void;
  /** Fill the embedded Cracked Alert builder and open it. */
  onSetAlertEntry?: (price: number) => void;
  onSetAlertStopLoss?: (price: number) => void;
  onOpenObjectTree: () => void;
  onRemoveAllDrawings?: () => void;
  onClearIndicators?: () => void;
  onOpenSettings: () => void;
}

function MenuItem({
  icon,
  label,
  hint,
  chevron = false,
  onClick,
  danger = false,
}: {
  icon?: ReactNode;
  label: string;
  hint?: string;
  chevron?: boolean;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-start gap-2.5 px-3 py-1.5 text-left text-xs transition-colors",
        danger ? "text-red-400 hover:bg-red-500/10" : "text-foreground hover:bg-secondary",
      )}
    >
      <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center text-muted-foreground">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint && (
          <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
      {chevron && <ChevronRight className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" />}
    </button>
  );
}

function Separator() {
  return <div className="my-1 border-t border-border" />;
}

function AlertMenu({
  price,
  pipDigits,
  symbol,
  timeframe,
  onBack,
  onCreate,
  onCustomize,
}: {
  price: number;
  pipDigits: number;
  symbol: string;
  timeframe: Timeframe;
  onBack: () => void;
  onCreate: (input: QuickAlertInput) => void;
  onCustomize: () => void;
}) {
  const timeframeLabel = botTimeframeLabel(chartTimeframeToBot(timeframe));
  const p = price.toFixed(pipDigits);
  const [comment, setComment] = useState("");
  const quick = (input: QuickAlertInput) => {
    const note = comment.trim();
    onCreate(note ? { ...input, note } : input);
  };
  return (
    <>
      <div className="flex items-center gap-1 px-1.5 pb-1 pt-0.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chart menu"
          className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="truncate text-[10px] font-medium text-muted-foreground">
          Alert on {symbol} at {p}
        </span>
      </div>
      <div className="px-3 pb-1 text-[9px] text-muted-foreground">
        Broadcasts to all subscribed chats.
      </div>
      <label className="block px-3 pb-1.5">
        <span className="mb-1 block text-[9px] font-medium text-muted-foreground">
          Comment (optional)
        </span>
        <input
          type="text"
          value={comment}
          maxLength={400}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Add a comment"
          aria-label="Alert comment"
          className="h-7 w-full px-2 py-0 text-[11px]"
        />
      </label>
      <Separator />
      <MenuItem
        icon={<Bell className="h-3.5 w-3.5" />}
        label="Price alert"
        hint="Fires once when price touches the level"
        onClick={() => quick({ kind: "price", timeframe: chartTimeframeToBot(timeframe), price })}
      />
      <MenuItem
        icon={<CandlestickChart className="h-3.5 w-3.5" />}
        label={`Candle close above (${timeframeLabel})`}
        hint={`When a ${timeframeLabel} candle closes above`}
        onClick={() =>
          quick({
            kind: "candle",
            direction: "above",
            timeframe: chartTimeframeToBot(timeframe),
            price,
          })
        }
      />
      <MenuItem
        icon={<CandlestickChart className="h-3.5 w-3.5" />}
        label={`Candle close below (${timeframeLabel})`}
        hint={`When a ${timeframeLabel} candle closes below`}
        onClick={() =>
          quick({
            kind: "candle",
            direction: "below",
            timeframe: chartTimeframeToBot(timeframe),
            price,
          })
        }
      />
      <Separator />
      <MenuItem
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        label="Customize alert…"
        hint="Change the price, timeframe, or comment"
        onClick={onCustomize}
      />
    </>
  );
}

export function ChartContextMenu(props: ChartContextMenuProps) {
  const {
    x,
    y,
    initialView = "root",
    price,
    pipDigits,
    symbol,
    timeframe,
    drawingsCount,
    indicatorsCount,
    onClose,
    onResetView,
    onCopyPrice,
    onQuickAlert,
    onCustomizeAlert,
    onSetAlertEntry,
    onSetAlertStopLoss,
    onOpenObjectTree,
    onRemoveAllDrawings,
    onClearIndicators,
    onOpenSettings,
  } = props;

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [view, setView] = useState<"root" | "alert">(initialView);

  // Clamp into the viewport once the real menu size is known. The alert view
  // is taller, so it re-clamps when the view changes.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({
      x: Math.min(x, window.innerWidth - rect.width - 8),
      y: Math.min(y, window.innerHeight - rect.height - 8),
    });
  }, [x, y, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      {/* click-away backdrop (also swallows the next right-click) */}
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={menuRef}
        style={{ left: pos.x, top: pos.y }}
        className="fixed z-50 min-w-[270px] max-w-[310px] rounded-lg border border-border bg-card/95 py-1 shadow-2xl backdrop-blur-xl"
      >
        {view === "alert" && price != null ? (
          <AlertMenu
            price={price}
            pipDigits={pipDigits}
            symbol={symbol}
            timeframe={timeframe}
            onBack={() => setView("root")}
            onCreate={(input) => {
              onQuickAlert(input);
              onClose();
            }}
            onCustomize={() => {
              onCustomizeAlert(price, { x, y });
              onClose();
            }}
          />
        ) : (
          <>
            <MenuItem
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              label="Reset chart view"
              onClick={() => {
                onResetView();
                onClose();
              }}
            />
            {price != null && (
              <>
                <Separator />
                <MenuItem
                  icon={<ClipboardCopy className="h-3.5 w-3.5" />}
                  label={`Copy price ${price.toFixed(pipDigits)}`}
                  onClick={() => {
                    onCopyPrice(price);
                    onClose();
                  }}
                />
                {onSetAlertEntry && (
                  <MenuItem
                    icon={<Target className="h-3.5 w-3.5" />}
                    label="Set as entry price"
                    hint="Open Cracked Alert in Pending mode with this entry"
                    onClick={() => {
                      onSetAlertEntry(price);
                      onClose();
                    }}
                  />
                )}
                {onSetAlertStopLoss && (
                  <MenuItem
                    icon={<ShieldAlert className="h-3.5 w-3.5" />}
                    label="Set as stop loss"
                    hint="Open Cracked Alert in Pending mode with this SL"
                    onClick={() => {
                      onSetAlertStopLoss(price);
                      onClose();
                    }}
                  />
                )}
                <MenuItem
                  icon={<Bell className="h-3.5 w-3.5" />}
                  label={`Add alert on ${symbol} at ${price.toFixed(pipDigits)}`}
                  hint="Price alert or candle close"
                  chevron
                  onClick={() => setView("alert")}
                />
              </>
            )}
            <Separator />
            <MenuItem
              icon={<ListTree className="h-3.5 w-3.5" />}
              label="Object tree"
              onClick={() => {
                onOpenObjectTree();
                onClose();
              }}
            />
            {(drawingsCount > 0 || indicatorsCount > 0) && <Separator />}
            {drawingsCount > 0 && onRemoveAllDrawings && (
              <MenuItem
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label={`Remove ${drawingsCount} drawing${drawingsCount === 1 ? "" : "s"}`}
                danger
                onClick={() => {
                  onRemoveAllDrawings();
                  onClose();
                }}
              />
            )}
            {indicatorsCount > 0 && onClearIndicators && (
              <MenuItem
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label={`Remove ${indicatorsCount} indicator${indicatorsCount === 1 ? "" : "s"}`}
                danger
                onClick={() => {
                  onClearIndicators();
                  onClose();
                }}
              />
            )}
            <Separator />
            <MenuItem
              icon={<Settings className="h-3.5 w-3.5" />}
              label="Chart Settings…"
              onClick={() => {
                onOpenSettings();
                onClose();
              }}
            />
          </>
        )}
      </div>
    </>
  );
}
