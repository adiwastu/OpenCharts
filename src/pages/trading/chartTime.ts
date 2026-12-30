import type { TickMarkType, Time } from "lightweight-charts";

/** Chart labels are always shown in Waktu Indonesia Barat (UTC+7). */
export const CHART_TIME_ZONE = "Asia/Jakarta";
const LOCALE = "en-GB";

const YEAR = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  year: "numeric",
});
const MONTH = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  month: "short",
});
const DAY = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  day: "numeric",
});
const CLOCK = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const CLOCK_SECONDS = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const CROSSHAIR = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const CROSSHAIR_SECONDS = new Intl.DateTimeFormat(LOCALE, {
  timeZone: CHART_TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function toUtcDate(time: Time, timeShiftMs: number): Date | null {
  let chartMs: number;
  if (typeof time === "number") {
    chartMs = time * 1000;
  } else if (typeof time === "string") {
    chartMs = Date.parse(`${time}T00:00:00Z`);
  } else if (time && typeof time === "object" && "year" in time) {
    chartMs = Date.UTC(time.year, time.month - 1, time.day);
  } else {
    return null;
  }
  if (!Number.isFinite(chartMs)) return null;

  // The cTrader feed relabels 4h+ bars/ticks onto the chart grid. Chart times
  // are `real UTC + timeShiftMs`; undo that shift before asking Intl for WIB.
  return new Date(chartMs - timeShiftMs);
}

/** Tick labels for the Lightweight Charts time scale, in WIB. */
export function formatChartTickMark(
  time: Time,
  tickMarkType: TickMarkType,
  timeShiftMs = 0,
): string | null {
  const date = toUtcDate(time, timeShiftMs);
  if (!date) return null;
  switch (tickMarkType) {
    case 0:
      return YEAR.format(date);
    case 1:
      return MONTH.format(date);
    case 2:
      return DAY.format(date);
    case 3:
      return CLOCK.format(date);
    case 4:
      return CLOCK_SECONDS.format(date);
    default:
      return null;
  }
}

/** The time label shown on the time scale when the crosshair is over a bar. */
export function formatChartCrosshair(
  time: Time,
  timeShiftMs = 0,
  withSeconds = false,
): string {
  const date = toUtcDate(time, timeShiftMs);
  if (!date) return "";
  const formatter = withSeconds ? CROSSHAIR_SECONDS : CROSSHAIR;
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return `${parts.day} ${parts.month} '${parts.year} ${parts.hour}:${parts.minute}${
    withSeconds ? `:${parts.second}` : ""
  }`;
}
