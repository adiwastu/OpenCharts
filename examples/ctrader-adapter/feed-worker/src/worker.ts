/**
 * OpenCharts on Cloudflare Workers — the public copy of the terminal at
 * https://misc.saltmarshaudio.com/opencharts/, and under /api/ctrader/* the
 * same read-only price API the local bridge serves.
 *
 * The router worker (A:\dev\misc-router) owns the hostname and dispatches both
 * prefixes here. The page is the Vite build in dist/, served under its prefix;
 * prices come from a singleton Durable Object that holds the one cTrader
 * session and fans it out to every open terminal. The cTrader credentials are
 * Worker secrets — push-secrets.mjs copies them from the git-ignored file.
 *
 * Read-only by construction: the object speaks to cTrader through the same
 * FeedHub the local bridge uses, whose frame allowlist has no order, amend,
 * cancel, close, logout or token-refresh message, and the adapter ships no
 * trading gateway, so the page is a read-only chart.
 */

import { FEED_DO_NAME } from "./feed-do.ts";

export { CTraderFeed } from "./feed-do.ts";
export { DrawingStore } from "./drawing-store.ts";

export interface WorkerEnv {
  /** The singleton holding the cTrader session. */
  readonly FEED: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  /** Per-account drawing storage (Adi / Raven). */
  readonly DRAWINGS: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  /** The built terminal (dist/). */
  readonly ASSETS: { fetch(request: Request): Promise<Response> };
  /** Read-only order feed of the Cracked Alert bot (see /api/alerts/orders). */
  readonly ALERT_STATUS_URL?: string;
  /** Optional bot token, kept server-side so the public bundle never carries it. */
  readonly ALERT_STATUS_TOKEN?: string;
  /** Write token for the bot alert create/cancel API (never public). */
  readonly ALERT_API_TOKEN?: string;
}

const APP_PREFIX = "/opencharts";
const ALERT_ORDERS_PATH = `${APP_PREFIX}/api/alerts/orders`;
const ALERT_CREATE_PATH = `${APP_PREFIX}/api/alerts/create`;
const ALERT_CANCEL_PATH = `${APP_PREFIX}/api/alerts/cancel`;
const DRAWING_TEMPLATES_PREFIX = `${APP_PREFIX}/api/drawing-templates/`;
const DEFAULT_ALERT_STATUS_URL = "https://alert.hotland3x3.my.id";
const FOREXFACTORY_NEWS_PATH = `${APP_PREFIX}/api/news/forexfactory`;
// The feed rate-limits Cloudflare egress; the VPS Caddy site proxies it and
// the Worker caches the response for 15 minutes.
const FOREXFACTORY_NEWS_URL = "https://alert.hotland3x3.my.id/news/forexfactory";
const FOREXFACTORY_NEWS_TTL_SECONDS = 900;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/**
 * Proxy for the Cracked Alert panel's working-orders tab.
 *
 * The browser calls this same-origin route (no CORS, no CSP loosening); the
 * Worker forwards the request to the bot's read-only `GET /orders`. The token
 * is a Worker secret when configured; otherwise the panel can supply one from
 * local storage, which is the same fallback the bot's own page uses.
 */
async function proxyAlertOrders(request: Request, env: WorkerEnv): Promise<Response> {
  const token =
    new URL(request.url).searchParams.get("token")?.trim() ||
    env.ALERT_STATUS_TOKEN?.trim() ||
    "";
  if (!token) {
    return json({ error: "alert-status token is not configured" }, 503);
  }

  const target = new URL("/orders", env.ALERT_STATUS_URL?.trim() || DEFAULT_ALERT_STATUS_URL);
  target.searchParams.set("token", token);

  try {
    const upstream = await fetch(target.toString(), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return json({ error: "alert bot unreachable" }, 502);
  }
}

/**
 * Proxy for creating and cancelling real bot alerts from the chart.
 *
 * The write token is a Worker secret and never reaches the browser. It is
 * deliberately separate from ALERT_STATUS_TOKEN, which the public bot page
 * stamps into its HTML and which therefore must not be able to write.
 */
async function proxyAlertWrite(
  request: Request,
  env: WorkerEnv,
  upstreamPath: string,
): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "method not allowed" }, 405);
  }
  const token = env.ALERT_API_TOKEN?.trim() || "";
  if (!token) {
    return json({ error: "alert API token is not configured" }, 503);
  }

  const body = await request.text();
  if (!body || body.length > 16_384) {
    return json({ error: "invalid request body" }, 400);
  }

  const target = new URL(
    upstreamPath,
    env.ALERT_STATUS_URL?.trim() || DEFAULT_ALERT_STATUS_URL,
  );
  try {
    const upstream = await fetch(target.toString(), {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-alert-api-token": token,
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return json({ error: "alert bot unreachable" }, 502);
  }
}

/**
 * ForexFactory's public weekly calendar, proxied same-origin.
 *
 * The feed has no CORS headers, so the News tab cannot fetch it directly. The
 * VPS Caddy site proxies the feed (Cloudflare egress gets rate-limited), and
 * this Worker caches the result for fifteen minutes. The weekly calendar does
 * not need a request per page load.
 */
async function proxyForexFactoryNews(): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(FOREXFACTORY_NEWS_URL, { method: "GET" });
  const cached = await cache.match(cacheKey).catch(() => undefined);
  if (cached) return cached;

  try {
    const upstream = await fetch(FOREXFACTORY_NEWS_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!upstream.ok) {
      console.warn("ForexFactory feed returned HTTP", upstream.status);
      return json({ error: "ForexFactory feed unavailable" }, 502);
    }
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) {
      return json({ error: "ForexFactory feed returned an unexpected response" }, 502);
    }
    const response = new Response(await upstream.text(), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `public, max-age=${FOREXFACTORY_NEWS_TTL_SECONDS}`,
      },
    });
    await cache.put(cacheKey, response.clone()).catch(() => undefined);
    return response;
  } catch {
    return json({ error: "ForexFactory feed unreachable" }, 502);
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === FOREXFACTORY_NEWS_PATH) {
      return proxyForexFactoryNews();
    }

    if (pathname === ALERT_CREATE_PATH) {
      return proxyAlertWrite(request, env, "/alerts");
    }

    if (pathname === ALERT_CANCEL_PATH) {
      return proxyAlertWrite(request, env, "/alerts/cancel");
    }

    if (pathname === ALERT_ORDERS_PATH) {
      return proxyAlertOrders(request, env);
    }

    if (pathname === "/api/ctrader" || pathname.startsWith("/api/ctrader/")) {
      return env.FEED.getByName(FEED_DO_NAME).fetch(request);
    }

    if (pathname.startsWith(DRAWING_TEMPLATES_PREFIX)) {
      const rest = pathname.slice(DRAWING_TEMPLATES_PREFIX.length).split("/");
      let account = "";
      try {
        account = decodeURIComponent(rest[0] ?? "");
      } catch {
        return json({ error: "bad template path" }, 400);
      }
      if (rest.length !== 1 || (account !== "adi" && account !== "raven")) {
        return json({ error: "unknown drawing account" }, 400);
      }
      const target = new URL(request.url);
      target.pathname = "/__drawing_templates__";
      return env.DRAWINGS.getByName(account).fetch(new Request(target, request));
    }

    const drawingsPrefix = `${APP_PREFIX}/api/drawings/`;
    if (pathname.startsWith(drawingsPrefix)) {
      const rest = pathname.slice(drawingsPrefix.length).split("/");
      let account = "";
      let symbol = "";
      try {
        account = decodeURIComponent(rest[0] ?? "");
        symbol = decodeURIComponent(rest[1] ?? "");
      } catch {
        return json({ error: "bad drawing path" }, 400);
      }
      if ((account !== "adi" && account !== "raven") || !symbol) {
        return json({ error: "unknown drawing account" }, 400);
      }
      return env.DRAWINGS.getByName(account).fetch(request);
    }

    if (pathname === APP_PREFIX) {
      return Response.redirect(new URL(`${APP_PREFIX}/`, request.url).toString(), 301);
    }
    if (pathname.startsWith(`${APP_PREFIX}/`)) {
      const target = new URL(request.url);
      const path = pathname.slice(APP_PREFIX.length) || "/";
      target.pathname = path;
      const asset = await env.ASSETS.fetch(new Request(target, request));
      if (asset.status !== 404) return asset;
      // The terminal is a single view: any other path under the prefix gets the page.
      target.pathname = "/index.html";
      return env.ASSETS.fetch(new Request(target, request));
    }

    return new Response("Not found", { status: 404 });
  },
};
