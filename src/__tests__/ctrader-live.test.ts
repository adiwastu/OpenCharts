import { afterAll, describe, it } from "vitest";
import { runAdapterConformance } from "@/adapter/conformance";
import type { OpenChartsAdapter } from "@/adapter/types";
import {
  createCTraderAdapter,
  type EventSourceLike,
} from "../../examples/ctrader-adapter/ctrader-adapter";

/**
 * Just enough of EventSource for Node, which has none: it reads the bridge's
 * stream over fetch and hands each event's data to `onmessage`. Used only
 * here, so the live run below can check ticks as well as history.
 */
class NodeEventSource implements EventSourceLike {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  private closed = false;

  constructor(url: string) {
    fetch(url, { headers: { Accept: "text/event-stream" } })
      .then(async (response) => {
        if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
        this.readyState = 1;
        this.onopen?.();

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffered = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffered += decoder.decode(value, { stream: true });
          for (let end = buffered.indexOf("\n\n"); end !== -1; end = buffered.indexOf("\n\n")) {
            const frame = buffered.slice(0, end);
            buffered = buffered.slice(end + 2);
            const data = frame
              .split("\n")
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5).trim())
              .join("\n");
            if (data && this.readyState === 1) this.onmessage?.({ data });
          }
        }
        throw new Error("the stream ended");
      })
      .catch(() => {
        if (this.closed) return;
        this.readyState = 2;
        this.onerror?.();
      });
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
}

/**
 * Runs the conformance suite against a running bridge (`npm run feed:ctrader`),
 * which means against real cTrader data.
 *
 * Opt-in (`OC_LIVE_TESTS=1 npm run test -- ctrader-live`), like the Binance
 * run, so CI never fails on a missing token or a closed market.
 *
 * Trading checks stay off: the adapter has no trading gateway to test.
 */
if (import.meta.env?.OC_LIVE_TESTS === "1" || import.meta.env?.VITE_LIVE_TESTS === "1") {
  let created: OpenChartsAdapter | undefined;
  afterAll(() => created?.marketData.disconnect?.());

  runAdapterConformance(
    "ctrader (live)",
    () => {
      created ??= createCTraderAdapter({
        baseUrl: "http://127.0.0.1:3000",
        eventSourceFactory: (url) => new NodeEventSource(url),
      });
      return created;
    },
    {
      symbol: "XAUUSD",
      timeframe: "1m",
      tickTimeoutMs: 15_000,
      allowTrading: false,
    },
  );
} else {
  describe("adapter conformance: ctrader (live)", () => {
    it.skip("set OC_LIVE_TESTS=1 and start the bridge to run against real data", () => {});
  });
}
