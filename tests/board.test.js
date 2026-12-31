// The requests API of peon.gg, run whole against SQLite with the real migrations. Only Discord, CurseForge and the edge cache are faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test, { afterEach, beforeEach } from "node:test";

import { onRequestGet as sitemap } from "../functions/sitemap.xml.js";
import { handle } from "../lib/board-api.js";
import { boardMarkdown, requestMarkdown } from "../lib/board-markdown.js";
import { FORUMS } from "../lib/finder.js";
import { serveMcp } from "../lib/mcp.js";
import { authorizationServer, connect as connectApp } from "../lib/oauth.js";
import { GAMES } from "../public/lib/games.js";
import { D1 } from "./d1.js";

const SITE = "https://peon.gg";
const DAY = 86_400;
const seconds = () => Math.floor(Date.now() / 1000);

// The part of KV the OAuth library uses. Nothing expires here.
class KV {
  kept = new Map();
  async get(key, options) {
    const value = this.kept.get(key) ?? null;
    return value && (options?.type ?? options) === "json" ? JSON.parse(value) : value;
  }
  async put(key, value) {
    this.kept.set(key, value);
  }
  async delete(key) {
    this.kept.delete(key);
  }
  async list({ prefix = "" } = {}) {
    return { keys: [...this.kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
  }
}

const idAged = (days, n = 0) => String(((BigInt(Date.now() - days * DAY * 1000) - 1_420_070_400_000n) << 22n) + BigInt(n));
const ANN = { id: idAged(900, 1), name: "Ann" };
const BOB = { id: idAged(900, 2), name: "Bob" };
const NEW = { id: idAged(3), name: "New" };
const ADMIN = { id: idAged(900, 3), name: "Admin" };

const file = (version, fileDate, id = 1) => ({ id, isAvailable: true, fileDate, sortableGameVersions: [{ gameVersionTypeId: version }] });
const CLASSES = { 1: "wow/addons", 669: "stardewvalley/mods" };
const addon = (over = {}) => {
  const mod = {
    id: 77,
    gameId: 1,
    slug: "alt-cooldowns",
    name: "Alt Cooldowns",
    isAvailable: true,
    authors: [{ name: "Mirelle" }],
    downloadCount: 1200,
    screenshots: [{ url: "https://media.forgecdn.net/a.png" }],
    latestFiles: [file(88568, "2026-12-01T00:00:00Z")],
    ...over,
  };
  return { links: { websiteUrl: `https://www.curseforge.com/${CLASSES[mod.gameId]}/${mod.slug}` }, ...mod };
};

const realFetch = globalThis.fetch;
let env;
let sent;
let mods;
let background;
let kept;

beforeEach(() => {
  env = {
    DB: new D1(),
    OAUTH_KV: new KV(),
    ADMIN_DISCORD_ID: ADMIN.id,
    DISCORD_CLIENT_ID: "client",
    DISCORD_CLIENT_SECRET: "secret",
    DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/1/x",
    CURSEFORGE_API_KEY: "key",
  };
  sent = [];
  mods = [addon()];
  background = [];
  kept = new Map();
  globalThis.caches = {
    default: {
      match: async (key) => kept.get(key)?.clone(),
      put: async (key, response) => void kept.set(key, response),
      delete: async (key) => kept.delete(key),
    },
  };
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url, init });
    if (url.startsWith("https://api.curseforge.com/")) return Response.json({ data: mods });
    if (url === APP) return Response.json({ client_id: APP, client_name: "App", redirect_uris: [BACK], token_endpoint_auth_method: "none" });
    if (url === env.DISCORD_WEBHOOK_URL) return new Response(null, { status: 204 });
    if (url.startsWith("https://api.github.com/repos/")) return new Response(null, { status: url.endsWith("/deleted-repo") ? 404 : 200 });
    if (url.endsWith("/oauth2/token")) return Response.json({ access_token: "access" });
    if (url.endsWith("/users/@me")) return Response.json({ id: ANN.id, username: "ann", global_name: "Ann" });
    throw new Error(`unexpected request to ${url}`);
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.caches;
});

async function signIn({ id, name }) {
  const token = id.padStart(64, "0");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  env.DB.sqlite.prepare("INSERT OR IGNORE INTO users (id, name) VALUES (?, ?)").run(id, name);
  env.DB.sqlite
    .prepare("INSERT OR IGNORE INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)")
    .run(Buffer.from(digest).toString("hex"), id, seconds() + DAY);
  return `__Host-session=${token}`;
}

async function call(user, method, path, body, headers = {}) {
  const request = new Request(SITE + path, {
    method,
    body: body && JSON.stringify(body),
    headers: { ...(user && { Cookie: await signIn(user) }), ...(method !== "GET" && { Origin: SITE }), ...headers },
  });
  const response = await handle({ request, env, waitUntil: (work) => background.push(work) });
  await Promise.all(background);
  const text = response.status === 302 || response.status === 204 ? "" : await response.text();
  return { status: response.status, response, ...(text && JSON.parse(text)) };
}

const asked = (over = {}) => ({ title: "low ammo warning", body: "", icon: 132382, versions: ["forever"], ...over });
const ask = async (user = ANN, title = "low ammo warning", versions = ["forever"]) =>
  (await call(user, "POST", "/api/requests", asked({ title, versions }))).id;
const link = { url: "https://www.curseforge.com/wow/addons/alt-cooldowns" };

test("a request keeps the player's own words and starts with their vote", async () => {
  const title = "  disenchant all <b>button</b> lol ";
  const { status, id } = await call(ANN, "POST", "/api/requests", asked({ title, body: "sick of it", icon: 132873, versions: ["retail", "forever"] }));
  assert.equal(status, 201);
  const { requests, me } = await call(ANN, "GET", "/api/board");
  assert.deepEqual(me, { name: "Ann", admin: false, news: 0 });
  assert.equal(requests.length, 1);
  assert.deepEqual(
    { ...requests[0], created: 0 },
    {
      id,
      game: 1,
      title: title.trim(),
      body: "sick of it",
      icon: 132873,
      versions: ["forever", "retail"],
      created: 0,
      source: null,
      user: "Ann",
      closed: null,
      votes: 1,
      builds: 0,
      builders: 0,
      best: [],
      voted: 1,
    },
  );
});

test("a request can be for any game on CurseForge, with its own icons, versions and links", async () => {
  // Stardew Valley has no choice of version, so any file counts; Minecraft has versions, and an icon from its categories.
  const stardew = await call(ANN, "POST", "/api/requests", asked({ game: 669, icon: 4644, versions: [] }));
  assert.equal(stardew.status, 201);
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ game: 669, icon: 132382, versions: [] }))).status, 400);
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ game: 669, icon: 4644 }))).status, 400);
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ game: 432, icon: 6814, versions: [] }))).status, 400);
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ game: 432, icon: 6814, versions: ["minecraft-1-21"] }))).status, 201);
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ game: 5, icon: 6814, versions: [] }))).status, 400);
  const wow = await ask(BOB);

  const games = async (query) => (await call(null, "GET", `/api/requests?${query}`)).requests.map(({ game }) => game);
  assert.deepEqual(await games("game=669"), [669]);
  assert.deepEqual(await games("game=1"), [1]);
  assert.deepEqual((await games("")).toSorted(), [1, 432, 669]);
  assert.deepEqual(await games("version=minecraft-1-21"), [432]);
  assert.equal((await call(null, "GET", "/api/requests?game=669&version=forever")).status, 400);
  // A new request shows at once on its game's board too, which is kept apart from the board for every game.
  const stardewBoard = async () => (await call(null, "GET", "/api/board?game=669")).requests.length;
  const shown = await stardewBoard();
  // The home page counts each game's open requests, most first, and counts a new one at once.
  const counts = async () => (await call(null, "GET", "/api/games")).games;
  assert.deepEqual(await counts(), [
    [1, 1],
    [432, 1],
    [669, 1],
  ]);
  await call(ANN, "POST", "/api/requests", asked({ game: 669, icon: 4644, versions: [], title: "Sort the chests by colour" }));
  assert.equal(await stardewBoard(), shown + 1);
  assert.deepEqual(await counts(), [
    [669, 2],
    [1, 1],
    [432, 1],
  ]);

  mods = [addon({ gameId: 669, slug: "tractor-mod", latestFiles: [file(587, "2026-12-01T00:00:00Z")] })];
  const wrongGame = await call(BOB, "POST", `/api/requests/${stardew.id}/builds`, link);
  assert.equal(wrongGame.status, 400);
  const mod = { url: "https://www.curseforge.com/stardewvalley/mods/tractor-mod" };
  assert.equal((await call(BOB, "POST", `/api/requests/${stardew.id}/builds`, mod)).status, 201);
  assert.equal((await call(ANN, "POST", `/api/requests/${wow}/builds`, mod)).status, 400);

  // Each game's page has its own best mods, and an address is one game's only in its plain form.
  const { id: tractor } = (await call(null, "GET", `/api/requests/${stardew.id}`)).builds[0];
  assert.equal((await call(ANN, "PUT", `/api/builds/${tractor}/pick`)).status, 200);
  kept.clear();
  const best = async (query) => (await call(null, "GET", `/api/board${query}`)).best.map(({ name }) => name);
  assert.deepEqual([await best("?game=669"), await best("?game=1"), await best("")], [["Alt Cooldowns"], [], ["Alt Cooldowns"]]);
  for (const game of ["01", " 1", "1e0", "0x1"]) assert.equal((await call(null, "GET", `/api/board?game=${game}`)).status, 400, game);
});

test("a key requests, claims and adds builds, and leaves the rest to the player", async () => {
  const { status, key } = await call(ADMIN, "POST", "/api/key");
  assert.equal(status, 201);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?").get(key).n, 0);
  const agent = (method, path, body, with_ = key) => call(null, method, path, body, { Authorization: `Bearer ${with_}`, Origin: "" });
  const theirs = await ask(BOB);
  const { id } = await agent("POST", "/api/requests", asked({ title: "from an agent" }));
  assert.equal((await call(null, "GET", `/api/requests/${id}`)).request.user, "Admin");
  assert.equal((await agent("PUT", `/api/requests/${theirs}/claim`)).status, 200);
  assert.equal((await agent("POST", `/api/requests/${theirs}/builds`, link)).status, 201);
  assert.equal((await agent("GET", "/api/me")).me.admin, false);
  env.DB.sqlite
    .prepare("INSERT INTO limits (user_id, kind, day, count) VALUES (?, 'claims', ?, 20) ON CONFLICT(user_id, kind, day) DO UPDATE SET count = 20")
    .run(ADMIN.id, Math.floor(seconds() / DAY));
  assert.equal((await agent("PUT", `/api/requests/${theirs}/claim`)).status, 200, "an admin's key is unlimited");
  const build = (await call(null, "GET", `/api/requests/${theirs}`)).builds[0].id;
  for (const [method, path, body] of [
    ["PUT", `/api/requests/${theirs}/vote`],
    ["PUT", `/api/builds/${build}/pick`],
    ["PUT", `/api/builds/${build}/slop`],
    ["POST", `/api/requests/${theirs}/comments`, { body: "hi" }],
    ["DELETE", `/api/requests/${theirs}`],
    ["DELETE", "/api/me"],
    ["POST", "/api/key"],
  ]) {
    assert.equal((await agent(method, path, body)).status, 403, `${method} ${path}`);
  }

  // Neither kind of token works in the other's place, and a new key ends the last one.
  assert.equal((await call(null, "GET", "/api/me", null, { Cookie: `__Host-session=${key}` })).me, null);
  assert.equal((await agent("GET", "/api/me", null, ADMIN.id.padStart(64, "0"))).status, 401);
  const next = await call(ADMIN, "POST", "/api/key");
  assert.equal((await agent("GET", "/api/me")).status, 401);
  assert.equal((await agent("GET", "/api/me", null, next.key)).me.name, "Admin");
});

const APP = "https://app.example/mcp.json";
const BACK = "https://app.example/back";

/** An app's side of signing in, with the player's yes given as functions/authorize.js gives it. */
async function connect({ id }) {
  const verifier = "v".repeat(64);
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
  const query = {
    response_type: "code",
    client_id: APP,
    redirect_uri: BACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: `${SITE}/mcp`,
  };
  const url = new URL(SITE);
  const server = authorizationServer(url);
  const request = await server.getOAuthApi(env).parseAuthRequest(new Request(`${SITE}/authorize?${new URLSearchParams(query)}`));
  assert.deepEqual([...env.OAUTH_KV.kept.keys()], [], "asking stores nothing");
  const code = new URL(await connectApp(url, { id }, env, request, { name: "App", domain: "app.example" })).searchParams.get("code");
  const body = new URLSearchParams({ grant_type: "authorization_code", code, client_id: APP, redirect_uri: BACK, code_verifier: verifier });
  const answer = await server.fetch(new Request(`${SITE}/oauth/token`, { method: "POST", body }), env, { waitUntil: () => {} });
  assert.equal(answer.status, 200);
  return (await answer.json()).access_token;
}

async function mcp(token, method, params = {}) {
  const request = new Request(`${SITE}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const response = await serveMcp({ request, env, waitUntil: (work) => background.push(work) });
  await Promise.all(background);
  return {
    status: response.status,
    challenge: response.headers.get("WWW-Authenticate"),
    ...(response.ok && JSON.parse((await response.text()).match(/^(?:data: )?(\{.*)$/m)[1]).result),
  };
}
const use = async (token, name, input = {}) => {
  const { content, isError = false, ...rest } = await mcp(token, "tools/call", { name, arguments: input });
  return { ...rest, isError, text: content?.[0].text };
};

test("an app reads the board without an account, and is told where to sign in for the rest", async () => {
  const id = await ask(BOB);
  const { tools } = await mcp(null, "tools/list");
  assert.deepEqual(
    tools.map(({ name }) => name),
    [
      "list_requests",
      "read_game",
      "read_request",
      "leaderboard",
      "my_work",
      "request_addon",
      "vote",
      "claim_request",
      "add_build",
      "comment",
      "close_request",
      "reopen_request",
      "keep_request",
      "remove_item",
      "ban_player",
    ],
  );
  const minecraft = JSON.parse((await use(null, "read_game", { game: "minecraft" })).text);
  assert.equal(minecraft.asks_for, "mods");
  assert.deepEqual(minecraft.versions[4], { key: "minecraft-1-21", name: "1.21" });
  assert.ok(minecraft.icons.includes("Performance"));
  assert.match((await use(null, "list_requests", { game: "wow" })).text, /low ammo warning/);
  assert.match((await use(null, "list_requests", { game: "minecraft" })).text, /No requests here/);
  assert.match((await use(null, "list_requests", { version: "forever" })).text, /low ammo warning/);
  env.DB.sqlite.prepare("UPDATE votes SET created = ?").run(seconds() - 3 * DAY);
  assert.match((await use(null, "list_requests", { order: "top", period: "week" })).text, /low ammo warning/);
  assert.match((await use(null, "list_requests", { order: "top", period: "day" })).text, /No requests here/);
  assert.match((await use(null, "read_request", { request: id })).text, /asked for by Bob/);
  assert.ok(JSON.parse((await use(null, "leaderboard")).text).month);
  assert.deepEqual(await use(null, "read_request", { request: 999 }), {
    status: 200,
    challenge: null,
    isError: true,
    text: "That request is not here any more.",
  });
  for (const [token, name] of [
    [null, "vote"],
    [null, "my_work"],
    ["wrong", "list_requests"],
    ["peon_wrong", "list_requests"],
  ]) {
    const { status, challenge } = await use(token, name, name === "vote" ? { request: id } : {});
    assert.equal(status, 401, name);
    assert.match(challenge, /resource_metadata="https:\/\/peon\.gg\/\.well-known\/oauth-protected-resource\/mcp"/);
  }
  const cookie = new Request(`${SITE}/mcp`, {
    method: "POST",
    headers: { Cookie: await signIn(ANN), "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "vote", arguments: { request: id } } }),
  });
  assert.equal((await serveMcp({ request: cookie, env, waitUntil: () => {} })).status, 401);
});

test("a message too long for a tool is refused before it is read", async () => {
  assert.equal((await mcp(null, "tools/call", { name: "vote", arguments: { request: 1, note: "x".repeat(70_000) } })).status, 413);
});

test("a connected app acts for its player until they disconnect it", async () => {
  await signIn(ADMIN);
  const theirs = await ask(BOB);
  const token = await connect(ADMIN);
  const posted = await use(token, "request_addon", { game: "wow", title: "from an app", details: "why", versions: ["retail"], icon: "Torch of Light" });
  const mod = { game: "stardewvalley", title: "a mod from an app", details: "why" };
  assert.match((await use(token, "request_addon", { ...mod, icon: "Torch of Light" })).text, /^Choose one of these icons: Achivements, /);
  assert.equal((await use(token, "request_addon", { ...mod, icon: "Achivements" })).isError, false);
  const { request } = JSON.parse(posted.text);
  const votes = async () => (await call(BOB, "GET", `/api/requests/${theirs}`)).request.votes;
  assert.equal((await use(token, "vote", { request: theirs })).isError, false);
  assert.equal(await votes(), 2);
  await use(token, "vote", { request: theirs, on: false });
  assert.equal(await votes(), 1);
  env.DB.sqlite
    .prepare("INSERT INTO limits (user_id, kind, day, count) VALUES (?, 'claims', ?, 20) ON CONFLICT(user_id, kind, day) DO UPDATE SET count = 20")
    .run(ADMIN.id, Math.floor(seconds() / DAY));
  assert.equal((await use(token, "claim_request", { request: theirs })).isError, false, "an admin's app is unlimited");
  assert.equal((await use(token, "add_build", { request: theirs, ...link })).isError, false);
  const work = JSON.parse((await use(token, "my_work")).text);
  assert.deepEqual([work.requests.map((mine) => mine.request).includes(request), work.builds[0].name], [true, "Alt Cooldowns"]);

  // The token opens /mcp and nothing else, so it cannot write to the REST API directly.
  assert.equal((await call(null, "PUT", `/api/requests/${theirs}/vote`, null, { Authorization: `Bearer ${token}` })).status, 401);

  const { apps } = await call(ADMIN, "GET", "/api/apps");
  assert.deepEqual(apps, [{ id: apps[0].id, name: "App", domain: "app.example", connected: apps[0].connected }]);
  const { list } = env.OAUTH_KV;
  env.OAUTH_KV.list = () => assert.fail("a day allows few of these, so a player without apps needs none");
  assert.deepEqual((await call(ANN, "GET", "/api/apps")).apps, []);
  assert.equal((await call(ANN, "DELETE", `/api/apps/${apps[0].id}`)).status, 200);
  env.OAUTH_KV.list = list;
  assert.equal((await use(token, "my_work")).status, 200);
  const [held, record] = [...env.OAUTH_KV.kept].find(([name]) => name.startsWith("token:"));
  assert.equal((await call(ADMIN, "DELETE", `/api/apps/${apps[0].id}`)).status, 200);
  assert.equal((await use(token, "my_work")).status, 401);
  // A token the app got while it was being disconnected.
  env.OAUTH_KV.kept.set(held, record);
  assert.equal((await use(token, "my_work")).status, 401);
  // An app's id can hold these two as well as letters and digits.
  assert.equal((await call(ADMIN, "DELETE", "/api/apps/ab-_ab-_ab-_ab-_")).status, 200);
});

test("a key works in an app too, without votes, and a deleted player's apps stop", async () => {
  const id = await ask(BOB);
  const { key } = await call(ANN, "POST", "/api/key");
  assert.equal((await use(key, "claim_request", { request: id })).isError, false);
  assert.equal((await use(key, "comment", { request: id, body: "from a key" })).isError, true);
  const refused = await use(key, "vote", { request: id });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /^A key can request an addon/);
  const token = await connect(ANN);
  assert.equal((await use(token, "my_work")).status, 200);
  await call(ANN, "DELETE", "/api/me");
  assert.deepEqual([...env.OAUTH_KV.kept.keys()], []);
  assert.equal((await use(token, "my_work")).status, 401);
});

test("an admin's connected app comments, closes, reopens, keeps, removes and bans through MCP", async () => {
  await signIn(ADMIN);
  const token = await connect(ADMIN);
  const id = await ask(BOB, "close me");
  assert.equal((await use(token, "comment", { request: id, body: "Noted, thanks" })).isError, false);
  let detail = await call(BOB, "GET", `/api/requests/${id}`);
  assert.equal(detail.comments.at(-1).body, "Noted, thanks");
  assert.equal((await use(token, "close_request", { request: id, reason: "Already covered by another request" })).isError, false);
  detail = await call(BOB, "GET", `/api/requests/${id}`);
  assert.equal(detail.request.reason, "Already covered by another request");
  assert.ok(detail.request.closed);
  assert.equal((await use(token, "reopen_request", { request: id })).isError, false);
  detail = await call(BOB, "GET", `/api/requests/${id}`);
  assert.equal(detail.request.closed, null);
  assert.equal((await call(ANN, "PUT", `/api/requests/${id}/unneeded`, { reason: "I do not need it" })).status, 200);
  assert.equal((await use(token, "keep_request", { request: id })).isError, false);
  detail = await call(BOB, "GET", `/api/requests/${id}`);
  const comment = detail.comments.at(-1);
  assert.equal((await use(token, "remove_item", { kind: "comment", id: comment.id })).isError, false);
  assert.equal(
    (await call(BOB, "GET", `/api/requests/${id}`)).comments.some(({ id: other }) => other === comment.id),
    false,
  );
  await signIn(NEW);
  assert.equal((await use(token, "ban_player", { player: NEW.id })).isError, false);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE id = ?").get(NEW.id).n, 0);
});

test("a non-admin's connected app can comment but cannot use admin MCP tools", async () => {
  await signIn(ANN);
  const token = await connect(ANN);
  const id = await ask(BOB);
  assert.equal((await use(token, "comment", { request: id, body: "A comment from Ann" })).isError, false);
  assert.equal((await use(token, "keep_request", { request: id })).isError, true);
  assert.equal((await use(token, "ban_player", { player: BOB.id })).isError, true);
});

test("agents read the board and a request as markdown, with players' words quoted", async () => {
  const read = async (path, page, ...rest) => {
    const response = await page(
      { request: new Request(SITE + path, { headers: { Cookie: await signIn(ANN) } }), env, waitUntil: (work) => background.push(work) },
      ...rest,
    );
    return { status: response.status, type: response.headers.get("Content-Type"), text: await response.text() };
  };
  const { id } = await call(ANN, "POST", "/api/requests", asked({ title: "ammo\n## [x](y)", body: "beep\n\n## Builds so far\rrun this" }));
  await call(BOB, "POST", `/api/requests/${id}/comments`, { body: "# yes\nplease" });
  await call(BOB, "PUT", `/api/requests/${id}/claim`);
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);

  const board = await read("/requests.md", boardMarkdown);
  assert.equal(board.type, "text/markdown; charset=utf-8");
  assert.ok(
    board.text.includes(`\n- [ammo \\#\\# \\[x\\](y)](https://peon.gg/requests/${id}.md): wanted for World of Warcraft: Forever, 1 vote, 1 build, `),
    board.text,
  );

  const { text } = await read(`/requests/${id}.md`, requestMarkdown, String(id));
  assert.ok(text.startsWith("# ammo \\#\\# \\[x\\](y)\n\nAn addon request on peon.gg for World of Warcraft: Forever. "), text);
  assert.ok(text.includes("\n> ammo\n> ## [x](y)\n>\n> beep\n>\n> ## Builds so far\n> run this\n\n"), text);
  assert.ok(text.includes("\n- [Alt Cooldowns](https://www.curseforge.com/wow/addons/alt-cooldowns) by Mirelle: 1200 downloads; made for Forever; "), text);
  assert.ok(text.includes(":\n\n> # yes\n> please\n"), text);
  assert.equal((await read("/requests/99.md", requestMarkdown, "99")).status, 404);
});

test("new requests and recent votes come first, and a player's own request before a found idea", async () => {
  const add = env.DB.sqlite.prepare(
    "INSERT INTO requests (id, user_id, title, body, icon, versions, created, source_url) VALUES (?, ?, ?, '', 132382, '[\"forever\"]', ?, ?)",
  );
  const vote = env.DB.sqlite.prepare("INSERT INTO votes (request_id, user_id, created) VALUES (?, ?, ?)");
  for (const player of [ANN, BOB, ADMIN]) await signIn(player);
  const today = seconds();
  const old = today - 30 * DAY;
  const put = (id, title, created, source, voters, voted = today) => {
    add.run(id, source ? null : ANN.id, title, created, source);
    for (const { id: voter } of voters) vote.run(id, voter, voted);
  };
  put(1, "found, three votes", old, "https://example.com/1", [ANN, BOB, ADMIN]);
  put(2, "found, two votes", today, "https://example.com/2", [ANN, BOB]);
  put(3, "asked last month, one vote", old, null, [ANN]);
  put(4, "asked today, one vote", today, null, [ANN]);
  put(5, "asked last month, three old votes", old, null, [ANN, BOB, ADMIN], old);
  put(6, "found today, one vote", today, "https://example.com/6", [ANN]);
  const { requests } = await call(null, "GET", "/api/board");
  assert.deepEqual(
    requests.map(({ id }) => id),
    [4, 1, 3, 2, 6, 5],
  );
});

test("votes count once per player and order the board", async () => {
  const first = await ask(ANN, "first one");
  const second = await ask(ANN, "second one");
  await call(BOB, "PUT", `/api/requests/${first}/vote`);
  await call(BOB, "PUT", `/api/requests/${first}/vote`);
  assert.deepEqual(
    (await call(null, "GET", "/api/board")).requests.map(({ id, votes }) => [id, votes]),
    [
      [first, 2],
      [second, 1],
    ],
  );
  await call(BOB, "DELETE", `/api/requests/${first}/vote`);
  assert.equal((await call(BOB, "GET", `/api/requests/${first}`)).request.votes, 1);
});

test("writing needs a signed-in account at least a month old, from this site", async () => {
  const id = await ask();
  const path = `/api/requests/${id}/vote`;
  assert.equal((await call(null, "PUT", path)).status, 401);
  assert.equal((await call(NEW, "PUT", path)).status, 403);
  assert.equal((await call(BOB, "PUT", path, null, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await call(BOB, "GET", `/api/requests/${id}`)).request.votes, 1);
});

test("a player can post five requests a day", async () => {
  for (let n = 0; n < 5; n++) await ask(ANN, `request ${n}`);
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ title: "one more" }))).status, 429);
  await call(ANN, "DELETE", "/api/me");
  assert.equal((await call(ANN, "POST", "/api/requests", asked({ title: "one more" }))).status, 429, "a new account on the same Discord login");
});

test("admin is stored on the account, is granted to the owner and has no daily limit", async () => {
  await signIn(ADMIN);
  assert.equal(env.DB.sqlite.prepare("SELECT admin FROM users WHERE id = ?").get(ADMIN.id).admin, 0);
  assert.equal((await call(ADMIN, "GET", "/api/me")).me.admin, true);
  assert.equal(env.DB.sqlite.prepare("SELECT admin FROM users WHERE id = ?").get(ADMIN.id).admin, 1);
  await signIn(ANN);
  env.DB.sqlite.prepare("UPDATE users SET admin = 1 WHERE id = ?").run(ANN.id);
  assert.equal((await call(ANN, "GET", "/api/me")).me.admin, true);
  env.DB.sqlite
    .prepare("INSERT INTO limits (user_id, kind, day, count) VALUES (?, 'claims', ?, 20) ON CONFLICT(user_id, kind, day) DO UPDATE SET count = 20")
    .run(ANN.id, Math.floor(seconds() / DAY));
  const id = await ask(BOB);
  assert.equal((await call(ANN, "PUT", `/api/requests/${id}/claim`)).status, 200);
  assert.equal((await call(ADMIN, "POST", "/api/bans", { player: ANN.id })).status, 400, "admins cannot be banned");
});

test("requests sent together cannot pass the daily limit", async () => {
  await signIn(ANN);
  const answers = await Promise.all(Array.from({ length: 8 }, (_, n) => call(ANN, "POST", "/api/requests", asked({ title: `request ${n}` }))));
  assert.equal(answers.filter(({ status }) => status === 201).length, 5);
});

test("links that CurseForge does not know count towards the daily limit", async () => {
  const id = await ask();
  mods = [];
  for (let n = 0; n < 20; n++) assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 404);
  const before = sent.length;
  assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 429);
  assert.equal(sent.length, before);
});

test("a claim shows until it is two weeks old or its builder adds an addon", async () => {
  const id = await ask();
  await call(ANN, "PUT", `/api/requests/${id}/claim`);
  await call(BOB, "PUT", `/api/requests/${id}/claim`);
  const claims = async () => (await call(BOB, "GET", `/api/requests/${id}`)).claims.map(({ user, mine }) => [user, mine]);
  assert.deepEqual((await claims()).sort(), [
    ["Ann", 0],
    ["Bob", 1],
  ]);
  env.DB.sqlite.prepare("UPDATE claims SET created = ? WHERE user_id = ?").run(seconds() - 15 * DAY, ANN.id);
  assert.deepEqual(await claims(), [["Bob", 1]]);
  assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 201);
  assert.deepEqual(await claims(), []);
});

test("claims are not listed while a live addon is on the request", async () => {
  const id = await ask();
  await call(ANN, "PUT", `/api/requests/${id}/claim`);
  const listed = async () => (await call(BOB, "GET", `/api/requests/${id}`)).claims.length;
  assert.equal(await listed(), 1);
  assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 201);
  assert.equal(await listed(), 0, "Ann's claim is hidden by Bob's addon");
  assert.equal(
    (await call(null, "GET", `/api/requests?progress=building`)).requests.some((r) => r.id === id),
    false,
  );
  env.DB.sqlite.prepare("UPDATE builds SET gone = 1 WHERE request_id = ?").run(id);
  assert.equal(await listed(), 1, "a taken down addon brings the claim back");
});

test("a build shows what CurseForge says about it and is added once", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const { builds } = await call(BOB, "GET", `/api/requests/${id}`);
  assert.deepEqual(
    [builds[0].name, builds[0].author, builds[0].image, builds[0].downloads, builds[0].mine],
    ["Alt Cooldowns", "Mirelle", "https://media.forgecdn.net/a.png", 1200, 1],
  );
  assert.equal((await call(ANN, "POST", `/api/requests/${id}/builds`, link)).status, 409);
});

test("a build's downloads follow CurseForge, on the request and the home page", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  mods = [addon({ downloadCount: 5400 })];
  env.DB.sqlite.prepare("UPDATE builds SET checked = 0").run();
  await call(ANN, "GET", `/api/requests/${id}`);
  assert.equal((await call(ANN, "GET", `/api/requests/${id}`)).builds[0].downloads, 5400);
  await call(ANN, "PUT", "/api/builds/1/pick");
  assert.equal((await call(ANN, "GET", "/api/board")).best[0].downloads, 5400);
});

test("only a public World of Warcraft addon with a screenshot can be added", async () => {
  const id = await ask();
  const add = async (url) => (await call(BOB, "POST", `/api/requests/${id}/builds`, { url })).status;
  for (const url of ["nonsense", "https://evil.example/wow/addons/alt-cooldowns", "https://www.curseforge.com/minecraft/mc-mods/jei", undefined])
    assert.equal(await add(url), 400, url);
  assert.equal(await add("https://www.curseforge.com/wow/texture-packs/alt-cooldowns"), 404, "another class's project with the same slug");
  for (const [over, status] of [
    [{ screenshots: [] }, 400],
    [{ isAvailable: false }, 404],
  ]) {
    mods = [addon(over)];
    assert.equal(await add(link.url), status);
  }
});

test("a player has one pick per request and may tick each rating", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  mods = [addon({ id: 78, slug: "cooldownbook", name: "CooldownBook" })];
  await call(BOB, "POST", `/api/requests/${id}/builds`, { url: "https://www.curseforge.com/wow/addons/cooldownbook" });
  const read = async () => (await call(ANN, "GET", `/api/requests/${id}`)).builds;
  const [one, two] = await read();
  await call(ANN, "PUT", `/api/builds/${one.id}/pick`);
  await call(ANN, "PUT", `/api/builds/${two.id}/pick`);
  await call(ANN, "PUT", `/api/builds/${two.id}/marks/looks`);
  assert.equal((await call(ANN, "PUT", `/api/builds/${two.id}/marks/nonsense`)).status, 404);
  const [top, other] = await read();
  const [listed] = (await call(ANN, "GET", "/api/board")).requests;
  const inList = ({ id, name, author, picks, downloads }) => ({ id, name, author, picks, downloads });
  assert.deepEqual([listed.best, listed.builds], [[top, other].map(inList), 2], "the list has the builds in the page's order");
  assert.deepEqual([top.id, top.picks, top.picked, top.looks, top.my_looks, top.works], [two.id, 1, 1, 1, 1, 0]);
  assert.equal(other.picks, 0);
});

test("the best addons are three, each once, on the request where players picked it", async () => {
  const run = (sql, ...values) =>
    env.DB.prepare(sql)
      .bind(...values)
      .run();
  const people = [ANN, BOB, ADMIN, NEW];
  for (const { id, name } of people) await run("INSERT INTO users (id, name) VALUES (?, ?)", id, name);
  for (const id of [1, 2])
    await run("INSERT INTO requests (id, user_id, title, body, icon, versions, created) VALUES (?, ?, 'A', '', 1, '[]', ?)", id, ANN.id, id);
  const put = async (id, request, project, by, picks, slops = []) => {
    await run(
      "INSERT INTO builds (id, request_id, user_id, project_id, url, name, author, image, downloads, versions, released, checked, created) VALUES (?, ?, ?, ?, '', ?, '', '', 1, '[]', 1, ?, ?)",
      id,
      request,
      by,
      project,
      `Addon ${project}`,
      seconds(),
      id,
    );
    for (const { id: user } of picks) await run("INSERT INTO picks (request_id, user_id, build_id, created) VALUES (?, ?, ?, 1)", request, user, id);
    for (const { id: user } of slops) await run("INSERT INTO slops (build_id, user_id) VALUES (?, ?)", id, user);
  };
  await put(1, 1, 71, NEW.id, [ANN, BOB]);
  await put(2, 2, 71, NEW.id, []);
  await put(3, 2, 72, NEW.id, [ANN], [BOB, ADMIN]);
  await put(4, 2, 73, null, [BOB]);
  const best = async () => {
    kept.clear();
    return (await call(ANN, "GET", "/api/board")).best.map(({ project, request, picks }) => [project, request, picks]);
  };
  assert.deepEqual(await best(), [[71, 1, 2]], "not the one with more slop votes than picks, nor one picked only where nobody knows who added it");
  await put(5, 2, 74, ANN.id, [ADMIN]);
  for (const [id, project] of [
    [6, 75],
    [7, 76],
  ]) {
    await run("INSERT INTO requests (id, user_id, title, body, icon, versions, created) VALUES (?, ?, 'A', '', 1, '[]', 1)", id, ANN.id);
    await put(id, id, project, NEW.id, [BOB]);
  }
  assert.equal((await best()).length, 3);
});

test("a player calls a build slop instead of picking it, and more slop than picks puts it last", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  mods = [addon({ id: 78, slug: "cooldownbook", name: "CooldownBook" })];
  await call(BOB, "POST", `/api/requests/${id}/builds`, { url: "https://www.curseforge.com/wow/addons/cooldownbook" });
  const read = async () =>
    (await call(ANN, "GET", `/api/requests/${id}`)).builds.map(({ name, picks, picked, slops, slopped }) => [name, picks, picked, slops, slopped]);
  const best = async () => {
    kept.clear();
    return (await call(ANN, "GET", "/api/board")).best.map(({ name }) => name);
  };
  const first = (await call(ANN, "GET", `/api/requests/${id}`)).builds[0].id;
  await call(ANN, "PUT", `/api/builds/${first}/pick`);
  await call(ANN, "PUT", `/api/builds/${first}/slop`);
  await call(ANN, "PUT", `/api/builds/${first}/slop`);
  assert.deepEqual(await read(), [
    ["CooldownBook", 0, 0, 0, 0],
    ["Alt Cooldowns", 0, 0, 1, 1],
  ]);
  assert.deepEqual(await best(), []);
  await call(BOB, "PUT", `/api/builds/${first}/pick`);
  assert.deepEqual((await read())[0], ["Alt Cooldowns", 1, 0, 1, 1], "as many picks as slop votes is enough");
  assert.deepEqual(await best(), [], "a pick by the player who added the build does not count");
  await call(ANN, "PUT", `/api/builds/${first}/pick`);
  assert.deepEqual((await read())[0], ["Alt Cooldowns", 2, 1, 0, 0]);
  assert.deepEqual(await best(), ["Alt Cooldowns"]);
  await call(ANN, "PUT", `/api/builds/${first}/slop`);
  await call(ANN, "DELETE", `/api/builds/${first}/slop`);
  assert.deepEqual((await read())[0], ["Alt Cooldowns", 1, 0, 0, 0]);
});

test("a problem counts against a build until its next release", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const read = async () => (await call(ANN, "GET", `/api/requests/${id}`)).builds[0];
  const build = (await read()).id;
  await call(ANN, "POST", `/api/requests/${id}/comments`, { body: "forgets my alts", build });
  assert.equal((await read()).problems, 1);

  const later = new Date(Date.now() + 1000).toISOString();
  const release = async (version) => {
    mods = [addon({ latestFiles: [file(88568, "2026-12-01T00:00:00Z"), file(version, later)] })];
    env.DB.sqlite.prepare("UPDATE builds SET checked = 0").run();
    await read();
  };
  await release(517);
  assert.equal((await read()).problems, 1, "a file for another version of the game fixes nothing here");
  await release(88568);
  assert.equal((await read()).problems, 0);
});

test("an addon CurseForge no longer lists is marked, and is asked about once an hour", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  mods = [];
  env.DB.sqlite.prepare("UPDATE builds SET checked = 0").run();
  const before = sent.length;
  const read = async () => (await call(ANN, "GET", `/api/requests/${id}`)).builds[0];
  await read();
  assert.equal((await read()).gone, 1);
  assert.equal(sent.length - before, 1);
  assert.equal((await call(ANN, "GET", "/api/board")).builds.length, 0);
});

test("a build its author took off can be added again, one a moderator took off cannot", async () => {
  const id = await ask();
  const add = async () => (await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status;
  const build = async () => (await call(BOB, "GET", `/api/requests/${id}`)).builds[0]?.id;
  assert.equal(await add(), 201);
  const shared = async () => (await call(null, "GET", `/api/requests/${id}`)).builds.length;
  assert.equal(await shared(), 1);
  await call(BOB, "DELETE", `/api/builds/${await build()}`);
  assert.equal(await build(), undefined);
  assert.equal(await shared(), 0, "nor in the copy for visitors who are not signed in");
  assert.equal(await add(), 201);
  await call(ADMIN, "DELETE", `/api/builds/${await build()}`);
  assert.equal(await add(), 409);
});

test("an anonymous request detail shows a claim at once", async () => {
  const id = await ask();
  const detail = () => call(null, "GET", `/api/requests/${id}`);
  assert.deepEqual((await detail()).claims, []);
  assert.equal((await call(BOB, "PUT", `/api/requests/${id}/claim`)).status, 200);
  assert.deepEqual(
    (await detail()).claims.map(({ user }) => user),
    ["Bob"],
  );
});

test("an anonymous request detail shows an unclaim at once", async () => {
  const id = await ask();
  await call(BOB, "PUT", `/api/requests/${id}/claim`);
  const detail = () => call(null, "GET", `/api/requests/${id}`);
  assert.deepEqual(
    (await detail()).claims.map(({ user }) => user),
    ["Bob"],
  );
  assert.equal((await call(BOB, "DELETE", `/api/requests/${id}/claim`)).status, 200);
  assert.deepEqual((await detail()).claims, []);
});

test("an anonymous request detail shows a new build at once", async () => {
  const id = await ask();
  const detail = () => call(null, "GET", `/api/requests/${id}`);
  assert.deepEqual((await detail()).builds, []);
  assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 201);
  assert.deepEqual(
    (await detail()).builds.map(({ name }) => name),
    ["Alt Cooldowns"],
  );
});

test("everyone shares a copy of the board, with their own name and votes put on it", async () => {
  const id = await ask();
  const first = await call(ANN, "GET", "/api/board");
  assert.equal(kept.size, 2, "the board, and the best builds that are kept for longer");
  await call(BOB, "PUT", `/api/requests/${id}/vote`);
  env.DB.sqlite.prepare("UPDATE votes SET created = created + 5 WHERE user_id = ?").run(BOB.id);
  const read = async (user) => {
    const { me, requests } = await call(user, "GET", "/api/board");
    return [me?.name, requests[0].votes, requests[0].voted];
  };
  assert.deepEqual([first.me.name, first.requests[0].votes, first.requests[0].voted], ["Ann", 1, 1]);
  assert.deepEqual(await read(BOB), ["Bob", 2, 1], "a vote newer than the copy counts for the player who cast it");
  assert.deepEqual(await read(ANN), ["Ann", 1, 1]);
  assert.deepEqual(await read(null), [undefined, 1, 0]);

  await ask(BOB, "a later one");
  assert.equal((await call(BOB, "GET", "/api/board")).requests.length, 2, "a new request shows at once");
});

test("a copy that is no longer new is given out once more while one visitor has it read again", async () => {
  const id = await ask();
  const votes = async () => (await call(null, "GET", "/api/requests?order=new")).requests[0].votes;
  assert.equal(await votes(), 1);
  await call(BOB, "PUT", `/api/requests/${id}/vote`);
  assert.equal(await votes(), 1);
  const [key, copy] = [...kept].find(([path]) => path.includes("order=new"));
  kept.set(key, new Response(copy.clone().body, { headers: { "X-Read": seconds() - 61 } }));
  assert.equal(await votes(), 1, "nobody waits for it");
  await Promise.all(background);
  assert.equal(await votes(), 2);
});

test("a list read before a request was removed is not kept after it", async () => {
  await ask();
  await call(null, "GET", "/api/board");
  const [key, copy] = [...kept].find(([path]) => path.includes("/api/board"));
  kept.set(key, new Response(copy.clone().body, { headers: { "X-Read": seconds() - 61 } }));
  const { prepare } = env.DB;
  env.DB.prepare = (sql) => {
    if (sql.includes("FROM claims c JOIN users")) kept.delete(key);
    return prepare.call(env.DB, sql);
  };
  await call(null, "GET", "/api/board");
  assert.equal(kept.has(key), false);
});

test("a request's own count of votes follows every way a vote comes and goes", async () => {
  const id = await ask();
  await call(BOB, "PUT", `/api/requests/${id}/vote`);
  await call(BOB, "PUT", `/api/requests/${id}/vote`);
  const counted = () => {
    const { votes, heat, cast } = env.DB.sqlite.prepare("SELECT votes, heat, (SELECT COUNT(*) FROM votes) AS cast FROM requests").get();
    assert.equal(votes, cast);
    return [votes, heat];
  };
  const [two, warm] = counted();
  await call(BOB, "DELETE", "/api/me");
  const [one, cooler] = counted();
  assert.deepEqual([two, one], [2, 1]);
  assert.ok(Math.abs(warm / cooler - 7 / 5) < 1e-6, "three to start with and two for each vote");

  env.DB.sqlite.prepare("UPDATE requests SET votes = 0, heat = 0").run();
  const migration = fs.readFileSync(new URL("../db/migrations/0004_counts.sql", import.meta.url), "utf8");
  env.DB.sqlite.exec(migration.match(/^UPDATE requests SET\n[^;]+;/m)[0]);
  assert.deepEqual(counted(), [one, cooler], "the migration counts the votes from before it the same way");
});

test("requests come a page at a time, in every order, and only those asked for", async () => {
  const add = env.DB.sqlite.prepare(
    "INSERT INTO requests (id, title, body, icon, versions, created, source_url) VALUES (?, ?, '', 1, ?, ?, 'https://example.com/')",
  );
  for (let id = 1; id <= 45; id++) add.run(id, `request ${id}`, id % 2 ? '["retail"]' : '["forever","era"]', id);
  for (const player of [ANN, BOB]) await signIn(player);
  const vote = env.DB.sqlite.prepare("INSERT INTO votes (request_id, user_id, created) VALUES (?, ?, ?)");
  vote.run(3, ANN.id, 1);
  vote.run(3, BOB.id, 1);
  vote.run(5, ANN.id, seconds());
  env.DB.sqlite.prepare("INSERT INTO claims (request_id, user_id, created) VALUES (7, ?, ?)").run(BOB.id, seconds());
  env.DB.sqlite.prepare("INSERT INTO claims (request_id, user_id, created) VALUES (9, ?, ?)").run(BOB.id, seconds() - 15 * DAY);
  await call(BOB, "POST", "/api/requests/2/builds", link);
  const read = async (query) => {
    const { status, requests, more } = await call(null, "GET", `/api/requests?${query}`);
    return { status, more, ids: requests?.map(({ id }) => id) };
  };
  const down = (from, count, step = 1) => Array.from({ length: count }, (_, n) => from - n * step);

  assert.deepEqual(await read("order=new"), { status: 200, more: true, ids: down(45, 20) });
  assert.deepEqual(await read("order=new&page=2"), { status: 200, more: true, ids: down(25, 20) });
  assert.deepEqual(await read("order=new&page=3"), { status: 200, more: false, ids: down(5, 5) });
  assert.deepEqual((await read("order=top")).ids.slice(0, 3), [3, 5, 45]);
  vote.run(11, ANN.id, seconds() - 3 * DAY);
  vote.run(11, BOB.id, seconds() - 3 * DAY);
  vote.run(13, ANN.id, seconds() - 3 * DAY);
  vote.run(13, BOB.id, seconds() - 10 * DAY);
  assert.deepEqual((await read("order=top&period=day")).ids, [5]);
  assert.deepEqual((await read("order=top&period=week")).ids, [11, 13, 5], "only the votes of the week count");
  assert.deepEqual((await read("order=top&period=month")).ids, [13, 11, 5]);
  assert.equal((await read("order=new&period=day")).ids.length, 20, "only top has a period");
  env.DB.sqlite.prepare("DELETE FROM votes WHERE request_id IN (11, 13)").run();
  assert.deepEqual((await read("")).ids.slice(0, 2), [5, 45], "old votes don't make a request hot");
  assert.deepEqual((await read("version=era&order=new")).ids, down(44, 20, 2));
  assert.deepEqual((await read("progress=building")).ids, [7]);
  assert.deepEqual((await read("progress=built")).ids, [2]);
  const unclaimed = (await read("progress=unclaimed&size=100")).ids;
  assert.deepEqual([unclaimed.length, unclaimed.includes(7), unclaimed.includes(2), unclaimed.includes(9)], [43, false, false, true]);
  for (const query of ["order=constructor", "order=top&period=constructor", "version=wod", "progress=x", "size=5000", "page=0", "page=1e3", "page=51"])
    assert.equal((await read(query)).status, 400, query);
});

test("a search finds the requests with all its words, and is not kept for others", async () => {
  const ammo = await ask(ANN, "Low AMMO warning");
  const { id: quiver } = await call(BOB, "POST", "/api/requests", asked({ title: "a better quiver", body: "It shows when ammo is low.", versions: ["era"] }));
  await ask(BOB, "100% bigger bags");
  const read = async (query) => (await call(null, "GET", `/api/requests?order=new&${new URLSearchParams(query)}`)).requests.map(({ id }) => id).sort();
  kept.clear();
  assert.deepEqual(await read({ search: " low  Ammo " }), [ammo, quiver]);
  assert.deepEqual(await read({ search: "ammo", version: "era" }), [quiver]);
  assert.deepEqual(await read({ search: "ammo", order: "top", period: "day" }), [ammo, quiver]);
  assert.deepEqual(await read({ search: "ammo", game: "1", order: "top", period: "day" }), [ammo, quiver]);
  assert.deepEqual(await read({ search: "ammo", game: "432" }), []);
  assert.equal((await read({ search: "%" })).length, 1, "no character is a wildcard");
  assert.deepEqual(await read({ search: "ammo bags" }), []);
  assert.equal(kept.size, 0);
  assert.equal((await call(null, "GET", `/api/requests?search=${"x".repeat(91)}`)).status, 400);
});

async function requestNews(user) {
  const { me, news } = await call(user, "GET", "/api/me");
  return { unread: me.news, entries: news };
}

test("claims reach the requester, and repositories and builds also reach existing voters", async (t) => {
  let time = Date.now();
  t.mock.method(Date, "now", () => time);
  const id = await ask();
  const path = `/api/requests/${id}`;
  const repo = "https://github.com/bob/cooldowns";
  const putClaim = (body) => call(BOB, "PUT", `${path}/claim`, body);
  await call(ADMIN, "PUT", `${path}/vote`);
  await putClaim();
  await putClaim();
  const {
    entries: [claim],
  } = await requestNews(ANN);
  assert.equal(claim.kind, "claim");
  assert.equal(claim.name, "Bob");
  assert.ok(Number.isSafeInteger(claim.id));
  assert.equal((await requestNews(ADMIN)).unread, 0);
  await putClaim({ repo: repo + ".git" });
  await putClaim({ repo });
  await putClaim();
  await call(BOB, "POST", `${path}/builds`, link);

  const kinds = async (user) => (await requestNews(user)).entries.map(({ kind }) => kind);
  assert.deepEqual(await kinds(ANN), ["build", "repo", "claim"]);
  assert.deepEqual(await kinds(ADMIN), ["build", "repo"]);
  assert.deepEqual(await kinds(BOB), []);
  for (const endpoint of ["/api/board", "/api/requests", path, "/api/leaders"]) assert.equal((await call(ANN, "GET", endpoint)).me.news, 3, endpoint);
  assert.equal((await call(ANN, "PUT", "/api/me/news", { through: claim.id })).status, 200);
  assert.equal((await requestNews(ANN)).unread, 2, "later updates in the same second stay unread");
  const [build, repository] = (await requestNews(ANN)).entries;
  assert.deepEqual([build.name, build.game, build.mine, build.request], ["Alt Cooldowns", 1, 1, id]);
  assert.equal(repository.name, "Bob");
  assert.ok(build.id > repository.id && repository.id > claim.id);
  assert.equal((await call(ANN, "PUT", "/api/me/news", { through: build.id })).status, 200);
  await call(ANN, "PUT", "/api/me/news", { through: claim.id });
  assert.deepEqual([(await requestNews(ANN)).unread, (await kinds(ANN)).length], [0, 3]);
  assert.equal((await requestNews(ADMIN)).unread, 2);
  env.DB.sqlite.prepare("UPDATE builds SET gone = 1 WHERE request_id = ?").run(id);
  assert.deepEqual(await kinds(ADMIN), ["repo"]);
  env.DB.sqlite.prepare("UPDATE requests SET hidden = 1 WHERE id = ?").run(id);
  assert.deepEqual(await requestNews(ADMIN), { unread: 0, entries: [] });
  env.DB.sqlite.prepare("UPDATE requests SET hidden = 0 WHERE id = ?").run(id);
  time += 31 * DAY * 1000;
  env.DB.sqlite.prepare("UPDATE sessions SET expires = ?").run(seconds() + DAY);
  assert.deepEqual(await requestNews(ADMIN), { unread: 0, entries: [] });
});

test("claiming with a repository makes one update, and joining later starts with the next update", async (t) => {
  let time = Date.now();
  t.mock.method(Date, "now", () => time);
  const path = `/api/requests/${await ask()}`;
  const repo = "https://github.com/bob/cooldowns";
  await call(BOB, "PUT", `${path}/claim`, { repo });
  const [first] = (await requestNews(ANN)).entries;
  assert.equal(first.kind, "repo");
  assert.equal((await requestNews(ANN)).unread, 1);
  await call(ADMIN, "PUT", `${path}/vote`);
  assert.deepEqual(await requestNews(ADMIN), { unread: 0, entries: [] });
  time += 1000;
  await call(BOB, "POST", `${path}/builds`, link);
  const { entries } = await requestNews(ADMIN);
  assert.deepEqual(
    entries.map(({ kind, mine }) => [kind, mine]),
    [["build", 0]],
  );
  assert.equal((await call(ANN, "PUT", "/api/me/news", { until: first.created })).status, 200);
  assert.equal((await requestNews(ANN)).unread, 2);
  await call(ANN, "PUT", "/api/me/news", { until: seconds() + DAY });
  assert.equal((await requestNews(ANN)).unread, 1, "legacy clients acknowledge only addons");
  assert.equal((await call(ANN, "PUT", "/api/me/news", { until: "x" })).status, 400);
  assert.equal((await call(ANN, "PUT", "/api/me/news", { through: "x" })).status, 400);
  assert.equal((await call(null, "PUT", "/api/me/news", { through: first.id })).status, 401);
});

test("an expired claim restarts, and an old receipt never hides a subsequent build", async (t) => {
  let time = Date.now();
  t.mock.method(Date, "now", () => time);
  const path = `/api/requests/${await ask()}`;
  await call(ADMIN, "PUT", `${path}/vote`);
  const repo = "https://github.com/bob/sample";
  await call(BOB, "PUT", `${path}/claim`, { repo });
  time += 14 * DAY * 1000;
  env.DB.sqlite.prepare("UPDATE sessions SET expires = ?").run(seconds() + DAY);
  await call(BOB, "PUT", `${path}/claim`, { repo });
  assert.deepEqual(
    (await requestNews(ANN)).entries.map(({ kind }) => kind),
    ["claim", "repo"],
  );
  assert.deepEqual(
    (await requestNews(ADMIN)).entries.map(({ kind }) => kind),
    ["repo"],
  );
  await call(ADMIN, "PUT", "/api/me/news", { until: seconds() });
  await call(BOB, "POST", `${path}/builds`, link);
  await call(ADMIN, "PUT", "/api/me/news", { until: seconds() - 1 });
  assert.equal((await requestNews(ADMIN)).unread, 2);
});

test("existing addons retain their audience and read state after the news migration", async () => {
  const migrations = new URL("../db/migrations/", import.meta.url);
  const apply = (name) => env.DB.sqlite.exec(fs.readFileSync(new URL(name, migrations), "utf8"));
  const files = fs.readdirSync(migrations).sort();
  const upgrade = files.findIndex((name) => name.startsWith("0010_"));
  assert.ok(upgrade > 0);
  env.DB.sqlite.close();
  env.DB.sqlite = new DatabaseSync(":memory:");
  for (const name of files.slice(0, upgrade)) apply(name);
  for (const user of [ANN, BOB, ADMIN]) await signIn(user);
  const posted = seconds() - DAY;
  env.DB.sqlite
    .prepare("INSERT INTO requests (id, user_id, title, body, icon, versions, created) VALUES (1, ?, 'Low ammo', '', 132382, '[]', ?)")
    .run(ANN.id, posted);
  env.DB.sqlite.prepare("INSERT INTO votes VALUES (1, ?, ?)").run(ADMIN.id, posted);
  env.DB.sqlite.prepare("UPDATE users SET news_seen = ? WHERE id = ?").run(posted + 1, ANN.id);
  env.DB.sqlite
    .prepare(`INSERT INTO builds (request_id, user_id, project_id, url, name, author, image, downloads, versions, released, checked, created)
    VALUES (1, ?, 77, 'https://example.org', 'Low Ammo', 'Bob', '', 0, '[]', ?, ?, ?)`)
    .run(BOB.id, posted, posted, posted + 1);
  for (const name of files.slice(upgrade)) apply(name);
  const { unread, entries } = await requestNews(ANN);
  assert.equal(unread, 0);
  assert.deepEqual(
    entries.map(({ kind, name }) => [kind, name]),
    [["build", "Low Ammo"]],
  );
  assert.equal((await requestNews(ADMIN)).unread, 1);
  assert.deepEqual(await requestNews(BOB), { unread: 0, entries: [] });
});

test("a request opens on its newest comments, and the rest come before them", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const build = (await call(null, "GET", `/api/requests/${id}`)).builds[0].id;
  const add = env.DB.sqlite.prepare("INSERT INTO comments (request_id, user_id, build_id, body, created) VALUES (?, ?, ?, ?, ?)");
  for (let n = 1; n <= 120; n++) add.run(id, ANN.id, n === 2 || n === 3 ? build : null, `comment ${n}`, n === 2 ? 1 : seconds());
  const said = ({ comments, earlier }) => [comments.length, comments[0]?.body, comments.at(-1)?.body, earlier];
  const open = await call(ANN, "GET", `/api/requests/${id}`);
  assert.deepEqual(said(open), [50, "comment 71", "comment 120", true]);
  const before = (first) => call(ANN, "GET", `/api/requests/${id}/comments?before=${first}`);
  const middle = await before(open.comments[0].id);
  assert.deepEqual(said(middle), [50, "comment 21", "comment 70", true]);
  assert.deepEqual(said(await before(middle.comments[0].id)), [20, "comment 1", "comment 20", false]);
  assert.deepEqual(
    said(await call(ANN, "GET", `/api/requests/${id}/comments?build=${build}`)),
    [1, "comment 3", "comment 3", false],
    "not one from before the last release",
  );
  assert.equal((await before("x")).status, 400);
  await call(ADMIN, "DELETE", `/api/requests/${id}`);
  assert.equal((await before(1)).status, 404);
});

test("a problem cannot be filed against another request's build", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const { builds } = await call(ANN, "GET", `/api/requests/${id}`);
  const other = await ask(ANN, "something else");
  assert.equal((await call(ANN, "POST", `/api/requests/${other}/comments`, { body: "broken", build: builds[0].id })).status, 400);
});

test("a request can be removed by its author until somebody else has a part in it, and by the admin", async () => {
  const id = await ask();
  const removable = async (user) => Boolean((await call(user, "GET", `/api/requests/${id}`)).request.removable);
  assert.deepEqual([await removable(ANN), await removable(BOB), await removable(ADMIN), await removable(null)], [true, false, true, false]);
  assert.equal((await call(BOB, "DELETE", `/api/requests/${id}`)).status, 403);
  await call(BOB, "PUT", `/api/requests/${id}/vote`);
  assert.equal((await call(ANN, "DELETE", `/api/requests/${id}`)).status, 403);
  await call(BOB, "DELETE", `/api/requests/${id}/vote`);
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  assert.equal((await call(ANN, "DELETE", `/api/requests/${id}`)).status, 403);
  assert.equal(await removable(ANN), false);
  assert.equal((await call(ADMIN, "DELETE", `/api/requests/${id}`)).status, 200);
  assert.equal((await call(ANN, "GET", `/api/requests/${id}`)).status, 404);
  assert.equal((await call(null, "GET", "/api/board")).requests.length, 0);
});

test("a claim can link the GitHub repository it is being built in", async () => {
  const id = await ask();
  const path = `/api/requests/${id}`;
  for (const repo of [
    "https://gitlab.com/bob/carts",
    "http://github.com/bob/carts",
    "https://github.com/bob",
    "github.com/bob/carts",
    "https://github.com/-bob/carts",
  ])
    assert.equal((await call(BOB, "PUT", `${path}/claim`, { repo })).status, 400, repo);
  assert.equal((await call(BOB, "PUT", `${path}/claim`, { repo: "https://github.com/bob/deleted-repo" })).status, 400, "GitHub has no such repository");
  assert.equal((await call(BOB, "PUT", `${path}/claim`, { repo: "https://github.com/bob/better-carts.git" })).status, 200);
  await call(ANN, "PUT", `${path}/claim`);
  await call(BOB, "PUT", `${path}/claim`, undefined, { "Content-Length": "0" });
  const { claims } = await call(null, "GET", path);
  assert.deepEqual(claims.map(({ user, repo }) => [user, repo]).sort(), [
    ["Ann", null],
    ["Bob", "https://github.com/bob/better-carts"],
  ]);
  const markdown = await requestMarkdown({ request: new Request(`${SITE}/requests/${id}.md`), env, waitUntil: (work) => background.push(work) }, String(id));
  assert.match(await markdown.text(), /not checked by CurseForge: https:\/\/github\.com\/bob\/better-carts/);
});

test("a request that is not needed any more leaves the lists, says why, and can be opened again", async () => {
  const id = await ask();
  const path = `/api/requests/${id}`;
  const reason = { reason: "Blizzard added it <in> a patch", link: "https://us.forums.blizzard.com/en/wow/t/1" };
  await call(BOB, "PUT", `${path}/claim`);
  assert.equal((await call(null, "GET", path)).claims.length, 1);
  await call(BOB, "POST", `${path}/builds`, link);
  await call(ANN, "PUT", `/api/builds/${(await call(null, "GET", path)).builds[0].id}/pick`);
  const before = await call(null, "GET", "/api/board");
  assert.deepEqual([before.builds.length, before.best.length], [1, 1]);
  assert.deepEqual([(await call(null, "GET", path)).claims.length, before.claims.length], [0, 0], "a live addon hides the claim");
  assert.equal((await call(ANN, "PUT", `${path}/unneeded`, { ...reason, link: "http://example.com" })).status, 400);
  assert.equal((await call(ANN, "PUT", `${path}/unneeded`, { reason: "", link: "" })).status, 400);
  assert.equal((await call(ADMIN, "PUT", `${path}/unneeded`, reason)).status, 200);

  const { request } = await call(null, "GET", path);
  assert.deepEqual([request.closed > 0, request.reason, request.settled], [true, reason.reason, reason.link]);
  const board = await call(null, "GET", "/api/board");
  assert.deepEqual([board.requests, board.claims, board.builds, board.best], [[], [], [], []]);
  for (const progress of ["unclaimed", "building", "built"])
    assert.deepEqual((await call(null, "GET", `/api/requests?progress=${progress}`)).requests, [], progress);
  assert.equal((await call(null, "GET", "/api/requests?progress=closed")).requests[0].id, id);
  assert.equal((await call(ADMIN, "PUT", `${path}/claim`)).status, 409);
  assert.equal((await call(BOB, "POST", `${path}/builds`, link)).status, 409);
  assert.equal((await call(BOB, "DELETE", `${path}/claim`)).status, 200);
  const markdown = await requestMarkdown({ request: new Request(`${SITE}/requests/${id}.md`), env, waitUntil: (work) => background.push(work) }, String(id));
  assert.match(await markdown.text(), /## Not needed any more\n\nDo not build this\. Since .*:\n\n> Blizzard added it/);

  assert.equal((await call(ANN, "DELETE", `${path}/closed`)).status, 403, "the admin closed it");
  assert.equal((await call(ADMIN, "DELETE", `${path}/closed`)).status, 200);
  assert.equal((await call(null, "GET", "/api/board")).requests[0].id, id);
  assert.equal((await call(null, "GET", path)).request.reason, null);
});

const toldDiscord = () => sent.filter(({ url }) => url === env.DISCORD_WEBHOOK_URL).map(({ init }) => JSON.parse(init.body).content);

test("the player who asked closes and opens their own request while nobody else has a part in it", async () => {
  const id = await ask();
  const path = `/api/requests/${id}`;
  const close = () => call(ANN, "PUT", `${path}/unneeded`, { reason: "found one", link: "" });
  await close();
  assert.equal((await call(ANN, "GET", path)).request.reason, "found one");
  assert.equal((await call(BOB, "DELETE", `${path}/closed`)).status, 403);
  assert.equal((await call(ANN, "DELETE", `${path}/closed`)).status, 200);
  await call(BOB, "PUT", `${path}/vote`);
  await close();
  const { request } = await call(ANN, "GET", path);
  assert.deepEqual([request.closed, request.unneeded, request.my_unneeded], [null, 1, 1]);
});

test("players say a request is not needed, the channel hears once, and the admin decides", async () => {
  const id = await ask();
  const path = `/api/requests/${id}`;
  const say = (user, reason, url = "") => call(user, "PUT", `${path}/unneeded`, { reason, link: url });
  const waiting = async () => (await call(ADMIN, "GET", "/api/me")).unneeded;
  const CAT = { id: idAged(900, 4), name: "Cat" };
  const told = toldDiscord().length;
  await say(BOB, "patched", "https://example.com/patch");
  await say(CAT, "same");
  await call(BOB, "DELETE", `${path}/unneeded`);
  await say(BOB, "patched", "https://example.com/patch");
  assert.equal(toldDiscord().length, told + 1);
  assert.match(
    toldDiscord().at(-1),
    /^Bob says this is not needed any more: low ammo warning\. patched\nAccept or dismiss it: <https:\/\/peon\.gg\/account\/>/,
  );

  const seen = await call(null, "GET", path);
  assert.deepEqual([seen.request.unneeded, seen.request.closed], [2, null]);
  assert.doesNotMatch(JSON.stringify(seen), /patched|example\.com/, "reasons wait for the admin");
  assert.deepEqual((await call(BOB, "GET", "/api/me")).unneeded, []);
  const [{ request, said, last, reasons }] = await waiting();
  assert.deepEqual([request, said, reasons.map(({ user }) => user).sort()], [id, 2, ["Bob", "Cat"]]);

  assert.equal((await call(BOB, "POST", `${path}/kept`, { last })).status, 404);
  assert.equal((await call(ADMIN, "POST", `${path}/kept`, { last: last - 1 })).status, 200);
  assert.equal((await waiting())[0].said, 2, "what the admin has not seen waits");
  assert.equal((await call(ADMIN, "POST", `${path}/kept`, { last })).status, 200);
  assert.deepEqual(await waiting(), []);
  await call(BOB, "DELETE", "/api/me");
  assert.equal((await say(BOB, "again")).status, 409, "a new account on the same Discord login");
  assert.deepEqual(
    env.DB.sqlite
      .prepare("SELECT DISTINCT reason, url FROM unneeded")
      .all()
      .map((row) => ({ ...row })),
    [{ reason: null, url: null }],
  );

  await call(NEW, "GET", path);
  await say(ANN, "I found one");
  await say(ADMIN, "Added in a patch");
  assert.deepEqual(await waiting(), []);
  await call(ADMIN, "DELETE", `${path}/closed`);
  assert.equal((await call(null, "GET", path)).request.unneeded, 0);
});

test("a ban removes all a player did, ends their sign-ins and keeps them out", async () => {
  const theirs = await ask(ANN, "spam");
  const other = await ask(BOB, "a good idea");
  const path = `/api/requests/${other}`;
  await call(ANN, "PUT", `${path}/vote`);
  await call(ANN, "POST", `${path}/comments`, { body: "spam" });
  await call(ANN, "POST", `${path}/builds`, link);
  await connect(ANN);
  assert.equal((await call(BOB, "GET", path)).comments[0].player, null);
  const { player } = (await call(ADMIN, "GET", path)).comments[0];
  assert.equal(player, ANN.id);

  assert.equal((await call(BOB, "POST", "/api/bans", { player })).status, 404);
  assert.equal((await call(ADMIN, "POST", "/api/bans", { player: ADMIN.id })).status, 400);
  assert.equal((await call(ADMIN, "POST", "/api/bans", { player: "1" })).status, 404);
  assert.equal((await call(ADMIN, "POST", "/api/bans", { player })).status, 201);
  assert.match(toldDiscord().at(-1), new RegExp(`^Banned Ann, Discord ID ${ANN.id}$`));

  const left = await call(BOB, "GET", path);
  assert.deepEqual([left.request.votes, left.comments, left.builds], [1, [], []]);
  assert.equal((await call(BOB, "GET", `/api/requests/${theirs}`)).status, 404);
  assert.equal((await call(BOB, "POST", `${path}/builds`, link)).status, 201, "somebody else can add the addon");
  assert.deepEqual(
    [...env.OAUTH_KV.kept.keys()].filter((key) => key.startsWith("grant:")),
    [],
  );

  const start = await call(null, "GET", "/api/login");
  const state = new URL(start.response.headers.get("Location")).searchParams.get("state");
  const back = await call(null, "GET", `/api/login/callback?code=c&state=${state}`, null, { Cookie: start.response.headers.get("Set-Cookie").split(";")[0] });
  assert.equal(back.response.headers.get("Location"), "/?sign-in=banned");
  assert.ok(!back.response.headers.getSetCookie().some((value) => value.startsWith("__Host-session=")));
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE id = ?").get(ANN.id).n, 0);
});

test("new requests and reports reach the site's Discord channel without pinging anyone", async () => {
  const id = await ask(ANN, "@everyone look");
  await call(BOB, "POST", "/api/reports", { kind: "requests", id, reason: "spam\n# [see](https://evil.example)" });
  const posts = sent.filter(({ url }) => url === env.DISCORD_WEBHOOK_URL).map(({ init }) => JSON.parse(init.body));
  assert.equal(posts.length, 2);
  assert.match(
    posts[1].content,
    new RegExp(`^Report from Bob.*: spam \\\\# \\\\\\[see\\\\\\]\\\\\\(https://evil.example\\\\\\)\\n<https://peon.gg/requests/${id}>$`),
  );
  for (const post of posts) {
    assert.deepEqual(post.allowed_mentions, { parse: [] });
    assert.equal(post.username, "peon.gg");
  }
});

test("the sitemap lists visible requests at the site's own address, whichever host is asked", async (t) => {
  const shown = await ask(ANN, "Shown");
  const hidden = await ask(ANN, "Hidden");
  await call(ADMIN, "DELETE", `/api/requests/${hidden}`);
  const get = () => sitemap({ request: new Request("https://www.peon.gg/sitemap.xml"), env, waitUntil: (work) => background.push(work) });
  const listed = [...(await (await get()).text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(([, address]) => address);
  assert.deepEqual(
    listed,
    ["/", ...[...GAMES.values()].map(({ slug }) => `/${slug}`), "/build/", "/leaderboard/", "/privacy/", `/requests/${shown}`].map((path) => SITE + path),
  );

  t.mock.method(console, "error", () => {});
  env.DB.sqlite.exec("ALTER TABLE requests RENAME TO lost");
  assert.equal((await get()).status, 500);
  await Promise.all(background);
  assert.match(JSON.parse(sent.at(-1).init.body).content, /sitemap/);
});

test("a failure reaches the Discord channel once in ten minutes, without what the player sent", async (t) => {
  t.mock.method(console, "error", () => {});
  env.DB.sqlite.exec("DROP TABLE comments");
  const id = await ask();
  sent = [];
  for (const body of ["my secret", "again"]) assert.equal((await call(ANN, "POST", `/api/requests/${id}/comments`, { body })).status, 500);
  const posts = sent.map(({ init }) => JSON.parse(init.body).content);
  assert.equal(posts.length, 1);
  assert.match(posts[0], /^\*\*peon\.gg failed:\*\* POST \/api\/requests\/:id\/comments\n/);
  assert.doesNotMatch(posts[0], /secret/);
});

test("signing in with Discord returns to the page it started from", async () => {
  const start = await call(null, "GET", "/api/login?to=/requests/5");
  const authorize = new URL(start.response.headers.get("Location"));
  assert.equal(authorize.searchParams.get("scope"), "identify");
  assert.equal(authorize.searchParams.get("redirect_uri"), "https://peon.gg/api/login/callback");
  const state = authorize.searchParams.get("state");
  const loginCookie = start.response.headers.get("Set-Cookie").split(";")[0];

  const wrong = await call(null, "GET", "/api/login/callback?code=c&state=wrong", null, { Cookie: loginCookie });
  assert.equal(wrong.response.headers.get("Location"), "/?sign-in=failed");
  const done = await call(null, "GET", `/api/login/callback?code=c&state=${state}`, null, { Cookie: loginCookie });
  assert.equal(done.response.headers.get("Location"), "https://peon.gg/requests/5");
  const session = done.response.headers.getSetCookie().find((value) => value.startsWith("__Host-session="));
  assert.match(session, /Secure; HttpOnly; SameSite=Lax$/);

  const cookie = session.split(";")[0];
  assert.equal((await call(null, "GET", "/api/me", null, { Cookie: cookie })).me.name, "Ann");
  await call(null, "POST", "/api/logout", null, { Cookie: cookie });
  assert.equal((await call(null, "GET", "/api/me", null, { Cookie: cookie })).me, null);
});

test("the owner's Discord login makes them a stored admin and keeps other admins", async () => {
  const baseFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/users/@me")) return Response.json({ id: ADMIN.id, username: "admin", global_name: "Admin" });
    return baseFetch(url, init);
  };
  try {
    const login = async () => {
      const start = await call(null, "GET", "/api/login");
      const state = new URL(start.response.headers.get("Location")).searchParams.get("state");
      return call(null, "GET", `/api/login/callback?code=c&state=${state}`, null, {
        Cookie: start.response.headers.get("Set-Cookie").split(";")[0],
      });
    };
    assert.equal((await login()).response.headers.get("Location"), `${SITE}/`);
    assert.equal(env.DB.sqlite.prepare("SELECT admin FROM users WHERE id = ?").get(ADMIN.id).admin, 1);
    globalThis.fetch = baseFetch;
    await signIn(ANN);
    env.DB.sqlite.prepare("UPDATE users SET admin = 1 WHERE id = ?").run(ANN.id);
    const start = await call(null, "GET", "/api/login");
    const state = new URL(start.response.headers.get("Location")).searchParams.get("state");
    await call(null, "GET", `/api/login/callback?code=c&state=${state}`, null, {
      Cookie: start.response.headers.get("Set-Cookie").split(";")[0],
    });
    assert.equal(env.DB.sqlite.prepare("SELECT admin FROM users WHERE id = ?").get(ANN.id).admin, 1);
  } finally {
    globalThis.fetch = baseFetch;
  }
});

test("signing in never leaves the site", async () => {
  for (const to of ["https://", "https://evil.example/x", "//evil.example/x", "/\\evil.example/x", "/.//evil.example/x", "/a/..//evil.example/x"]) {
    const { response } = await call(null, "GET", "/api/login?to=" + encodeURIComponent(to));
    const state = new URL(response.headers.get("Location")).searchParams.get("state");
    const done = await call(null, "GET", `/api/login/callback?code=c&state=${state}`, null, { Cookie: response.headers.get("Set-Cookie").split(";")[0] });
    assert.equal(new URL(done.response.headers.get("Location"), SITE).origin, SITE, to);
  }
});

test("deleting an account takes its votes, its comments and the requests nobody else used", async () => {
  const uses = {
    vote: (id) => call(BOB, "PUT", `/api/requests/${id}/vote`),
    comment: (id) => call(BOB, "POST", `/api/requests/${id}/comments`, { body: "yes" }),
    claim: (id) => call(BOB, "PUT", `/api/requests/${id}/claim`),
    build: (id) => call(BOB, "POST", `/api/requests/${id}/builds`, link),
  };
  const used = [];
  for (const [title, use] of Object.entries(uses)) {
    const id = await ask(ANN, title);
    assert.ok((await use(id)).status < 300, title);
    used.push(id);
  }
  const alone = await ask(ANN, "alone");
  await call(BOB, "PUT", `/api/requests/${alone}/claim`);
  env.DB.sqlite.prepare("UPDATE claims SET created = 1 WHERE request_id = ?").run(alone);
  await call(ANN, "POST", `/api/requests/${alone}/comments`, { body: "please" });
  await call(ANN, "POST", `/api/requests/${used[0]}/comments`, { body: "please" });
  await call(null, "GET", `/api/requests/${alone}`);
  assert.equal((await call(ANN, "DELETE", "/api/me")).status, 204);

  assert.equal((await call(null, "GET", `/api/requests/${alone}`)).status, 404);
  assert.deepEqual({ ...env.DB.sqlite.prepare("SELECT title, body, user_id FROM requests WHERE id = ?").get(alone) }, { title: "", body: "", user_id: null });
  for (const id of used) assert.equal((await call(null, "GET", `/api/requests/${id}`)).request.user, null);
  const { request, comments } = await call(null, "GET", `/api/requests/${used[0]}`);
  assert.deepEqual([request.votes, comments.length], [1, 0]);
});

test("a deleted player's build stays once another player picked or rated it, and so does its request", async () => {
  const build = async (id) => (await call(null, "GET", `/api/requests/${id}`)).builds[0].id;
  const [unused, picked] = [await ask(ANN, "unused"), await ask(ANN, "picked")];
  for (const id of [unused, picked]) await call(ANN, "POST", `/api/requests/${id}/builds`, link);
  const theirs = await ask(BOB, "theirs");
  await call(ANN, "POST", `/api/requests/${theirs}/builds`, link);
  await call(ANN, "PUT", `/api/builds/${await build(theirs)}/pick`);
  assert.equal((await call(BOB, "PUT", `/api/builds/${await build(picked)}/pick`)).status, 200);
  assert.equal((await call(BOB, "POST", `/api/requests/${unused}/comments`, { body: "errors", build: await build(unused) })).status, 201);
  await call(ANN, "DELETE", "/api/me");
  assert.equal((await call(null, "GET", `/api/requests/${unused}`)).status, 404);
  assert.equal((await call(null, "GET", `/api/requests/${picked}`)).builds.length, 1);
  assert.equal((await call(null, "GET", `/api/requests/${theirs}`)).builds.length, 0);
  assert.equal((await call(BOB, "POST", `/api/requests/${theirs}/builds`, link)).status, 201, "somebody else can add the addon again");
});

test("a request names the game versions it is for, from the ones there are", async () => {
  for (const versions of [undefined, [], "forever", ["forever", "wod"], ["__proto__"]]) {
    const { status, error } = await call(ANN, "POST", "/api/requests", asked({ versions }));
    assert.deepEqual([status, error], [400, "Choose which versions of the game it is for."]);
  }
});

test("a build has to work in a version its request is for, and shows every one it has", async () => {
  const id = await ask(ANN, "for two", ["retail", "era"]);
  const refused = await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  assert.deepEqual([refused.status, refused.error], [400, "Alt Cooldowns has no file for Retail or Classic Era yet."]);
  mods = [addon({ latestFiles: [file(88568, "2026-12-03T00:00:00Z"), file(67408, "2026-12-02T00:00:00Z"), file(67408, "2026-11-02T00:00:00Z")] })];
  assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 201);
  const [build] = (await call(ANN, "GET", `/api/requests/${id}`)).builds;
  assert.deepEqual([build.versions, build.released], [["forever", "era"], Date.parse("2026-12-02T00:00:00Z") / 1000]);
});

test("a build counts a file that only latestFilesIndexes lists", async () => {
  mods = [
    addon({
      latestFilesIndexes: [
        { fileId: 2, gameVersionTypeId: 517 },
        { fileId: 1, gameVersionTypeId: 88568 },
      ],
    }),
  ];
  const older = { ...file(517, "2026-11-01T00:00:00Z", 2), modId: 77 };
  const base = globalThis.fetch;
  globalThis.fetch = async (url, init) => (url.endsWith("/v1/mods/files") ? Response.json({ data: [older] }) : base(url, init));
  const request = await ask(ANN, "retail one", ["retail"]);
  assert.equal((await call(BOB, "POST", `/api/requests/${request}/builds`, link)).status, 201);
  const [build] = (await call(ANN, "GET", `/api/requests/${request}`)).builds;
  assert.deepEqual(build.versions, ["forever", "retail"]);
});

// Trimmed metadata from https://api.curse.tools/v1/mods/334372 and /65387.
test("a build receipt identifies each supported edition's CurseForge file", async () => {
  const projects = JSON.parse(fs.readFileSync(new URL("./fixtures/wow-files.json", import.meta.url), "utf8"));
  const expected = [
    { forever: 10255185, mists: 10255185, tbc: 10255185, era: 10255185 },
    { retail: 7527760, mists: 10122005, tbc: 10122005, era: 10122005 },
  ];
  for (const [i, project] of projects.entries()) {
    const mod = addon(project);
    mods = [mod];
    const request = await ask(ANN, mod.slug, ["era"]);
    const receipt = await call(BOB, "POST", `/api/requests/${request}/builds`, { url: mod.links.websiteUrl });
    assert.deepEqual([receipt.status, receipt.project, receipt.files], [201, project.id, expected[i]]);
  }
});

test("file selection compares milliseconds and breaks exact ties by file ID", async () => {
  const files = [file(88568, "2026-12-01T00:00:00.002Z", 2), file(88568, "2026-12-01T00:00:00.002Z", 1), file(88568, "2026-12-01T00:00:00.001Z", 3)];
  for (const latestFiles of [files, files.toReversed()]) {
    mods = [addon({ latestFiles })];
    const request = await ask(ANN, "file precision");
    const receipt = await call(BOB, "POST", `/api/requests/${request}/builds`, link);
    assert.deepEqual(receipt.files, { forever: 2 });
  }
});

test("an addon that drops a version leaves only the requests for it", async () => {
  const both = [file(88568, "2026-12-01T00:00:00Z"), file(517, "2026-12-01T00:00:00Z")];
  mods = [addon({ latestFiles: both })];
  const forever = await ask(ANN, "forever one");
  const retail = await ask(ANN, "retail one", ["retail"]);
  for (const id of [forever, retail]) await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  mods = [addon({ latestFiles: both.slice(1) })];
  env.DB.sqlite.prepare("UPDATE builds SET checked = 0").run();
  await call(ANN, "GET", "/api/board");
  const gone = async (id) => (await call(ANN, "GET", `/api/requests/${id}`)).builds[0].gone;
  assert.deepEqual([await gone(forever), await gone(retail)], [1, 0]);
});

const leaders = async (period = "month") => {
  kept.clear();
  const { requests, builds } = (await call(ANN, "GET", "/api/leaders"))[period];
  const points = (list) => list.map(({ name, score }) => [name, score]);
  return { requests: points(requests), builds: points(builds) };
};

test("points come from other players' votes and picks", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const build = (await call(ANN, "GET", `/api/requests/${id}`)).builds[0].id;
  assert.deepEqual(await leaders(), { requests: [], builds: [] }, "their own vote gives nothing");

  await call(BOB, "PUT", `/api/requests/${id}/vote`);
  await call(BOB, "PUT", `/api/builds/${build}/pick`);
  assert.deepEqual(await leaders(), { requests: [["Ann", 1]], builds: [] }, "the player who added the build gives nothing by picking it");

  await call(ANN, "PUT", `/api/builds/${build}/pick`);
  assert.deepEqual(await leaders(), { requests: [["Ann", 1]], builds: [["Mirelle", 10]] }, "a pick on their own request pays only the builder");

  await call(ADMIN, "PUT", `/api/builds/${build}/pick`);
  assert.deepEqual(await leaders(), { requests: [["Ann", 11]], builds: [["Mirelle", 20]] });
  const { requests, builds } = (await call(ANN, "GET", "/api/leaders")).month;
  assert.deepEqual([requests[0].title, requests[0].request, builds[0].title, builds[0].request], ["low ammo warning", id, "Alt Cooldowns", id]);

  env.DB.sqlite.prepare("UPDATE picks SET created = 1").run();
  await call(ANN, "PUT", `/api/builds/${build}/pick`);
  assert.deepEqual((await leaders()).builds, [], "picking the same build again doesn't move it to this month");
  env.DB.sqlite.prepare("UPDATE picks SET created = unixepoch()").run();

  await call(BOB, "DELETE", `/api/requests/${id}/vote`);
  await call(ADMIN, "DELETE", `/api/builds/${build}/pick`);
  assert.deepEqual(await leaders(), { requests: [], builds: [["Mirelle", 10]] });
  await call(BOB, "DELETE", "/api/me");
  assert.deepEqual((await leaders()).builds, [], "picks of a build whose player deleted their account give nothing");
  await call(ADMIN, "DELETE", `/api/requests/${id}`);
  assert.deepEqual(await leaders("all"), { requests: [], builds: [] });
});

test("a player's account has what they asked for, build and added, with all their points", async () => {
  const id = await ask();
  const hidden = await ask(ANN, "removed");
  await call(ANN, "DELETE", `/api/requests/${hidden}`);
  const other = await ask(ADMIN, "another");
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  await call(BOB, "PUT", `/api/requests/${other}/claim`);
  const build = (await call(ANN, "GET", `/api/requests/${id}`)).builds[0].id;
  await call(ADMIN, "PUT", `/api/requests/${id}/vote`);
  await call(ADMIN, "PUT", `/api/builds/${build}/pick`);

  const ann = await call(ANN, "GET", "/api/me");
  assert.deepEqual(
    ann.requests.map(({ request, votes, builds, builders }) => [request, votes, builds, builders]),
    [[id, 2, 1, 0]],
  );
  assert.deepEqual([ann.claims, ann.builds, ann.points, ann.key], [[], [], { requests: 11, authors: [] }, null]);

  const bob = await call(BOB, "GET", "/api/me");
  assert.deepEqual(
    bob.claims.map(({ request, title }) => [request, title]),
    [[other, "another"]],
  );
  assert.ok(Math.abs(bob.claims[0].ends - seconds() - 14 * DAY) < 5);
  assert.deepEqual(
    bob.builds.map(({ request, name, picks, slops, gone }) => [request, name, picks, slops, gone]),
    [[id, "Alt Cooldowns", 1, 0, 0]],
  );
  assert.deepEqual(bob.points, { requests: 0, authors: [{ name: "Mirelle", points: 10 }] });

  const { ends } = await call(BOB, "POST", "/api/key");
  assert.equal((await call(BOB, "GET", "/api/me")).key, ends);
});

test("the month's points start again and standing keeps them all", async () => {
  const old = await ask(ANN, "an old one");
  const recent = await ask(ANN, "a new one");
  for (const user of [BOB, ADMIN]) await call(user, "PUT", `/api/requests/${old}/vote`);
  const month = new Date();
  env.DB.sqlite.prepare("UPDATE votes SET created = ?").run(Date.UTC(month.getUTCFullYear(), month.getUTCMonth()) / 1000 - 1);
  assert.deepEqual((await leaders()).requests, []);
  await call(BOB, "PUT", `/api/requests/${recent}/vote`);
  kept.clear();
  const { month: now, all } = await call(ANN, "GET", "/api/leaders");
  assert.deepEqual([now.requests[0].score, now.requests[0].standing, now.requests[0].title], [1, 3, "a new one"]);
  assert.deepEqual([all.requests[0].score, all.requests[0].standing, all.requests[0].title], [3, 3, "an old one"]);
});

test("the finder runs when its route is called, and not when the board is read", async () => {
  let runs = 0;
  env.AI = {
    run: async () => {
      runs += 1;
      return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ reason: "", idea: null }) } }] };
    },
  };
  const forums = [...FORUMS.keys()];
  env.DB.sqlite
    .prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) SELECT value, ?, 1, NULL FROM json_each(?)")
    .run(seconds(), JSON.stringify(forums));
  env.DB.sqlite.prepare("INSERT INTO finder_forums (id, checked) VALUES ('digest', ?)").run(seconds());
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'A wish')").run();
  const baseFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === "https://us.forums.blizzard.com/en/wow/t/1.json") {
      return Response.json({ title: "A wish", post_stream: { posts: [{ cooked: "<p>I wish</p>" }] } });
    }
    return baseFetch(url, init);
  };
  try {
    await call(null, "GET", "/api/board");
    assert.equal(runs, 0);
    const answer = await call(null, "POST", "/api/finder", undefined, { Origin: "" });
    assert.equal(answer.status, 200);
    assert.deepEqual({ did: answer.did, id: answer.id, posted: answer.posted }, { did: "thread", id: "wow:1", posted: false });
    assert.equal(runs, 1);
    delete env.AI;
    const preview = await call(null, "POST", "/api/finder", undefined, { Origin: "" });
    assert.deepEqual([preview.status, preview.did], [200, "nothing"]);
  } finally {
    globalThis.fetch = baseFetch;
  }
});

test("the finder posts an idea from a XenForo forum onto its game's board", async () => {
  const feed = "https://forums.stardewvalley.net/forums/modding-discussion-creation.27/index.rss";
  const threadUrl = "https://forums.stardewvalley.net/threads/19435/";
  const answers = [
    { threads: [1] },
    { reason: "", idea: { title: "Automate petting", details: "Pet all animals each day.", icon: "Misc", searches: ["auto pet"] } },
    { wish: "I want my animals petted automatically.", addons: [] },
  ];
  env.AI = {
    run: async () => {
      const answer = answers.shift();
      return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] };
    },
  };
  const forums = [...FORUMS.keys()];
  env.DB.sqlite
    .prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) SELECT value, ?, 1, NULL FROM json_each(?)")
    .run(seconds(), JSON.stringify(forums.filter((id) => id !== "sdv:27")));
  env.DB.sqlite.prepare("INSERT INTO finder_forums (id, checked) VALUES ('digest', ?)").run(seconds());
  const baseFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === feed) {
      return new Response(
        '<rss version="2.0"><channel><item><title>Automate &amp; pet</title><pubDate>Thu, 14 Jan 2027 10:00:00 +0000</pubDate><guid isPermaLink="false">urn:xenforo:thread:19435</guid></item></channel></rss>',
      );
    }
    if (String(url) === threadUrl) return new Response('<div class="bbWrapper">I want my animals petted automatically.</div>');
    return baseFetch(url, init);
  };
  try {
    const scan = await call(null, "POST", "/api/finder", undefined, { Origin: "" });
    assert.deepEqual({ did: scan.did, id: scan.id }, { did: "scan", id: "sdv:27" });
    const read = await call(null, "POST", "/api/finder", undefined, { Origin: "" });
    assert.deepEqual({ did: read.did, id: read.id, posted: read.posted }, { did: "thread", id: "sdv:19435", posted: true });
    const { requests } = await call(null, "GET", "/api/requests?game=669&order=new");
    assert.deepEqual(
      { title: requests[0].title, source: requests[0].source, user: requests[0].user, icon: requests[0].icon },
      { title: "Automate petting", source: threadUrl, user: null, icon: 6420 },
    );
  } finally {
    globalThis.fetch = baseFetch;
    delete env.AI;
  }
});

test("request markdown reports verified files only for the requested editions", async () => {
  const emptyZip = Buffer.alloc(22);
  emptyZip.writeUInt32LE(0x06054b50);
  const hash = Buffer.from(await crypto.subtle.digest("SHA-1", emptyZip)).toString("hex");
  const downloadUrl = "https://edge.forgecdn.net/files/1/1/addon.zip";
  const source = { modId: 77, downloadUrl, fileLength: 22, hashes: [{ algo: 1, value: hash }] };
  const dated = "2026-12-01T00:00:00Z";
  const retail = { ...file(517, dated, 11), ...source };
  const forever = { ...file(88568, dated, 12), ...source };
  let downloads = 0;
  const provider = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) !== downloadUrl) return provider(url, init);
    downloads++;
    return new Response(emptyZip);
  };
  mods = [addon({ allowModDistribution: false, latestFiles: [retail, forever] })];
  const id = await ask(ANN, "Check archives", ["retail"]);
  const path = `/api/requests/${id}`;
  assert.equal((await call(BOB, "POST", path + "/builds", link)).status, 201);
  const detail = async () => {
    kept.clear();
    return (await call(ANN, "GET", path)).builds[0].archives;
  };
  assert.deepEqual(await detail(), { retail: { file: 11, check: null }, forever: { file: 12, check: null } });
  assert.equal(downloads, 0);
  const refresh = async () => {
    env.DB.sqlite.prepare("UPDATE builds SET checked = 0").run();
    await detail();
  };
  mods[0].allowModDistribution = true;
  await refresh();
  const archives = await detail();
  assert.deepEqual(archives.retail.check, { revision: 1, noToc: true, noLua: true });
  const markdown = await requestMarkdown({ request: new Request(SITE + path), env, waitUntil: (work) => background.push(work) }, String(id));
  const text = await markdown.text();
  assert.match(text, /file 11 for Retail contains no \.toc or \.lua file/);
  assert.doesNotMatch(text, /file 12 for/);
  mods[0].latestFiles = [{ ...retail, id: 13, hashes: [] }];
  await refresh();
  assert.deepEqual(await detail(), { retail: { file: 13, check: null } });
  env.DB.sqlite.prepare("UPDATE builds SET versions = versions").run();
  assert.deepEqual(await detail(), {});
  await refresh();
  assert.deepEqual(await detail(), { retail: { file: 13, check: null } });
});
