/**
 * Move a timestamp by a whole number of chart bars.
 *
 * In-range timestamps step to the actual adjacent bar, so a weekend or session
 * gap counts as one bar instead of a wall-clock interval. Off-grid anchors and
 * whitespace past either data edge fall back to the timeframe interval.
 */
export function stepTimeByBars(
  time: number,
  bars: number,
  dataTimes: readonly number[],
  intervalSec: number,
): number {
  if (bars === 0) return time;
  if (dataTimes.length === 0) return time + bars * intervalSec;

  let lo = 0;
  let hi = dataTimes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dataTimes[mid]! < time) lo = mid + 1;
    else hi = mid;
  }
  if (lo >= dataTimes.length || dataTimes[lo] !== time) {
    return time + bars * intervalSec;
  }

  const target = lo + bars;
  if (target >= 0 && target < dataTimes.length) return dataTimes[target]!;
  const edge = target < 0 ? 0 : dataTimes.length - 1;
  return dataTimes[edge]! + (target - edge) * intervalSec;
}
