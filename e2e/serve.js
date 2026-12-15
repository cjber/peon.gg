// peon.gg as Cloudflare runs it, on this machine: the real functions and migrations over an empty database, then the seed.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";

import { experimental_readRawConfig as readRawConfig, unstable_startWorker } from "wrangler";

import { PLAYERS, SQL } from "./seed.js";

const path = (name) => new URL(name, import.meta.url).pathname;
const root = path("..");
// The protocol is https unless a second argument says http, for tools that cannot trust the local certificate.
const [port, protocol = "https"] = process.argv.slice(2);
const state = path("results/state");
const site = path("results/site");
// npx would run it from the repository's root instead of the folder it is given.
const WRANGLER = `${root}node_modules/.bin/wrangler`;
const wrangler = (...args) => execFileSync(WRANGLER, args, { cwd: site, stdio: "inherit", env: { ...process.env, CI: "1" } });

for (const folder of [state, site]) {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
}
// Workers AI has no local form and asks for a Cloudflare account, so the site is served from a folder whose settings leave it out.
// wrangler reads the settings beside the nearest package.json, so the folder has one too.
const { ai: _, ...settings } = readRawConfig({ config: `${root}/wrangler.jsonc` }).rawConfig;
fs.writeFileSync(`${site}/wrangler.json`, JSON.stringify(settings));
for (const name of ["db", "functions", "lib", "node_modules", "package.json", "public"]) fs.symlinkSync(root + name, `${site}/${name}`);
fs.writeFileSync(`${state}/seed.sql`, SQL);
const local = ["--local", "--persist-to", state];
wrangler("d1", "migrations", "apply", "peon", ...local);
wrangler("d1", "execute", "peon", "--file", `${state}/seed.sql`, ...local);

// The test app's details, put in the cache by a worker that shares this state.
const seeder = await unstable_startWorker({
  entrypoint: path("cache.js"),
  compatibilityDate: "2026-11-02",
  compatibilityFlags: ["nodejs_compat"],
  dev: { remote: false, persist: state, logLevel: "error", server: { port: 0 }, inspector: false, watch: false },
});
await seeder.fetch(`http://seed/?site=${protocol}://localhost:${port}`);
await seeder.dispose();

// HTTPS, because the browser only keeps the site's __Host- cookies there. Nothing listens on the webhook's address.
const log = fs.openSync(path("results/server.log"), "w");
const server = spawn(
  WRANGLER,
  ["pages", "dev", "--port", port, "--local-protocol", protocol, "--persist-to", state]
    .concat(["--show-interactive-dev-session=false"])
    .concat(["--binding", "DISCORD_CLIENT_ID=client", "--binding", "DISCORD_WEBHOOK_URL=http://127.0.0.1:9/"])
    .concat(["--binding", `ADMIN_DISCORD_ID=${PLAYERS.admin.id}`]),
  { cwd: site, stdio: ["ignore", log, log] },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
