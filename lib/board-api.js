// The routes under peon.gg/api, over board.js and session.js.

import { GAMES } from "../public/lib/games.js";
import { line, report, tell } from "./alerts.js";
import {
  addBuild,
  addComment,
  addReport,
  addRequest,
  addVotes,
  checkBuildArchives,
  cleanList,
  countNews,
  hide,
  keepOpen,
  now,
  Refusal,
  readAccount,
  readBest,
  readBoard,
  readComments,
  readGameCounts,
  readLeaders,
  readRequest,
  readRequests,
  readUnneeded,
  refreshBuilds,
  reopen,
  seeNews,
  selectedFiles,
  setClaim,
  setMark,
  setPick,
  setSlop,
  setUnneeded,
  setVote,
  takeBackUnneeded,
  visibleRequest,
} from "./board.js";
import { findAddon, readAddons } from "./curseforge.js";
import { findIdeas } from "./finder.js";
import { repoExists } from "./github.js";
import { disconnect, disconnectAll, readApps } from "./oauth.js";
import {
  ban,
  bannable,
  createKey,
  currentUser,
  deleteAccount,
  endSession,
  finishLogin,
  keyEnds,
  requireUser,
  signedIn,
  signedOut,
  startLogin,
} from "./session.js";
import { checkWowArchive } from "./wow-archive.js";

const BUILD_FRESH_SECONDS = 3600;
// How long a copy of an answer counts as new to everybody. What reads every vote or pick is kept longer.
const SHARED_FRESH_SECONDS = 60;
const RANKS_FRESH_SECONDS = 600;

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const publicUser = async ({ env, user }) => user && { name: user.name, admin: user.admin, news: await countNews(env.DB, user) };

function announce({ env, waitUntil, url }, text, request) {
  const content = `${text.slice(0, 1800)}\n<${new URL(`/requests/${request}`, url)}>`;
  waitUntil(tell(env, content).catch((error) => console.error(error)));
}

function refreshStale(call, builds) {
  const { env, waitUntil } = call;
  const stale = builds.filter((build) => build.checked < now() - BUILD_FRESH_SECONDS);
  if (!stale.length) return;
  const work = refreshBuilds(env.DB, stale, (projects) => readAddons(projects, env.CURSEFORGE_API_KEY), checkWowArchive);
  waitUntil(work.catch((error) => report(call, "Reading builds from CurseForge", error)));
}

// Raise SHAPE when a kept answer gains or loses a field, so that a new deployment never reads a copy the last one kept.
const SHAPE = 13;
const BOARD = "/api/board";
const LEADERS = "/api/leaders";
const BEST = "/api/best";
const COUNTS = "/api/games";
// The lists for every game and each game's own, which a change to any request can be on, and the count of each game's requests.
const eachGame = (path) => [path, ...[...GAMES.keys()].map((game) => `${path}?game=${game}`)];
const BOARDS = [...eachGame(BOARD), COUNTS];
const BESTS = eachGame(BEST);
function keyOf({ url }, path) {
  const key = new URL(path, url);
  key.searchParams.set("shape", SHAPE);
  return key.href;
}

// One copy of an answer that is the same for everybody. `path` names it. Until it is twice as old as `seconds`, whoever
// finds it no longer new still gets it at once, and it is read again behind them.
async function cached(call, path, read, seconds = SHARED_FRESH_SECONDS) {
  const key = keyOf(call, path);
  const keep = (body, at, until) => caches.default.put(key, Response.json(body, { headers: { "Cache-Control": `max-age=${until - now()}`, "X-Read": at } }));
  const at = now();
  const kept = await caches.default.match(key);
  if (!kept) {
    const body = await read();
    call.waitUntil(keep(body, at, at + 2 * seconds));
    return body;
  }
  const body = await kept.json();
  const since = Number(kept.headers.get("X-Read"));
  if (since <= at - seconds) {
    // Counts as new for now, so that the next visitor does not have it read too. It still goes when it would have.
    await keep(body, at, since + 2 * seconds);
    const again = async () => {
      const fresh = await read();
      // Gone if something on it was removed meanwhile, which this may have been read before.
      if (await caches.default.match(key)) await keep(fresh, at, at + 2 * seconds);
    };
    call.waitUntil(again().catch((error) => report(call, `Reading ${path} again`, error)));
  }
  return body;
}

// So that players find what they just posted, claimed or removed.
const forget = (call, ...paths) => Promise.all(paths.map((path) => caches.default.delete(keyOf(call, path))));

async function listed(call, reading) {
  const [me, list] = await Promise.all([publicUser(call), reading.then((answer) => addVotes(call.env.DB, call.user, answer))]);
  return json({ me, ...list });
}

const idIn = (params, name) => {
  const value = params.get(name);
  if (value !== null && !/^[1-9]\d{0,14}$/.test(value)) throw new Refusal(400, "There are no such comments.");
  return value && Number(value);
};

const toggle = (change) => async (call, id, kind) => {
  await change(call.env.DB, requireUser(call.user), id, kind, call.method === "PUT");
  return json({});
};

// To everybody else these routes are not there.
const asAdmin = (act) => (call, id) => {
  if (!call.user?.admin) throw new Refusal(404, "There is nothing here.");
  return act(call, id);
};

// Who may write to a route besides a player on the site: the app they connected on /authorize, or their agent with its key.
// Picks, slop, ratings and comments stay with players.
const APPS = ["app"];
const AGENTS = ["app", "key"];

const readBestBuilds = (call, game) =>
  cached(
    call,
    game ? `${BEST}?game=${game}` : BEST,
    async () => {
      const best = await readBest(call.env.DB, game);
      refreshStale(call, best);
      return best;
    },
    RANKS_FRESH_SECONDS,
  );

// [method, path, handler, who else may write; "*" for a route open to any caller]. A :id in the path is a positive integer,
// handed over as a number.
const ROUTES = [
  [
    "GET",
    BOARD,
    (call) => {
      const { game } = cleanList([["game", call.url.searchParams.get("game") ?? ""]]);
      return listed(
        call,
        cached(call, game ? `${BOARD}?game=${game}` : BOARD, async () => {
          const [board, best] = await Promise.all([readBoard(call.env.DB, Number(game)), readBestBuilds(call, Number(game))]);
          refreshStale(call, board.builds);
          return { ...board, best };
        }),
      );
    },
  ],
  // Called by the scheduled Worker in workers/finder; its own D1 state throttles it, so it needs no player or secret.
  ["POST", "/api/finder", async (call) => json(await findIdeas(call)), ["*"]],
  [
    "GET",
    "/api/requests",
    (call) => {
      const list = cleanList(call.url.searchParams);
      const read = () => readRequests(call.env.DB, list);
      // Hardly two players type the same search, so a copy of its answer would serve nobody.
      return listed(call, list.search ? read() : cached(call, `/api/requests?${new URLSearchParams(list)}`, read));
    },
  ],
  [
    "GET",
    "/api/requests/:id",
    async (call, id) => {
      const read = async () => {
        const page = await readRequest(call.env.DB, id, call.user);
        refreshStale(call, page.builds);
        return page;
      };
      const [me, page] = await Promise.all([publicUser(call), call.user ? read() : cached(call, call.url.pathname, read)]);
      return json({ me, ...page });
    },
  ],
  [
    "GET",
    "/api/requests/:id/comments",
    async ({ env, user, url: { searchParams } }, id) => {
      await visibleRequest(env.DB, id);
      return json(await readComments(env.DB, user, id, { before: idIn(searchParams, "before"), build: idIn(searchParams, "build") }));
    },
  ],
  ["GET", COUNTS, async (call) => json({ games: await cached(call, COUNTS, () => readGameCounts(call.env.DB)) })],
  [
    "GET",
    LEADERS,
    async (call) => {
      const [me, leaders] = await Promise.all([publicUser(call), cached(call, LEADERS, () => readLeaders(call.env.DB), RANKS_FRESH_SECONDS)]);
      return json({ me, ...leaders });
    },
  ],
  [
    "POST",
    "/api/requests",
    async (call) => {
      const user = requireUser(call.user);
      const { id, title } = await addRequest(call.env.DB, user, await call.body());
      announce(call, line`${user.name} asked for: ${title}`, id);
      await forget(call, ...BOARDS);
      return json({ id }, 201);
    },
    AGENTS,
  ],
  ["PUT|DELETE", "/api/requests/:id/vote", toggle((db, user, id, _, on) => setVote(db, user, id, on)), APPS],
  [
    "PUT|DELETE",
    "/api/requests/:id/claim",
    async (call, id) => {
      const user = requireUser(call.user);
      const on = call.method === "PUT";
      // The repository is optional, and older clients send no body, or an empty one.
      const sent = on && (await call.request.clone().text()).trim();
      const { title } = await setClaim(call.env.DB, user, id, on, sent ? await call.body() : {}, (repo) => repoExists(repo));
      if (on) announce(call, line`${user.name} is building: ${title}`, id);
      await forget(call, ...BOARDS, `/api/requests/${id}`);
      return json({});
    },
    AGENTS,
  ],
  [
    "POST",
    "/api/requests/:id/builds",
    async (call, id) => {
      const user = requireUser(call.user);
      const { request, addon } = await addBuild(call.env.DB, user, id, await call.body(), (link, game) => findAddon(link, game, call.env.CURSEFORGE_API_KEY));
      call.waitUntil(checkBuildArchives(call.env.DB, addon, checkWowArchive).catch((error) => report(call, "Checking a build archive", error)));
      announce(call, line`${user.name} added ${addon.name} by ${addon.author} to: ${request.title}`, id);
      await forget(call, ...BOARDS, `/api/requests/${id}`);
      const receipt = { name: addon.name, author: addon.author, url: addon.url };
      if (addon.game === 1) {
        receipt.project = addon.project;
        receipt.files = selectedFiles(addon);
      }
      return json(receipt, 201);
    },
    AGENTS,
  ],
  [
    "PUT",
    "/api/requests/:id/unneeded",
    async (call, id) => {
      const user = requireUser(call.user);
      const { title, reason, closed, first } = await setUnneeded(call.env.DB, user, id, await call.body());
      const text = line`${user.name} says this is not needed any more: ${title}. ${reason}`;
      if (closed && !user.admin) announce(call, text, id);
      else if (first) announce(call, `${text}\nAccept or dismiss it: <${new URL("/account/", call.url)}>`, id);
      await forget(call, ...BOARDS, ...BESTS, `/api/requests/${id}`);
      return json({});
    },
    APPS,
  ],
  [
    "DELETE",
    "/api/requests/:id/unneeded",
    async (call, id) => {
      await takeBackUnneeded(call.env.DB, requireUser(call.user), id);
      await forget(call, `/api/requests/${id}`);
      return json({});
    },
    APPS,
  ],
  [
    "DELETE",
    "/api/requests/:id/closed",
    async (call, id) => {
      await reopen(call.env.DB, requireUser(call.user), id);
      await forget(call, ...BOARDS, ...BESTS, `/api/requests/${id}`);
      return json({});
    },
    APPS,
  ],
  [
    "POST",
    "/api/requests/:id/kept",
    asAdmin(async (call, id) => {
      await keepOpen(call.env.DB, id, await call.body());
      await forget(call, `/api/requests/${id}`);
      return json({});
    }),
    APPS,
  ],
  [
    "POST",
    "/api/bans",
    asAdmin(async (call) => {
      const { url, env } = call;
      const { player } = await call.body();
      const user = await bannable(player, env);
      await disconnectAll(url, user, env);
      const requests = await ban(user, env);
      call.waitUntil(tell(env, line`Banned ${user.name}, Discord ID ${user.id}`).catch((error) => console.error(error)));
      await forget(call, ...BOARDS, ...BESTS, LEADERS, ...requests.map((id) => `/api/requests/${id}`));
      return json({}, 201);
    }),
    APPS,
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
    APPS,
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
      const request = await hide(call.env.DB, requireUser(call.user), table, id);
      await forget(call, ...BOARDS, ...BESTS, LEADERS, `/api/requests/${request}`);
      return json({});
    },
    APPS,
  ],
  [
    "GET",
    "/api/me",
    async (call) => {
      const { user, env } = call;
      if (!user) return json({ me: null });
      const unneeded = user.admin ? await readUnneeded(env.DB) : [];
      return json({ me: await publicUser(call), ...(await readAccount(env.DB, user)), key: await keyEnds(user, env), unneeded });
    },
  ],
  [
    "PUT",
    "/api/me/news",
    async (call) => {
      await seeNews(call.env.DB, requireUser(call.user), await call.body());
      return json({});
    },
  ],
  ["POST", "/api/key", async ({ user, env }) => json(await createKey(requireUser(user), env), 201)],
  [
    "DELETE",
    "/api/me",
    async (call) => {
      const { url, user, env } = call;
      await disconnectAll(url, signedIn(user), env);
      const requests = await deleteAccount(user, env);
      await forget(call, ...BOARDS, ...BESTS, LEADERS, ...requests.map((id) => `/api/requests/${id}`));
      return signedOut();
    },
  ],
  ["GET", "/api/apps", async ({ url, user, env }) => json({ apps: user ? await readApps(url, user, env) : [] })],
  [
    "DELETE",
    "/api/apps/:grant",
    async ({ url, user, env }, grant) => {
      await disconnect(url, signedIn(user), env, grant);
      return json({});
    },
  ],
  ["GET", "/api/login", ({ url, env }) => startLogin(url, env)],
  ["GET", "/api/login/callback", finishLogin],
  ["POST", "/api/logout", ({ request, env }) => endSession(request, env)],
].map(([methods, path, handler, open = []]) => ({
  methods: methods.split("|"),
  path,
  pattern: new RegExp(`^${path.replaceAll(":id", "([1-9]\\d{0,14})").replaceAll(":word", "([a-z]+)").replaceAll(":grant", "([\\w-]{16})")}$`),
  handler,
  open,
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

/** `caller` is the player an app acts for, when /mcp has already checked its token. */
export async function handle({ request, env, waitUntil, caller }) {
  const url = new URL(request.url);
  const { method } = request;
  let route;
  try {
    route = ROUTES.find((entry) => entry.methods.includes(method) && entry.pattern.test(url.pathname));
    if (!route) throw new Refusal(404, "There is nothing here.");
    const user = caller ?? (await currentUser(request, env));
    if (method !== "GET" && !route.open.includes("*")) {
      if (user && user.via !== "site") {
        if (!route.open.includes(user.via))
          throw new Refusal(403, "A key can request an addon, claim a request and add a build. The rest is for players to do on the site.");
        // A browser names the page a write comes from; anything but this site is refused. It never sends a key or an app's token on its own.
      } else if (request.headers.get("Origin") !== url.origin) throw new Refusal(403, "That came from another site.");
    }
    const parts = url.pathname
      .match(route.pattern)
      .slice(1)
      .map((part) => (/^\d{1,15}$/.test(part) ? Number(part) : part));
    return await route.handler({ request, env, waitUntil, url, method, user, body: () => readBody(request) }, ...parts);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, error.status);
    waitUntil(report({ env, url }, `${method} ${route.path}`, error));
    return json({ error: "Something went wrong here. Try again in a minute." }, 500);
  }
}
