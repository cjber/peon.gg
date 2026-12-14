// The routes under peon.gg/api, over board.js and session.js.

import { plain, report, tell } from "./alerts.js";
import {
  addBuild,
  addComment,
  addReport,
  addRequest,
  hide,
  now,
  Refusal,
  readAccount,
  readBoard,
  readLeaders,
  readRequest,
  refreshBuilds,
  setClaim,
  setMark,
  setPick,
  setSlop,
  setVote,
} from "./board.js";
import { findAddon, readAddons } from "./curseforge.js";
import { createKey, currentUser, deleteAccount, endSession, finishLogin, keyEnds, requireUser, startLogin } from "./session.js";

const BUILD_FRESH_SECONDS = 3600;
const SHARED_FRESH_SECONDS = 60;

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const publicUser = (user) => user && { name: user.name, admin: user.admin };

const line = (text, ...values) => String.raw({ raw: text }, ...values.map(plain));

function announce({ env, waitUntil, url }, text, request) {
  const content = `${text.slice(0, 1800)}\n<${new URL(`/requests/${request}`, url)}>`;
  waitUntil(tell(env, content).catch((error) => console.error(error)));
}

function refreshStale(call, builds) {
  const { env, waitUntil } = call;
  const stale = builds.filter((build) => build.checked < now() - BUILD_FRESH_SECONDS);
  if (!stale.length) return;
  const work = refreshBuilds(env.DB, stale, (projects) => readAddons(projects, env.CURSEFORGE_API_KEY));
  waitUntil(work.catch((error) => report(call, "Reading builds from CurseForge", error)));
}

// One copy for a minute, for an answer that is the same for everybody. Raise SHAPE when an answer gains or loses a field,
// so that a new deployment never reads a copy the last one kept.
const SHAPE = 4;
async function cached({ url, waitUntil }, read) {
  const key = `${url.origin}${url.pathname}?shape=${SHAPE}`;
  const kept = await caches.default.match(key);
  if (kept) return kept.json();
  const body = await read();
  waitUntil(caches.default.put(key, Response.json(body, { headers: { "Cache-Control": `max-age=${SHARED_FRESH_SECONDS}` } })));
  return body;
}

// Visitors who are not signed in all read the same board.
const shared = async (call, read) => json(call.user ? { me: publicUser(call.user), ...(await read()) } : { me: null, ...(await cached(call, read)) });

const toggle = (change) => async (call, id, kind) => {
  await change(call.env.DB, requireUser(call.user), id, kind, call.method === "PUT");
  return json({});
};

// On the routes a player's AI agent may write to with its key. Votes, picks, slop, ratings and comments stay with players.
const AGENTS = true;

// [method, path, handler, AGENTS]. A :id in the path is a positive integer, handed over as a number.
const ROUTES = [
  [
    "GET",
    "/api/board",
    (call) =>
      shared(call, async () => {
        const board = await readBoard(call.env.DB, call.user);
        refreshStale(call, [...board.builds, ...board.best]);
        return board;
      }),
  ],
  [
    "GET",
    "/api/requests/:id",
    (call, id) =>
      shared(call, async () => {
        const page = await readRequest(call.env.DB, id, call.user);
        refreshStale(call, page.builds);
        return page;
      }),
  ],
  ["GET", "/api/leaders", async (call) => json(await cached(call, () => readLeaders(call.env.DB)))],
  [
    "POST",
    "/api/requests",
    async (call) => {
      const user = requireUser(call.user);
      const { id, title } = await addRequest(call.env.DB, user, await call.body());
      announce(call, line`${user.name} asked for: ${title}`, id);
      return json({ id }, 201);
    },
    AGENTS,
  ],
  ["PUT|DELETE", "/api/requests/:id/vote", toggle((db, user, id, _, on) => setVote(db, user, id, on))],
  [
    "PUT|DELETE",
    "/api/requests/:id/claim",
    async (call, id) => {
      const user = requireUser(call.user);
      const on = call.method === "PUT";
      const { title } = await setClaim(call.env.DB, user, id, on);
      if (on) announce(call, line`${user.name} is building: ${title}`, id);
      return json({});
    },
    AGENTS,
  ],
  [
    "POST",
    "/api/requests/:id/builds",
    async (call, id) => {
      const user = requireUser(call.user);
      const { request, addon } = await addBuild(call.env.DB, user, id, await call.body(), (link) => findAddon(link, call.env.CURSEFORGE_API_KEY));
      announce(call, line`${user.name} added ${addon.name} by ${addon.author} to: ${request.title}`, id);
      return json({}, 201);
    },
    AGENTS,
  ],
  [
    "POST",
    "/api/requests/:id/comments",
    async (call, id) => {
      const user = requireUser(call.user);
      const { request, build, body } = await addComment(call.env.DB, user, id, await call.body());
      announce(call, line`${user.name} on ${build?.name ?? request.title}: ${body}`, id);
      return json({}, 201);
    },
  ],
  ["PUT|DELETE", "/api/builds/:id/pick", toggle((db, user, id, _, on) => setPick(db, user, id, on))],
  ["PUT|DELETE", "/api/builds/:id/slop", toggle((db, user, id, _, on) => setSlop(db, user, id, on))],
  ["PUT|DELETE", "/api/builds/:id/marks/:word", toggle(setMark)],
  [
    "POST",
    "/api/reports",
    async (call) => {
      const user = requireUser(call.user);
      const input = await call.body();
      const { request, reason } = await addReport(call.env.DB, user, input);
      announce(call, line`Report from ${user.name} about ${input.kind} ${input.id}: ${reason}`, request);
      return json({}, 201);
    },
  ],
  [
    "DELETE",
    "/api/:word/:id",
    async (call, table, id) => {
      await hide(call.env.DB, requireUser(call.user), table, id);
      return json({});
    },
  ],
  [
    "GET",
    "/api/me",
    async ({ user, env }) => json(user ? { me: publicUser(user), ...(await readAccount(env.DB, user)), key: await keyEnds(user, env) } : { me: null }),
  ],
  ["POST", "/api/key", async ({ user, env }) => json(await createKey(requireUser(user), env), 201)],
  ["DELETE", "/api/me", ({ user, env }) => deleteAccount(user, env)],
  ["GET", "/api/login", ({ url, env }) => startLogin(url, env)],
  ["GET", "/api/login/callback", finishLogin],
  ["POST", "/api/logout", ({ request, env }) => endSession(request, env)],
].map(([methods, path, handler, agents = false]) => ({
  methods: methods.split("|"),
  path,
  pattern: new RegExp(`^${path.replaceAll(":id", "([1-9]\\d{0,14})").replaceAll(":word", "([a-z]+)")}$`),
  handler,
  agents,
}));

async function readBody(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (typeof body !== "object" || body === null) throw new Refusal(400, "That could not be read. Reload the page and try again.");
  return body;
}

export async function handle({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const { method } = request;
  let route;
  try {
    route = ROUTES.find((entry) => entry.methods.includes(method) && entry.pattern.test(url.pathname));
    if (!route) throw new Refusal(404, "There is nothing here.");
    const user = await currentUser(request, env);
    if (method !== "GET") {
      if (user?.agent && !route.agents)
        throw new Refusal(403, "A key can request an addon, claim a request and add a build. The rest is for players to do on the site.");
      // A browser names the page a write comes from; anything but this site is refused. A key is never sent by a browser on its own.
      if (!user?.agent && request.headers.get("Origin") !== url.origin) throw new Refusal(403, "That came from another site.");
    }
    const parts = url.pathname
      .match(route.pattern)
      .slice(1)
      .map((part) => (/^\d/.test(part) ? Number(part) : part));
    return await route.handler({ request, env, waitUntil, url, method, user, body: () => readBody(request) }, ...parts);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, error.status);
    waitUntil(report({ env, url }, `${method} ${route.path}`, error));
    return json({ error: "Something went wrong here. Try again in a minute." }, 500);
  }
}
