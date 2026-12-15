#!/usr/bin/env node
/**
 * Build the terminal for the deployed page: /opencharts/ base, cTrader
 * adapter, output into feed-worker/dist for the [assets] binding.
 *
 *   npm run opencharts:build
 *
 * BASE_PATH has to be an environment variable (vite.config.ts reads it at
 * config time), and npm scripts cannot set one portably on Windows, hence
 * this wrapper.
 */

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// Extra vite flags pass through: `node build-app.mjs --target esnext --minify false`.
const extra = process.argv.slice(2);
const result = spawnSync(
  "npx",
  [
    "vite",
    "build",
    "--mode",
    "opencharts",
    ...extra,
    "--outDir",
    "examples/ctrader-adapter/feed-worker/dist",
    "--emptyOutDir",
  ],
  {
    cwd: root,
    // VITE_NO_CF keeps the Workers vite plugin out of this build: the page is
    // deployed by wrangler from feed-worker/, and the plugin leaves a generated
    // .wrangler/deploy/config.json at the repo root that hijacks the next
    // wrangler deploy from here ("found both a user configuration file…").
    env: { ...process.env, BASE_PATH: "/opencharts/", VITE_NO_CF: "1" },
    stdio: "inherit",
    shell: true,
  },
);
process.exit(result.status ?? 1);
