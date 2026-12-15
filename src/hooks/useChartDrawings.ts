import { useCallback, useEffect, useRef, useState } from "react";
import type { DrawingLine } from "../pages/trading/constants";
import { constrainPosition } from "../pages/trading/positionConstraints.ts";
import {
  nextZIndex,
  normalizeDrawingOrder,
  sortByZ,
} from "../pages/trading/drawingOrder.ts";
import { api } from "../services/api";
import { isCloudDrawingAccount, useDrawingAccount } from "../services/drawingAccounts.ts";
import { cloudDrawings } from "../services/drawingSync.ts";

// One reversible mutation for the undo/redo stacks.
type HistoryOp =
  | { kind: "add"; drawing: DrawingLine }
  | { kind: "update"; before: DrawingLine; after: DrawingLine }
  | { kind: "remove"; drawing: DrawingLine }
  | { kind: "clear"; drawings: DrawingLine[] };

const HISTORY_LIMIT = 100;

const NO_DRAWINGS: DrawingLine[] = [];

export function useChartDrawings(symbol: string, timeframe: string) {
  const account = useDrawingAccount();
  const cloudAccount = isCloudDrawingAccount(account) ? account : null;
  const viewKey = `${account}:${symbol}`;
  // State is tagged with the account + symbol it belongs to. Switching either
  // one needs no reset: the previous list stops matching and renders empty
  // until the new set arrives.
  const [loaded, setLoaded] = useState<{ key: string; list: DrawingLine[] }>({
    key: viewKey,
    list: NO_DRAWINGS,
  });
  const drawings = loaded.key === viewKey ? loaded.list : NO_DRAWINGS;
  const setDrawings = useCallback(
    (list: DrawingLine[]) => setLoaded({ key: viewKey, list }),
    [viewKey],
  );
  // Mirror of `drawings` so mutators can read current state synchronously
  // (needed to capture `before` snapshots for undo without stale closures).
  // Only ever touched from event handlers and async callbacks, never render.
  const drawingsRef = useRef<DrawingLine[]>([]);
  const undoStackRef = useRef<HistoryOp[]>([]);
  const redoStackRef = useRef<HistoryOp[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Drawings load per symbol and are shared across timeframes (TradingView
  // behavior) — switching TF keeps them in place with no refetch.
  useEffect(() => {
    let cancelled = false;
    // Everything is swapped when the new symbol's drawings land, so the effect
    // body itself stays free of state and ref mutation. Until then the tagged
    // state below renders as empty rather than showing the old symbol's work.
    (cloudAccount
      ? cloudDrawings.list(cloudAccount, symbol)
      : api.chartDrawings.list(symbol))
      .then((data) => {
        if (cancelled) return;
        const sorted = normalizeDrawingOrder((data ?? []).map(constrainPosition));
        drawingsRef.current = sorted;
        undoStackRef.current = [];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        setLoaded({ key: viewKey, list: sorted });
      })
      .catch(() => {
        if (cancelled) return;
        drawingsRef.current = [];
        undoStackRef.current = [];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        setLoaded({ key: viewKey, list: NO_DRAWINGS });
      });
    return () => {
      cancelled = true;
    };
  }, [cloudAccount, symbol, viewKey]);

  // ── Primitive applies (state + ref mirror + server, no history) ──

  const applyAdd = useCallback((d: DrawingLine) => {
    drawingsRef.current = sortByZ([...drawingsRef.current, d]);
    setDrawings(drawingsRef.current);
    if (cloudAccount) void cloudDrawings.save(cloudAccount, symbol, d).catch(() => {});
    else api.chartDrawings.save(symbol, timeframe, d).catch(() => {});
  }, [cloudAccount, setDrawings, symbol, timeframe]);

  // The drawings endpoint upserts by drawingId, so edits reuse save().
  const applyUpdate = useCallback((d: DrawingLine) => {
    drawingsRef.current = sortByZ(drawingsRef.current.map((x) => (x.id === d.id ? d : x)));
    setDrawings(drawingsRef.current);
    if (cloudAccount) void cloudDrawings.save(cloudAccount, symbol, d).catch(() => {});
    else api.chartDrawings.save(symbol, timeframe, d).catch(() => {});
  }, [cloudAccount, setDrawings, symbol, timeframe]);

  const applyRemove = useCallback((id: string) => {
    drawingsRef.current = drawingsRef.current.filter((x) => x.id !== id);
    setDrawings(drawingsRef.current);
    if (cloudAccount) void cloudDrawings.remove(cloudAccount, symbol, id).catch(() => {});
    else api.chartDrawings.remove(id).catch(() => {});
  }, [cloudAccount, setDrawings, symbol]);

  const pushHistory = useCallback((op: HistoryOp) => {
    undoStackRef.current.push(op);
    if (undoStackRef.current.length > HISTORY_LIMIT) undoStackRef.current.shift();
    redoStackRef.current = [];
    setCanUndo(true);
    setCanRedo(false);
  }, []);

  // ── Public mutators (record history) ──

  const addDrawing = useCallback(
    (d: DrawingLine) => {
      const drawing = {
        ...constrainPosition(d),
        zIndex: nextZIndex(drawingsRef.current),
      };
      pushHistory({ kind: "add", drawing });
      applyAdd(drawing);
    },
    [pushHistory, applyAdd],
  );

  const updateDrawing = useCallback(
    (d: DrawingLine) => {
      const before = drawingsRef.current.find((x) => x.id === d.id);
      const drawing = constrainPosition(
        before && d.zIndex == null ? { ...d, zIndex: before.zIndex } : d,
      );
      if (before) pushHistory({ kind: "update", before, after: drawing });
      applyUpdate(drawing);
    },
    [pushHistory, applyUpdate],
  );

  const removeDrawing = useCallback(
    (id: string) => {
      const drawing = drawingsRef.current.find((x) => x.id === id);
      if (drawing) pushHistory({ kind: "remove", drawing });
      applyRemove(id);
    },
    [pushHistory, applyRemove],
  );

  const clearDrawings = useCallback(() => {
    if (drawingsRef.current.length > 0) {
      pushHistory({ kind: "clear", drawings: drawingsRef.current });
    }
    drawingsRef.current = [];
    setDrawings([]);
    if (cloudAccount) void cloudDrawings.clear(cloudAccount, symbol).catch(() => {});
    else api.chartDrawings.clear(symbol).catch(() => {});
  }, [cloudAccount, pushHistory, setDrawings, symbol]);

  // ── Undo / redo ──

  const revertOp = useCallback(
    (op: HistoryOp) => {
      if (op.kind === "add") applyRemove(op.drawing.id);
      else if (op.kind === "update") applyUpdate(op.before);
      else if (op.kind === "remove") applyAdd(op.drawing);
      else for (const d of op.drawings) applyAdd(d);
    },
    [applyAdd, applyUpdate, applyRemove],
  );

  const replayOp = useCallback(
    (op: HistoryOp) => {
      if (op.kind === "add") applyAdd(op.drawing);
      else if (op.kind === "update") applyUpdate(op.after);
      else if (op.kind === "remove") applyRemove(op.drawing.id);
      else for (const d of op.drawings) applyRemove(d.id);
    },
    [applyAdd, applyUpdate, applyRemove],
  );

  const undo = useCallback(() => {
    const op = undoStackRef.current.pop();
    if (!op) return;
    revertOp(op);
    redoStackRef.current.push(op);
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(true);
  }, [revertOp]);

  const redo = useCallback(() => {
    const op = redoStackRef.current.pop();
    if (!op) return;
    replayOp(op);
    undoStackRef.current.push(op);
    setCanUndo(true);
    setCanRedo(redoStackRef.current.length > 0);
  }, [replayOp]);

  return {
    drawings,
    addDrawing,
    updateDrawing,
    removeDrawing,
    clearDrawings,
    undo,
    redo,
    canUndo,
    canRedo,
  };
}
