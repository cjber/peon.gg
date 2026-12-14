// What the addon requests on peon.gg store and who may change it. `db` is a D1 database.
// Every refusal is a Refusal, whose message the page shows to the player as it is.

import { ICON_CHOICES } from "../public/lib/icon-choices.js";
import { VERSIONS } from "../public/lib/versions.js";

const DAY = 86_400;
export const CLAIM_SECONDS = 14 * DAY;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const MARKS = ["works", "easy", "looks"];
// How many requests come at a time: to a page, and to an agent that looks for one like its own.
const SIZES = { 20: 20, 100: 100 };
const COMMENTS = 50;
const ORDERS = { hot: "heat DESC,", new: "", top: "recent DESC," };
// How far back the votes that order "top" go. Without one, all of them count.
const PERIODS = { day: DAY, week: WEEK, month: MONTH };
// A closed request is not needed any more, and only the list of those has it.
const PROGRESS = {
  "": "closed IS NULL",
  unclaimed: "closed IS NULL AND builds = 0 AND builders = 0",
  building: "closed IS NULL AND builders > 0",
  built: "closed IS NULL AND builds > 0",
  closed: "closed IS NOT NULL",
};
// The builds of one request. One that more players call slop than pick goes last.
const BEST_FIRST = "slops > picks, picks DESC, slops, created, id";
// What one player may do in a day. Attempts to add a build count too, since each one asks CurseForge, and
// `apps` counts looking at the apps one has connected and being asked to connect one.
const DAILY = { requests: 5, comments: 40, builds: 20, claims: 20, reports: 20, unneeded: 10, clicks: 500, apps: 60 };
// The values of `hidden` on a request, build or comment that was taken down.
export const BY_AUTHOR = 1;
export const BY_ADMIN = 2;
// Whether only the player who asked has a part in request `r`. Once somebody else voted for it or added an addon, it is not theirs to take away.
export const ALONE = `NOT EXISTS (SELECT 1 FROM votes v WHERE v.request_id = r.id AND v.user_id <> r.user_id)
  AND NOT EXISTS (SELECT 1 FROM builds b WHERE b.request_id = r.id AND b.hidden = 0 AND b.user_id IS NOT r.user_id)`;

export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const now = () => Math.floor(Date.now() / 1000);
export const today = () => Math.floor(now() / DAY);

export const rows = async (statement) => (await statement.all()).results;
const withVersions = (row) => row && { ...row, versions: JSON.parse(row.versions) };

// When the newest of an addon's files for any of these versions came out, or null when it has none.
const releasedFor = ({ released }, versions) => Math.max(0, ...versions.map((version) => released[version] ?? 0)) || null;

function cleanText(value, { name, min, max }) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min) throw new Refusal(400, `${name} is too short.`);
  if (text.length > max) throw new Refusal(400, `${name} can be ${max} characters at most.`);
  return text;
}

// Counts and checks in one statement, so requests sent together cannot pass the limit.
export async function countToday(db, kind, user) {
  if (user.admin) return;
  const counted = await db
    .prepare("INSERT INTO limits (user_id, kind, day, count) VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count")
    .bind(user.id, kind, today(), DAILY[kind])
    .first();
  if (!counted) throw new Refusal(429, "You have reached today's limit. Try again tomorrow.");
}

export async function visibleRequest(db, id) {
  const request = await db.prepare("SELECT id, title, body, versions, closed FROM requests WHERE id = ? AND hidden = 0").bind(id).first();
  if (!request) throw new Refusal(404, "That request is not here any more.");
  return withVersions(request);
}

// A request that somebody can start on.
async function openRequest(db, id) {
  const request = await visibleRequest(db, id);
  if (request.closed) throw new Refusal(409, "That request is not needed any more.");
  return request;
}

async function visibleBuild(db, id) {
  if (!Number.isSafeInteger(id)) throw new Refusal(400, "Pick an addon from the list.");
  const build = await db
    .prepare("SELECT b.id, b.request_id, b.name FROM builds b JOIN requests r ON r.id = b.request_id WHERE b.id = ? AND b.hidden = 0 AND r.hidden = 0")
    .bind(id)
    .first();
  if (!build) throw new Refusal(404, "That addon is not here any more.");
  return build;
}

/** Which list of requests an address asks for, with the defaults filled in. */
export function cleanList(params) {
  const list = { order: "hot", period: "", version: "", progress: "", size: "20", page: "1", ...Object.fromEntries(params) };
  const { order, period, version, progress, size, page } = list;
  const known =
    Object.hasOwn(ORDERS, order) &&
    (!period || Object.hasOwn(PERIODS, period)) &&
    Object.hasOwn(PROGRESS, progress) &&
    Object.hasOwn(SIZES, size) &&
    (!version || VERSIONS.has(version));
  if (!known || !/^[1-9]\d{0,3}$/.test(page)) throw new Refusal(400, "There is no such list of requests.");
  return { order, period: order === "top" ? period : "", version, progress, size, page };
}

/**
 * One page of requests, the same for everybody, and whether more follow. In the order "hot" a vote counts for less each
 * day until it is a month old, so an old favourite makes room. A vote on a player's own request counts twice a vote on
 * an idea found elsewhere, and a new one starts higher for its first week. The order "top" with a period has only the
 * requests voted for in it, those with the most of those votes first. Requests that are level go newest first.
 */
export async function readRequests(db, { order, period, version, progress, size, page }) {
  const at = now();
  const limit = SIZES[size];
  const since = period ? at - PERIODS[period] : 0;
  const found = await rows(
    db
      .prepare(
        `WITH listed AS (
           SELECT r.*, COALESCE(v.votes, 0) AS votes, COALESCE(v.recent, 0) AS recent,
             (SELECT COUNT(*) FROM builds b WHERE b.request_id = r.id AND b.hidden = 0) AS builds,
             (SELECT COUNT(*) FROM claims c WHERE c.request_id = r.id AND c.created > ?2) AS builders,
             COALESCE(v.fresh, 0) * IIF(r.source_url IS NULL, 2, 1) + IIF(r.source_url IS NULL, 3 * MAX(0, 1 - (?1 - r.created) / ${WEEK}.0), 0) AS heat
           FROM requests r
             LEFT JOIN (SELECT request_id, COUNT(*) AS votes, SUM(created > ?6) AS recent, SUM(MAX(0, 1 - (?1 - created) / ${MONTH}.0)) AS fresh FROM votes GROUP BY request_id) v
               ON v.request_id = r.id
           WHERE r.hidden = 0 AND (?3 = '' OR EXISTS (SELECT 1 FROM json_each(r.versions) WHERE value = ?3))
         )
         SELECT l.id, l.title, SUBSTR(l.body, 1, 240) AS body, l.icon, l.versions, l.created, l.closed, l.source_url AS source, u.name AS user, l.votes, l.builds, l.builders,
           (SELECT JSON_GROUP_ARRAY(JSON_OBJECT('id', id, 'name', name, 'author', author, 'picks', picks, 'downloads', downloads)) FROM (SELECT * FROM (
              SELECT b.id, b.name, b.author, b.downloads, b.created, (SELECT COUNT(*) FROM picks p WHERE p.build_id = b.id) AS picks, (SELECT COUNT(*) FROM slops s WHERE s.build_id = b.id) AS slops
              FROM builds b WHERE b.request_id = l.id AND b.hidden = 0
            ) ORDER BY ${BEST_FIRST} LIMIT 5)) AS best
         FROM listed l LEFT JOIN users u ON u.id = l.user_id
         WHERE ${PROGRESS[progress]} AND (?6 = 0 OR recent > 0) ORDER BY ${ORDERS[order]} l.created DESC, l.id DESC LIMIT ?4 OFFSET ?5`,
      )
      .bind(at, at - CLAIM_SECONDS, version, limit + 1, limit * (page - 1), since),
  );
  const requests = found.slice(0, limit).map((row) => ({ ...withVersions(row), best: JSON.parse(row.best) }));
  return { at, requests, more: found.length > limit };
}

/** Puts this player's own votes on a list read for everybody, counting those they cast since it was read. */
export async function addVotes(db, user, { at, requests, ...rest }) {
  const voted = new Map();
  if (user) {
    const votes = db.prepare("SELECT request_id AS id, created FROM votes WHERE user_id = ? AND request_id IN (SELECT value FROM json_each(?))");
    for (const { id, created } of await rows(votes.bind(user.id, JSON.stringify(requests.map(({ id }) => id))))) voted.set(id, created);
  }
  return {
    ...rest,
    requests: requests.map((request) => ({ ...request, votes: request.votes + Number(voted.get(request.id) > at), voted: Number(voted.has(request.id)) })),
  };
}

/** What the home page opens with: the first requests, who is building and what was built. The same for everybody. */
export async function readBoard(db) {
  const since = now() - CLAIM_SECONDS;
  const [requests, claims, builds, best] = await Promise.all([
    readRequests(db, cleanList([])),
    rows(
      db
        .prepare(
          `SELECT c.request_id AS request, r.title, u.name AS user, c.created
           FROM claims c JOIN users u ON u.id = c.user_id JOIN requests r ON r.id = c.request_id
           WHERE c.created > ? AND r.hidden = 0 AND r.closed IS NULL ORDER BY c.created DESC LIMIT 100`,
        )
        .bind(since),
    ),
    rows(
      db.prepare(
        `SELECT b.request_id AS request, r.title, b.project_id AS project, b.name, b.checked, b.created
         FROM builds b JOIN requests r ON r.id = b.request_id
         WHERE b.hidden = 0 AND b.gone = 0 AND r.hidden = 0 AND r.closed IS NULL ORDER BY b.created DESC, b.id DESC LIMIT 6`,
      ),
    ),
    rows(
      db.prepare(
        `WITH scored AS (
           SELECT b.*,
             (SELECT COUNT(*) FROM picks p WHERE p.build_id = b.id AND p.user_id <> b.user_id) AS picks,
             (SELECT COUNT(*) FROM slops s WHERE s.build_id = b.id) AS slops
           FROM builds b JOIN requests r ON r.id = b.request_id WHERE b.hidden = 0 AND b.gone = 0 AND r.hidden = 0 AND r.closed IS NULL
         ), addons AS (
           SELECT request_id AS request, project_id AS project, name, author, image, downloads, checked, id,
             SUM(picks) OVER (PARTITION BY project_id) AS picks, SUM(slops) OVER (PARTITION BY project_id) AS slops,
             ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY picks DESC, slops, id DESC) AS place
           FROM scored
         )
         SELECT request, project, name, author, image, downloads, checked, picks FROM addons
         WHERE place = 1 AND picks > 0 AND slops <= picks ORDER BY picks DESC, slops, downloads DESC, id DESC LIMIT 3`,
      ),
    ),
  ]);
  return { ...requests, claims, builds, best };
}

/** The newest comments on a request, or the open problems with one of its builds, oldest first. `before` is the id of the first one already read. */
export async function readComments(db, user, request, { before, build }) {
  const found = await rows(
    db
      .prepare(
        `SELECT c.id, c.body, c.created, c.build_id AS build, u.name AS user, c.user_id IS ?1 AND ?1 IS NOT NULL AS mine, IIF(?5, c.user_id, NULL) AS player
         FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN builds b ON b.id = c.build_id
         WHERE c.request_id = ?2 AND c.hidden = 0 AND COALESCE(b.hidden, 0) = 0 AND (?3 IS NULL OR c.id < ?3)
           AND (?4 IS NULL OR (c.build_id = ?4 AND c.created > b.released))
         ORDER BY c.id DESC LIMIT ${COMMENTS + 1}`,
      )
      .bind(user?.id ?? null, request, before, build, user?.admin ? 1 : 0),
  );
  return { comments: found.slice(0, COMMENTS).reverse(), earlier: found.length > COMMENTS };
}

/** One request with its builds, claims and newest comments. `player` is the id of whoever posted something, which only the admin gets. */
export async function readRequest(db, id, user) {
  await visibleRequest(db, id);
  const me = user?.id ?? null;
  const admin = user?.admin ? 1 : 0;
  const [request, builds, claims, comments] = await Promise.all([
    db
      .prepare(
        `SELECT r.id, r.title, r.body, r.icon, r.versions, r.created, r.closed, r.closed_reason AS reason, r.closed_url AS settled,
           r.source_url AS source, u.name AS user, r.user_id IS ?1 AND ?1 IS NOT NULL AS mine, IIF(?3, r.user_id, NULL) AS player,
           ?3 OR (r.user_id IS ?1 AND ?1 IS NOT NULL AND ${ALONE}) AS removable, ?3 OR (r.user_id IS ?1 AND ?1 IS NOT NULL AND r.closed_by_admin = 0) AS reopenable,
           (SELECT COUNT(*) FROM unneeded n WHERE n.request_id = r.id AND n.state = 'waiting') AS unneeded,
           EXISTS (SELECT 1 FROM unneeded n WHERE n.request_id = r.id AND n.state = 'waiting' AND n.user_id = ?1) AS my_unneeded,
           (SELECT COUNT(*) FROM votes v WHERE v.request_id = r.id) AS votes,
           EXISTS (SELECT 1 FROM votes v WHERE v.request_id = r.id AND v.user_id = ?1) AS voted
         FROM requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?2`,
      )
      .bind(me, id, admin)
      .first(),
    // A problem counts until the addon's next release.
    rows(
      db
        .prepare(
          `SELECT b.id, b.project_id AS project, b.url, b.name, b.author, b.image, b.downloads, b.versions, b.released, b.checked, b.gone, b.user_id IS ?1 AND ?1 IS NOT NULL AS mine,
             IIF(?3, b.user_id, NULL) AS player, IIF(?3, (SELECT name FROM users WHERE id = b.user_id), NULL) AS user,
             (SELECT COUNT(*) FROM picks p WHERE p.build_id = b.id) AS picks,
             EXISTS (SELECT 1 FROM picks p WHERE p.build_id = b.id AND p.user_id = ?1) AS picked,
             (SELECT COUNT(*) FROM slops s WHERE s.build_id = b.id) AS slops,
             EXISTS (SELECT 1 FROM slops s WHERE s.build_id = b.id AND s.user_id = ?1) AS slopped,
             (SELECT COUNT(*) FROM comments c WHERE c.build_id = b.id AND c.hidden = 0 AND c.created > b.released) AS problems,
             ${MARKS.map(
               (kind) => `(SELECT COUNT(*) FROM marks m WHERE m.build_id = b.id AND m.kind = '${kind}') AS ${kind},
             EXISTS (SELECT 1 FROM marks m WHERE m.build_id = b.id AND m.kind = '${kind}' AND m.user_id = ?1) AS my_${kind}`,
             ).join(",\n             ")}
           FROM builds b WHERE b.request_id = ?2 AND b.hidden = 0 ORDER BY ${BEST_FIRST}`,
        )
        .bind(me, id, admin),
    ),
    rows(
      db
        .prepare(
          `SELECT u.name AS user, c.created, c.user_id IS ?1 AND ?1 IS NOT NULL AS mine, IIF(?4, c.user_id, NULL) AS player
           FROM claims c JOIN users u ON u.id = c.user_id WHERE c.request_id = ?2 AND c.created > ?3 ORDER BY c.created`,
        )
        .bind(me, id, now() - CLAIM_SECONDS, admin),
    ),
    readComments(db, user, id, { before: null, build: null }),
  ]);
  return { request: withVersions(request), builds: builds.map(withVersions), claims, ...comments };
}

// Where points come from, one row for each vote or pick that gives them. Nobody gives points to themselves, and a
// builder is the addon's author on CurseForge, not whoever pasted the link. Once the account that added a build is
// deleted, its picks give nothing, because they can no longer be told apart from that player's own.
const VOTE = 1;
const PICK = 10;
const PICKED = `FROM picks p JOIN builds b ON b.id = p.build_id JOIN requests r ON r.id = b.request_id
  WHERE b.hidden = 0 AND b.gone = 0 AND r.hidden = 0 AND p.user_id <> b.user_id`;
// CROSS JOIN makes SQLite start from the requests, so one player's points don't read everybody's votes.
const POINTS = {
  requests: `SELECT r.user_id AS person, r.id AS item, r.id AS request, r.title, ${VOTE} AS points, v.created
    FROM requests r CROSS JOIN votes v ON v.request_id = r.id WHERE r.hidden = 0 AND v.user_id <> r.user_id
    UNION ALL SELECT r.user_id, r.id, r.id, r.title, ${PICK}, p.created ${PICKED} AND p.user_id <> r.user_id`,
  builds: `SELECT b.author AS person, b.id AS item, r.id AS request, b.name AS title, ${PICK} AS points, p.created ${PICKED}`,
};

// What each request or addon earned, this month and ever. It reads every vote and pick, so it is read once for both.
const earnings = (db, board, month) =>
  rows(
    db
      .prepare(
        `SELECT person, ${board === "requests" ? "(SELECT name FROM users WHERE id = person)" : "person"} AS name, request, title,
           SUM(points) AS ever, SUM(IIF(created >= ?, points, 0)) AS month
         FROM (${POINTS[board]}) GROUP BY item ORDER BY request`,
      )
      .bind(month),
  );

// The people with the most points in `period`, each with the request or addon that earned most of them.
function leaders(items, period) {
  const people = new Map();
  for (const { person, name, request, title, ever, [period]: points } of items) {
    const leader = people.get(person) ?? { name, score: 0, standing: 0, most: 0 };
    if (points > leader.most) Object.assign(leader, { most: points, request, title });
    leader.score += points;
    leader.standing += ever;
    people.set(person, leader);
  }
  return [...people.values()]
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.standing - a.standing || (a.name < b.name ? -1 : 1))
    .slice(0, 25)
    .map(({ most, ...leader }) => leader);
}

/** This month's leaders and those of all time. `standing` is all of somebody's points, whichever list they are in. */
export async function readLeaders(db) {
  const today = new Date();
  const month = Date.UTC(today.getUTCFullYear(), today.getUTCMonth()) / 1000;
  const [requests, builds] = await Promise.all([earnings(db, "requests", month), earnings(db, "builds", month)]);
  const read = (period) => ({ requests: leaders(requests, period), builds: leaders(builds, period) });
  return { month: read("month"), all: read("ever") };
}

/** What a player asked for, is building and added, with all their points. A builder's points are under their name on CurseForge. */
export async function readAccount(db, user) {
  const since = now() - CLAIM_SECONDS;
  const [requests, claims, builds, earned, authors] = await Promise.all([
    rows(
      db
        .prepare(
          `SELECT r.id AS request, r.title, r.icon, r.closed,
             (SELECT COUNT(*) FROM votes v WHERE v.request_id = r.id) AS votes,
             (SELECT COUNT(*) FROM builds b WHERE b.request_id = r.id AND b.hidden = 0) AS builds,
             (SELECT COUNT(*) FROM claims c WHERE c.request_id = r.id AND c.created > ?2) AS builders
           FROM requests r WHERE r.user_id = ?1 AND r.hidden = 0 ORDER BY r.created DESC, r.id DESC`,
        )
        .bind(user.id, since),
    ),
    rows(
      db
        .prepare(
          `SELECT r.id AS request, r.title, r.icon, c.created + ${CLAIM_SECONDS} AS ends
           FROM claims c JOIN requests r ON r.id = c.request_id WHERE c.user_id = ? AND c.created > ? AND r.hidden = 0 AND r.closed IS NULL ORDER BY c.created DESC`,
        )
        .bind(user.id, since),
    ),
    rows(
      db
        .prepare(
          `SELECT r.id AS request, r.title, r.icon, b.name, b.gone,
             (SELECT COUNT(*) FROM picks p WHERE p.build_id = b.id) AS picks,
             (SELECT COUNT(*) FROM slops s WHERE s.build_id = b.id) AS slops
           FROM builds b JOIN requests r ON r.id = b.request_id WHERE b.user_id = ? AND b.hidden = 0 AND r.hidden = 0 ORDER BY b.created DESC, b.id DESC`,
        )
        .bind(user.id),
    ),
    db.prepare(`SELECT COALESCE(SUM(points), 0) AS points FROM (${POINTS.requests}) WHERE person = ?`).bind(user.id).first(),
    rows(
      db
        .prepare(
          `SELECT person AS name, SUM(points) AS points FROM (${POINTS.builds})
           WHERE person IN (SELECT author FROM builds WHERE user_id = ? AND hidden = 0) GROUP BY person ORDER BY points DESC, name`,
        )
        .bind(user.id),
    ),
  ]);
  return { requests, claims, builds, points: { requests: earned.points, authors } };
}

function cleanVersions(value) {
  const versions = [...VERSIONS.keys()].filter((version) => Array.isArray(value) && value.includes(version));
  if (!versions.length || versions.length !== new Set(value).size) throw new Refusal(400, "Choose which versions of the game it is for.");
  return versions;
}

export const cleanRequest = (input) => ({
  title: cleanText(input.title, { name: "The title", min: 4, max: 90 }),
  body: cleanText(input.body, { name: "The description", min: 0, max: 3000 }),
});

export async function addRequest(db, user, input) {
  const { title, body } = cleanRequest(input);
  const versions = cleanVersions(input.versions);
  if (!ICON_CHOICES.has(input.icon)) throw new Refusal(400, "Pick an icon.");
  await countToday(db, "requests", user);
  const { id } = await db
    .prepare("INSERT INTO requests (user_id, title, body, icon, versions, created) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(user.id, title, body, input.icon, JSON.stringify(versions), now())
    .first();
  await db.prepare("INSERT INTO votes (request_id, user_id, created) VALUES (?, ?, ?)").bind(id, user.id, now()).run();
  return { id, title };
}

export async function setVote(db, user, id, on) {
  await visibleRequest(db, id);
  await countToday(db, "clicks", user);
  if (on) await db.prepare("INSERT OR IGNORE INTO votes (request_id, user_id, created) VALUES (?, ?, ?)").bind(id, user.id, now()).run();
  else await db.prepare("DELETE FROM votes WHERE request_id = ? AND user_id = ?").bind(id, user.id).run();
}

export async function setClaim(db, user, id, on) {
  const request = await (on ? openRequest : visibleRequest)(db, id);
  await countToday(db, on ? "claims" : "clicks", user);
  if (on) await db.prepare("INSERT OR REPLACE INTO claims (request_id, user_id, created) VALUES (?, ?, ?)").bind(id, user.id, now()).run();
  else await db.prepare("DELETE FROM claims WHERE request_id = ? AND user_id = ?").bind(id, user.id).run();
  return request;
}

/** `findAddon` takes the link and returns the CurseForge facts, or throws a Refusal. */
export async function addBuild(db, user, id, input, findAddon) {
  const request = await openRequest(db, id);
  await countToday(db, "builds", user);
  const addon = await findAddon(input.url);
  const released = releasedFor(addon, request.versions);
  if (!released) {
    const wanted = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(request.versions.map((version) => VERSIONS.get(version).name));
    throw new Refusal(400, `${addon.name} has no file for ${wanted} yet.`);
  }
  const time = now();
  const added = await db
    .prepare(
      `INSERT INTO builds (request_id, user_id, project_id, url, name, author, image, downloads, versions, released, checked, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET hidden = 0, gone = 0, user_id = excluded.user_id, url = excluded.url, name = excluded.name, author = excluded.author,
         image = excluded.image, downloads = excluded.downloads, versions = excluded.versions, released = excluded.released, checked = excluded.checked, created = excluded.created
       WHERE hidden = ${BY_AUTHOR} RETURNING id`,
    )
    .bind(
      id,
      user.id,
      addon.project,
      addon.url,
      addon.name,
      addon.author,
      addon.image,
      addon.downloads,
      JSON.stringify(Object.keys(addon.released)),
      released,
      time,
      time,
    )
    .first();
  if (!added) throw new Refusal(409, `${addon.name} is already on this request, or was taken off it by a moderator.`);
  await db.prepare("DELETE FROM claims WHERE request_id = ? AND user_id = ?").bind(id, user.id).run();
  return { request, addon };
}

/** Read the facts of these builds again. `readAddons` takes CurseForge ids and returns the addons it still lists. */
export async function refreshBuilds(db, builds, readAddons) {
  const projects = [...new Set(builds.map(({ project }) => project))];
  // Marked first, so a page opened meanwhile, or CurseForge being down, does not ask again for an hour.
  await db.batch(projects.map((project) => db.prepare("UPDATE builds SET checked = ? WHERE project_id = ?").bind(now(), project)));
  const addons = await readAddons(projects);
  // An addon can be on several requests, each for its own versions of the game.
  const placed = await rows(
    db
      .prepare(
        "SELECT b.id, b.project_id AS project, r.versions FROM builds b JOIN requests r ON r.id = b.request_id WHERE b.project_id IN (SELECT value FROM json_each(?))",
      )
      .bind(JSON.stringify(projects)),
  );
  await db.batch(
    placed.map(withVersions).map(({ id, project, versions }) => {
      const addon = addons.find((entry) => entry.project === project);
      const released = addon && releasedFor(addon, versions);
      if (!released) return db.prepare("UPDATE builds SET gone = 1 WHERE id = ?").bind(id);
      return db
        .prepare("UPDATE builds SET gone = 0, url = ?, name = ?, author = ?, image = ?, downloads = ?, versions = ?, released = ? WHERE id = ?")
        .bind(addon.url, addon.name, addon.author, addon.image, addon.downloads, JSON.stringify(Object.keys(addon.released)), released, id);
    }),
  );
}

const unpick = (db, user, id) => db.prepare("DELETE FROM picks WHERE build_id = ? AND user_id = ?").bind(id, user.id);
const unslop = (db, user, id) => db.prepare("DELETE FROM slops WHERE build_id = ? AND user_id = ?").bind(id, user.id);

// Picking a build and calling it slop each take back the other.
export async function setPick(db, user, id, on) {
  const build = await visibleBuild(db, id);
  await countToday(db, "clicks", user);
  if (!on) return unpick(db, user, id).run();
  const pick = db
    .prepare(
      `INSERT INTO picks (request_id, user_id, build_id, created) VALUES (?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET build_id = excluded.build_id, created = excluded.created WHERE build_id <> excluded.build_id`,
    )
    .bind(build.request_id, user.id, id, now());
  await db.batch([unslop(db, user, id), pick]);
}

export async function setSlop(db, user, id, on) {
  await visibleBuild(db, id);
  await countToday(db, "clicks", user);
  if (!on) return unslop(db, user, id).run();
  const slop = db.prepare("INSERT OR IGNORE INTO slops (build_id, user_id) VALUES (?, ?)").bind(id, user.id);
  await db.batch([unpick(db, user, id), slop]);
}

export async function setMark(db, user, id, kind, on) {
  if (!MARKS.includes(kind)) throw new Refusal(404, "There is no such rating.");
  await visibleBuild(db, id);
  await countToday(db, "clicks", user);
  const sql = on
    ? "INSERT OR IGNORE INTO marks (build_id, kind, user_id) VALUES (?, ?, ?)"
    : "DELETE FROM marks WHERE build_id = ? AND kind = ? AND user_id = ?";
  await db.prepare(sql).bind(id, kind, user.id).run();
}

export async function addComment(db, user, id, input) {
  const request = await visibleRequest(db, id);
  const body = cleanText(input.body, { name: "The comment", min: 2, max: 1500 });
  const build = input.build === undefined || input.build === null ? null : await visibleBuild(db, input.build);
  if (build && build.request_id !== request.id) throw new Refusal(400, "That addon belongs to another request.");
  await countToday(db, "comments", user);
  await db
    .prepare("INSERT INTO comments (request_id, build_id, user_id, body, created) VALUES (?, ?, ?, ?, ?)")
    .bind(id, build?.id ?? null, user.id, body, now())
    .run();
  return { request, build, body };
}

const TABLES = ["requests", "builds", "comments"];

export async function addReport(db, user, input) {
  if (!TABLES.includes(input.kind) || !Number.isSafeInteger(input.id)) throw new Refusal(400, "There is nothing to report there.");
  const reason = cleanText(input.reason, { name: "The reason", min: 3, max: 500 });
  const item = await db
    .prepare(`SELECT ${input.kind === "requests" ? "id" : "request_id"} AS request FROM ${input.kind} WHERE id = ? AND hidden = 0`)
    .bind(input.id)
    .first();
  if (!item) throw new Refusal(404, "That is not here any more.");
  await visibleRequest(db, item.request);
  await countToday(db, "reports", user);
  await db
    .prepare("INSERT OR REPLACE INTO reports (kind, item_id, user_id, reason, created) VALUES (?, ?, ?, ?, ?)")
    .bind(input.kind, input.id, user.id, reason, now())
    .run();
  return { request: item.request, reason };
}

function cleanLink(value) {
  const text = cleanText(value, { name: "The link", min: 0, max: 500 });
  if (!text) return null;
  const url = URL.parse(text);
  if (url?.protocol !== "https:") throw new Refusal(400, "The link has to start with https://.");
  return url.href;
}

// Settles what players said of a request up to the time `until`.
const settle = (db, request, until) =>
  db
    .prepare("UPDATE unneeded SET state = 'settled', reason = NULL, url = NULL WHERE request_id = ? AND state = 'waiting' AND created <= ?")
    .bind(request, until)
    .run();

/**
 * Says a request is not needed any more. That closes it when the admin says so, or the player who asked while nobody else has a
 * part in it. From anybody else it waits for the admin, and `first` is whether to tell them: nobody else is waiting, and this
 * player has not said it before.
 */
export async function setUnneeded(db, user, id, input) {
  const { title } = await openRequest(db, id);
  const reason = cleanText(input.reason, { name: "The reason", min: 3, max: 200 });
  const link = cleanLink(input.link);
  await countToday(db, "unneeded", user);
  const admin = user.admin ? 1 : 0;
  const closed = await db
    .prepare(
      `UPDATE requests AS r SET closed = ?1, closed_reason = ?2, closed_url = ?3, closed_by_admin = ?6
       WHERE id = ?4 AND closed IS NULL AND (?6 OR (user_id = ?5 AND ${ALONE})) RETURNING id`,
    )
    .bind(now(), reason, link, id, user.id, admin)
    .first();
  if (closed) {
    await settle(db, id, now());
    return { title, reason, closed: true };
  }
  // One transaction, so that of two players at once only one is the first.
  const [before, said] = await db.batch([
    db.prepare("SELECT 1 FROM unneeded WHERE request_id = ? AND (user_id = ? OR state = 'waiting') LIMIT 1").bind(id, user.id),
    db
      .prepare(
        `INSERT INTO unneeded (request_id, user_id, reason, url, created) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET state = 'waiting', reason = excluded.reason, url = excluded.url, created = excluded.created
         WHERE state <> 'settled' RETURNING request_id`,
      )
      .bind(id, user.id, reason, link, now()),
  ]);
  if (!said.results.length) throw new Refusal(409, "You said so before, and the request was kept open. Leave a comment if something has changed.");
  return { title, reason, closed: false, first: !before.results.length };
}

export async function takeBackUnneeded(db, user, id) {
  await countToday(db, "clicks", user);
  await db
    .prepare("UPDATE unneeded SET state = 'taken back', reason = NULL, url = NULL WHERE request_id = ? AND user_id = ? AND state = 'waiting'")
    .bind(id, user.id)
    .run();
}

/** Opens a closed request again: the admin can, and the player who asked when they closed it themselves. */
export async function reopen(db, user, id) {
  await visibleRequest(db, id);
  await countToday(db, "clicks", user);
  const request = await db
    .prepare(
      `UPDATE requests SET closed = NULL, closed_reason = NULL, closed_url = NULL, closed_by_admin = 0
       WHERE id = ?1 AND closed IS NOT NULL AND (?3 OR (user_id = ?2 AND closed_by_admin = 0)) RETURNING id`,
    )
    .bind(id, user.id, user.admin ? 1 : 0)
    .first();
  if (!request) throw new Refusal(403, "Only whoever closed this request can open it again.");
  // One that came in while it was being closed.
  await settle(db, id, now());
}

/** The requests that players say are not needed any more, those with the most of them first, each with the first five reasons and when the last came. */
export async function readUnneeded(db) {
  const found = await rows(
    db.prepare(
      `SELECT n.request_id AS request, r.title, n.user_id AS player, u.name AS user, n.reason, n.url AS link, n.said, n.last
       FROM (
         SELECT *, COUNT(*) OVER (PARTITION BY request_id) AS said, MAX(created) OVER (PARTITION BY request_id) AS last,
           ROW_NUMBER() OVER (PARTITION BY request_id ORDER BY created, user_id) AS place
         FROM unneeded WHERE state = 'waiting'
       ) n JOIN requests r ON r.id = n.request_id JOIN users u ON u.id = n.user_id
       WHERE n.place <= 5 AND r.hidden = 0 AND r.closed IS NULL ORDER BY n.said DESC, n.request_id, n.place LIMIT 250`,
    ),
  );
  const requests = new Map();
  for (const { request, title, said, last, ...reason } of found) {
    if (!requests.has(request)) requests.set(request, { request, title, said, last, reasons: [] });
    requests.get(request).reasons.push(reason);
  }
  return [...requests.values()];
}

/** Keeps a request open, whatever players said up to the last the admin has seen. What came since waits for them. */
export const keepOpen = (db, id, { last }) => {
  if (!Number.isSafeInteger(last)) throw new Refusal(400, "Load the page again.");
  return settle(db, id, last);
};

/**
 * Take down a request, build or comment: its own author can, and so can the site's admin. A request stays once somebody else has
 * a part in it. Returns the request it was on.
 */
export async function hide(db, user, table, id) {
  if (!TABLES.includes(table)) throw new Refusal(404, "There is nothing to remove there.");
  const request = table === "requests";
  const hidden = await db
    .prepare(
      `UPDATE ${table} AS r SET hidden = CASE WHEN user_id IS ?2 THEN ${BY_AUTHOR} ELSE ${BY_ADMIN} END
       WHERE id = ?1 AND hidden = 0 AND (?3 OR (user_id = ?2${request ? ` AND ${ALONE}` : ""})) RETURNING ${request ? "id" : "request_id"} AS request`,
    )
    .bind(id, user.id, user.admin ? 1 : 0)
    .first();
  if (!hidden)
    throw new Refusal(
      403,
      request ? "Only the person who asked can remove it, and only until somebody else votes or adds an addon." : "Only the person who added it can remove it.",
    );
  return hidden.request;
}
