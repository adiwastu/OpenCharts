#!/usr/bin/env node
/**
 * Push the cTrader credentials into the opencharts worker's secrets.
 *
 *   npm run opencharts:secrets
 *   node examples/ctrader-adapter/feed-worker/push-secrets.mjs [path.json]
 *
 * Reads the git-ignored credentials file (the same one the local bridge uses,
 * by default examples/ctrader-adapter/ctrader-credentials.json) and pipes each
 * value into `wrangler secret put` over stdin. The values never appear in the
 * output, the command line, or this file.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] ?? join(here, "..", "ctrader-credentials.json");

let creds;
try {
  creds = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error(`[opencharts-secrets] could not read ${file}: ${error.message}`);
  process.exit(1);
}

const FIELDS = [
  ["CTRADER_CLIENT_ID", "clientId"],
  ["CTRADER_CLIENT_SECRET", "clientSecret"],
  ["CTRADER_ACCESS_TOKEN", "accessToken"],
];

for (const [secret, key] of FIELDS) {
  const value = creds[key];
  if (typeof value !== "string" || value.trim() === "") {
    console.error(`[opencharts-secrets] ${file} has no "${key}"`);
    process.exit(1);
  }
  console.log(`[opencharts-secrets] putting ${secret} …`);
  const result = spawnSync("npx", ["wrangler", "secret", "put", secret], {
    cwd: here,
    input: `${value}\n`,
    stdio: ["pipe", "inherit", "inherit"],
    shell: true,
  });
  if (result.status !== 0) {
    console.error(`[opencharts-secrets] wrangler secret put ${secret} failed`);
    process.exit(result.status ?? 1);
  }
}

console.log("[opencharts-secrets] done — the worker reads them on its next request");
