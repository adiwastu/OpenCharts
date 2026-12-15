import { TIMEFRAMES, type DrawingLine, type Timeframe } from "./constants.ts";

/**
 * Timeframes an object is scoped to.
 *
 * - `null` means every timeframe (the default).
 * - A list is an explicit allow-list.
 * - The legacy `visibility: "tf"` setting maps to the single `createdTf`.
 */
export function drawingTimeframes(drawing: DrawingLine): Timeframe[] | null {
  if (drawing.visibleTimeframes && drawing.visibleTimeframes.length > 0) {
    return drawing.visibleTimeframes;
  }
  if (drawing.visibility === "tf") {
    return drawing.createdTf ? [drawing.createdTf as Timeframe] : [];
  }
  return null;
}

/**
 * New drawings default to the timeframe they were created on plus every lower
 * timeframe — e.g. created on 15m means 1m / 5m / 15m, never 30m or above.
 */
export function defaultVisibleTimeframes(timeframe: string): Timeframe[] {
  const index = TIMEFRAMES.indexOf(timeframe as Timeframe);
  return index < 0 ? [] : TIMEFRAMES.slice(0, index + 1);
}

/** Whether a drawing should render on the chart's current timeframe. */
export function isDrawingVisibleOnTimeframe(
  drawing: DrawingLine,
  timeframe: Timeframe,
): boolean {
  if (drawing.hidden) return false;
  const scoped = drawingTimeframes(drawing);
  return scoped === null ? true : scoped.includes(timeframe);
}

/** Human label for the object tree: "" when visible on every timeframe. */
export function drawingTimeframeLabel(drawing: DrawingLine): string {
  const scoped = drawingTimeframes(drawing);
  if (scoped === null) return "";
  const known = TIMEFRAMES.filter((tf) => scoped.includes(tf));
  return known.join(" ");
}
