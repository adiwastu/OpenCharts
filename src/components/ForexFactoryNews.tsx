import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, RefreshCw } from "lucide-react";
import { cn } from "../lib/utils.ts";
import { useForexFactoryEvents } from "../services/queries.ts";
import type {
  ForexFactoryEvent,
  ForexFactoryImpact,
} from "../services/news/forexfactory.ts";

/**
 * ForexFactory economic calendar for the News tabs.
 *
 * The feed is this week's calendar, with times converted to the viewer's local
 * timezone. "This week" is the default and starts on today's group, with past
 * days below; "Upcoming" shows only events still ahead. Data comes through the
 * same-origin proxy (Worker in production, Vite in development), so no
 * third-party script or CORS exception is involved.
 */

const IMPACT: Record<ForexFactoryImpact, { label: string; badge: string }> = {
  high: { label: "High", badge: "bg-destructive/10 text-destructive" },
  medium: { label: "Med", badge: "bg-warning/10 text-warning" },
  low: { label: "Low", badge: "bg-muted text-muted-foreground" },
};

const PAST_GRACE_MS = 5 * 60_000;

const TIME_FORMAT: Intl.DateTimeFormatOptions = {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
};
const DAY_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: "short",
  month: "short",
  day: "numeric",
};

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, TIME_FORMAT);
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function dayLabel(timestamp: number, now: number): string {
  const label = new Date(timestamp).toLocaleDateString(undefined, DAY_FORMAT);
  const today = startOfDay(now);
  const day = startOfDay(timestamp);
  if (day === today) return `Today, ${label}`;
  if (day === today + 86_400_000) return `Tomorrow, ${label}`;
  return label;
}

function figuresFor(event: ForexFactoryEvent): string {
  const parts: string[] = [];
  if (event.forecast) parts.push(`F ${event.forecast}`);
  if (event.previous) parts.push(`P ${event.previous}`);
  if (event.actual) parts.push(`A ${event.actual}`);
  return parts.join("  ");
}

interface DayGroup {
  key: string;
  label: string;
  past: boolean;
  events: ForexFactoryEvent[];
}

function groupByDay(events: ForexFactoryEvent[], now: number): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  const today = startOfDay(now);
  for (const event of events) {
    const date = new Date(event.timestamp);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        label: dayLabel(event.timestamp, now),
        past: startOfDay(event.timestamp) < today,
        events: [],
      };
      groups.set(key, group);
    }
    group.events.push(event);
  }

  const dayOf = (group: DayGroup): number => {
    const first = group.events[0];
    return first ? startOfDay(first.timestamp) : today;
  };
  const rank = (day: number): number => (day === today ? 0 : day > today ? 1 : 2);
  // Today first, then future days ascending, then past days nearest-first.
  // That keeps the panel on the relevant day whichever weekday it opens.
  return [...groups.values()].sort((a, b) => {
    const da = dayOf(a);
    const db = dayOf(b);
    const ra = rank(da);
    const rb = rank(db);
    if (ra !== rb) return ra - rb;
    return ra === 2 ? db - da : da - db;
  });
}

export function ForexFactoryNews({ compact = false }: { compact?: boolean }) {
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } =
    useForexFactoryEvents();
  const [scope, setScope] = useState<"upcoming" | "week">("week");
  const [now, setNow] = useState(() => Date.now());

  // Keep "upcoming" honest while the panel stays open; the query itself
  // refreshes every ten minutes.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const events = useMemo(() => data ?? [], [data]);
  const visibleEvents = useMemo(() => {
    if (scope === "week") return events;
    const cutoff = now - PAST_GRACE_MS;
    return events.filter((event) => event.timestamp >= cutoff);
  }, [events, scope, now]);
  const groups = useMemo(() => groupByDay(visibleEvents, now), [visibleEvents, now]);
  const updated = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString(undefined, TIME_FORMAT)
    : null;

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-sm",
          compact ? "px-2 pb-1 pt-1.5" : "px-3 pb-1.5 pt-2",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <CalendarDays
              className={cn("shrink-0 text-primary", compact ? "h-3.5 w-3.5" : "h-4 w-4")}
            />
            <a
              href="https://www.forexfactory.com/calendar"
              target="_blank"
              rel="noreferrer"
              className="truncate text-[15px] font-semibold text-foreground hover:text-primary hover:underline"
            >
              ForexFactory
            </a>
            <span className="shrink-0 text-[11px] text-muted-foreground">calendar</span>
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            title={updated ? `Refresh, last updated ${updated}` : "Refresh calendar"}
            aria-label="Refresh ForexFactory calendar"
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <RefreshCw className={cn("h-3 w-3", isFetching && "animate-spin")} />
          </button>
        </div>

        <div className="mt-1 flex items-center justify-between gap-2">
          <div className="flex rounded border border-border bg-input p-0.5" role="group">
            <ScopeButton active={scope === "upcoming"} onClick={() => setScope("upcoming")}>
              Upcoming
            </ScopeButton>
            <ScopeButton active={scope === "week"} onClick={() => setScope("week")}>
              This week
            </ScopeButton>
          </div>
          <span
            className="truncate text-[11px] text-muted-foreground"
            title={updated ? `Updated ${updated}` : "Times are shown in your timezone"}
          >
            Local time
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-1 p-2">
          {Array.from({ length: 7 }, (_, index) => (
            <div
              key={index}
              className="h-7 animate-pulse rounded bg-muted"
              style={{ animationDelay: `${index * 60}ms` }}
            />
          ))}
        </div>
      ) : isError && events.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <AlertTriangle className="h-5 w-5 text-warning" />
          <p className="text-[11px] font-semibold text-foreground">Could not load the calendar</p>
          <p className="max-w-[260px] text-[10px] leading-relaxed text-muted-foreground">
            {error instanceof Error ? error.message : "The ForexFactory feed is unavailable."}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="rounded border border-border px-2 py-1 text-[10px] text-foreground transition-colors hover:bg-secondary"
          >
            Retry
          </button>
        </div>
      ) : visibleEvents.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <CalendarDays className="h-5 w-5 text-muted-foreground/40" />
          <p className="text-[11px] text-muted-foreground">
            {scope === "upcoming" ? "No more events scheduled this week." : "No events this week."}
          </p>
          {scope === "upcoming" && events.length > 0 && (
            <button
              type="button"
              onClick={() => setScope("week")}
              className="rounded border border-border px-2 py-1 text-[10px] text-foreground transition-colors hover:bg-secondary"
            >
              Show this week
            </button>
          )}
        </div>
      ) : (
        <div>
          {!compact && <WideHeader />}
          {groups.map((group) => (
            <div key={group.key}>
              <div
                className={cn(
                  "flex items-center justify-between gap-2 bg-secondary/40 py-1",
                  compact ? "px-2" : "px-3",
                )}
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </span>
                <span className="text-[11px] text-muted-foreground">{group.events.length}</span>
              </div>
              {group.events.map((event) =>
                compact ? (
                  <CompactEvent
                    key={event.id}
                    event={event}
                    past={group.past || event.timestamp < now - PAST_GRACE_MS}
                  />
                ) : (
                  <WideEvent
                    key={event.id}
                    event={event}
                    past={group.past || event.timestamp < now - PAST_GRACE_MS}
                  />
                ),
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ScopeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function WideHeader() {
  return (
    <div className="grid grid-cols-[64px_44px_84px_minmax(0,1fr)_150px] items-center gap-2 border-b border-border bg-secondary/30 px-3 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">
      <span>Time</span>
      <span>Cur</span>
      <span>Impact</span>
      <span>Event</span>
      <span>Forecast / Previous</span>
    </div>
  );
}

function CompactEvent({ event, past }: { event: ForexFactoryEvent; past: boolean }) {
  const figures = figuresFor(event);
  return (
    <div
      className={cn(
        "flex items-start gap-1.5 border-b border-border/40 px-2 py-1.5",
        past && "opacity-50",
      )}
    >
      <span className="w-10 shrink-0 whitespace-nowrap pt-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
        {formatTime(event.timestamp)}
      </span>
      <span className="w-9 shrink-0 pt-0.5 text-[12px] font-bold text-foreground">
        {event.currency}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] leading-snug text-foreground">{event.event}</p>
        {figures && (
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{figures}</p>
        )}
      </div>
      <span
        className={cn(
          "mt-0.5 shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold",
          IMPACT[event.impact].badge,
        )}
      >
        {IMPACT[event.impact].label}
      </span>
    </div>
  );
}

function WideEvent({ event, past }: { event: ForexFactoryEvent; past: boolean }) {
  const figures = figuresFor(event);
  return (
    <div
      className={cn(
        "grid grid-cols-[64px_44px_84px_minmax(0,1fr)_150px] items-center gap-2 border-b border-border/40 px-3 py-1.5 text-[14px]",
        past && "opacity-55",
      )}
    >
      <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
        {formatTime(event.timestamp)}
      </span>
      <span className="text-[12px] font-bold">{event.currency}</span>
      <span
        className={cn(
          "inline-flex w-fit items-center rounded px-1.5 py-0.5 text-[11px] font-semibold",
          IMPACT[event.impact].badge,
        )}
      >
        {IMPACT[event.impact].label}
      </span>
      <span className="truncate">{event.event}</span>
      <span className="truncate font-mono text-[11px] text-muted-foreground">
        {figures || "-"}
      </span>
    </div>
  );
}
