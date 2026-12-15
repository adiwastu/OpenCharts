import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelBotAlert, createBotAlert } from "../services/bot-alerts.ts";

describe("bot alert service", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    localStorage.clear();
  });

  it("posts the alert and returns the bot's alert", async () => {
    localStorage.setItem("cracked_alert_api_token", "tok");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, alert: { id: "ABCD" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock;

    const alert = await createBotAlert({
      kind: "candle",
      symbol: "XAUUSD",
      target: 2450,
      direction: "above",
      timeframe: "M15",
      note: "test",
    });

    expect(alert.id).toBe("ABCD");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/alerts/create?api_token=tok");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({
      kind: "candle",
      symbol: "XAUUSD",
      target: 2450,
      direction: "above",
      timeframe: "M15",
    });
  });

  it("surfaces the bot's error message", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "candles unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(
      createBotAlert({ kind: "price", symbol: "XAUUSD", target: 2450 }),
    ).rejects.toThrow("candles unavailable");
  });

  it("treats an already-gone alert as cancelled", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "alert not found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(cancelBotAlert({ kind: "price", id: "ABCD" })).resolves.toBeUndefined();
  });
});
