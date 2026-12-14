// peon.gg as Cloudflare runs it, on this machine: the real functions and migrations over an empty database, then the seed.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";

import { appCopy, SQL } from "./seed.js";

const path = (name) => new URL(name, import.meta.url).pathname;
const root = path("..");
const [port] = process.argv.slice(2);
const state = path("results/state");
const wrangler = (...args) => execFileSync("npx", ["--no-install", "wrangler", ...args], { cwd: root, stdio: "inherit", env: { ...process.env, CI: "1" } });

fs.rmSync(state, { recursive: true, force: true });
fs.mkdirSync(state, { recursive: true });
fs.writeFileSync(`${state}/seed.sql`, SQL);
const local = ["--local", "--persist-to", state];
wrangler("d1", "migrations", "apply", "peon", ...local);
wrangler("d1", "execute", "peon", "--file", `${state}/seed.sql`, ...local);
const app = appCopy(`https://localhost:${port}`);
wrangler("kv", "key", "put", app.key, app.value, "--binding", "OAUTH_KV", ...local);

// HTTPS, because the browser only keeps the site's __Host- cookies there. Nothing listens on the webhook's address.
const log = fs.openSync(path("results/server.log"), "w");
const site = spawn(
  "npx",
  ["--no-install", "wrangler", "pages", "dev", "--port", port, "--local-protocol", "https", "--persist-to", state]
    .concat(["--show-interactive-dev-session=false"])
    .concat(["--binding", "DISCORD_CLIENT_ID=client", "--binding", "DISCORD_WEBHOOK_URL=http://127.0.0.1:9/"]),
  { cwd: root, stdio: ["ignore", log, log] },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => site.kill(signal));
site.on("exit", (code) => process.exit(code ?? 0));
