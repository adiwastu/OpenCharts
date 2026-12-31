import type { IChartApi, ISeriesApi, SeriesType, UTCTimestamp } from "lightweight-charts";
import type {
  DrawingLine,
  DrawingTool,
  DrawingType,
  MagnetMode,
} from "../../../pages/trading/constants";
import { DrawingsPrimitive } from "./drawings-primitive";
import { dist, type Pt, snapAngle, snapSquare } from "./geometry";
import { constrainPositionPrice } from "../../../pages/trading/positionConstraints.ts";
import { defaultVisibleTimeframes } from "../../../pages/trading/drawingVisibility";
import { cycleHit, hitTest, hitTestAll } from "./hit-test";
import { stepTimeByBars } from "./nudge";
import { makeResolveCtx, type ResolveCtx, resolveEntry, timeToX, xToTime } from "./resolve";
import type { DataPoint, DrawingCallbacks, Hit, ResolvedEntry } from "./types";

// Releasing the pointer farther than this from the first anchor commits the
// drawing in one press-drag-release gesture (otherwise we wait for a second
// click), mirroring TradingView's dual placement modes.
const DRAG_COMMIT_THRESHOLD_PX = 10;

// Magnet mode: snap an anchor's price to the nearest O/H/L/C of the bar under
// the cursor when within this many pixels (TradingView's "weak magnet").
const MAGNET_THRESHOLD_PX = 14;

// Object snapping: snap a placed/dragged anchor onto another drawing's anchor
// when the cursor is within this many pixels of it.
const SNAP_ANCHOR_PX = 8;

// Touch input gets fat-finger-friendly hit tolerances and a long-press menu.
const TOUCH_HIT_SCALE = 2;
const LONG_PRESS_MS = 500;
const LONG_PRESS_CANCEL_PX = 10;

// TradingView keyboard shortcuts (Alt+key, matched on physical key code).
const TOOL_SHORTCUTS: Record<string, DrawingTool> = {
  KeyT: "trendline",
  KeyH: "horizontal",
  KeyF: "fibonacci",
  KeyM: "measure",
};

// Bare-key tool shortcuts, matched on physical key code. The Alt+ bindings
// above stay available; these are the quick keys used on the chart.
const BARE_TOOL_SHORTCUTS: Record<string, DrawingTool> = {
  KeyQ: "trendline",
  KeyW: "long-position",
  KeyE: "short-position",
  KeyR: "rectangle",
  KeyF: "fibonacci",
};

interface OhlcBar {
  open: number;
  high: number;
  low: number;
  close: number;
}

function asOhlc(bar: object): OhlcBar | null {
  const b = bar as Partial<OhlcBar>;
  const valid =
    typeof b.open === "number" &&
    typeof b.high === "number" &&
    typeof b.low === "number" &&
    typeof b.close === "number";
  return valid ? (b as OhlcBar) : null;
}

/** Minimal cross-input event surface shared by mouse and touch paths. */
interface TakeoverEvt {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

function evtFromTouch(e: TouchEvent): TakeoverEvt {
  return {
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: () => e.preventDefault(),
    stopPropagation: () => e.stopPropagation(),
  };
}

type ShiftConstraint = "angle" | "square";

/** Shift draws 45-degree lines; for boxes it makes a square. */
function shiftConstraintForTool(tool: DrawingTool): ShiftConstraint | null {
  if (tool === "rectangle" || tool === "ellipse" || tool === "triangle") return "square";
  if (
    tool === "trendline" ||
    tool === "ray" ||
    tool === "extended" ||
    tool === "channel" ||
    tool === "fibonacci" ||
    tool === "fibextension" ||
    tool === "arrow" ||
    tool === "measure"
  ) {
    return "angle";
  }
  return null;
}

function shiftConstraintForType(type: DrawingType): ShiftConstraint | null {
  if (type === "rectangle" || type === "ellipse" || type === "triangle") return "square";
  if (
    type === "trendline" ||
    type === "channel" ||
    type === "fibonacci" ||
    type === "fibextension" ||
    type === "arrow"
  ) {
    return "angle";
  }
  return null;
}

/** Drop undefined-valued keys so a style default never overwrites with undefined. */
function definedOnly<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(obj) as Array<keyof T>) {
    if (obj[key] !== undefined) out[key] = obj[key];
  }
  return out;
}

function isTextInputTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
}

interface GroupMember {
  origin: DrawingLine;
  entry: ResolvedEntry;
}

interface DragState {
  hit: Hit;
  startX: number;
  startY: number;
  origin: DrawingLine;
  originEntry: ResolvedEntry;
  /** Other selected drawings that move together on body drags. */
  group: GroupMember[];
  moved: boolean;
  isTouch: boolean;
  /** Locked horizontal/vertical axis while Shift is held on a body drag. */
  shiftAxis: "x" | "y" | null;
}

interface PlacingState {
  p1: DataPoint;
  startX: number;
  startY: number;
}

interface MarqueeState {
  startPane: Pt;
  startClient: Pt;
  currentPane: Pt;
  baseIds: string[];
  moved: boolean;
}

/**
 * Ctrl/Cmd + mouse-down on a drawing. A click toggles it in the selection
 * (TradingView multi-select); dragging instead starts an edit with magnet
 * temporarily toggled. Ctrl + drag on empty space still draws a marquee.
 */
interface CtrlPending {
  hit: Hit;
  startPane: Pt;
}

export interface DrawingToolsManagerOptions {
  chart: IChartApi;
  series: ISeriesApi<SeriesType>;
  container: HTMLElement;
  /** Chart timeframe interval in seconds — used for whitespace extrapolation. */
  intervalSec: number;
  /** Current timeframe label, stamped on new drawings as createdTf. */
  timeframe: string;
  /** Account equity — drives the position tool's $-risk / size readout. */
  accountEquity?: number;
  /** Decimal places for the chart price scale; used by arrow-key nudging. */
  pricePrecision?: number;
  callbacks: DrawingCallbacks;
}

/**
 * TradingView-style interaction layer for chart drawings.
 *
 * Placement: arm a tool, then click-move-click or press-drag-release with a
 * live preview. Editing: hover highlights, drag anchors or bodies (Shift =
 * 45° snap, magnet = OHLC snap), Ctrl+click multi-selects and body drags
 * move the whole group; Ctrl temporarily flips magnet snapping, Alt+click
 * walks stacked drawings, Delete removes the selection, Escape cancels. Touch
 * gets scaled hit targets, drag support, and long-press for settings.
 * Pointer-down events that land on a drawing are stopped in the capture
 * phase so the chart never pans underneath a drag.
 */
export class DrawingToolsManager {
  private readonly chart: IChartApi;
  private readonly series: ISeriesApi<SeriesType>;
  private readonly container: HTMLElement;
  private readonly cb: DrawingCallbacks;
  private readonly primitive: DrawingsPrimitive;
  // Mutable: the chart instance persists across timeframe changes (TradingView
  // behavior), so these are updated in place via updateTimeframe rather than
  // recreating the manager.
  private intervalSec: number;
  private timeframe: string;
  private pricePrecision: number;

  private tool: DrawingTool = "none";
  private drawings: DrawingLine[] = [];
  private placing: PlacingState | null = null;
  private touchCursorReady = false;
  private touchPlaced = false;
  private marquee: MarqueeState | null = null;
  private marqueeEl: HTMLDivElement | null = null;
  private ctrlPending: CtrlPending | null = null;
  private drag: DragState | null = null;
  private selectedIds: string[] = [];
  private hoveredId: string | null = null;
  private magnetMode: MagnetMode = "none";
  private positionSnapPx = 0;
  private stayInMode = false;
  private longPress: { timer: number; id: string; startPos: Pt } | null = null;
  // The measure tool is a throwaway gesture: its result lingers as a preview
  // (never committed/persisted) until the next pointer-down or Escape.
  private measureResult: DrawingLine | null = null;
  // Copy/paste clipboard (deep copies of the drawings copied with Ctrl/Cmd+C).
  private clipboard: DrawingLine[] = [];
  /** Last pointer position in client coordinates; null after leaving the chart. */
  private pointerClient: Pt | null = null;
  // Per-type style defaults new drawings inherit (set via the settings dialog).
  private styleDefaults: Record<string, Partial<DrawingLine>> = {};

  constructor(opts: DrawingToolsManagerOptions) {
    this.chart = opts.chart;
    this.series = opts.series;
    this.container = opts.container;
    this.cb = opts.callbacks;
    this.intervalSec = opts.intervalSec;
    this.timeframe = opts.timeframe;
    this.pricePrecision = opts.pricePrecision ?? 2;
    this.primitive = new DrawingsPrimitive();
    this.primitive.setIntervalSec(opts.intervalSec);
    this.primitive.setAccountEquity(opts.accountEquity ?? 0);
    this.series.attachPrimitive(this.primitive);
    this.container.addEventListener("mousedown", this.handleMouseDown, true);
    this.container.addEventListener("dblclick", this.handleDblClick);
    this.container.addEventListener("contextmenu", this.handleContextMenu);
    this.container.addEventListener("mouseleave", this.handleMouseLeave);
    this.container.addEventListener("touchstart", this.handleTouchStart, {
      capture: true,
      passive: false,
    });
    window.addEventListener("mousemove", this.handleMouseMove);
    window.addEventListener("mouseup", this.handleMouseUp);
    window.addEventListener("touchmove", this.handleTouchMove, { passive: false });
    window.addEventListener("touchend", this.handleTouchEnd);
    window.addEventListener("touchcancel", this.handleTouchEnd);
    window.addEventListener("keydown", this.handleKeyDown);
  }

  destroy(): void {
    this.clearLongPress();
    this.cancelMarquee();
    this.ctrlPending = null;
    this.container.removeEventListener("mousedown", this.handleMouseDown, true);
    this.container.removeEventListener("dblclick", this.handleDblClick);
    this.container.removeEventListener("contextmenu", this.handleContextMenu);
    this.container.removeEventListener("mouseleave", this.handleMouseLeave);
    this.container.removeEventListener("touchstart", this.handleTouchStart, true);
    window.removeEventListener("mousemove", this.handleMouseMove);
    window.removeEventListener("mouseup", this.handleMouseUp);
    window.removeEventListener("touchmove", this.handleTouchMove);
    window.removeEventListener("touchend", this.handleTouchEnd);
    window.removeEventListener("touchcancel", this.handleTouchEnd);
    window.removeEventListener("keydown", this.handleKeyDown);
    try {
      this.series.detachPrimitive(this.primitive);
    } catch {
      /* chart already removed */
    }
    this.container.style.cursor = "";
  }

  setTool(tool: DrawingTool): void {
    if (this.tool === tool) return;
    this.cancelMarquee();
    this.ctrlPending = null;
    this.tool = tool;
    this.touchCursorReady = false;
    this.touchPlaced = false;
    this.cancelPlacement();
    this.applyCursor(null);
  }

  setMagnetMode(mode: MagnetMode): void {
    this.magnetMode = mode;
  }

  /** Snap radius for the position tool's TP/SL handles, in screen pixels. */
  setPositionSnap(px: number): void {
    this.positionSnapPx = Number.isFinite(px) ? Math.max(0, px) : 0;
  }

  setStyleDefaults(defaults: Record<string, Partial<DrawingLine>>): void {
    this.styleDefaults = defaults;
  }

  setStayInDrawingMode(enabled: boolean): void {
    this.stayInMode = enabled;
  }

  setAccountEquity(equity: number): void {
    this.primitive.setAccountEquity(equity);
  }

  /**
   * Re-point the manager at a new timeframe without recreating it. The chart
   * and drawing primitive stay alive (so drawings never blink out on a TF
   * switch); only the interval used for whitespace extrapolation and the
   * createdTf stamped on new drawings change.
   */
  updateTimeframe(timeframe: string, intervalSec: number): void {
    this.timeframe = timeframe;
    this.intervalSec = intervalSec;
    this.primitive.setIntervalSec(intervalSec);
  }

  /** External selection (e.g. object tree row click). Unknown ids are dropped. */
  setSelection(ids: string[]): void {
    this.select(ids.filter((id) => this.drawings.some((d) => d.id === id)));
  }

  setDrawings(drawings: DrawingLine[]): void {
    // Mid-drag the local copy is authoritative; the post-onUpdate sync will
    // deliver the final state once the drag ends.
    if (this.drag) return;
    this.drawings = drawings.map((d) => ({ ...d }));
    const pruned = this.selectedIds.filter((id) => this.drawings.some((d) => d.id === id));
    if (pruned.length !== this.selectedIds.length) this.select(pruned);
    this.primitive.setDrawings(this.drawings);
  }

  // ── Coordinate helpers ─────────────────────────────────────────────

  private ctx(): ResolveCtx {
    return makeResolveCtx(this.chart, this.series, this.intervalSec);
  }

  /** Pointer position relative to the chart pane, or null when outside it. */
  private posFromClient(clientX: number, clientY: number): Pt | null {
    const rect = this.container.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const timeScale = this.chart.timeScale();
    const paneWidth = timeScale.width();
    const paneHeight = rect.height - timeScale.height();
    if (paneWidth <= 0 || x < 0 || y < 0 || x > paneWidth || y > paneHeight) return null;
    return { x, y };
  }

  private eventPos(e: MouseEvent): Pt | null {
    return this.posFromClient(e.clientX, e.clientY);
  }

  private toPoint(p: Pt): DataPoint | null {
    const time = xToTime(this.ctx(), p.x);
    const price = this.series.coordinateToPrice(p.y);
    if (time === null || price === null) return null;
    return { time, price };
  }

  private resolveAll(): ResolvedEntry[] {
    const ctx = this.ctx();
    return this.drawings.map((d) =>
      resolveEntry(d, ctx, "normal", this.hoveredId === d.id),
    );
  }

  // Build a drawing, then merge the user's saved style default for its type
  // (the measure gesture keeps its fixed look).
  private makeNew(tool: DrawingTool, p1: DataPoint, p2: DataPoint): DrawingLine {
    const d = this.buildNew(tool, p1, p2);
    if (tool === "measure") return d;
    const def = this.styleDefaults[d.type];
    return def ? { ...d, ...definedOnly(def) } : d;
  }

  private buildNew(tool: DrawingTool, p1: DataPoint, p2: DataPoint): DrawingLine {
    if (tool === "long-position" || tool === "short-position") {
      return this.makePosition(tool === "long-position" ? "long" : "short", p1, p2);
    }
    const lineTool =
      tool === "trendline" ||
      tool === "ray" ||
      tool === "extended" ||
      tool === "horizontal" ||
      tool === "horizontal-ray" ||
      tool === "vertical" ||
      tool === "channel";
    const base = {
      id: crypto.randomUUID(),
      color: lineTool || tool === "rectangle" ? "#000000" : "#f0b90b",
      width: lineTool || tool === "rectangle" ? 1 : undefined,
      createdTf: this.timeframe,
      visibleTimeframes: defaultVisibleTimeframes(this.timeframe),
    };
    if (tool === "horizontal") return { ...base, type: "horizontal", price: p1.price };
    if (tool === "horizontal-ray")
      return { ...base, type: "horizontal-ray", price: p1.price, time: p1.time };
    if (tool === "vertical") return { ...base, type: "vertical", price: p1.price, time: p1.time };
    const two = { ...base, price: p1.price, time: p1.time, price2: p2.price, time2: p2.time };
    if (tool === "ray") return { ...two, type: "trendline", extendRight: true };
    if (tool === "extended")
      return { ...two, type: "trendline", extendLeft: true, extendRight: true };
    if (tool === "measure")
      return { ...two, type: "trendline", color: "#b2b5be", lineStyle: "dashed" };
    if (tool === "channel") {
      // Offset line defaults parallel and mirrored below so it's visible/draggable.
      return { ...two, type: "channel", time3: p1.time, price3: 2 * p1.price - p2.price };
    }
    if (tool === "text") return { ...two, type: "text", text: "Text" };
    return { ...two, type: tool as DrawingType };
  }

  // Position tool: entry = first anchor price; the drag's release price becomes
  // the target and the stop is mirrored 1:1 on the opposite side (draggable
  // afterwards). Side only drives labelling/colour — risk math uses absolutes.
  private makePosition(side: "long" | "short", p1: DataPoint, p2: DataPoint): DrawingLine {
    const entry = p1.price;
    const distance = Math.max(Math.abs(p2.price - entry), 1e-8);
    return {
      id: crypto.randomUUID(),
      type: "position",
      side,
      color: side === "long" ? "#089981" : "#f23645",
      createdTf: this.timeframe,
      visibleTimeframes: defaultVisibleTimeframes(this.timeframe),
      price: entry,
      time: Math.min(p1.time, p2.time),
      time2: Math.max(p1.time, p2.time),
      targetPrice: side === "long" ? entry + distance : entry - distance,
      stopPrice: side === "long" ? entry - distance : entry + distance,
      riskPct: 1,
    };
  }

  // ── Mouse handlers ─────────────────────────────────────────────────

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    this.pointerClient = { x: e.clientX, y: e.clientY };
    const pos = this.eventPos(e);
    if (!pos) return;
    this.clearMeasure();
    this.ctrlPending = null;
    if (this.tool === "none" && (e.ctrlKey || e.metaKey)) {
      const hit = hitTest(this.resolveAll(), pos);
      if (!hit) {
        this.beginMarquee(pos, e);
        return;
      }
      // Keep the selection intact until mouse-up so Ctrl+click toggles and
      // Ctrl+drag turns into a normal edit with magnet temporarily flipped.
      e.preventDefault();
      e.stopPropagation();
      this.ctrlPending = { hit, startPane: pos };
      return;
    }
    if (this.tool === "none" && e.altKey) {
      this.cycleSelectionAt(pos, e);
      return;
    }
    if (this.tool !== "none") {
      this.placementStart(pos, e);
      return;
    }
    this.selectionStart(pos, e, false);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    this.pointerClient = { x: e.clientX, y: e.clientY };
    if (this.marquee) {
      this.updateMarquee(e);
      return;
    }
    if (this.ctrlPending) {
      const pos = this.eventPos(e);
      if (!pos) return;
      if (dist(this.ctrlPending.startPane, pos) <= 3) return;
      const pending = this.ctrlPending;
      const origin = this.drawings.find((d) => d.id === pending.hit.id);
      // Locked objects can't drag; keep the pending click so mouse-up still
      // performs the Ctrl+click toggle even after a little pointer jitter.
      if (!origin || origin.locked) return;
      if (!this.selectedIds.includes(pending.hit.id)) this.select([pending.hit.id]);
      const entries = this.resolveAll();
      this.beginDrag(pending.hit, pending.startPane, entries, false);
      if (!this.drag) return;
      this.ctrlPending = null;
      this.dragMove(pos, e.shiftKey, e.ctrlKey || e.metaKey);
      return;
    }
    const pos = this.eventPos(e);
    if (this.drag) {
      if (pos) this.dragMove(pos, e.shiftKey, e.ctrlKey || e.metaKey);
      return;
    }
    if (!pos) {
      this.hoverHit(null);
      if (this.tool !== "none" && !this.placing) {
        this.primitive.setPreview(null);
        this.clearGhost();
      }
      return;
    }
    if (this.placing) {
      this.placingMove(pos, e.shiftKey, e.ctrlKey || e.metaKey);
      return;
    }
    if (this.tool !== "none") {
      // Armed, before the first click: put the crosshair and a ghost of the
      // tool on the magnet-snapped spot, so the snap is already visible —
      // and the first click lands exactly on what is shown.
      const pt = this.pointForPlacement(pos, false, null, e.ctrlKey || e.metaKey);
      if (!pt) return;
      this.chart.setCrosshairPosition(pt.price, pt.time as UTCTimestamp, this.series);
      this.primitive.setPreview(this.makeNew(this.tool, pt, pt));
      return;
    }
    if (this.tool === "none") this.hoverHit(hitTest(this.resolveAll(), pos));
  };

  private handleMouseLeave = (): void => {
    this.pointerClient = null;
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (this.marquee) {
      this.finishMarquee();
      return;
    }
    if (this.ctrlPending) {
      const pending = this.ctrlPending;
      this.ctrlPending = null;
      this.toggleSelection(pending.hit.id);
      return;
    }
    if (this.drag) {
      this.endDrag();
      return;
    }
    if (this.placing) {
      this.maybeCommitPlacement(this.eventPos(e), e.shiftKey, e.ctrlKey || e.metaKey);
    }
  };

  private handleDblClick = (e: MouseEvent): void => {
    if (this.tool !== "none") return;
    const pos = this.eventPos(e);
    if (!pos) return;
    const hit = this.hitForSelectionContext(pos);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    this.select([hit.id]);
    this.cb.onRequestSettings?.(hit.id);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    this.ctrlPending = null;
    const pos = this.eventPos(e);
    if (!pos) return;
    const hit = this.hitForSelectionContext(pos);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    // Context actions target one drawing; collapse any multi-selection so the
    // manager and the React/object-tree selection cannot drift apart.
    this.select([hit.id]);
    this.cb.onContextMenu?.(hit.id, e.clientX, e.clientY);
  };

  /**
   * Alt+click walks down through drawings stacked under the cursor. Normal
   * clicks always take the topmost object, matching visual stacking order.
   */
  private cycleSelectionAt(pos: Pt, e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const hits = hitTestAll(this.resolveAll(), pos);
    const next = cycleHit(hits, this.selectedIds);
    if (!next) {
      this.select([]);
      return;
    }
    this.select([next.id]);
  }

  /** Right-click/double-click prefer a selected shape under the cursor. */
  private hitForSelectionContext(pos: Pt): Hit | null {
    const hits = hitTestAll(this.resolveAll(), pos);
    return hits.find((hit) => this.selectedIds.includes(hit.id)) ?? hits[0] ?? null;
  }

  // ── Ctrl/Cmd marquee selection ────────────────────────────────────

  private beginMarquee(pos: Pt, e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    this.cancelMarquee();
    this.marquee = {
      startPane: pos,
      startClient: { x: e.clientX, y: e.clientY },
      currentPane: pos,
      baseIds: [...this.selectedIds],
      moved: false,
    };
    const el = document.createElement("div");
    el.setAttribute("data-drawing-marquee", "");
    Object.assign(el.style, {
      position: "fixed",
      zIndex: "9999",
      pointerEvents: "none",
      border: "1px dashed #6b7280",
      background: "rgba(107, 114, 128, 0.12)",
      boxSizing: "border-box",
    });
    document.body.appendChild(el);
    this.marqueeEl = el;
    this.updateMarquee(e);
  }

  private updateMarquee(e: MouseEvent): void {
    const marquee = this.marquee;
    if (!marquee) return;
    const pane = this.panePointFromClient(e.clientX, e.clientY);
    marquee.currentPane = pane;
    if (dist(marquee.startPane, pane) > 3) marquee.moved = true;
    if (!this.marqueeEl) return;
    const left = Math.min(marquee.startClient.x, e.clientX);
    const top = Math.min(marquee.startClient.y, e.clientY);
    this.marqueeEl.style.left = `${left}px`;
    this.marqueeEl.style.top = `${top}px`;
    this.marqueeEl.style.width = `${Math.abs(e.clientX - marquee.startClient.x)}px`;
    this.marqueeEl.style.height = `${Math.abs(e.clientY - marquee.startClient.y)}px`;
  }

  private finishMarquee(): void {
    const marquee = this.marquee;
    if (!marquee) return;
    this.cancelMarquee();
    const entries = this.resolveAll();

    if (!marquee.moved) {
      const hit = hitTest(entries, marquee.startPane);
      if (!hit) return;
      const next = new Set(marquee.baseIds);
      if (next.has(hit.id)) next.delete(hit.id);
      else next.add(hit.id);
      this.select([...next]);
      return;
    }

    const left = Math.min(marquee.startPane.x, marquee.currentPane.x);
    const right = Math.max(marquee.startPane.x, marquee.currentPane.x);
    const top = Math.min(marquee.startPane.y, marquee.currentPane.y);
    const bottom = Math.max(marquee.startPane.y, marquee.currentPane.y);
    const rect = this.container.getBoundingClientRect();
    const paneWidth = this.chart.timeScale().width();
    const paneHeight = Math.max(0, rect.height - this.chart.timeScale().height());
    const next = new Set(marquee.baseIds);
    for (const entry of entries) {
      const bounds = this.entryBounds(entry, paneWidth, paneHeight);
      if (!bounds) continue;
      if (bounds.right < left || bounds.left > right) continue;
      if (bounds.bottom < top || bounds.top > bottom) continue;
      next.add(entry.d.id);
    }
    this.select([...next]);
  }

  private cancelMarquee(): void {
    this.marquee = null;
    if (this.marqueeEl) {
      this.marqueeEl.remove();
      this.marqueeEl = null;
    }
  }

  private panePointFromClient(clientX: number, clientY: number): Pt {
    const rect = this.container.getBoundingClientRect();
    const paneWidth = this.chart.timeScale().width();
    const paneHeight = Math.max(0, rect.height - this.chart.timeScale().height());
    return {
      x: Math.max(0, Math.min(clientX - rect.left, paneWidth)),
      y: Math.max(0, Math.min(clientY - rect.top, paneHeight)),
    };
  }

  /** Pixel bounding box of a resolved drawing, for marquee intersection. */
  private entryBounds(
    e: ResolvedEntry,
    paneWidth: number,
    paneHeight: number,
  ): { left: number; right: number; top: number; bottom: number } | null {
    const xs: number[] = [];
    const ys: number[] = [];
    const add = (x: number | null | undefined, y: number | null | undefined) => {
      if (x != null && Number.isFinite(x)) xs.push(x);
      if (y != null && Number.isFinite(y)) ys.push(y);
    };
    add(e.x1, e.y1);
    add(e.x2, e.y2);
    add(e.x3, e.y3);
    if (e.seg) {
      add(e.seg.x1, e.seg.y1);
      add(e.seg.x2, e.seg.y2);
    }
    if (e.yStop != null) ys.push(e.yStop);
    if (e.yTarget != null) ys.push(e.yTarget);
    if (e.fibLevels) {
      for (const level of e.fibLevels) if (level.y !== null) ys.push(level.y);
    }
    if (e.d.type === "horizontal") {
      xs.push(0, paneWidth);
    }
    if (e.d.type === "horizontal-ray") {
      xs.push(paneWidth);
    }
    if (e.d.type === "channel" && e.y1 != null && e.y2 != null && e.y3 != null) {
      // The lower parallel rail ends at y2 + (y3 - y1); include that corner
      // or the marquee can miss the visible lower half of the channel.
      ys.push(e.y2 + (e.y3 - e.y1));
    }
    if (e.d.type === "vertical") {
      ys.push(0, paneHeight);
    }
    if (e.d.type === "text" && e.x1 !== null && e.y1 !== null) {
      const size = e.d.fontSize ?? 14;
      const lines = (e.d.text ?? "Text").split("\n");
      const longest = lines.reduce((max, line) => Math.max(max, line.length), 4);
      xs.push(e.x1 + longest * size * 0.6);
      ys.push(e.y1 + lines.length * size * 1.3);
    }
    if (xs.length === 0 || ys.length === 0) return null;
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    };
  }


  private handleTouchStart = (e: TouchEvent): void => {
    if (e.touches.length !== 1) return; // pinch / two-finger → chart
    const t = e.touches[0]!;
    const pos = this.posFromClient(t.clientX, t.clientY);
    if (!pos) return;
    if (this.tool !== "none") {
      // Touch drawing is deliberately two-phase so the user can move the
      // snapped cursor before committing: first gesture positions, next tap
      // places. After one anchor lands, repeat for the next anchor.
      e.preventDefault();
      e.stopPropagation();
      if (this.touchCursorReady) {
        this.touchCursorReady = false;
        this.touchPlaced = true;
        this.placementStart(pos, evtFromTouch(e));
      } else {
        this.touchPlaced = false;
        this.showTouchCursor(pos);
      }
      return;
    }
    const hit = this.selectionStart(pos, evtFromTouch(e), true);
    if (hit) this.startLongPress(hit.id, pos);
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0]!;
    const pos = this.posFromClient(t.clientX, t.clientY);
    this.cancelLongPressIfMoved(pos);
    if (this.tool !== "none") {
      if (!pos) return;
      e.preventDefault();
      this.showTouchCursor(pos);
      return;
    }
    if (this.drag) {
      e.preventDefault(); // keep the page/chart from scrolling mid-drag
      if (pos) this.dragMove(pos, false, false);
      return;
    }
    if (this.placing && pos) this.placingMove(pos, false, false);
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    this.clearLongPress();
    if (this.tool !== "none") {
      if (e.type === "touchcancel") {
        this.touchCursorReady = false;
        this.touchPlaced = false;
        this.cancelPlacement();
        return;
      }
      const placed = this.touchPlaced;
      this.touchPlaced = false;
      // A positioning gesture leaves the cursor ready; the next tap places.
      if (!placed) this.touchCursorReady = true;
      return;
    }
    if (this.drag) {
      this.endDrag();
      return;
    }
    if (!this.placing) return;
    const t = e.changedTouches[0];
    this.maybeCommitPlacement(t ? this.posFromClient(t.clientX, t.clientY) : null, false, false);
  };

  private startLongPress(id: string, pos: Pt): void {
    this.clearLongPress();
    const timer = window.setTimeout(() => {
      this.longPress = null;
      this.drag = null; // long-press opens settings instead of dragging
      this.applyCursor(null);
      this.cb.onRequestSettings?.(id);
    }, LONG_PRESS_MS);
    this.longPress = { timer, id, startPos: pos };
  }

  private cancelLongPressIfMoved(pos: Pt | null): void {
    if (!this.longPress) return;
    if (!pos || dist(pos, this.longPress.startPos) > LONG_PRESS_CANCEL_PX) this.clearLongPress();
  }

  private clearLongPress(): void {
    if (!this.longPress) return;
    window.clearTimeout(this.longPress.timer);
    this.longPress = null;
  }

  // ── Keyboard ───────────────────────────────────────────────────────

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (isTextInputTarget(e.target)) return;
    if (e.key === "Escape" && this.marquee) {
      e.preventDefault();
      this.cancelMarquee();
      return;
    }
    if (this.handleHistoryShortcut(e) || this.handleToolShortcut(e)) return;
    if (this.handleClipboardShortcut(e) || this.handleArrowNudge(e)) return;
    if (this.handleBareShortcut(e)) return;
    if (e.key === "Escape") {
      this.handleEscape();
      return;
    }
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      this.selectedIds.length > 0 &&
      !this.drag
    ) {
      e.preventDefault();
      this.removeSelected();
    }
  };

  /** Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo. */
  private handleHistoryShortcut(e: KeyboardEvent): boolean {
    if (!e.ctrlKey && !e.metaKey) return false;
    if (e.code === "KeyZ") {
      e.preventDefault();
      if (e.shiftKey) this.cb.onRedo?.();
      else this.cb.onUndo?.();
      return true;
    }
    if (e.code === "KeyY") {
      e.preventDefault();
      this.cb.onRedo?.();
      return true;
    }
    return false;
  }

  /** Alt+T/H/F/M arm a tool. Alt+R resets the view; Alt+Shift+R is Rectangle. */
  private handleToolShortcut(e: KeyboardEvent): boolean {
    if (!e.altKey || e.ctrlKey || e.metaKey) return false;
    if (e.code === "KeyR") {
      e.preventDefault();
      if (e.shiftKey) this.cb.onSelectTool?.("rectangle");
      else this.cb.onResetView?.();
      return true;
    }
    if (e.shiftKey) return false;
    const tool = TOOL_SHORTCUTS[e.code];
    if (!tool) return false;
    e.preventDefault();
    this.cb.onSelectTool?.(tool);
    return true;
  }

  /**
   * Bare-key shortcuts: Q trend line, W long position, E short position,
   * R rectangle, F fibonacci, D delete selection. A copies the price under
   * the cursor, Z/X hand that price to the SL / entry steps. Modified keys
   * (Ctrl+Z, Ctrl+D, Alt+F, ...) are deliberately left to the handlers above.
   */
  private handleBareShortcut(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    const tool = BARE_TOOL_SHORTCUTS[e.code];
    if (tool) {
      e.preventDefault();
      this.cb.onSelectTool?.(tool);
      return true;
    }
    if (e.code === "KeyD") {
      if (this.selectedIds.length === 0 || this.drag) return false;
      e.preventDefault();
      this.removeSelected();
      return true;
    }
    if (e.code !== "KeyA" && e.code !== "KeyZ" && e.code !== "KeyX") return false;
    const price = this.cursorPrice();
    if (price === null) return false;
    if (e.code === "KeyA") {
      if (!this.cb.onCopyCursorPrice) return false;
      e.preventDefault();
      this.cb.onCopyCursorPrice(price);
      return true;
    }
    if (e.code === "KeyZ") {
      if (!this.cb.onStopLossAtCursor) return false;
      e.preventDefault();
      this.cb.onStopLossAtCursor(price);
      return true;
    }
    if (!this.cb.onEntryAtCursor) return false;
    e.preventDefault();
    this.cb.onEntryAtCursor(price);
    return true;
  }

  /** Price under the last known pointer position, or null off the chart pane. */
  private cursorPrice(): number | null {
    if (!this.pointerClient) return null;
    // Do not read through an overlay (dialog, menu, floating toolbar) that
    // happens to sit over the chart's rectangle.
    if (typeof document.elementFromPoint === "function") {
      const top = document.elementFromPoint(this.pointerClient.x, this.pointerClient.y);
      if (top && !this.container.contains(top)) return null;
    }
    const pos = this.posFromClient(this.pointerClient.x, this.pointerClient.y);
    if (!pos) return null;
    const price = this.series.coordinateToPrice(pos.y);
    return typeof price === "number" && Number.isFinite(price) ? price : null;
  }

  /** Ctrl/Cmd+C copy, +V paste, +D duplicate the current selection. */
  private handleClipboardShortcut(e: KeyboardEvent): boolean {
    if (!e.ctrlKey && !e.metaKey) return false;
    if (e.code === "KeyC") {
      this.copySelected();
      return true;
    }
    if (e.code === "KeyV") {
      e.preventDefault();
      this.pasteClipboard();
      return true;
    }
    if (e.code === "KeyD") {
      e.preventDefault();
      this.copySelected();
      this.pasteClipboard();
      return true;
    }
    return false;
  }

  /** Arrow keys nudge the selection one bar/tick (10 with Shift). */
  private handleArrowNudge(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (this.drag || this.placing || this.marquee || this.ctrlPending) return false;
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const d = deltas[e.key];
    if (!d || this.selectedIds.length === 0) return false;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    this.nudgeSelectedData(d[0] * step, -d[1] * step);
    return true;
  }

  private copySelected(): void {
    this.clipboard = this.drawings
      .filter((d) => this.selectedIds.includes(d.id))
      .map((d) => ({ ...d }));
  }

  private pasteClipboard(): void {
    if (this.clipboard.length === 0) return;
    const dt = this.intervalSec * 3; // paste a few bars to the right
    const created = this.clipboard.map((d) => this.offsetCopy(d, dt));
    this.drawings = [...this.drawings, ...created];
    this.primitive.setDrawings(this.drawings);
    for (const d of created) this.cb.onAdd({ ...d });
    this.select(created.map((c) => c.id));
  }

  private offsetCopy(d: DrawingLine, dt: number): DrawingLine {
    return {
      ...d,
      id: crypto.randomUUID(),
      time: d.time != null ? d.time + dt : undefined,
      time2: d.time2 != null ? d.time2 + dt : undefined,
      time3: d.time3 != null ? d.time3 + dt : undefined,
    };
  }

  private nudgeSelectedData(bars: number, priceTicks: number): void {
    const updates: DrawingLine[] = [];
    for (const id of this.selectedIds) {
      const origin = this.drawings.find((d) => d.id === id);
      if (!origin || origin.locked) continue;
      const u: DrawingLine = { ...origin };
      let changed = false;
      if (bars !== 0) {
        for (const key of ["time", "time2", "time3"] as const) {
          const value = u[key];
          if (value == null) continue;
          const next = this.shiftTimeByBars(value, bars);
          if (next !== value) {
            u[key] = next;
            changed = true;
          }
        }
      }
      // Vertical lines only have a meaningful time coordinate; all other
      // drawings also move every price row by the chart's minimum tick.
      if (priceTicks !== 0 && u.type !== "vertical") {
        const tick = 10 ** -this.pricePrecision;
        const dp = priceTicks * tick;
        for (const key of ["price", "price2", "price3", "stopPrice", "targetPrice"] as const) {
          const value = u[key];
          if (value == null) continue;
          u[key] = value + dp;
          changed = true;
        }
      }
      if (changed) updates.push(u);
    }
    if (updates.length === 0) return;
    const byId = new Map(updates.map((u) => [u.id, u]));
    this.drawings = this.drawings.map((d) => byId.get(d.id) ?? d);
    this.primitive.setDrawings(this.drawings);
    for (const u of updates) this.cb.onUpdate({ ...u });
  }

  /**
   * Step one real bar at a time near loaded data, so a weekend/session gap is
   * not treated as a single bar. Off-grid anchors and whitespace use the
   * timeframe interval as before.
   */
  private shiftTimeByBars(time: number, bars: number): number {
    const dataTimes = this.series.data().map((bar) => bar.time as number);
    return stepTimeByBars(time, bars, dataTimes, this.intervalSec);
  }

  private handleEscape(): void {
    this.clearMeasure();
    if (this.ctrlPending) {
      this.ctrlPending = null;
      return;
    }
    if (this.tool !== "none") {
      this.tool = "none";
      this.cancelPlacement();
      this.applyCursor(null);
      this.cb.onToolFinished();
      return;
    }
    this.select([]);
  }

  // ── Placement ──────────────────────────────────────────────────────

  private placementStart(pos: Pt, e: TakeoverEvt): void {
    const pt = this.pointForPlacement(
      pos,
      e.shiftKey,
      this.placementAnchorPx(),
      e.ctrlKey || e.metaKey,
    );
    if (!pt) return;
    // Take the event over so the chart doesn't pan while drawing.
    e.preventDefault();
    e.stopPropagation();
    if (this.tool === "horizontal" || this.tool === "horizontal-ray" || this.tool === "vertical" || this.tool === "text") {
      this.commitDrawing(this.makeNew(this.tool, pt, pt));
      return;
    }
    if (this.placing) {
      this.commitPlacement(this.placing.p1, pt);
      return;
    }
    this.placing = { p1: pt, startX: pos.x, startY: pos.y };
    this.primitive.setPreview(this.makeNew(this.tool, pt, pt));
  }

  // Branches the measure tool (a throwaway readout) away from the persist path.
  private commitPlacement(p1: DataPoint, p2: DataPoint): void {
    if (this.tool === "measure") {
      this.finishMeasure(p1, p2);
      return;
    }
    this.commitDrawing(this.makeNew(this.tool, p1, p2));
  }

  private finishMeasure(p1: DataPoint, p2: DataPoint): void {
    this.placing = null;
    this.measureResult = {
      id: "measure",
      type: "trendline",
      color: "#b2b5be",
      lineStyle: "dashed",
      price: p1.price,
      time: p1.time,
      price2: p2.price,
      time2: p2.time,
    };
    this.primitive.setPreview(this.measureResult);
    this.tool = "none";
    this.applyCursor(null);
    this.cb.onToolFinished();
  }

  private clearMeasure(): void {
    if (!this.measureResult) return;
    this.measureResult = null;
    this.primitive.setPreview(null);
  }

  private placingMove(pos: Pt, shiftKey: boolean, toggleMagnet: boolean): void {
    const pt = this.pointForPlacement(pos, shiftKey, this.placementAnchorPx(), toggleMagnet);
    if (!pt || !this.placing) return;
    this.primitive.setPreview(this.makeNew(this.tool, this.placing.p1, pt));
  }

  private maybeCommitPlacement(
    pos: Pt | null,
    shiftKey: boolean,
    toggleMagnet: boolean,
  ): void {
    const placing = this.placing!;
    if (!pos || dist(pos, { x: placing.startX, y: placing.startY }) < DRAG_COMMIT_THRESHOLD_PX) {
      return;
    }
    const pt = this.pointForPlacement(pos, shiftKey, this.placementAnchorPx(), toggleMagnet);
    if (pt) this.commitPlacement(placing.p1, pt);
  }

  private commitDrawing(d: DrawingLine): void {
    this.placing = null;
    this.primitive.setPreview(null);
    this.drawings = [...this.drawings, d];
    this.primitive.setDrawings(this.drawings);
    this.cb.onAdd({ ...d });
    if (this.stayInMode && this.tool !== "none") return; // keep tool armed
    this.select([d.id]);
    this.tool = "none";
    this.applyCursor(null);
    this.cb.onToolFinished();
  }

  private cancelPlacement(): void {
    this.placing = null;
    this.touchCursorReady = false;
    this.touchPlaced = false;
    this.primitive.setPreview(null);
    this.clearGhost();
  }

  /** Move the touch crosshair + preview without committing an anchor. */
  private showTouchCursor(pos: Pt): void {
    const pt = this.pointForPlacement(pos, false, this.placementAnchorPx(), false);
    if (!pt) return;
    this.chart.setCrosshairPosition(pt.price, pt.time as UTCTimestamp, this.series);
    const base = this.placing?.p1 ?? pt;
    this.primitive.setPreview(this.makeNew(this.tool, base, pt));
  }

  /** Release the crosshair the armed-tool ghost (see handleMouseMove) pinned. */
  private clearGhost(): void {
    try {
      this.chart.clearCrosshairPosition();
    } catch {
      /* chart already removed */
    }
  }

  // ── Selection & dragging ───────────────────────────────────────────

  private selectionStart(pos: Pt, e: TakeoverEvt, isTouch: boolean): Hit | null {
    const entries = this.resolveAll();
    const hit = hitTest(entries, pos, isTouch ? TOUCH_HIT_SCALE : 1);
    if (!hit) {
      this.select([]);
      return null;
    }
    e.preventDefault();
    e.stopPropagation();
    const wasSelected = this.selectedIds.includes(hit.id);
    if (!wasSelected) this.select([hit.id]);
    // On touch, the first tap only selects. Dragging/resizing starts on the
    // next gesture, so scrolling past a chart doesn't accidentally move an
    // object or a position handle.
    if (isTouch && !wasSelected) return hit;
    this.beginDrag(hit, pos, entries, isTouch);
    return hit;
  }

  private toggleSelection(id: string): void {
    const next = this.selectedIds.includes(id)
      ? this.selectedIds.filter((x) => x !== id)
      : [...this.selectedIds, id];
    this.select(next);
  }

  private beginDrag(hit: Hit, pos: Pt, entries: ResolvedEntry[], isTouch: boolean): void {
    const origin = this.drawings.find((d) => d.id === hit.id);
    const originEntry = entries.find((en) => en.d.id === hit.id);
    // Locked drawings are selectable (so they can be unlocked) but never drag.
    if (!origin || !originEntry || origin.locked) return;
    const group = hit.region.kind === "body" ? this.groupFor(hit.id, entries) : [];
    this.drag = {
      hit,
      startX: pos.x,
      startY: pos.y,
      origin: { ...origin },
      originEntry,
      group,
      moved: false,
      isTouch,
      shiftAxis: null,
    };
    // Resizing keeps the directional arrow; moving the body shows grabbing.
    this.applyCursor(hit.region.kind === "point" ? (hit.region.cursor ?? "grabbing") : "grabbing");
  }

  /** Other selected, unlocked drawings that ride along on a body drag. */
  private groupFor(primaryId: string, entries: ResolvedEntry[]): GroupMember[] {
    if (this.selectedIds.length < 2 || !this.selectedIds.includes(primaryId)) return [];
    const out: GroupMember[] = [];
    for (const id of this.selectedIds) {
      if (id === primaryId) continue;
      const origin = this.drawings.find((d) => d.id === id);
      const entry = entries.find((en) => en.d.id === id);
      if (origin && entry && !origin.locked) out.push({ origin: { ...origin }, entry });
    }
    return out;
  }

  private dragMove(pos: Pt, shiftKey: boolean, toggleMagnet: boolean): void {
    const drag = this.drag!;
    const updates = this.computeDragUpdates(drag, pos, shiftKey, toggleMagnet);
    if (updates.length === 0) return;
    drag.moved = true;
    const byId = new Map(updates.map((u) => [u.id, u]));
    this.drawings = this.drawings.map((d) => byId.get(d.id) ?? d);
    this.primitive.setDrawings(this.drawings);
  }

  private computeDragUpdates(
    drag: DragState,
    pos: Pt,
    shiftKey: boolean,
    toggleMagnet: boolean,
  ): DrawingLine[] {
    if (drag.hit.region.kind !== "body") {
      const u = this.dragPoint(drag, pos, shiftKey, toggleMagnet);
      return u ? [u] : [];
    }
    let dx = pos.x - drag.startX;
    let dy = pos.y - drag.startY;
    if (shiftKey) {
      // Shift+drag locks a body move to the axis picked when the drag began.
      // Horizontal/vertical lines can only move on their free axis already.
      if (drag.origin.type !== "horizontal" && drag.origin.type !== "vertical") {
        if (!drag.shiftAxis) {
          drag.shiftAxis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
        }
        if (drag.shiftAxis === "x") dy = 0;
        else dx = 0;
      }
    } else {
      drag.shiftAxis = null;
    }
    const updates: DrawingLine[] = [];
    const primary = this.shiftDrawing(drag.origin, drag.originEntry, dx, dy);
    if (!primary) return [];
    updates.push(primary);
    for (const g of drag.group) {
      const u = this.shiftDrawing(g.origin, g.entry, dx, dy);
      if (u) updates.push(u);
    }
    return updates;
  }

  private dragPoint(
    drag: DragState,
    pos: Pt,
    shiftKey: boolean,
    toggleMagnet: boolean,
  ): DrawingLine | null {
    if (drag.hit.region.kind !== "point") return null;
    const { timeKey, priceKey } = drag.hit.region;
    // Position TP/SL handles get a light OHLC snap (configurable); the entry
    // and width handles remain free-hand so the box can still be sized by eye.
    let pt: DataPoint | null;
    if (drag.origin.type === "position") {
      pt = this.toPoint(pos);
      if (
        pt &&
        (priceKey === "targetPrice" || priceKey === "stopPrice") &&
        this.positionSnapPx > 0
      ) {
        pt = this.snapPositionHandle(pt, pos.y);
      }
    } else if (shiftKey && drag.origin.type === "text" && timeKey && priceKey) {
      // Text has one anchor but behaves like a body for Shift movement.
      const dx = pos.x - drag.startX;
      const dy = pos.y - drag.startY;
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      const locked = horizontal
        ? { x: pos.x, y: drag.startY }
        : { x: drag.startX, y: pos.y };
      pt = this.toPoint(locked);
      if (pt) {
        pt = horizontal
          ? { time: pt.time, price: drag.origin.price }
          : { time: drag.origin.time ?? pt.time, price: pt.price };
      }
    } else {
      pt = this.pointFor(
        pos,
        shiftKey,
        this.dragAnchorPx(drag),
        shiftConstraintForType(drag.origin.type),
        toggleMagnet,
      );
    }
    if (!pt) return null;
    const updated: DrawingLine = { ...drag.origin };
    if (timeKey) updated[timeKey] = pt.time;
    if (priceKey) {
      updated[priceKey] =
        drag.origin.type === "position"
          ? constrainPositionPrice(drag.origin, priceKey, pt.price)
          : pt.price;
    }
    return updated;
  }

  /** Move a whole drawing by a pixel delta (body / group drag). */
  private shiftDrawing(
    origin: DrawingLine,
    entry: ResolvedEntry,
    dx: number,
    dy: number,
  ): DrawingLine | null {
    if (origin.type === "horizontal") {
      if (entry.y1 === null) return null;
      const price = this.series.coordinateToPrice(entry.y1 + dy);
      return price === null ? null : { ...origin, price };
    }
    if (origin.type === "vertical") {
      const p = this.shiftPoint(entry.x1, entry.y1, dx, 0);
      return p ? { ...origin, time: p.time } : null;
    }
    if (origin.type === "position") return this.shiftPosition(origin, entry, dx, dy);
    if (origin.type === "channel") return this.shiftChannel(origin, entry, dx, dy);
    const p1 = this.shiftPoint(entry.x1, entry.y1, dx, dy);
    const p2 = this.shiftPoint(entry.x2, entry.y2, dx, dy);
    if (!p1 || !p2) return null;
    return { ...origin, time: p1.time, price: p1.price, time2: p2.time, price2: p2.price };
  }

  // Body-drag a parallel channel: move all three anchors together.
  private shiftChannel(
    origin: DrawingLine,
    entry: ResolvedEntry,
    dx: number,
    dy: number,
  ): DrawingLine | null {
    const p1 = this.shiftPoint(entry.x1, entry.y1, dx, dy);
    const p2 = this.shiftPoint(entry.x2, entry.y2, dx, dy);
    const p3 = this.shiftPoint(entry.x1, entry.y3 ?? entry.y1, dx, dy);
    if (!p1 || !p2 || !p3) return null;
    return {
      ...origin,
      time: p1.time,
      price: p1.price,
      time2: p2.time,
      price2: p2.price,
      time3: p3.time,
      price3: p3.price,
    };
  }

  // Body-drag a position: shift the box in time and every price row together.
  private shiftPosition(
    origin: DrawingLine,
    entry: ResolvedEntry,
    dx: number,
    dy: number,
  ): DrawingLine | null {
    const p = this.shiftPoint(entry.x1, entry.y1, dx, dy);
    if (!p) return null;
    const dPrice = p.price - origin.price;
    const dTime = p.time - (origin.time ?? p.time);
    return {
      ...origin,
      time: (origin.time ?? 0) + dTime,
      time2: (origin.time2 ?? 0) + dTime,
      price: p.price,
      stopPrice: origin.stopPrice != null ? origin.stopPrice + dPrice : undefined,
      targetPrice: origin.targetPrice != null ? origin.targetPrice + dPrice : undefined,
    };
  }

  private shiftPoint(x: number | null, y: number | null, dx: number, dy: number): DataPoint | null {
    if (x === null || y === null) return null;
    return this.toPoint({ x: x + dx, y: y + dy });
  }

  private endDrag(): void {
    const drag = this.drag!;
    this.drag = null;
    this.applyCursor(null);
    if (!drag.moved) return;
    const ids = [drag.hit.id, ...drag.group.map((g) => g.origin.id)];
    for (const id of ids) {
      const d = this.drawings.find((x) => x.id === id);
      if (d) this.cb.onUpdate({ ...d });
    }
  }

  // ── Snapping (Shift = 45° angle, magnet = OHLC price) ──────────────

  /**
   * Resolve a cursor position to a data point. Priority is deliberate:
   * Shift constraint, then magnet OHLC (Ctrl temporarily flips it), then the
   * nearest anchor on another drawing, then the free cursor position.
   */
  private pointFor(
    pos: Pt,
    shiftKey: boolean,
    angleAnchor: Pt | null,
    shiftConstraint: ShiftConstraint | null,
    toggleMagnet: boolean,
  ): DataPoint | null {
    if (shiftKey && shiftConstraint && angleAnchor) {
      const constrained =
        shiftConstraint === "square" ? snapSquare(angleAnchor, pos) : snapAngle(angleAnchor, pos);
      return this.toPoint(constrained);
    }
    const pt = this.toPoint(pos);
    if (!pt) return null;
    const magnetMode = this.effectiveMagnetMode(toggleMagnet);
    if (magnetMode !== "none") {
      const magnetPt = this.magnetSnap(pt, pos.y, magnetMode);
      if (magnetPt) return magnetPt;
    }
    // Ctrl held while magnet was already on means a true freehand pass: don't
    // let an object-anchor snap immediately re-enable snapping.
    if (toggleMagnet && magnetMode === "none") return pt;
    const snapped = this.snapToNearbyAnchor(pos);
    return snapped ?? pt;
  }

  /** Ctrl/Command flips the current magnet mode for the duration of the key press. */
  private effectiveMagnetMode(toggleMagnet: boolean): MagnetMode {
    if (!toggleMagnet) return this.magnetMode;
    return this.magnetMode === "none" ? "strong" : "none";
  }

  /**
   * Placement variant for the position tool. A risk-reward box is placed by
   * eye against the price action, so it should not teleport onto OHLC levels;
   * every other drawing keeps the normal magnet/object snapping.
   */
  private pointForPlacement(
    pos: Pt,
    shiftKey: boolean,
    angleAnchor: Pt | null,
    toggleMagnet: boolean,
  ): DataPoint | null {
    if (this.tool === "long-position" || this.tool === "short-position") {
      return this.toPoint(pos);
    }
    return this.pointFor(
      pos,
      shiftKey,
      angleAnchor,
      shiftConstraintForTool(this.tool),
      toggleMagnet,
    );
  }

  // Snap an anchor to a nearby *other* drawing's anchor (object snapping). The
  // currently-selected drawings are skipped so dragging never snaps to itself.
  private snapToNearbyAnchor(pos: Pt): DataPoint | null {
    let best: { distance: number; point: DataPoint } | null = null;
    const entries = this.resolveAll();
    // Selected drawings must not snap to themselves while being dragged, but
    // they are valid snap targets for a new drawing being placed.
    const draggingIds = this.drag ? this.selectedIds : [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]!;
      if (draggingIds.includes(e.d.id)) continue;
      for (const c of this.anchorPoints(e)) {
        const distance = dist(pos, { x: c.x, y: c.y });
        // Topmost wins ties; a strictly closer lower anchor wins otherwise.
        if (distance <= SNAP_ANCHOR_PX && (!best || distance < best.distance - 0.001)) {
          best = { distance, point: { time: c.time, price: c.price } };
        }
      }
    }
    return best?.point ?? null;
  }

  private anchorPoints(e: ResolvedEntry): Array<{ x: number; y: number } & DataPoint> {
    const d = e.d;
    const out: Array<{ x: number; y: number } & DataPoint> = [];
    if (e.x1 != null && e.y1 != null && d.time != null) {
      out.push({ x: e.x1, y: e.y1, time: d.time, price: d.price });
    }
    if (e.x2 != null && e.y2 != null && d.time2 != null && d.price2 != null) {
      out.push({ x: e.x2, y: e.y2, time: d.time2, price: d.price2 });
    }
    if (e.x3 != null && e.y3 != null && d.time3 != null && d.price3 != null) {
      out.push({ x: e.x3, y: e.y3, time: d.time3, price: d.price3 });
    }
    return out;
  }

  /** Pixel position of the first anchor for Shift-constrainable placements. */
  private placementAnchorPx(): Pt | null {
    if (!this.placing || !shiftConstraintForTool(this.tool)) return null;
    const x = timeToX(this.ctx(), this.placing.p1.time);
    const y = this.series.priceToCoordinate(this.placing.p1.price);
    return x !== null && y !== null ? { x, y } : null;
  }

  /** Pixel position of the anchor opposite the one being dragged. */
  private dragAnchorPx(drag: DragState): Pt | null {
    if (!shiftConstraintForType(drag.origin.type) || drag.hit.region.kind !== "point") return null;
    const { timeKey, priceKey } = drag.hit.region;
    // Corner anchors have both axes; mid-edge handles and the channel offset
    // handle have no opposite corner to square against.
    if (!timeKey || !priceKey) return null;
    const movingP1 = timeKey === "time" || priceKey === "price";
    const movingP2 = timeKey === "time2" || priceKey === "price2";
    if (!movingP1 && !movingP2) return null;
    const en = drag.originEntry;
    // Mixed corners (time + price2, time2 + price) need each axis resolved
    // independently; otherwise square-snapping anchors on the wrong corner.
    const x = timeKey === "time" ? en.x2 : en.x1;
    const y = priceKey === "price" ? en.y2 : en.y1;
    return x !== null && y !== null ? { x, y } : null;
  }

  private magnetSnap(
    pt: DataPoint,
    cursorY: number,
    magnetMode: MagnetMode,
  ): DataPoint | null {
    const candle = this.candleAt(pt.time);
    if (!candle) return null;
    let bestPrice: number | null = null;
    // Strong magnet always snaps to the nearest OHLC; weak only when close.
    let bestDist = magnetMode === "strong" ? Number.POSITIVE_INFINITY : MAGNET_THRESHOLD_PX;
    for (const price of [candle.open, candle.high, candle.low, candle.close]) {
      const y = this.series.priceToCoordinate(price);
      if (y === null) continue;
      const d = Math.abs(y - cursorY);
      if (d < bestDist) {
        bestDist = d;
        bestPrice = price;
      }
    }
    return bestPrice === null ? null : { time: pt.time, price: bestPrice };
  }

  /**
   * Light OHLC snap for a position's TP/SL handle. The handle sits at the
   * position's mid-x, which is usually between bars, so use the nearest bar
   * rather than requiring an exact timestamp match.
   */
  private snapPositionHandle(pt: DataPoint, cursorY: number): DataPoint {
    const candle = this.nearestCandle(pt.time);
    if (!candle) return pt;
    let bestPrice = pt.price;
    let bestDist = this.positionSnapPx + 0.001;
    for (const price of [candle.high, candle.low, candle.open, candle.close]) {
      const y = this.series.priceToCoordinate(price);
      if (y === null) continue;
      const d = Math.abs(y - cursorY);
      if (d < bestDist) {
        bestDist = d;
        bestPrice = price;
      }
    }
    return { time: pt.time, price: bestPrice };
  }

  private nearestCandle(time: number): OhlcBar | null {
    const data = this.series.data();
    if (data.length === 0) return null;
    let lo = 0;
    let hi = data.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((data[mid]!.time as number) < time) lo = mid + 1;
      else hi = mid;
    }
    const before = data[Math.max(0, lo - 1)];
    const after = data[Math.min(data.length - 1, lo)];
    if (!before) return after ? asOhlc(after) : null;
    if (!after) return asOhlc(before);
    return Math.abs((before.time as number) - time) <= Math.abs((after.time as number) - time)
      ? asOhlc(before)
      : asOhlc(after);
  }

  /** Binary search the series data for the bar at the given unix time. */
  private candleAt(time: number): OhlcBar | null {
    const data = this.series.data();
    let lo = 0;
    let hi = data.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = data[mid]!.time as number;
      if (t === time) return asOhlc(data[mid]!);
      if (t < time) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  // ── State helpers ──────────────────────────────────────────────────

  private removeSelected(): void {
    const ids = this.selectedIds;
    this.select([]);
    this.drawings = this.drawings.filter((d) => !ids.includes(d.id));
    this.primitive.setDrawings(this.drawings);
    for (const id of ids) this.cb.onRemove(id);
  }

  private select(ids: string[]): void {
    const same =
      ids.length === this.selectedIds.length && ids.every((id, i) => id === this.selectedIds[i]);
    if (same) return;
    this.selectedIds = ids;
    this.primitive.setSelected(ids);
    this.cb.onSelectionChange?.([...ids]);
  }

  private hoverHit(hit: Hit | null): void {
    const id = hit?.id ?? null;
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.primitive.setHovered(id);
    }
    this.applyCursor(
      hit ? (hit.region.kind === "point" && hit.region.cursor ? hit.region.cursor : "pointer") : null,
    );
  }

  private applyCursor(cursor: string | null): void {
    if (cursor) {
      this.container.style.cursor = cursor;
      return;
    }
    // TradingView-style + cursor over the chart; pointer/grab still win on
    // hover and drag.
    this.container.style.cursor = "crosshair";
  }
}
