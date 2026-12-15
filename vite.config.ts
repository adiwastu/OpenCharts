import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "fs";
import path from "path";
import { buildCsp, buildHeadersFile, extraConnectFromEnv } from "./src/hyperliquid/compliance/csp.ts";

import { cloudflare } from "@cloudflare/vite-plugin";

/**
 * Production-only security headers. The strict CSP is injected as a <meta> tag
 * (so it also applies on hosts that cannot set headers) and a matching
 * dist/_headers is written. Dev is untouched: the dev server needs inline
 * scripts and a websocket for HMR, which a strict CSP would break.
 */
function securityHeaders(): Plugin {
  let csp = "";
  let headersFile = "";
  let outDir = "";
  return {
    name: "openbroker-security-headers",
    apply: "build",
    configResolved(config) {
      const env = loadEnv(config.mode, config.root, ["VITE_"]);
      const opts = {
        extraConnect: extraConnectFromEnv(env),
        allowTradingView: env.VITE_CSP_ALLOW_TRADINGVIEW === "1",
      };
      csp = buildCsp(opts);
      headersFile = buildHeadersFile(opts);
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml() {
      return [
        { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: csp }, injectTo: "head-prepend" },
      ];
    },
    closeBundle() {
      // Same policy plus header-only directives; replaces the static public/_headers copy.
      if (fs.existsSync(outDir)) fs.writeFileSync(path.join(outDir, "_headers"), headersFile);
    },
  };
}

export default defineConfig({
  // GitHub Pages serves a project site from /<repo>/, so the demo workflow sets
  // BASE_PATH. Local builds and self-hosting stay at the domain root.
  base: process.env.BASE_PATH ?? "/",
  // VITE_NO_CF=1 opts out of the Workers runtime in environments where
  // workerd cannot create its state directories (sandboxed Windows).
  plugins: [react(), securityHeaders(), ...(process.env.VITE_NO_CF === "1" ? [] : [cloudflare()])],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@propsim/types": path.resolve(__dirname, "./src/vendor/types.ts"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (
              id.includes("/react/") ||
              id.includes("/react-dom/") ||
              id.includes("/react-router") ||
              id.includes("/@radix-ui/") ||
              id.includes("/@tanstack/") ||
              id.includes("/zustand/") ||
              id.includes("/scheduler/")
            ) {
              return "vendor-react";
            }
            if (id.includes("/lucide-react/")) {
              return "vendor-icons";
            }
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // ForexFactory's public calendar feed has no CORS headers, so the app
      // always reads it through a same-origin path. Production uses the
      // Cloudflare Worker; dev goes straight to the feed.
      "/api/news": {
        target: "https://alert.hotland3x3.my.id",
        changeOrigin: true,
        rewrite: () => "/news/forexfactory",
      },
      // Cracked Alert working-orders feed + alert create/cancel. In production
      // the Cloudflare Worker proxies these paths (see
      // examples/ctrader-adapter/feed-worker); in dev go straight to the bot.
      "/api/alerts/create": {
        target: "https://alert.hotland3x3.my.id",
        changeOrigin: true,
        rewrite: (route) => route.replace(/^\/api\/alerts\/create/, "/alerts"),
      },
      "/api/alerts/cancel": {
        target: "https://alert.hotland3x3.my.id",
        changeOrigin: true,
        rewrite: (route) => route.replace(/^\/api\/alerts\/cancel/, "/alerts/cancel"),
      },
      "/api/alerts": {
        target: "https://alert.hotland3x3.my.id",
        changeOrigin: true,
        rewrite: (route) => route.replace(/^\/api\/alerts/, ""),
      },
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:3000",
        ws: true,
      },
    },
    watch: {
      // Atomic-save temp files (`.File.tsx.<pid>.<uuid>.tmpdir/`) are held
      // locked by their writer; watching one crashes the server on EBUSY.
      ignored: ["**/.*.tmpdir/**", "**/*.tmp"],
    },
  },
});
