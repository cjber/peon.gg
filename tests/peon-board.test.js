// The requests API of peon.gg, run whole against SQLite with the real migrations. Only Discord, CurseForge and the edge cache are faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test, { afterEach, beforeEach } from "node:test";

import { handle } from "../lib/board-api.js";

const SITE = "https://peon.gg";
const migrations = new URL("../db/migrations/", import.meta.url);
const schema = fs.readdirSync(migrations).sort().map((name) => fs.readFileSync(new URL(name, migrations), "utf8")).join("\n");
const DAY = 86_400;
const seconds = () => Math.floor(Date.now() / 1000);

// The part of D1's interface the site uses, over node's SQLite.
class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec(schema);
  }
  prepare(sql) {
    const statement = this.sqlite.prepare(sql);
    const bound = (values) => ({
      bind: (...next) => bound(next),
      first: async () => statement.get(...values) ?? null,
      all: async () => ({ results: statement.all(...values) }),
      run: async () => ({ meta: { changes: Number(statement.run(...values).changes) } }),
    });
    return bound([]);
  }
  batch(statements) {
    return Promise.all(statements.map((statement) => statement.run()));
  }
}

const idAged = (days, n = 0) => String(((BigInt(Date.now() - days * DAY * 1000) - 1_420_070_400_000n) << 22n) + BigInt(n));
const ANN = { id: idAged(900, 1), name: "Ann" };
const BOB = { id: idAged(900, 2), name: "Bob" };
const NEW = { id: idAged(3), name: "New" };
const ADMIN = { id: idAged(900, 3), name: "Admin" };

const file = (version, fileDate) => ({ fileDate, sortableGameVersions: [{ gameVersionTypeId: version }] });
const addon = (over = {}) => ({
  id: 77,
  slug: "alt-cooldowns",
  name: "Alt Cooldowns",
  isAvailable: true,
  links: { websiteUrl: "https://www.curseforge.com/wow/addons/alt-cooldowns" },
  authors: [{ name: "Mirelle" }],
  screenshots: [{ url: "https://media.forgecdn.net/a.png" }],
  latestFiles: [file(88568, "2026-12-01T00:00:00Z")],
  ...over,
});

const realFetch = globalThis.fetch;
let env;
let sent;
let mods;
let background;
let kept;

beforeEach(() => {
  env = {
    DB: new D1(),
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
  globalThis.caches = { default: { match: async (key) => kept.get(key)?.clone(), put: async (key, response) => void kept.set(key, response) } };
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url, init });
    if (url.startsWith("https://api.curseforge.com/")) return Response.json({ data: mods });
    if (url === env.DISCORD_WEBHOOK_URL) return new Response(null, { status: 204 });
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
  env.DB.sqlite.prepare("INSERT OR IGNORE INTO users VALUES (?, ?)").run(id, name);
  env.DB.sqlite.prepare("INSERT OR IGNORE INTO sessions VALUES (?, ?, ?)").run(Buffer.from(digest).toString("hex"), id, seconds() + DAY);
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

const ask = async (user = ANN, title = "low ammo warning") => (await call(user, "POST", "/api/requests", { title, body: "", icon: 132382 })).id;
const link = { url: "https://www.curseforge.com/wow/addons/alt-cooldowns" };

test("a request keeps the player's own words and starts with their vote", async () => {
  const title = "  disenchant all <b>button</b> lol ";
  const { status, id } = await call(ANN, "POST", "/api/requests", { title, body: "sick of it", icon: 132873 });
  assert.equal(status, 201);
  const { requests, me } = await call(ANN, "GET", "/api/board");
  assert.deepEqual(me, { name: "Ann", admin: false });
  assert.equal(requests.length, 1);
  assert.deepEqual({ ...requests[0], created: 0 }, { id, title: title.trim(), body: "sick of it", icon: 132873, created: 0, source: null, user: "Ann", votes: 1, builds: 0, voted: 1 });
});

test("players' own requests outrank found ideas until those have twice the votes", async () => {
  const add = env.DB.sqlite.prepare("INSERT INTO requests (id, user_id, title, body, icon, created, source_url) VALUES (?, ?, ?, '', 132382, ?, ?)");
  const vote = env.DB.sqlite.prepare("INSERT INTO votes (request_id, user_id) VALUES (?, ?)");
  for (const player of [ANN, BOB, ADMIN]) await signIn(player);
  const old = seconds() - 30 * DAY;
  const put = (id, title, created, source, voters) => {
    add.run(id, source ? null : ANN.id, title, created, source);
    for (const { id: voter } of voters) vote.run(id, voter);
  };
  put(1, "found, three votes", old, "https://example.com/1", [ANN, BOB, ADMIN]);
  put(2, "found, two votes", seconds(), "https://example.com/2", [ANN, BOB]);
  put(3, "asked last month, one vote", old, null, [ANN]);
  put(4, "asked today, one vote", seconds(), null, [ANN]);
  const { requests } = await call(null, "GET", "/api/board");
  assert.deepEqual(requests.map(({ id }) => id), [4, 1, 3, 2]);
});

test("votes count once per player and order the board", async () => {
  const first = await ask(ANN, "first one");
  const second = await ask(ANN, "second one");
  await call(BOB, "PUT", `/api/requests/${first}/vote`);
  await call(BOB, "PUT", `/api/requests/${first}/vote`);
  assert.deepEqual((await call(null, "GET", "/api/board")).requests.map(({ id, votes }) => [id, votes]), [[first, 2], [second, 1]]);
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
  assert.equal((await call(ANN, "POST", "/api/requests", { title: "one more", body: "", icon: 132382 })).status, 429);
  await call(ANN, "DELETE", "/api/me");
  assert.equal((await call(ANN, "POST", "/api/requests", { title: "one more", body: "", icon: 132382 })).status, 429, "a new account on the same Discord login");
});

test("requests sent together cannot pass the daily limit", async () => {
  await signIn(ANN);
  const answers = await Promise.all(Array.from({ length: 8 }, (_, n) => call(ANN, "POST", "/api/requests", { title: `request ${n}`, body: "", icon: 132382 })));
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
  assert.deepEqual((await claims()).sort(), [["Ann", 0], ["Bob", 1]]);
  env.DB.sqlite.prepare("UPDATE claims SET created = ? WHERE user_id = ?").run(seconds() - 15 * DAY, ANN.id);
  assert.deepEqual(await claims(), [["Bob", 1]]);
  assert.equal((await call(BOB, "POST", `/api/requests/${id}/builds`, link)).status, 201);
  assert.deepEqual(await claims(), []);
});

test("a build shows what CurseForge says about it and is added once", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const { builds } = await call(BOB, "GET", `/api/requests/${id}`);
  assert.deepEqual([builds[0].name, builds[0].author, builds[0].image, builds[0].mine], ["Alt Cooldowns", "Mirelle", "https://media.forgecdn.net/a.png", 1]);
  assert.equal((await call(ANN, "POST", `/api/requests/${id}/builds`, link)).status, 409);
});

test("only a public WoW: Forever addon with a screenshot can be added", async () => {
  const id = await ask();
  const add = async (url) => (await call(BOB, "POST", `/api/requests/${id}/builds`, { url })).status;
  for (const url of ["nonsense", "https://evil.example/wow/addons/alt-cooldowns", "https://www.curseforge.com/minecraft/mc-mods/jei", undefined]) assert.equal(await add(url), 400, url);
  for (const [over, status] of [[{ screenshots: [] }, 400], [{ latestFiles: [file(517, "2026-12-01T00:00:00Z")] }, 400], [{ isAvailable: false }, 404]]) {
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
  assert.deepEqual([top.id, top.picks, top.picked, top.looks, top.my_looks, top.works], [two.id, 1, 1, 1, 1, 0]);
  assert.equal(other.picks, 0);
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
  await call(BOB, "DELETE", `/api/builds/${await build()}`);
  assert.equal(await build(), undefined);
  assert.equal(await add(), 201);
  await call(ADMIN, "DELETE", `/api/builds/${await build()}`);
  assert.equal(await add(), 409);
});

test("visitors who are not signed in share a copy of a page that names no one as signed in", async () => {
  await ask();
  await call(ANN, "GET", "/api/board");
  assert.equal(kept.size, 0);
  const first = await call(null, "GET", "/api/board");
  await ask(BOB, "a later one");
  const second = await call(null, "GET", "/api/board");
  assert.deepEqual([second.me, second.requests], [null, first.requests]);
  assert.equal((await call(ANN, "GET", "/api/board")).requests.length, 2);
});

test("a problem cannot be filed against another request's build", async () => {
  const id = await ask();
  await call(BOB, "POST", `/api/requests/${id}/builds`, link);
  const { builds } = await call(ANN, "GET", `/api/requests/${id}`);
  const other = await ask(ANN, "something else");
  assert.equal((await call(ANN, "POST", `/api/requests/${other}/comments`, { body: "broken", build: builds[0].id })).status, 400);
});

test("only its author or the admin can remove something", async () => {
  const id = await ask();
  assert.equal((await call(BOB, "DELETE", `/api/requests/${id}`)).status, 403);
  assert.equal((await call(ADMIN, "DELETE", `/api/requests/${id}`)).status, 200);
  assert.equal((await call(ANN, "GET", `/api/requests/${id}`)).status, 404);
  assert.equal((await call(null, "GET", "/api/board")).requests.length, 0);
});

test("new requests and reports reach the site's Discord channel without pinging anyone", async () => {
  const id = await ask(ANN, "@everyone look");
  await call(BOB, "POST", "/api/reports", { kind: "requests", id, reason: "spam\n# [see](https://evil.example)" });
  const posts = sent.filter(({ url }) => url === env.DISCORD_WEBHOOK_URL).map(({ init }) => JSON.parse(init.body));
  assert.equal(posts.length, 2);
  assert.match(posts[1].content, new RegExp(`^Report from Bob.*: spam \\\\# \\\\\\[see\\\\\\]\\\\\\(https://evil.example\\\\\\)\\n<https://peon.gg/requests/${id}>$`));
  for (const post of posts) assert.deepEqual(post.allowed_mentions, { parse: [] });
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

test("signing in never leaves the site", async () => {
  for (const to of ["https://evil.example/x", "//evil.example/x", "/\\evil.example/x", "/.//evil.example/x", "/a/..//evil.example/x"]) {
    const { response } = await call(null, "GET", "/api/login?to=" + encodeURIComponent(to));
    const state = new URL(response.headers.get("Location")).searchParams.get("state");
    const done = await call(null, "GET", `/api/login/callback?code=c&state=${state}`, null, { Cookie: response.headers.get("Set-Cookie").split(";")[0] });
    assert.equal(new URL(done.response.headers.get("Location"), SITE).origin, SITE, to);
  }
});

test("deleting an account takes its votes and comments and leaves its requests without a name", async () => {
  const id = await ask();
  await call(ANN, "POST", `/api/requests/${id}/comments`, { body: "please" });
  assert.equal((await call(ANN, "DELETE", "/api/me")).status, 204);
  const { request, comments } = await call(null, "GET", `/api/requests/${id}`);
  assert.deepEqual([request.user, request.votes, comments.length], [null, 0, 0]);
});
