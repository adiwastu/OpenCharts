import { describe, expect, it } from "vitest";
import {
  candlesQueryError,
  credentialsFromEnv,
  stripAppPrefix,
} from "../../examples/ctrader-adapter/feed-worker/src/feed-do.ts";

/**
 * The deployed terminal (examples/ctrader-adapter/feed-worker) serves the app
 * under /opencharts/ on misc.saltmarshaudio.com and runs the price feed in a
 * Durable Object. These cover its pure pieces: the asset-prefix mapping, the
 * secret-to-credentials mapping and the candles query validation, which must
 * match what the local bridge accepts.
 */

describe("stripAppPrefix", () => {
  it("maps the page prefix onto the asset root", () => {
    expect(stripAppPrefix("/opencharts")).toBe("/");
    expect(stripAppPrefix("/opencharts/")).toBe("/");
    expect(stripAppPrefix("/opencharts/assets/index-abc.js")).toBe("/assets/index-abc.js");
    expect(stripAppPrefix("/opencharts/vite.svg")).toBe("/vite.svg");
  });

  it("rejects paths that only start with the prefix", () => {
    expect(stripAppPrefix("/openchartsfoo")).toBeNull();
    expect(stripAppPrefix("/")).toBeNull();
    expect(stripAppPrefix("/api/ctrader/stream")).toBeNull();
  });
});

describe("credentialsFromEnv", () => {
  it("maps the three secrets", () => {
    const creds = credentialsFromEnv({
      CTRADER_CLIENT_ID: "id",
      CTRADER_CLIENT_SECRET: "secret",
      CTRADER_ACCESS_TOKEN: "token",
    });
    expect(creds).toEqual({ clientId: "id", clientSecret: "secret", accessToken: "token", accountId: undefined });
  });

  it("takes a numeric account id, and ignores a broken one", () => {
    expect(credentialsFromEnv({ CTRADER_ACCOUNT_ID: "90000001" }).accountId).toBe(90000001);
    expect(credentialsFromEnv({ CTRADER_ACCOUNT_ID: "live-one" }).accountId).toBeUndefined();
    expect(credentialsFromEnv({ CTRADER_ACCOUNT_ID: "-5" }).accountId).toBeUndefined();
    expect(credentialsFromEnv({}).accountId).toBeUndefined();
  });

  it("leaves credentials empty when the secrets are missing, which the hub reports as refused", () => {
    const creds = credentialsFromEnv({});
    expect(creds.clientId).toBe("");
    expect(creds.clientSecret).toBe("");
    expect(creds.accessToken).toBe("");
  });
});

describe("candlesQueryError", () => {
  const ok = { symbol: "XAUUSD", timeframe: "15m" };

  it("accepts the queries the adapter builds", () => {
    const params = (extra: Record<string, string> = {}): URLSearchParams =>
      new URLSearchParams({ ...ok, ...extra });
    expect(candlesQueryError(params())).toBeNull();
    expect(candlesQueryError(params({ limit: "300" }))).toBeNull();
    expect(candlesQueryError(params({ limit: "1", fromMs: "1700000000000", toMs: "1700003600000" }))).toBeNull();
  });

  it("rejects what the local bridge rejects", () => {
    expect(candlesQueryError(new URLSearchParams({ timeframe: "15m" }))).toBe('"symbol" is required');
    expect(candlesQueryError(new URLSearchParams({ symbol: "XAUUSD", timeframe: "2h" }))).toMatch(/timeframe/);
    expect(candlesQueryError(new URLSearchParams({ ...ok, limit: "0" }))).toMatch(/limit/);
    expect(candlesQueryError(new URLSearchParams({ ...ok, limit: "2.5" }))).toMatch(/limit/);
    expect(candlesQueryError(new URLSearchParams({ ...ok, fromMs: "yesterday" }))).toMatch(/fromMs/);
    expect(candlesQueryError(new URLSearchParams({ ...ok, toMs: "" }))).toBeNull();
  });
});
