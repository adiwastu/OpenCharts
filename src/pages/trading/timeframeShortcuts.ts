import type { Timeframe } from "./constants.ts";

/**
 * Number keys follow the timeframe buttons currently shown in the toolbar,
 * left to right. In the default favorites view that is 1m..4h; with all
 * timeframes shown it includes 30m, 1d and 1w too.
 */
export function timeframeForNumberKey(
  key: string,
  visibleTimeframes: readonly Timeframe[],
): Timeframe | null {
  if (!/^[1-9]$/.test(key)) return null;
  return visibleTimeframes[Number(key) - 1] ?? null;
}
