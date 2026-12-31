import {
  Activity,
  AlignCenter,
  BarChart3,
  Camera,
  CalendarDays,
  ChevronDown,
  Clock,
  Crosshair,
  Info,
  type LucideIcon,
  Loader2,
  Newspaper,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { INDICATOR_REGISTRY, type IndicatorType } from "../../lib/indicators.ts";
import { cn, formatNumber } from "../../lib/utils.ts";
import {
  DEFAULT_TIMEFRAME_FAVORITES,
  TIMEFRAME_FAVORITES_KEY,
  useFavorites,
} from "../../hooks/useFavorites.ts";
import {
  type DrawingLine,
  type DrawingTool,
  type MagnetMode,
  REPLAY_ENABLED,
  TIMEFRAMES,
  type Timeframe,
} from "./constants.ts";
import { ChartTemplatesMenu } from "./ChartTemplatesMenu.tsx";
import { isHyperliquidMode } from "../../hyperliquid/ui/mode.ts";
import { ReplayHUD } from "./ReplayHUD.tsx";
import { getPipDigits } from "./utils.ts";
import { timeframeForNumberKey } from "./timeframeShortcuts.ts";
import { chartShortcutsSuspended } from "../../lib/chart-plugins/drawing-tools/shortcuts.ts";
import { ShortcutHelpButton, ShortcutHelpDialog } from "./ShortcutHelp.tsx";
import {
  DRAWING_ACCOUNTS,
  type DrawingAccount,
  drawingAccountLabel,
  setDrawingAccount,
  useDrawingAccount,
} from "../../services/drawingAccounts.ts";

export type RightPanelId =
  | "cracked-alert"
  | "order"
  | "dom"
  | "watchlist"
  | "tv-analysis"
  | "news";

export interface ChartToolbarProps {
  selectedSymbol: string;
  symbols: Array<{
    id?: string;
    name: string;
    displayName?: string | null;
    assetClass?: string;
    baseCurrency?: string;
    quoteCurrency?: string;
    category?: string;
    isActive?: boolean;
  }>;
  onSymbolChange: (s: string) => void;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  activeIndicators: IndicatorType[];
  onToggleIndicator: (type: IndicatorType) => void;
  showIndicatorMenu: boolean;
  onToggleIndicatorMenu: () => void;
  drawingTool: DrawingTool;
  drawings: DrawingLine[];
  onClearDrawings: () => void;
  rightPanel: RightPanelId;
  onRightPanel: (p: RightPanelId) => void;
  showRightPanel: boolean;
  onToggleRightPanel: () => void;
  showBottomPanel: boolean;
  onToggleBottomPanel: () => void;
  onScreenshot?: () => Promise<void>;
  tick?: { bid: number; ask: number; timestamp: number };
  symbolInfo?: {
    tickSize?: number;
    pipSize?: number;
    lotSize?: number;
    minLot?: number;
    maxLot?: number;
    lotStep?: number;
    contractSize?: number;
    marginPercent?: number;
    commission?: number;
  };
  isReplaying?: boolean;
  /** Account whose sessions can be replayed — mounts the replay HUD when set. */
  replayAccountId?: string | null;
  activePlugins?: string[];
  onTogglePlugin?: (id: string) => void;
  /** Replace the full indicator list (template load). Enables the templates menu. */
  onSetIndicators?: (indicators: IndicatorType[]) => void;
  /** Replace the full plugin list (template load). Enables the templates menu. */
  onSetPlugins?: (ids: string[]) => void;
  magnetMode?: MagnetMode;
  onCycleMagnet?: () => void;
}

export function ChartToolbar({
  selectedSymbol,
  symbols,
  onSymbolChange,
  timeframe,
  onTimeframeChange,
  activeIndicators,
  onToggleIndicator,
  showIndicatorMenu,
  onToggleIndicatorMenu,
  drawingTool,
  drawings,
  onClearDrawings,
  rightPanel,
  onRightPanel,
  showRightPanel,
  onToggleRightPanel,
  showBottomPanel,
  onToggleBottomPanel,
  onScreenshot,
  tick,
  symbolInfo,
  isReplaying = false,
  replayAccountId,
  activePlugins = [],
  onTogglePlugin,
  onSetIndicators,
  onSetPlugins,
  magnetMode = "none",
  onCycleMagnet,
}: ChartToolbarProps) {
  const [showSymbolSearch, setShowSymbolSearch] = useState(false);
  const [symbolFilter, setSymbolFilter] = useState("");
  const [showShortcuts, setShowShortcuts] = useState(false);
  const closeShortcuts = useCallback(() => setShowShortcuts(false), []);
  const drawingAccount = useDrawingAccount();
  const { favorites, toggleFavorite, onlyFavorites, toggleOnlyFavorites } = useFavorites(
    TIMEFRAME_FAVORITES_KEY,
    `${TIMEFRAME_FAVORITES_KEY}_only`,
    DEFAULT_TIMEFRAME_FAVORITES,
  );

  const timeframeMenu = useMemo(
    () =>
      onlyFavorites
        ? TIMEFRAMES.filter((tf) => favorites.includes(tf))
        : [...TIMEFRAMES],
    [favorites, onlyFavorites],
  );
  // Keep the active timeframe visible even if it was removed from favorites.
  const visibleTimeframes = useMemo(
    () =>
      timeframeMenu.includes(timeframe) ? timeframeMenu : [...timeframeMenu, timeframe],
    [timeframe, timeframeMenu],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isReplaying || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      if (chartShortcutsSuspended()) return;
      const next = timeframeForNumberKey(event.key, visibleTimeframes);
      if (!next) return;
      event.preventDefault();
      onTimeframeChange(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isReplaying, onTimeframeChange, visibleTimeframes]);

  const filteredSymbols = symbols.filter(
    (s) =>
      s.name.toLowerCase().includes(symbolFilter.toLowerCase()) ||
      (s.category || "").toLowerCase().includes(symbolFilter.toLowerCase()),
  );

  // Spread in pips/points: (ask - bid) / pipSize. Previously this multiplied
  // by contractSize which produced a meaningless quote-currency-per-lot number
  // (e.g. 9 pips on GBPJPY rendered as "900").
  const spread = tick
    ? ((tick.ask - tick.bid) * 10 ** getPipDigits(symbolInfo, selectedSymbol)).toFixed(1)
    : "--";

  return (
    <>
      <div className="chart-toolbar flex items-center gap-0.5 px-1.5 py-1 border-b border-border bg-card text-xs shrink-0 overflow-x-auto md:overflow-visible flex-nowrap md:flex-wrap no-scrollbar">
      {/* Symbol Selector — TradingView style */}
      <div className="relative shrink-0">
        <button
          onClick={() => setShowSymbolSearch((v) => !v)}
          className="flex items-center gap-1.5 px-1.5 py-1 rounded-md hover:bg-secondary font-bold text-[13px] md:px-2.5 md:py-1.5 md:text-sm tracking-tight"
        >
          {selectedSymbol}
          <ChevronDown className="h-3 w-3 opacity-60" />
        </button>

        {showSymbolSearch && (
          <>
            {/* Mobile: full-screen modal (avoids parent overflow clipping) */}
            <div
              className="md:hidden fixed inset-0 z-[100] bg-black/60"
              onClick={() => setShowSymbolSearch(false)}
            >
              <div
                className="fixed inset-x-0 top-0 bg-card border-b border-border shadow-2xl flex flex-col max-h-[85vh]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2 p-3 border-b border-border">
                  <Search className="h-4 w-4 text-muted-foreground shrink-0" />
                  <input
                    autoFocus
                    placeholder="Search symbols..."
                    value={symbolFilter}
                    onChange={(e) => setSymbolFilter(e.target.value)}
                    className="flex-1 bg-transparent text-base outline-none"
                  />
                  <button
                    onClick={() => {
                      setShowSymbolSearch(false);
                      setSymbolFilter("");
                    }}
                    className="p-1.5 rounded-md hover:bg-secondary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto overscroll-contain">
                  {filteredSymbols.length === 0 ? (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                      No symbols match &ldquo;{symbolFilter}&rdquo;
                    </div>
                  ) : (
                    filteredSymbols.map((s) => (
                      <button
                        key={s.id || s.name}
                        onClick={() => {
                          onSymbolChange(s.name);
                          setShowSymbolSearch(false);
                          setSymbolFilter("");
                        }}
                        className={cn(
                          "w-full flex items-center justify-between px-4 py-3 text-base hover:bg-secondary border-b border-border/40 active:bg-secondary",
                          s.name === selectedSymbol && "bg-secondary",
                        )}
                      >
                        <div className="flex flex-col items-start">
                          <span className="font-semibold">{s.name}</span>
                          {s.displayName && s.displayName !== s.name && (
                            <span className="text-xs text-muted-foreground">{s.displayName}</span>
                          )}
                        </div>
                        <span className="text-muted-foreground text-xs uppercase tracking-wide">
                          {s.category || s.assetClass}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Desktop: absolute dropdown */}
            <div className="hidden md:block absolute top-full left-0 z-50 mt-1 w-64 bg-card border border-border rounded-lg shadow-xl overflow-hidden">
              <input
                autoFocus
                placeholder="Search symbols..."
                value={symbolFilter}
                onChange={(e) => setSymbolFilter(e.target.value)}
                className="w-full px-3 py-2 text-sm border-b border-border bg-card"
              />
              <div className="max-h-60 overflow-y-auto">
                {filteredSymbols.map((s) => (
                  <button
                    key={s.id || s.name}
                    onClick={() => {
                      onSymbolChange(s.name);
                      setShowSymbolSearch(false);
                      setSymbolFilter("");
                    }}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-1.5 text-sm hover:bg-secondary",
                      s.name === selectedSymbol && "bg-secondary",
                    )}
                  >
                    <span className="font-medium">{s.name}</span>
                    {s.displayName && s.displayName !== s.name && (
                      <span className="text-xs text-muted-foreground ml-2 mr-auto">{s.displayName}</span>
                    )}
                    <span className="text-muted-foreground text-xs">{s.category}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Live Price — bid / ask badges like TradingView */}
      {tick && (
        <div className="hidden md:flex items-center gap-1 md:gap-1.5 px-1.5 md:px-2 border-l border-r border-border shrink-0">
          <span className="inline-flex items-center gap-1 px-1 md:px-1.5 py-0.5 rounded bg-[#0ecb81]/15 text-[#0ecb81] font-mono font-bold text-[12px] md:text-[13px] tabular-nums tracking-tight">
            {formatNumber(
              tick.bid,
              symbolInfo?.tickSize ? String(symbolInfo.tickSize).split(".")[1]?.length || 2 : 5,
            )}
          </span>
          <span className="text-muted-foreground text-xs font-medium">/</span>
          <span className="inline-flex items-center gap-1 px-1 md:px-1.5 py-0.5 rounded bg-[#f6465d]/15 text-[#f6465d] font-mono font-bold text-[12px] md:text-[13px] tabular-nums tracking-tight">
            {formatNumber(
              tick.ask,
              symbolInfo?.tickSize ? String(symbolInfo.tickSize).split(".")[1]?.length || 2 : 5,
            )}
          </span>
          <span className="text-muted-foreground text-xs font-medium ml-0.5 hidden md:inline">
            Spread: {spread}
          </span>
        </div>
      )}

      {/* Timeframe Selector — locked to 1m while a replay session is active */}
      <div className="flex items-center gap-0.5 ml-1 shrink-0">
        {visibleTimeframes.map((tf, index) => {
          const isFavorite = favorites.includes(tf);
          return (
            <button
              key={tf}
              onClick={() => onTimeframeChange(tf)}
              onContextMenu={(event) => {
                event.preventDefault();
                toggleFavorite(tf);
              }}
              disabled={isReplaying}
              title={
                isReplaying
                  ? "Timeframe is fixed to 1m during replay"
                  : `${tf} · Press ${index + 1} · Right-click to ${isFavorite ? "remove from" : "add to"} favorites`
              }
              aria-keyshortcuts={isReplaying ? undefined : String(index + 1)}
              className={cn(
                "px-1.5 md:px-2 py-1 rounded-md text-[12px] md:text-xs font-medium transition-all",
                tf === timeframe
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "hover:bg-secondary/80 text-muted-foreground hover:text-foreground",
                isReplaying && "opacity-40 cursor-default",
              )}
            >
              {tf}
            </button>
          );
        })}
        <button
          type="button"
          onClick={toggleOnlyFavorites}
          aria-pressed={onlyFavorites}
          aria-label={onlyFavorites ? "Show all timeframes" : "Show only favorite timeframes"}
          title={
            onlyFavorites
              ? "Showing favorite timeframes — click to show all"
              : "Showing all timeframes — click to show only favorites"
          }
          className={cn(
            "ml-0.5 hidden h-6 w-6 items-center justify-center rounded-md transition-colors md:flex",
            onlyFavorites
              ? "bg-foreground text-background shadow-sm"
              : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          <Star className="h-3.5 w-3.5" fill={onlyFavorites ? "currentColor" : "none"} />
        </button>
      </div>

      {/* Session replay controls — disabled until the feature is QA'd */}
      {REPLAY_ENABLED && replayAccountId != null && <ReplayHUD accountId={replayAccountId} />}

      {/* Chart layout templates (save/load/autosave) */}
      {onSetIndicators && onSetPlugins && (
        <div className="hidden md:block">
          <ChartTemplatesMenu
            activeIndicators={activeIndicators}
            onSetIndicators={onSetIndicators}
            activePlugins={activePlugins}
            onSetPlugins={onSetPlugins}
          />
        </div>
      )}

      <div className="h-4 border-l border-border mx-1 hidden md:block" />

      {/* Indicators */}
      {
        <div className="relative hidden md:block">
          <button
            onClick={onToggleIndicatorMenu}
            className={cn(
              "flex items-center gap-1 px-2 py-1 rounded text-xs",
              activeIndicators.length > 0
                ? "bg-primary/20 text-primary"
                : "hover:bg-secondary text-muted-foreground",
            )}
          >
            <BarChart3 className="h-3 w-3" />
            Indicators
            {activeIndicators.length > 0 && (
              <span className="bg-primary text-primary-foreground rounded-full px-1 text-[9px]">
                {activeIndicators.length}
              </span>
            )}
          </button>

          {showIndicatorMenu && (
            <div className="absolute top-full left-0 z-50 mt-1 w-64 bg-card border border-border rounded-lg shadow-xl p-2 space-y-0.5">
              {INDICATOR_REGISTRY.map((ind) => (
                <button
                  key={ind.type}
                  onClick={() => onToggleIndicator(ind.type)}
                  className={cn(
                    "w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm hover:bg-secondary text-left",
                    activeIndicators.includes(ind.type) && "bg-secondary",
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: ind.color }}
                  />
                  <span className="flex-1">{ind.label}</span>
                  <span className="text-[10px] text-muted-foreground">{ind.pane}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      }

      {/* Drawing Tools — pencil icon with dropdown */}
      {
        <div className="hidden md:flex items-center gap-0.5">
          <DrawingToolsDropdown
            drawingTool={drawingTool}
            drawings={drawings}
            onClearDrawings={onClearDrawings}
          />
          <button
            type="button"
            onClick={onCycleMagnet}
            disabled={!onCycleMagnet}
            title={`Snap to OHLC: ${magnetMode === "strong" ? "strong" : magnetMode === "weak" ? "weak" : "off"} — click to cycle`}
            aria-pressed={magnetMode !== "none"}
            className={cn(
              "rounded px-2 py-1 text-xs font-medium transition-colors disabled:opacity-40",
              magnetMode !== "none"
                ? "bg-foreground text-background shadow-sm"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            SNAP
          </button>
          {onTogglePlugin && (
            <PluginsDropdown activePlugins={activePlugins} onTogglePlugin={onTogglePlugin} />
          )}
          {onScreenshot && (
            <>
              <div className="h-4 border-l border-border mx-0.5" />
              <ScreenshotButton onScreenshot={onScreenshot} />
            </>
          )}
          <ShortcutHelpButton
            open={showShortcuts}
            onClick={() => setShowShortcuts((open) => !open)}
          />
        </div>
      }

      <div className="flex-1 hidden md:block" />

      {/* Drawing profile: always visible so a synced account is selectable on phones too */}
      <div className="flex shrink-0 items-center gap-0.5 pr-0.5 md:gap-1 md:pr-1">
        <UserRound className="h-3 w-3 text-muted-foreground md:h-3.5 md:w-3.5" />
        <select
          aria-label="Drawing account"
          title={
            drawingAccount === "guest"
              ? "Guest — drawings stay on this browser"
              : `${drawingAccountLabel(drawingAccount)} — drawings sync across devices`
          }
          value={drawingAccount}
          onChange={(event) => setDrawingAccount(event.target.value as DrawingAccount)}
          className="h-6 rounded-md border border-border bg-card px-1 text-[11px] text-foreground md:h-7 md:px-1.5 md:text-xs"
        >
          {DRAWING_ACCOUNTS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onToggleBottomPanel}
          aria-label="News"
          aria-pressed={showBottomPanel}
          title="News and positions"
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded-md transition-colors md:hidden",
            showBottomPanel
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          <Newspaper className="h-3.5 w-3.5" />
        </button>
        {onScreenshot && (
          <div className="md:hidden">
            <ScreenshotButton onScreenshot={onScreenshot} />
          </div>
        )}
        <div className="md:hidden">
          <ShortcutHelpButton
            open={showShortcuts}
            onClick={() => setShowShortcuts((open) => !open)}
          />
        </div>
      </div>

      {/* Panel toggles */}
      <div className="hidden md:flex items-center gap-0.5">
        <ToolButton
          label={isHyperliquidMode() ? "Positions" : "News"}
          tooltip={isHyperliquidMode() ? "Positions and orders panel" : "News panel"}
          active={
            isHyperliquidMode()
              ? showBottomPanel
              : showRightPanel && rightPanel === "news"
          }
          onClick={() =>
            isHyperliquidMode() ? onToggleBottomPanel() : onRightPanel("news")
          }
        />
        <div className="h-4 border-l border-border mx-0.5" />
        {/* The Cracked Alert deck is for the cTrader bot; a live broker must not show it. */}
        {!isHyperliquidMode() && (
          <>
            <ToolButton
              label="Alert"
              tooltip="Cracked Alert"
              active={showRightPanel && rightPanel === "cracked-alert"}
              onClick={() => onRightPanel("cracked-alert")}
            />
            <div className="h-4 border-l border-border mx-0.5" />
          </>
        )}
        <ToolButton
          label="Watchlist"
          tooltip="Watchlist"
          active={showRightPanel && rightPanel === "watchlist"}
          onClick={() => onRightPanel("watchlist")}
        />
        <div className="h-4 border-l border-border mx-1" />
        <button
          type="button"
          onClick={onToggleRightPanel}
          title={showRightPanel ? "Hide right panel" : "Show right panel"}
          aria-label={showRightPanel ? "Hide right panel" : "Show right panel"}
          className="px-1.5 py-1 rounded hover:bg-secondary text-muted-foreground"
        >
          {showRightPanel ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      </div>
      <ShortcutHelpDialog open={showShortcuts} onClose={closeShortcuts} />
    </>
  );
}

function ScreenshotButton({ onScreenshot }: { onScreenshot: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);

  const takeScreenshot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onScreenshot();
    } catch {
      // The chart panel surfaces the failure toast.
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void takeScreenshot()}
      disabled={busy}
      title="Take screenshot and copy to clipboard"
      aria-label="Take screenshot"
      className={cn(
        "flex items-center gap-1 rounded px-1.5 py-1 text-xs transition-colors",
        busy
          ? "bg-foreground/80 text-background opacity-70"
          : "bg-foreground text-background hover:bg-foreground/90",
      )}
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Camera className="h-3.5 w-3.5" />
      )}
      <span className="hidden xl:inline">Take screenshot</span>
    </button>
  );
}

export function ToolButton({
  icon: Icon,
  label,
  tooltip,
  active,
  onClick,
}: {
  icon?: LucideIcon;
  /** When set, the button reads as a word instead of showing the icon. */
  label?: string;
  tooltip?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={tooltip ?? label}
      aria-label={tooltip ?? label}
      className={cn(
        "rounded",
        label ? "px-2 py-1 text-xs font-medium whitespace-nowrap" : "px-1.5 py-1",
        active ? "bg-foreground text-background shadow-sm" : "hover:bg-secondary text-muted-foreground",
      )}
    >
      {label ? label : Icon ? <Icon className="h-3.5 w-3.5" /> : null}
    </button>
  );
}

const CHART_PLUGIN_ITEMS = [
  { id: "crosshair", icon: Crosshair, label: "Crosshair Highlight" },
  { id: "session", icon: Clock, label: "Session Highlighting" },
  { id: "session-breaks", icon: CalendarDays, label: "Session Breaks" },
  { id: "bands", icon: AlignCenter, label: "Bands Indicator" },
  { id: "tooltip", icon: Info, label: "OHLCV Tooltip" },
  { id: "delta-tooltip", icon: Activity, label: "Delta Tooltip" },
] satisfies Array<{ id: string; icon: LucideIcon; label: string }>;

function PluginsDropdown({
  activePlugins,
  onTogglePlugin,
}: {
  activePlugins: string[];
  onTogglePlugin: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const isActive = activePlugins.length > 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Chart Plugins"
        className={cn(
          "flex items-center gap-1 px-1.5 py-1 rounded",
          isActive ? "bg-primary/20 text-primary" : "hover:bg-secondary text-muted-foreground",
        )}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        {isActive && (
          <span className="bg-primary text-primary-foreground rounded-full px-1 text-[9px]">
            {activePlugins.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute top-full left-0 z-50 mt-1 bg-card border border-border rounded-lg shadow-xl py-1 min-w-[190px]">
          {CHART_PLUGIN_ITEMS.map(({ id, icon: Icon, label }) => {
            const isOn = activePlugins.includes(id);
            return (
              <button
                key={id}
                onClick={() => onTogglePlugin(id)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-secondary text-left",
                  isOn && "bg-secondary text-primary",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{label}</span>
                {isOn && <span className="text-[10px] text-primary font-medium">ON</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DrawingToolsDropdown({
  drawingTool,
  drawings,
  onClearDrawings,
}: {
  drawingTool: DrawingTool;
  drawings: DrawingLine[];
  onClearDrawings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const isActive = drawingTool !== "none";

  const handleClear = () => {
    onClearDrawings();
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Drawing options"
        aria-label="Drawing options"
        className={cn(
          "px-1.5 py-1 rounded",
          isActive ? "bg-primary/20 text-primary" : "hover:bg-secondary text-muted-foreground",
        )}
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div className="absolute top-full left-0 z-50 mt-1 bg-card border border-border rounded-lg shadow-xl py-1 min-w-[200px]">
          <div className="px-3 pb-1 pt-1 text-[10px] font-medium text-muted-foreground">
            Drawing options
          </div>
          {drawings.length > 0 && (
            <>
              <div className="my-1 border-t border-border" />
              <button
                onClick={handleClear}
                className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-secondary text-muted-foreground text-left"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                Clear All
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
