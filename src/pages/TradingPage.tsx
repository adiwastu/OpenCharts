import { useCallback, useRef, useState } from "react";
import { TradingViewTechnicalAnalysis } from "../components/TradingViewWidgets.tsx";
import type { IndicatorType } from "../lib/indicators.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import { useTradingStore } from "../services/store.tsx";
import { isHyperliquidMode } from "../hyperliquid/ui/mode.ts";
import { useTerminal } from "../terminal/use-terminal.ts";
import { BottomPanel } from "./trading/BottomPanel.tsx";
import { ChartPanel } from "./trading/ChartPanel.tsx";
import {
  CrackedAlertEmbed,
  type CrackedAlertPrefill,
} from "./trading/CrackedAlertEmbed.tsx";
import { NewsSidePanel } from "./trading/NewsSidePanel.tsx";
import { ChartToolbar, type RightPanelId } from "./trading/ChartToolbar.tsx";
import { REPLAY_ENABLED } from "./trading/constants.ts";
import {
  AlertCaptureBar,
  AlertPriceConfirmDialog,
} from "./trading/AlertCapture.tsx";
import {
  alertCaptureSide,
  INITIAL_ALERT_CAPTURE,
  type AlertCaptureField,
  type AlertCaptureState,
} from "./trading/alertCaptureState.ts";
import { DOMPanel } from "./trading/DOMPanel.tsx";
import { MarketClosedBanner } from "./trading/MarketClosedBanner.tsx";
import { OrderPanel } from "./trading/OrderPanel.tsx";
import { ReplayScrubber } from "./trading/ReplayScrubber.tsx";
import { WatchlistPanel } from "./trading/WatchlistPanel.tsx";

/**
 * The default terminal layout.
 *
 * All shared state comes from `<TerminalProvider>` (see src/terminal/context)
 * — this component only arranges the panels and owns the layout: panel sizes,
 * which tab is open, what is visible. Applications that want a different
 * arrangement compose the panels from `src/terminal/panels.tsx` instead of
 * modifying this file.
 */

export function TradingPage() {
  // Shared terminal state lives in <TerminalProvider>; this component is the
  // default layout on top of it. Panel sizes, tab selection and visibility are
  // layout concerns, so they stay here.
  const {
    selectedSymbol,
    setSelectedSymbol,
    symbols,
    symbolInfo,
    pipDigits,
    tick,
    isDark,
    timeframe,
    setTimeframe: handleTimeframeChange,
    candles,
    liveCandle,
    replayCandles,
    replayTradeEvents,
    isReplaying,
    chartPrefs,
    activeIndicators,
    toggleIndicator,
    clearIndicators: handleClearIndicators,
    activePlugins,
    togglePlugin: handleTogglePlugin,
    setPlugins: handleSetPlugins,
    cycleMagnetMode,
    drawingTool,
    setDrawingTool,
    drawings,
    addDrawing,
    updateDrawing,
    removeDrawing,
    clearDrawings,
    undoDrawing,
    redoDrawing,
    canUndoDrawing,
    activeAccountId,
    account,
    positions,
    orders,
    chartPositions,
    chartOrders,
    isFeedConnected,
    oneClick,
    toggleOneClick,
    soundMuted,
    toggleSoundMute,
    onOrderSuccess,
    requestOrderConfirmation: setConfirmOrder,
    modifyPositionLevels: handleChartModifyPosition,
    editPosition: setModifyingPosition,
    editOrder: setModifyingOrder,
    journalEntries,
    journalLoading,
    createJournal,
    updateJournal,
    deleteJournal,
  } = useTerminal();

  // ── Layout state ──
  const [showIndicatorMenu, setShowIndicatorMenu] = useState(false);
  const [bottomTab, setBottomTab] = useState<
    "positions" | "orders" | "history" | "journal" | "calendar" | "news"
  >(() => (isHyperliquidMode() ? "positions" : "news"));
  const [rightPanel, setRightPanel] = useState<RightPanelId>(() =>
    isHyperliquidMode() ? "order" : "cracked-alert",
  );
  const [showRightPanel, setShowRightPanel] = useState(false);
  const [showBottomPanel, setShowBottomPanel] = useState(false);
  const [alertPrefill, setAlertPrefill] = useState<CrackedAlertPrefill | null>(null);
  const [alertCapture, setAlertCapture] =
    useState<AlertCaptureState>(INITIAL_ALERT_CAPTURE);
  const [alertConfirm, setAlertConfirm] = useState<{
    field: AlertCaptureField;
    price: number;
  } | null>(null);
  const screenshotCaptureRef = useRef<(() => Promise<void>) | null>(null);

  const handleRightPanel = useCallback(
    (panel: RightPanelId) => {
      if (panel === "cracked-alert") {
        if (!showRightPanel || rightPanel !== "cracked-alert") {
          setAlertCapture({ ...INITIAL_ALERT_CAPTURE, visible: true });
          setAlertPrefill(null);
          setAlertConfirm(null);
        } else {
          setAlertCapture((prev) => (prev.visible ? prev : { ...prev, visible: true }));
        }
      } else {
        setAlertCapture({ ...INITIAL_ALERT_CAPTURE, visible: false });
        setAlertPrefill(null);
        setAlertConfirm(null);
      }
      setRightPanel(panel);
      setShowRightPanel(true);
    },
    [rightPanel, showRightPanel],
  );
  const handleAlertPriceRequest = useCallback(
    (field: AlertCaptureField, price: number) => {
      const expected = field === "stopLoss" ? "stopLoss" : "entry";
      if (alertCapture.step !== expected) return;
      setAlertConfirm({ field, price });
    },
    [alertCapture.step],
  );
  const handleConfirmAlertPrice = useCallback(() => {
    if (!alertConfirm) return;
    const { field, price } = alertConfirm;
    setAlertConfirm(null);
    if (field === "stopLoss") {
      setAlertCapture((prev) => ({
        ...prev,
        step: "entry",
        stopLoss: price,
        visible: true,
      }));
      setAlertPrefill({
        source: "chart",
        symbol: selectedSymbol,
        stopLoss: price,
        orderType: "pending",
      });
    } else {
      setAlertCapture((prev) => ({
        ...prev,
        step: "done",
        entry: price,
        side: alertCaptureSide(price, prev.stopLoss),
        visible: true,
      }));
      setAlertPrefill({
        source: "chart",
        symbol: selectedSymbol,
        entry: price,
        orderType: "pending",
      });
    }
    setRightPanel("cracked-alert");
    setShowRightPanel(true);
  }, [alertConfirm, selectedSymbol]);
  const handleResetAlertCapture = useCallback(() => {
    setAlertCapture({ ...INITIAL_ALERT_CAPTURE, visible: true });
    setAlertConfirm(null);
    setAlertPrefill({ source: "chart", orderType: "pending", reset: true });
  }, []);
  const handleCancelAlertCapture = useCallback(() => {
    setAlertCapture({ ...INITIAL_ALERT_CAPTURE, visible: false });
    setAlertConfirm(null);
    setAlertPrefill({ source: "chart", orderType: "pending", reset: true });
  }, []);
  const handleToggleRightPanel = useCallback(() => {
    const opening = !showRightPanel;
    setAlertConfirm(null);
    setAlertPrefill(null);
    setAlertCapture(
      opening && rightPanel === "cracked-alert"
        ? { ...INITIAL_ALERT_CAPTURE, visible: true }
        : { ...INITIAL_ALERT_CAPTURE, visible: false },
    );
    setShowRightPanel(opening);
  }, [rightPanel, showRightPanel]);
  const toggleBottomPanel = useCallback(() => setShowBottomPanel((v) => !v), []);
  const handleScreenshotReady = useCallback(
    (capture: (() => Promise<void>) | null) => {
      screenshotCaptureRef.current = capture;
    },
    [],
  );
  const handleScreenshot = useCallback(async () => {
    await screenshotCaptureRef.current?.();
  }, []);

  // ── Vertical resize: chart vs bottom panel ──
  const [bottomPanelHeight, setBottomPanelHeight] = useState(() => {
    const saved = safeStorage.getItem("bottomPanelHeight");
    return saved ? parseInt(saved, 10) : 220;
  });
  const resizingRef = useRef(false);
  const resizeStartY = useRef(0);
  const resizeStartH = useRef(0);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      e.preventDefault();
      resizingRef.current = true;
      const clientY = "touches" in e ? e.touches[0]!.clientY : e.clientY;
      resizeStartY.current = clientY;
      resizeStartH.current = bottomPanelHeight;

      const onMove = (ev: MouseEvent | TouchEvent) => {
        if (!resizingRef.current) return;
        const y = "touches" in ev ? ev.touches[0]!.clientY : (ev as MouseEvent).clientY;
        const delta = resizeStartY.current - y;
        const newH = Math.max(100, Math.min(600, resizeStartH.current + delta));
        setBottomPanelHeight(newH);
      };
      const onUp = () => {
        resizingRef.current = false;
        setBottomPanelHeight((h) => {
          safeStorage.setItem("bottomPanelHeight", String(h));
          return h;
        });
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("touchend", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("touchmove", onMove, { passive: false });
      window.addEventListener("touchend", onUp);
    },
    [bottomPanelHeight],
  );

  // Loading a chart template swaps the whole indicator list; the toolbar's
  // own menu toggles one at a time.
  const setIndicators = useCallback(
    (next: IndicatorType[]) => {
      for (const type of next) if (!activeIndicators.includes(type)) toggleIndicator(type);
      for (const type of activeIndicators) if (!next.includes(type)) toggleIndicator(type);
    },
    [activeIndicators, toggleIndicator],
  );
  const ticks = useTradingStore((s) => s.ticks);

  // The positions/orders/news dock: small screens keep it under the chart, and
  // a desktop with the right panel toggled off gets it back there too.
  const bottomDock = (
    <>
      {/* ── Resize Handle ── */}
      <div
        onMouseDown={handleResizeStart}
        onTouchStart={handleResizeStart}
        className="hidden md:flex h-1.5 shrink-0 cursor-row-resize items-center justify-center hover:bg-primary/20 active:bg-primary/30 transition-colors group border-t border-border bg-secondary/40 touch-none"
      >
        <div className="w-8 h-0.5 rounded-full bg-border group-hover:bg-primary/50 transition-colors" />
      </div>
      <BottomPanel
        tab={bottomTab}
        onTabChange={setBottomTab}
        positions={positions}
        orders={orders}
        accountId={activeAccountId}
        onModifyPosition={setModifyingPosition}
        onModifyOrder={setModifyingOrder}
        onSelectPositionSymbol={setSelectedSymbol}
        onSelectOrderSymbol={setSelectedSymbol}
        height={bottomPanelHeight}
        isFeedConnected={isFeedConnected}
        journalEntries={journalEntries}
        journalLoading={journalLoading}
        onCreateJournal={createJournal}
        onUpdateJournal={updateJournal}
        onDeleteJournal={deleteJournal}
        onClose={() => setShowBottomPanel(false)}
      />
    </>
  );

  const alertCaptureVisible =
    showRightPanel &&
    rightPanel === "cracked-alert" &&
    !isHyperliquidMode() &&
    alertCapture.visible;

  return (

    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Mobile Account Bar (small screens only) ────── */}
      {/* Top toolbar */}

      {/* ── Top Toolbar ──────────────────────────────────── */}
      <ChartToolbar
        selectedSymbol={selectedSymbol}
        symbols={symbols}
        onSymbolChange={setSelectedSymbol}
        timeframe={timeframe}
        onTimeframeChange={handleTimeframeChange}
        activeIndicators={activeIndicators}
        onToggleIndicator={toggleIndicator}
        showIndicatorMenu={showIndicatorMenu}
        onToggleIndicatorMenu={() => setShowIndicatorMenu((v) => !v)}
        drawingTool={drawingTool}
        drawings={drawings}
        onClearDrawings={clearDrawings}
        rightPanel={rightPanel}
        onRightPanel={handleRightPanel}
        showRightPanel={showRightPanel}
        onToggleRightPanel={handleToggleRightPanel}
        showBottomPanel={showBottomPanel}
        onToggleBottomPanel={toggleBottomPanel}
        onScreenshot={handleScreenshot}
        tick={tick}
        symbolInfo={symbolInfo}
        isReplaying={isReplaying}
        replayAccountId={activeAccountId}
        activePlugins={activePlugins}
        onTogglePlugin={handleTogglePlugin}
        onSetIndicators={setIndicators}
        onSetPlugins={handleSetPlugins}
        magnetMode={chartPrefs.magnetMode}
        onCycleMagnet={cycleMagnetMode}
      />

      <MarketClosedBanner symbolInfo={symbolInfo} />

      {/* ── Main Layout ──────────────────────────────────── */}
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Chart + Bottom Panel */}
        <div className="flex flex-col flex-1 min-w-0">
          {/* Chart Area */}
          <div className="flex-1 min-h-[200px] relative">
            <ChartPanel
              candles={replayCandles ?? candles ?? []}
              selectedSymbol={selectedSymbol}
              timeframe={replayCandles ? "1m" : timeframe}
              isDark={isDark}
              activeIndicators={activeIndicators}
              drawingTool={drawingTool}
              drawings={drawings}
              onAddDrawing={addDrawing}
              onUpdateDrawing={updateDrawing}
              onRemoveDrawing={removeDrawing}
              onDrawingComplete={() => setDrawingTool("none")}
              onDrawingToolSelect={setDrawingTool}
              onUndoDrawing={undoDrawing}
              onRedoDrawing={redoDrawing}
              canUndoDrawing={canUndoDrawing}
              magnetMode={chartPrefs.magnetMode}
              positions={chartPositions}
              orders={chartOrders}
              tick={replayCandles ? undefined : tick}
              liveCandle={replayCandles ? undefined : liveCandle}
              pipDigits={pipDigits}
              symbolInfo={symbolInfo}
              onModifyPosition={handleChartModifyPosition}
              replayTradeEvents={replayTradeEvents}
              isReplaying={isReplaying}
              activePlugins={activePlugins}
              onTogglePlugin={handleTogglePlugin}
              accountEquity={account?.equity ?? account?.balance ?? 0}
              accountId={activeAccountId}
              onScreenshotReady={handleScreenshotReady}
              onClearDrawings={clearDrawings}
              onClearIndicators={handleClearIndicators}
              alertCaptureStep={isHyperliquidMode() ? undefined : alertCapture.step}
              alertCaptureVisible={alertCaptureVisible}
              onAlertPriceRequest={isHyperliquidMode() ? undefined : handleAlertPriceRequest}
            />
          </div>

          {/* Replay timeline scrubber — disabled until the feature is QA'd */}
          {REPLAY_ENABLED && isReplaying && activeAccountId != null && (
            <ReplayScrubber accountId={activeAccountId} />
          )}

          {/* Bottom dock: hidden by default on mobile too, toggled by the News button */}
          <div className={showBottomPanel ? undefined : "hidden"}>{bottomDock}</div>
        </div>

        {/* Right Panel */}
        {showRightPanel && (
          <div className="hidden md:flex w-full md:w-[280px] xl:w-[320px] border-t md:border-t-0 md:border-l border-border flex-col bg-card overflow-hidden shrink-0 md:max-h-none">
            {rightPanel === "cracked-alert" && !isHyperliquidMode() && (
              <CrackedAlertEmbed prefill={alertPrefill ?? undefined} />
            )}
            {rightPanel === "news" && <NewsSidePanel />}
            {rightPanel === "order" && (
              <OrderPanel
                symbol={selectedSymbol}
                symbolInfo={symbolInfo}
                tick={tick}
                accountId={activeAccountId}
                oneClick={oneClick}
                onToggleOneClick={toggleOneClick}
                onConfirmOrder={setConfirmOrder}
                accountBalance={account?.balance}
                isFeedConnected={isFeedConnected}
                soundMuted={soundMuted}
                onToggleMute={toggleSoundMute}
                onOrderSuccess={onOrderSuccess}
              />
            )}
            {rightPanel === "dom" && <DOMPanel symbol={selectedSymbol} tick={tick} />}
            {rightPanel === "watchlist" && (
              <WatchlistPanel
                symbols={symbols}
                ticks={ticks}
                selectedSymbol={selectedSymbol}
                onSelect={setSelectedSymbol}
                oneClick={oneClick}
                accountId={activeAccountId}
                isFeedConnected={isFeedConnected}
              />
            )}
            {rightPanel === "tv-analysis" && (
              <div className="flex-1 overflow-hidden">
                <TradingViewTechnicalAnalysis
                  symbol={selectedSymbol}
                  theme={isDark ? "dark" : "light"}
                  interval={timeframe}
                  width="100%"
                  height="100%"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {alertCaptureVisible && (
          <AlertCaptureBar
            capture={alertCapture}
            pipDigits={pipDigits}
            onReset={handleResetAlertCapture}
            onCancel={handleCancelAlertCapture}
          />
        )}
      {alertConfirm && (
        <AlertPriceConfirmDialog
          field={alertConfirm.field}
          price={alertConfirm.price}
          symbol={selectedSymbol}
          pipDigits={pipDigits}
          onConfirm={handleConfirmAlertPrice}
          onCancel={() => setAlertConfirm(null)}
        />
      )}

    </div>
  );
}
