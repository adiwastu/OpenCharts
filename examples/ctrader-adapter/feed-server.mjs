#!/usr/bin/env node
/**
 * Local, read-only cTrader price bridge for OpenCharts.
 *
 *   npm run feed:ctrader              real prices; needs credentials (below)
 *   npm run feed:ctrader -- --mock    simulated prices; needs nothing
 *
 * Why a separate process: a cTrader access token can place orders, and
 * anything in a `VITE_` variable is compiled into the public browser bundle.
 * So the token stays here, on this machine, and the browser is handed prices
 * only. This process cannot trade even if asked: UPLINK_ALLOWED in
 * feed-core.ts lists every frame it will ever send, and a test holds it to
 * that.
 *
 * It listens on loopback only (default http://127.0.0.1:3000), which is where
 * the dev server's existing `/api` proxy already points, and answers:
 *
 *   GET  /api/ctrader/stream      server-sent events: status and tick
 *   GET  /api/ctrader/symbols     { symbols: [{ name, description, digits }] }
 *   GET  /api/ctrader/candles     ?symbol=XAUUSD&timeframe=15m&limit=&fromMs=&toMs=
 *   POST /api/ctrader/subscribe   { symbols: ["EURUSD"] } -> { watched: [...] }
 *   GET  /api/ctrader/health      state, counts and uptime
 *
 * Credentials come from the environment or a JSON file — never a `VITE_`
 * variable, never a file git tracks:
 *
 *   examples/ctrader-adapter/ctrader-credentials.json   read by default, if present
 *   CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET             the Open API app's credentials
 *   CTRADER_ACCESS_TOKEN                                a current access token
 *   CTRADER_CREDENTIALS_FILE=path.json                  or all three in another file
 *
 * Environment variables win over the file, field by field.
 *
 * A refresh token is not wanted. This bridge never refreshes one: cTrader's
 * are single-use, and another process — a trading bot, say — depends on its own.
 *
 * Other settings:
 *   CTRADER_ACCOUNT_ID   account to read prices through
 *                        (default: the first demo account the token reaches)
 *   CTRADER_ALLOW_LIVE   "1" to permit a live account at all
 *   CTRADER_SYMBOLS      comma-separated names to limit the symbol list
 *   CTRADER_PRIORITY     comma-separated names to list first
 *   CTRADER_PORT         default 3000
 *   CTRADER_ALIGN_BARS   "0" to hand the terminal cTrader's raw bar times
 *
 * Needs Node 22+ for its built-in WebSocket, and tsx (a dev dependency).
 */

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { FeedHub, PERIODS, UPLINK_HOSTS } from "./feed-core.ts";
import { createMockGateway, MOCK_CREDENTIALS } from "./feed-mock.ts";

const BASE = "/api/ctrader";
const DEFAULT_PRIORITY = "XAUUSD,EURUSD,GBPUSD,USDJPY";
const DEFAULT_PORT = 3000;
const MAX_BODY_BYTES = 64 * 1024;
const KEEPALIVE_MS = 15_000;
/** Read instead of asking for environment variables, when it exists. Git-ignored. */
const DEFAULT_CREDENTIALS_FILE = fileURLToPath(new URL("./ctrader-credentials.json", import.meta.url));

/** Only the dev server's own pages, or a tool with no origin at all. */
const LOOPBACK_ORIGIN = /^[a-z]+:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

// ── command line and environment ────────────────────────────────────────────

function parseArgs(argv) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const equals = arg.indexOf("=");
    if (equals === -1) {
      const next = argv[i + 1];
      flags.set(arg.slice(2), next && !next.startsWith("--") ? (i += 1, next) : "true");
    } else {
      flags.set(arg.slice(2, equals), arg.slice(equals + 1));
    }
  }
  return flags;
}

const split = (value) =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

function numberOrNull(value) {
  if (value === undefined || value === null || String(value).trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

const args = parseArgs(process.argv.slice(2));
const mock = args.has("mock");
const port = numberOrNull(args.get("port") ?? process.env.CTRADER_PORT) ?? DEFAULT_PORT;
const env = process.env;

const HELP = `
  OpenCharts — cTrader price bridge (market data only)

  Usage: npm run feed:ctrader -- [--mock] [--port 3000] [--symbols XAUUSD,EURUSD]

    --mock        simulated prices from an in-process fake of the gateway;
                  needs no credentials and sends nothing over the network
    --port        loopback port to listen on (default ${DEFAULT_PORT})
    --symbols     limit the symbol list to these names

  Credentials for real prices come from CTRADER_CLIENT_ID,
  CTRADER_CLIENT_SECRET and CTRADER_ACCESS_TOKEN, or from the JSON file named
  by CTRADER_CREDENTIALS_FILE. Never from a VITE_ variable: those are public.

  See examples/ctrader-adapter/README.md for the full list of settings.
`;

if (args.has("help") || args.has("h")) {
  console.log(HELP);
  process.exit(0);
}

if (!mock && typeof globalThis.WebSocket === "undefined") {
  console.error("[ctrader-feed] Node 22 or newer is needed for the built-in WebSocket.");
  process.exit(1);
}

// ── credentials ─────────────────────────────────────────────────────────────

let warnedAboutRefreshToken = false;

/** The credentials file, if there is one. Read afresh on every attempt, so a corrected token is picked up. */
function credentialFile() {
  const named = env.CTRADER_CREDENTIALS_FILE;
  const path = named || DEFAULT_CREDENTIALS_FILE;
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    // The default file is optional; one that was named is not.
    if (!named && error.code === "ENOENT") return { path: null, values: {} };
    throw new Error(`could not read ${path}: ${error.message}`);
  }
  const values = JSON.parse(text);
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error(`${path} does not hold a JSON object`);
  }
  if (!warnedAboutRefreshToken && typeof values.refreshToken === "string") {
    warnedAboutRefreshToken = true;
    console.log(
      `[ctrader-feed] ${path} has a refreshToken; it is ignored — this bridge never refreshes a token.`,
    );
  }
  return { path, values };
}

function getCredentials() {
  const { values: file } = credentialFile();
  return {
    clientId: env.CTRADER_CLIENT_ID ?? file.clientId ?? "",
    clientSecret: env.CTRADER_CLIENT_SECRET ?? file.clientSecret ?? "",
    accessToken: env.CTRADER_ACCESS_TOKEN ?? file.accessToken ?? "",
    accountId: numberOrNull(env.CTRADER_ACCOUNT_ID ?? file.accountId),
  };
}

// ── the bridge ──────────────────────────────────────────────────────────────

const log = (line) => console.log(`[ctrader-feed] ${line}`);

/** Present Node's WebSocket the way the hub expects: plain strings in, plain strings out. */
function adapt(ws) {
  const forward = (handler, unwrap) => (handler ? (event) => handler(unwrap(event)) : null);
  return {
    send(data) {
      if (ws.readyState !== 1) throw new Error("the cTrader socket is not open");
      ws.send(data);
    },
    close: () => ws.close(),
    set onopen(handler) {
      ws.onopen = forward(handler, () => undefined);
    },
    set onmessage(handler) {
      ws.onmessage = forward(handler, (event) => String(event.data));
    },
    set onclose(handler) {
      ws.onclose = forward(handler, () => undefined);
    },
    set onerror(handler) {
      ws.onerror = forward(handler, (event) =>
        [event?.message, event?.error?.message ?? event?.error].filter(Boolean).join(": ") || "unknown error",
      );
    },
  };
}

const gateway = mock ? createMockGateway({ tickIntervalMs: 200 }) : null;

const hub = new FeedHub({
  getCredentials: mock ? () => ({ ...MOCK_CREDENTIALS }) : getCredentials,
  openUplink: gateway ? gateway.connect : (host) => adapt(new WebSocket(UPLINK_HOSTS[host])),
  symbols: split(args.get("symbols") ?? env.CTRADER_SYMBOLS),
  priority: split(args.get("priority") ?? env.CTRADER_PRIORITY ?? DEFAULT_PRIORITY),
  allowLive: env.CTRADER_ALLOW_LIVE === "1",
  alignBars: env.CTRADER_ALIGN_BARS !== "0",
  environmentLabel: mock ? "mock" : undefined,
  log,
});

// ── HTTP ────────────────────────────────────────────────────────────────────

const startedAt = Date.now();

/** CORS is only ever answered for loopback pages, which the origin check below already enforces. */
function cors(req) {
  const origin = req.headers.origin;
  if (origin === undefined) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

function sendJson(req, res, status, body) {
  if (res.headersSent) {
    // A response was already under way; the status cannot be changed now.
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    ...cors(req),
  });
  res.end(text);
}

const fail = (req, res, status, error) => sendJson(req, res, status, { error });

/** A page on another site must not be able to read prices through this process. */
function originAllowed(req) {
  const origin = req.headers.origin;
  return origin === undefined || LOOPBACK_ORIGIN.test(origin);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** What the browser is told about the link. Never more than status and counts. */
function stream(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    ...cors(req),
  });
  res.write("retry: 2000\n\n");
  const push = (event) => {
    if (res.writableEnded) return;
    try {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch {
      // The browser is already gone; its close event ends this stream.
    }
  };
  push(hub.status);
  const off = hub.onEvent(push);
  // A comment line: it keeps proxies from idling the stream closed without
  // reaching the terminal.
  const keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(": keep-alive\n\n");
  }, KEEPALIVE_MS);
  req.on("close", () => {
    clearInterval(keepAlive);
    off();
  });
}

function optionalNumber(params, name) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) throw new Error(`"${name}" must be a number`);
  return parsed;
}

async function handle(req, res) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const route = `${req.method ?? "GET"} ${url.pathname}`;

  try {
    if (!originAllowed(req)) {
      req.resume();
      return fail(req, res, 403, "This bridge only serves pages on this machine.");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors(req));
      return res.end();
    }
    if (route === `GET ${BASE}/stream`) return stream(req, res);

    if (route === `GET ${BASE}/health`) {
      return sendJson(req, res, 200, {
        ok: hub.snapshot().state === "connected",
        mock,
        ...hub.snapshot(),
        uptimeSec: Math.round((Date.now() - startedAt) / 1_000),
      });
    }
    if (url.pathname === BASE || url.pathname === "/") {
      return sendJson(req, res, 200, {
        name: "OpenCharts cTrader price bridge",
        note: "Market data only: this bridge cannot place, change or close orders.",
        endpoints: [
          "GET /api/ctrader/stream",
          "GET /api/ctrader/symbols",
          "GET /api/ctrader/candles?symbol=&timeframe=&limit=&fromMs=&toMs=",
          "POST /api/ctrader/subscribe",
          "GET /api/ctrader/health",
        ],
      });
    }
    if (route === `GET ${BASE}/symbols`) {
      return sendJson(req, res, 200, { symbols: await hub.symbols() });
    }
    if (route === `GET ${BASE}/candles`) {
      const symbol = url.searchParams.get("symbol")?.trim() ?? "";
      const timeframe = url.searchParams.get("timeframe") ?? "";
      if (symbol === "") return fail(req, res, 400, '"symbol" is required');
      if (!Object.hasOwn(PERIODS, timeframe)) {
        return fail(req, res, 400, `"timeframe" must be one of ${Object.keys(PERIODS).join(", ")}`);
      }
      const limit = optionalNumber(url.searchParams, "limit");
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
        return fail(req, res, 400, '"limit" must be a positive whole number');
      }
      return sendJson(req, res, 200, {
        candles: await hub.candles({
          symbol,
          timeframe,
          limit,
          fromMs: optionalNumber(url.searchParams, "fromMs"),
          toMs: optionalNumber(url.searchParams, "toMs"),
        }),
      });
    }
    if (route === `POST ${BASE}/subscribe`) {
      let body;
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch (error) {
        return fail(req, res, 400, `body is not JSON: ${error.message}`);
      }
      const symbols = Array.isArray(body?.symbols) ? body.symbols.filter((s) => typeof s === "string") : [];
      return sendJson(req, res, 200, { watched: await hub.watch(symbols) });
    }
    if (url.pathname.startsWith(BASE)) {
      return fail(req, res, 404, `No such endpoint: ${url.pathname}`);
    }
    return fail(req, res, 404, "Not found");
  } catch (error) {
    // The hub's messages are written for the browser and never carry credentials.
    return fail(req, res, 503, error instanceof Error ? error.message : String(error));
  }
}

// ── startup ─────────────────────────────────────────────────────────────────

const servers = [];
let announced = false;

for (const host of ["127.0.0.1", "::1"]) {
  const server = createServer(handle);
  server.on("error", (error) => {
    // No IPv6 loopback on this machine is fine; 127.0.0.1 is the one that matters.
    if (host === "::1" && (error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT")) return;
    console.error(
      error.code === "EADDRINUSE"
        ? `[ctrader-feed] port ${port} is already in use — is another bridge running?`
        : `[ctrader-feed] ${error.message}`,
    );
    process.exit(1);
  });
  server.listen(port, host, () => {
    if (announced) return;
    announced = true;
    console.log("");
    console.log("  OpenCharts — cTrader price bridge (market data only)");
    console.log(`  listening  http://${host}:${port}  (loopback only)`);
    console.log(`  mode       ${mock ? "MOCK — simulated prices, not market data" : "cTrader Open API"}`);
    if (!mock) {
      const have = (value) => (String(value ?? "").trim() ? "set" : "MISSING");
      let creds;
      let source = "none";
      try {
        creds = getCredentials();
        const { path } = credentialFile();
        source = path ? `file ${path}` : env.CTRADER_CLIENT_ID ? "environment" : "none";
      } catch (error) {
        creds = null;
        console.log(`  credentials could not be read: ${error.message}`);
      }
      if (creds) {
        console.log(`  source     ${source}`);
        console.log(
          `  client id  ${have(creds.clientId)}   secret ${have(creds.clientSecret)}   access token ${have(creds.accessToken)}`,
        );
      }
      if (
        creds === null ||
        [creds.clientId, creds.clientSecret, creds.accessToken].some((value) => !String(value ?? "").trim())
      ) {
        console.log("");
        console.log("  No usable credentials yet. See examples/ctrader-adapter/README.md, or run with --mock.");
      }
    }
    console.log(`  terminal   VITE_ADAPTER=ctrader npm run dev   (in another terminal)`);
    console.log("");
  });
  servers.push(server);
}

hub.start();

function shutdown() {
  console.log("\n[ctrader-feed] stopping");
  hub.stop();
  for (const server of servers) server.close();
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
