import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Pencil,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { cn } from "../../lib/utils.ts";
import { safeStorage } from "../../lib/safe-storage.ts";
import {
  countWorkingOrders,
  formatOrderNumber,
  type WorkingOrder,
  type WorkingOrdersPayload,
} from "./crackedAlertCommands.ts";
import { copyText } from "./crackedAlertClipboard.ts";

/**
 * Working orders, read straight from the bot's read-only `GET /orders`.
 *
 * The fetch goes to this origin (`<base>api/alerts/orders`) and the OpenCharts
 * Cloudflare Worker proxies it to the bot's alert-status server, so the bot
 * token never has to be baked into the public bundle. When the Worker has no
 * `ALERT_STATUS_TOKEN` secret, the panel asks for the token once and keeps it
 * in local storage — the same fallback the bot's own page uses.
 */

const TOKEN_KEY = "cracked_alert_status_token";
const REFRESH_MS = 30_000;

type OrdersStatus =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; at: number }
  | { kind: "unauthorized"; message: string }
  | { kind: "error"; message: string };

export interface CrackedAlertOrdersProps {
  /** Only poll while the Orders tab is the visible one. */
  active: boolean;
  onAmendCancel: (order: WorkingOrder, level: number) => void;
  /** Reports the number of working orders for the tab badge. */
  onCountChange?: (count: number) => void;
}

export function CrackedAlertOrders({
  active,
  onAmendCancel,
  onCountChange,
}: CrackedAlertOrdersProps) {
  const [token, setToken] = useState(() => safeStorage.getItem(TOKEN_KEY) ?? "");
  const [draftToken, setDraftToken] = useState("");
  const [status, setStatus] = useState<OrdersStatus>({ kind: "idle" });
  const [payload, setPayload] = useState<WorkingOrdersPayload | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showTokenSetup, setShowTokenSetup] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setStatus((previous) => (previous.kind === "ready" ? previous : { kind: "loading" }));
      try {
        const query = token ? `?token=${encodeURIComponent(token)}` : "";
        const response = await fetch(
          `${import.meta.env.BASE_URL}api/alerts/orders${query}`,
          signal ? { signal, headers: { accept: "application/json" } } : { headers: { accept: "application/json" } },
        );
        const body = (await response.json().catch(() => ({}))) as
          | WorkingOrdersPayload
          | { error?: string };

        if (response.status === 401) {
          setStatus({
            kind: "unauthorized",
            message: "The bot rejected the token. Paste a current one below.",
          });
          setShowTokenSetup(true);
          return;
        }
        if (!response.ok) {
          throw new Error(
            ("error" in body && body.error) || `Orders request failed (HTTP ${response.status}).`,
          );
        }
        if ("error" in body && body.error) throw new Error(body.error);

        setPayload(body as WorkingOrdersPayload);
        setStatus({ kind: "ready", at: Date.now() });
        setShowTokenSetup(false);
      } catch (error) {
        if (signal?.aborted) return;
        setStatus({
          kind: "error",
          message: error instanceof Error ? error.message : "Orders request failed.",
        });
      }
    },
    [token],
  );

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    // Deferred one tick so the effect body does not set state synchronously.
    const kickoff = window.setTimeout(() => void load(controller.signal), 0);
    const timer = window.setInterval(() => void load(controller.signal), REFRESH_MS);
    return () => {
      controller.abort();
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
    };
  }, [active, load]);

  useEffect(() => {
    onCountChange?.(countWorkingOrders(payload));
  }, [payload, onCountChange]);

  useEffect(() => {
    if (!copiedId) return;
    const timer = window.setTimeout(() => setCopiedId(null), 1600);
    return () => window.clearTimeout(timer);
  }, [copiedId]);

  const saveToken = () => {
    const next = draftToken.trim();
    if (!next) return;
    safeStorage.setItem(TOKEN_KEY, next);
    setToken(next);
    setDraftToken("");
    setShowTokenSetup(false);
  };

  const forgetToken = () => {
    safeStorage.removeItem(TOKEN_KEY);
    setToken("");
    setStatus({ kind: "loading" });
    setShowTokenSetup(false);
  };

  const copyId = (id: number | string) => {
    void copyText(String(id)).then((copied) => {
      if (copied) setCopiedId(String(id));
    });
  };

  const loading = status.kind === "loading";
  const lastUpdated = status.kind === "ready" ? new Date(status.at).toLocaleTimeString() : null;
  const accounts = payload ? Object.entries(payload.accounts) : [];
  const total = countWorkingOrders(payload);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-2.5 py-2">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold text-foreground">Working orders</div>
          <div className="mt-0.5 truncate text-[9px] text-muted-foreground">
            {status.kind === "loading" && "Loading…"}
            {status.kind === "ready" &&
              `${total} open · updated ${lastUpdated} · auto 30s`}
            {status.kind === "idle" && "Open the tab to load"}
            {status.kind === "error" && status.message}
            {status.kind === "unauthorized" && "Token required"}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {token ? (
            <button
              type="button"
              onClick={forgetToken}
              title="Forget the saved token"
              aria-label="Forget the saved token"
              className="rounded p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <KeyRound className="h-3 w-3" />
            </button>
          ) : (
            (status.kind === "unauthorized" || status.kind === "error") && (
              <button
                type="button"
                onClick={() => setShowTokenSetup((value) => !value)}
                title="Set the alert-status token"
                aria-label="Set the alert-status token"
                className="rounded p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <KeyRound className="h-3 w-3" />
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => void load()}
            title="Refresh working orders"
            aria-label="Refresh working orders"
            className="rounded p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 space-y-2 overflow-y-auto p-2.5">
        {(status.kind === "unauthorized" || showTokenSetup) && (
          <div className="space-y-1.5 rounded-md border border-warning/30 bg-warning/10 p-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-warning">
              <KeyRound className="h-3 w-3" />
              Alert-status token
            </div>
            <p className="text-[9px] leading-relaxed text-muted-foreground">
              {status.kind === "unauthorized"
                ? status.message
                : "Only needed when the Worker has no ALERT_STATUS_TOKEN secret. The bot's page shows it."}
            </p>
            <input
              type="password"
              value={draftToken}
              onChange={(event) => setDraftToken(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") saveToken();
              }}
              placeholder="Paste token…"
              aria-label="Alert-status token"
              autoComplete="off"
              className="h-7 w-full px-2 py-0 text-[11px] font-mono"
            />
            <div className="flex gap-1">
              <button
                type="button"
                onClick={saveToken}
                disabled={!draftToken.trim()}
                className="h-6 flex-1 rounded bg-warning/20 text-[10px] font-semibold text-warning transition-colors hover:bg-warning/30 disabled:opacity-40"
              >
                Save token
              </button>
              <button
                type="button"
                onClick={() => setShowTokenSetup(false)}
                className="h-6 rounded px-2 text-[10px] text-muted-foreground hover:bg-secondary"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {status.kind === "error" && (
          <div className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/10 p-2">
            <p className="text-[10px] leading-relaxed text-destructive">{status.message}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="h-6 rounded bg-destructive/20 px-2 text-[10px] font-semibold text-destructive hover:bg-destructive/30"
            >
              Try again
            </button>
          </div>
        )}

        {status.kind === "ready" && accounts.length === 0 && (
          <p className="text-[10px] text-muted-foreground">No accounts configured on the bot.</p>
        )}

        {accounts.map(([name, account]) => (
          <div key={name} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10px] font-semibold text-foreground">{name}</span>
              <span className="text-[9px] text-muted-foreground">
                {account.orders.length === 0
                  ? "none"
                  : `${account.orders.length} working`}
              </span>
            </div>

            {account.error && (
              <p className="rounded border border-destructive/25 bg-destructive/10 px-1.5 py-1 text-[9px] text-destructive">
                {account.error}
              </p>
            )}

            {account.orders.length === 0 && !account.error && (
              <p className="rounded border border-dashed border-border px-2 py-2 text-[9px] text-muted-foreground">
                No working orders.
              </p>
            )}

            {account.orders.map((order) => (
              <OrderCard
                key={`${name}-${order.id}`}
                order={order}
                copied={copiedId === String(order.id)}
                onCopyId={() => copyId(order.id)}
                onAmend={() => {
                  if (order.cancel_level == null) return;
                  onAmendCancel(order, order.cancel_level);
                }}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="shrink-0 border-t border-border px-2.5 py-1.5">
        <p className="flex items-start gap-1.5 text-[9px] leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-px h-3 w-3 shrink-0 text-primary" />
          Read-only. Placing, amending and cancelling stay in Telegram.
        </p>
      </div>
    </div>
  );
}

function OrderCard({
  order,
  copied,
  onCopyId,
  onAmend,
}: {
  order: WorkingOrder;
  copied: boolean;
  onCopyId: () => void;
  onAmend: () => void;
}) {
  const hasCancel = order.cancel_level != null;
  return (
    <div className="rounded-md border border-border bg-secondary/35 p-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] font-semibold">
          <span className={order.side === "SELL" ? "text-sell" : "text-buy"}>
            {order.side ?? "?"}
          </span>{" "}
          {order.symbol ?? "?"}
        </span>
        <span className="font-mono text-[10px] tabular-nums text-foreground">
          {formatOrderNumber(order.volume)}
        </span>
      </div>

      <div className="mt-1 font-mono text-[11px] tabular-nums text-foreground">
        @ {formatOrderNumber(order.price)}
      </div>

      <div className="mt-0.5 font-mono text-[9px] tabular-nums text-muted-foreground">
        SL {formatOrderNumber(order.sl)} · TP {formatOrderNumber(order.tp)} · #{order.id}
      </div>

      {order.extra && (
        <div className="mt-0.5 break-words text-[9px] text-muted-foreground">{order.extra}</div>
      )}

      {hasCancel && (
        <div className="mt-1 inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 text-[9px] font-medium text-warning">
          cancel {formatOrderNumber(order.cancel_level)}
        </div>
      )}

      <div className="mt-1.5 flex gap-1">
        <button
          type="button"
          onClick={onCopyId}
          className="flex h-6 flex-1 items-center justify-center gap-1 rounded border border-border text-[9px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          {copied ? <Check className="h-2.5 w-2.5 text-primary" /> : <Copy className="h-2.5 w-2.5" />}
          {copied ? "Copied" : "Copy id"}
        </button>
        {hasCancel && (
          <button
            type="button"
            onClick={onAmend}
            className="flex h-6 flex-1 items-center justify-center gap-1 rounded border border-[#6d28d9]/40 bg-[#6d28d9]/15 text-[9px] font-medium text-[#8b5cf6] transition-colors hover:bg-[#6d28d9]/25"
          >
            <Pencil className="h-2.5 w-2.5" />
            Amend
          </button>
        )}
      </div>
    </div>
  );
}

