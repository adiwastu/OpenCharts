import { lazy, Suspense, useEffect, useState } from "react";
import { createDemoAdapter } from "./adapter/demo.ts";
import { OpenChartsProvider } from "./adapter/provider.tsx";
import type { OpenChartsAdapter } from "./adapter/types.ts";
import { chooseAdapter } from "./adapterChoice.ts";
import { Terminal } from "./terminal/Terminal.tsx";

/**
 * The hosted app's root.
 *
 * Deliberately what an integrator would write: install an adapter, render the
 * terminal. Everything else — query cache, market-data stream, notifications,
 * error boundary — comes from `<OpenChartsProvider>`.
 *
 * Which backend runs is chosen at build time:
 *  - `VITE_ADAPTER=hyperliquid`, or no `VITE_ADAPTER` with `VITE_HL_BUILDER_ADDRESS`
 *    set: the Hyperliquid broker (live markets, real wallet, real orders).
 *  - `VITE_ADAPTER=binance`: the live-market-data example from examples/binance-adapter.
 *  - `VITE_ADAPTER=ctrader`: cTrader prices through the local read-only bridge
 *    from examples/ctrader-adapter (prices only; no trading).
 *  - `VITE_ADAPTER=demo`, or nothing configured: the bundled demo data.
 *
 * The Hyperliquid, Binance and cTrader code is loaded lazily, so none of it
 * reaches the default (demo) bundle.
 */

const choice = chooseAdapter(import.meta.env);

const HyperliquidApp = lazy(() => import("./hyperliquid/ui/HyperliquidApp.tsx"));

function Loading() {
  return (
    <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
      Loading…
    </div>
  );
}

/** Loaded on demand, so the demo bundle never carries another backend's code. */
const LAZY_ADAPTERS = {
  binance: () =>
    import("../examples/binance-adapter/binance-adapter.ts").then((m) => m.createBinancePaperAdapter()),
  ctrader: () =>
    import("../examples/ctrader-adapter/ctrader-adapter.ts").then((m) => m.createConfiguredCTraderAdapter()),
} as const satisfies Record<"binance" | "ctrader", () => Promise<OpenChartsAdapter>>;

/**
 * An adapter that can only explain itself. For a live-prices backend, falling
 * back to the demo when its code fails to load would put replayed history on
 * screen where the trader expects today's market; failing out loud is honest.
 */
function UnloadableAdapter(name: string, reason: unknown): OpenChartsAdapter {
  const message = reason instanceof Error ? reason.message : String(reason);
  return {
    name,
    marketData: {
      getSymbols: () => Promise.reject(new Error(`The ${name} adapter could not be loaded: ${message}`)),
      getCandles: () => Promise.resolve([]),
      subscribe: () => () => {},
    },
  };
}

function LazyOrDemo() {
  const loader = choice === "binance" || choice === "ctrader" ? LAZY_ADAPTERS[choice] : undefined;
  const [adapter, setAdapter] = useState<OpenChartsAdapter | null>(() =>
    loader ? null : createDemoAdapter(),
  );

  useEffect(() => {
    if (!loader) return;
    loader()
      .then(setAdapter)
      .catch((err: unknown) => {
        console.error(`[opencharts] failed to load the ${choice} adapter`, err);
        setAdapter(choice === "ctrader" ? UnloadableAdapter("cTrader", err) : createDemoAdapter());
      });
  }, [loader]);

  if (!adapter) return null;
  return (
    <OpenChartsProvider adapter={adapter}>
      <Terminal />
    </OpenChartsProvider>
  );
}

export function Root() {
  if (choice === "hyperliquid") {
    return (
      <Suspense fallback={<Loading />}>
        <HyperliquidApp />
      </Suspense>
    );
  }
  return <LazyOrDemo />;
}
