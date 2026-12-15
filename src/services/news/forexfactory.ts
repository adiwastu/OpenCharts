/**
 * ForexFactory economic calendar.
 *
 * The public weekly JSON feed is the standard read-only calendar source:
 * https://nfs.faireconomy.media/ff_calendar_thisweek.json
 *
 * It has no CORS headers, so the browser never calls it directly. In the
 * hosted app the Cloudflare Worker proxies it at
 * `<base>api/news/forexfactory`; Vite proxies the same path in development.
 * This module only maps and sorts what that endpoint returns.
 */

export type ForexFactoryImpact = "low" | "medium" | "high";

/** Raw row shape from the public feed. Every field is optional on the wire. */
export interface ForexFactoryRawEvent {
  title?: unknown;
  country?: unknown;
  date?: unknown;
  impact?: unknown;
  forecast?: unknown;
  previous?: unknown;
  actual?: unknown;
}

export interface ForexFactoryEvent {
  id: string;
  /** ISO timestamp exactly as the feed sent it (it carries a UTC offset). */
  time: string;
  /** Parsed milliseconds, used for sorting and upcoming filtering. */
  timestamp: number;
  country: string;
  currency: string;
  impact: ForexFactoryImpact;
  event: string;
  forecast?: string;
  previous?: string;
  actual?: string;
}

const FEED_PATH = "api/news/forexfactory";

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asOptionalText(value: unknown): string | undefined {
  const text = asText(value);
  return text.length > 0 ? text : undefined;
}

function asImpact(value: unknown): ForexFactoryImpact {
  const impact = asText(value).toLowerCase();
  if (impact === "high") return "high";
  if (impact === "medium") return "medium";
  // "Low", "Holiday" and "Non-Economic" all render as the muted tier.
  return "low";
}

/**
 * Map the feed's rows to the panel's shape. Invalid rows (no title, currency or
 * usable date) are dropped rather than rendered as blank lines. Duplicate rows
 * are collapsed because ForexFactory occasionally repeats an event.
 */
export function mapForexFactoryEvents(raw: readonly unknown[]): ForexFactoryEvent[] {
  const events: ForexFactoryEvent[] = [];
  const seen = new Set<string>();

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as ForexFactoryRawEvent;
    const title = asText(row.title);
    const country = asText(row.country).toUpperCase();
    const date = asText(row.date);
    const timestamp = Date.parse(date);
    if (!title || !country || !Number.isFinite(timestamp)) continue;

    const id = `${date}|${country}|${title}`;
    if (seen.has(id)) continue;
    seen.add(id);

    events.push({
      id,
      time: date,
      timestamp,
      country,
      currency: country,
      impact: asImpact(row.impact),
      event: title,
      forecast: asOptionalText(row.forecast),
      previous: asOptionalText(row.previous),
      actual: asOptionalText(row.actual),
    });
  }

  return events.sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Fetch this week's calendar through the same-origin proxy. The Worker (and the
 * Vite dev proxy) maps this path to the public JSON file.
 */
export async function fetchForexFactoryEvents(
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ForexFactoryEvent[]> {
  const response = await fetchImpl(`${import.meta.env.BASE_URL}${FEED_PATH}`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`ForexFactory feed failed (HTTP ${response.status})`);
  }
  const body: unknown = await response.json();
  if (!Array.isArray(body)) {
    throw new Error("ForexFactory feed returned an unexpected payload");
  }
  return mapForexFactoryEvents(body);
}
