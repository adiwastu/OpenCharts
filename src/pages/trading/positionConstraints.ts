import type { DrawingLine } from "./constants.ts";

/**
 * Position boxes are directional: long green/target is always above entry and
 * short green/target always below it. Keep dragged handles, typed price fields
 * and loaded drawings inside those halves.
 */
export function constrainPosition(drawing: DrawingLine): DrawingLine {
  if (drawing.type !== "position") return drawing;
  if (drawing.targetPrice == null || drawing.stopPrice == null) return drawing;
  const entry = drawing.price;
  const eps = Math.max(Math.abs(entry) * 1e-8, 1e-8);
  const target =
    drawing.side === "short"
      ? Math.min(drawing.targetPrice, entry - eps)
      : Math.max(drawing.targetPrice, entry + eps);
  const stop =
    drawing.side === "short"
      ? Math.max(drawing.stopPrice, entry + eps)
      : Math.min(drawing.stopPrice, entry - eps);
  if (target === drawing.targetPrice && stop === drawing.stopPrice) return drawing;
  return { ...drawing, targetPrice: target, stopPrice: stop };
}

export function constrainPositionPrice(
  drawing: DrawingLine,
  priceKey: string | null | undefined,
  price: number,
): number {
  if (drawing.type !== "position" || !priceKey) return price;
  const entry = drawing.price;
  const target = drawing.targetPrice;
  const stop = drawing.stopPrice;
  if (target == null || stop == null) return price;
  const eps = Math.max(Math.abs(entry) * 1e-8, 1e-8);

  if (drawing.side === "short") {
    if (priceKey === "targetPrice") return Math.min(price, entry - eps);
    if (priceKey === "stopPrice") return Math.max(price, entry + eps);
    if (priceKey === "price") {
      const low = Math.min(target, stop) + eps;
      const high = Math.max(target, stop) - eps;
      return low <= high ? Math.min(Math.max(price, low), high) : (target + stop) / 2;
    }
    return price;
  }

  if (priceKey === "targetPrice") return Math.max(price, entry + eps);
  if (priceKey === "stopPrice") return Math.min(price, entry - eps);
  if (priceKey === "price") {
    const low = Math.min(target, stop) + eps;
    const high = Math.max(target, stop) - eps;
    return low <= high ? Math.min(Math.max(price, low), high) : (target + stop) / 2;
  }
  return price;
}
