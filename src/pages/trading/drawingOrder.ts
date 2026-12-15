import type { DrawingLine } from "./constants.ts";

/** Render order: lower zIndex first (drawn underneath). */
export function sortByZ(list: DrawingLine[]): DrawingLine[] {
  return [...list].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
}

/**
 * Give every loaded drawing an explicit, stable visual-order slot. Legacy
 * drawings used array position as their tie-break; storage can reorder that
 * array, so persist explicit numbers instead.
 */
export function normalizeDrawingOrder(list: DrawingLine[]): DrawingLine[] {
  return sortByZ(list).map((d, index) => ({ ...d, zIndex: index + 1 }));
}

/** Next top-of-stack zIndex for a newly created drawing/paste/clone. */
export function nextZIndex(list: DrawingLine[]): number {
  return list.reduce((max, d) => Math.max(max, d.zIndex ?? 0), 0) + 1;
}
