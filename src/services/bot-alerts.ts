import { safeStorage } from "../lib/safe-storage.ts";
import type {
  BotAlertCancelInput,
  BotAlertInput,
  BotAlertResponse,
  BotAlertResult,
} from "../pages/trading/alerts.ts";

/**
 * Create / cancel real bot alerts through the same-origin proxy.
 *
 * The bot's write API is `/alerts` + `/alerts/cancel`; the Cloudflare Worker
 * proxies those under `<base>api/alerts/*` in production and Vite does the
 * same in development. Production uses a Worker secret. `vite dev` talks to
 * the bot directly, so it accepts the separate write token from local
 * storage under `cracked_alert_api_token` (never the public status token).
 */

const TOKEN_KEY = "cracked_alert_api_token";

interface ErrorPayload {
  error?: string;
}

async function post<T>(action: "create" | "cancel", body: unknown): Promise<T> {
  const token = safeStorage.getItem(TOKEN_KEY) ?? "";
  const query = token ? `?api_token=${encodeURIComponent(token)}` : "";
  const response = await fetch(`${import.meta.env.BASE_URL}api/alerts/${action}${query}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as T & ErrorPayload;
  if (!response.ok) {
    throw new Error(payload.error || `Alert request failed (HTTP ${response.status})`);
  }
  return payload;
}

export async function createBotAlert(input: BotAlertInput): Promise<BotAlertResult> {
  const payload = await post<BotAlertResponse>("create", input);
  if (!payload.alert) throw new Error("Alert response did not include an alert");
  return payload.alert;
}

export async function cancelBotAlert(input: BotAlertCancelInput): Promise<void> {
  try {
    await post("cancel", input);
  } catch (err) {
    // A 404 means it already fired, was cancelled in Telegram, or the line
    // outlived the alert. Cleanup does not need to surface that.
    if (err instanceof Error && /not found|HTTP 404/i.test(err.message)) return;
    throw err;
  }
}
