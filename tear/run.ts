import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";
import { resolveTearBinaryPath } from "@anomaly/tear";

const args = process.argv.slice(2);
const models = readdirSync("tear").filter((file) => file.endsWith(".tear.ts"));
if (!models.length) throw new Error("No Tear models found");
const options = ["test", ...models.map((file) => `tear/${file}`)];
if (!args.some((arg) => ["--runs", "--replay", "--shrink", "--time"].includes(arg))) {
  options.push("--runs", "3");
}
if (!args.includes("--jobs")) options.push("--jobs", process.env.SHEDULE_CPU_GRANT ?? "2");

const server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  // Reuse a browser process across trials, with one isolated context per trial.
  browser = await chromium.launchServer({ host: "127.0.0.1" });
  const child = spawn(resolveTearBinaryPath(), [...options, ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      FOTOFLEX_BROWSER: browser.wsEndpoint(),
      FOTOFLEX_URL: server.resolvedUrls!.local[0],
    },
  });
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  await Promise.all([browser?.close(), server.close()]);
}
