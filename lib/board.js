// What the addon requests on peon.gg store and who may change it. `db` is a D1 database.
// Every refusal is a Refusal, whose message the page shows to the player as it is.

import { ICON_CHOICES } from "../public/lib/icon-choices.js";
import { VERSIONS } from "../public/lib/versions.js";

const DAY = 86_400;
export const CLAIM_SECONDS = 14 * DAY;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const MARKS = ["works", "easy", "looks"];
// What one player may do in a day. Attempts to add a build count too, since each one asks CurseForge.
const DAILY = { requests: 5, comments: 40, builds: 20, claims: 20, reports: 20, clicks: 500 };
// The values of `hidden` on a request, build or comment that was taken down.
const BY_AUTHOR = 1;
const BY_ADMIN = 2;

export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const now = () => Math.floor(Date.now() / 1000);
export const today = () => Math.floor(now() / DAY);

const rows = async (statement) => (await statement.all()).results;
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
async function countToday(db, kind, user) {
  const counted = await db
    .prepare("INSERT INTO limits (user_id, kind, day, count) VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count")
    .bind(user.id, kind, today(), DAILY[kind])
    .first();
  if (!counted) throw new Refusal(429, "You have reached today's limit. Try again tomorrow.");
}

export async function visibleRequest(db, id) {
  const request = await db.prepare("SELECT id, title, body, versions FROM requests WHERE id = ? AND hidden = 0").bind(id).first();
  if (!request) throw new Refusal(404, "That request is not here any more.");
  return withVersions(request);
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

// A request's votes, builds and players building it. `since` is the parameter with the time the oldest claim that counts was made.
const counts = (since) =>
  `(SELECT COUNT(*) FROM votes v WHERE v.request_id = r.id) AS votes,
   (SELECT COUNT(*) FROM builds b WHERE b.request_id = r.id AND b.hidden = 0) AS builds,
   (SELECT COUNT(*) FROM claims c WHERE c.request_id = r.id AND c.created > ${since}) AS builders`;

/**
 * Requests come hottest first. A vote counts for less each day until it is a month old, so an old favourite makes
 * room. A vote on a player's own request counts twice a vote on an idea found elsewhere, and a new one starts
 * higher for its first week. Requests that are level go newest first.
 */
export async function readBoard(db, user) {
  const since = now() - CLAIM_SECONDS;
  const [requests, claims, builds, best] = await Promise.all([
    rows(
      db
        .prepare(
          `SELECT r.id, r.title, SUBSTR(r.body, 1, 240) AS body, r.icon, r.versions, r.created, r.source_url AS source, u.name AS user,
             ${counts("?3")},
             EXISTS (SELECT 1 FROM votes v WHERE v.request_id = r.id AND v.user_id = ?1) AS voted
           FROM requests r LEFT JOIN users u ON u.id = r.user_id
           WHERE r.hidden = 0
           ORDER BY (SELECT COALESCE(SUM(MAX(0, 1 - (?2 - v.created) / ${MONTH}.0)), 0) FROM votes v WHERE v.request_id = r.id) * IIF(r.source_url IS NULL, 2, 1)
             + IIF(r.source_url IS NULL, 3 * MAX(0, 1 - (?2 - r.created) / ${WEEK}.0), 0) DESC,
             r.created DESC, r.id DESC LIMIT 1000`,
        )
        .bind(user?.id ?? null, now(), since),
    ),
    rows(
      db
        .prepare(
          `SELECT c.request_id AS request, r.title, u.name AS user, c.created
           FROM claims c JOIN users u ON u.id = c.user_id JOIN requests r ON r.id = c.request_id
           WHERE c.created > ? AND r.hidden = 0 ORDER BY c.created DESC LIMIT 100`,
        )
        .bind(since),
    ),
    rows(
      db.prepare(
        `SELECT b.request_id AS request, r.title, b.project_id AS project, b.name, b.checked, b.created
         FROM builds b JOIN requests r ON r.id = b.request_id
         WHERE b.hidden = 0 AND b.gone = 0 AND r.hidden = 0 ORDER BY b.created DESC, b.id DESC LIMIT 6`,
      ),
    ),
    rows(
      db.prepare(
        `WITH scored AS (
           SELECT b.*,
             (SELECT COUNT(*) FROM picks p WHERE p.build_id = b.id AND p.user_id <> b.user_id) AS picks,
             (SELECT COUNT(*) FROM slops s WHERE s.build_id = b.id) AS slops
           FROM builds b JOIN requests r ON r.id = b.request_id WHERE b.hidden = 0 AND b.gone = 0 AND r.hidden = 0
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
  return { requests: requests.map(withVersions), claims, builds, best };
}

export async function readRequest(db, id, user) {
  await visibleRequest(db, id);
  const me = user?.id ?? null;
  const [request, builds, claims, comments] = await Promise.all([
    db
      .prepare(
        `SELECT r.id, r.title, r.body, r.icon, r.versions, r.created, r.source_url AS source, u.name AS user, r.user_id IS ?1 AND ?1 IS NOT NULL AS mine,
           (SELECT COUNT(*) FROM votes v WHERE v.request_id = r.id) AS votes,
           EXISTS (SELECT 1 FROM votes v WHERE v.request_id = r.id AND v.user_id = ?1) AS voted
         FROM requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?2`,
      )
      .bind(me, id)
      .first(),
    // A problem counts until the addon's next release. A build that more players call slop than pick goes last.
    rows(
      db
        .prepare(
          `SELECT b.id, b.project_id AS project, b.url, b.name, b.author, b.image, b.downloads, b.versions, b.released, b.checked, b.gone, b.user_id IS ?1 AND ?1 IS NOT NULL AS mine,
             (SELECT COUNT(*) FROM picks p WHERE p.build_id = b.id) AS picks,
             EXISTS (SELECT 1 FROM picks p WHERE p.build_id = b.id AND p.user_id = ?1) AS picked,
             (SELECT COUNT(*) FROM slops s WHERE s.build_id = b.id) AS slops,
             EXISTS (SELECT 1 FROM slops s WHERE s.build_id = b.id AND s.user_id = ?1) AS slopped,
             (SELECT COUNT(*) FROM comments c WHERE c.build_id = b.id AND c.hidden = 0 AND c.created > b.released) AS problems,
             ${MARKS.map(
               (kind) => `(SELECT COUNT(*) FROM marks m WHERE m.build_id = b.id AND m.kind = '${kind}') AS ${kind},
             EXISTS (SELECT 1 FROM marks m WHERE m.build_id = b.id AND m.kind = '${kind}' AND m.user_id = ?1) AS my_${kind}`,
             ).join(",\n             ")}
           FROM builds b WHERE b.request_id = ?2 AND b.hidden = 0 ORDER BY slops > picks, picks DESC, slops, b.created, b.id`,
        )
        .bind(me, id),
    ),
    rows(
      db
        .prepare(
          `SELECT u.name AS user, c.created, c.user_id IS ?1 AND ?1 IS NOT NULL AS mine
           FROM claims c JOIN users u ON u.id = c.user_id WHERE c.request_id = ?2 AND c.created > ?3 ORDER BY c.created`,
        )
        .bind(me, id, now() - CLAIM_SECONDS),
    ),
    rows(
      db
        .prepare(
          `SELECT c.id, c.body, c.created, c.build_id AS build, u.name AS user, c.user_id IS ?1 AND ?1 IS NOT NULL AS mine
           FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN builds b ON b.id = c.build_id
           WHERE c.request_id = ?2 AND c.hidden = 0 AND COALESCE(b.hidden, 0) = 0 ORDER BY c.created, c.id`,
        )
        .bind(me, id),
    ),
  ]);
  return { request: withVersions(request), builds: builds.map(withVersions), claims, comments };
}

// Where points come from, one row for each vote or pick that gives them. Nobody gives points to themselves, and a
// builder is the addon's author on CurseForge, not whoever pasted the link. Once the account that added a build is
// deleted, its picks give nothing, because they can no longer be told apart from that player's own.
const VOTE = 1;
const PICK = 10;
const PICKED = `FROM picks p JOIN builds b ON b.id = p.build_id JOIN requests r ON r.id = b.request_id
  WHERE b.hidden = 0 AND b.gone = 0 AND r.hidden = 0 AND p.user_id <> b.user_id`;
const POINTS = {
  requests: `SELECT r.user_id AS person, r.id AS item, r.id AS request, r.title, ${VOTE} AS points, v.created
    FROM votes v JOIN requests r ON r.id = v.request_id WHERE r.hidden = 0 AND v.user_id <> r.user_id
    UNION ALL SELECT r.user_id, r.id, r.id, r.title, ${PICK}, p.created ${PICKED} AND p.user_id <> r.user_id`,
  builds: `SELECT b.author AS person, b.id AS item, r.id AS request, b.name AS title, ${PICK} AS points, p.created ${PICKED}`,
};

// The people with the most points since `start`, each with the request or addon that earned most of them.
const leaders = (db, board, start) =>
  rows(
    db
      .prepare(
        `WITH points AS (${POINTS[board]}),
         items AS (
           SELECT person, request, title, SUM(points) AS standing, SUM(CASE WHEN created >= ? THEN points ELSE 0 END) AS score
           FROM points GROUP BY person, item
         ),
         people AS (SELECT person, SUM(standing) AS standing, SUM(score) AS score FROM items GROUP BY person)
         SELECT ${board === "requests" ? "(SELECT name FROM users WHERE id = p.person)" : "p.person"} AS name, p.score, p.standing, i.request, i.title
         FROM people p JOIN (SELECT *, ROW_NUMBER() OVER (PARTITION BY person ORDER BY score DESC, request) AS place FROM items) i
           ON i.person = p.person AND i.place = 1
         WHERE p.score > 0 ORDER BY p.score DESC, p.standing DESC, name LIMIT 25`,
      )
      .bind(start),
  );

/** This month's leaders and those of all time. `standing` is all of somebody's points, whichever list they are in. */
export async function readLeaders(db) {
  const today = new Date();
  const month = Date.UTC(today.getUTCFullYear(), today.getUTCMonth()) / 1000;
  const read = async (start) => {
    const [requests, builds] = await Promise.all([leaders(db, "requests", start), leaders(db, "builds", start)]);
    return { requests, builds };
  };
  const [thisMonth, all] = await Promise.all([read(month), read(0)]);
  return { month: thisMonth, all };
}

/** What a player asked for, is building and added, with all their points. A builder's points are under their name on CurseForge. */
export async function readAccount(db, user) {
  const since = now() - CLAIM_SECONDS;
  const [requests, claims, builds, earned, authors] = await Promise.all([
    rows(
      db
        .prepare(
          `SELECT r.id AS request, r.title, r.icon, ${counts("?2")} FROM requests r WHERE r.user_id = ?1 AND r.hidden = 0 ORDER BY r.created DESC, r.id DESC`,
        )
        .bind(user.id, since),
    ),
    rows(
      db
        .prepare(
          `SELECT r.id AS request, r.title, r.icon, c.created + ${CLAIM_SECONDS} AS ends
           FROM claims c JOIN requests r ON r.id = c.request_id WHERE c.user_id = ? AND c.created > ? AND r.hidden = 0 ORDER BY c.created DESC`,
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

export async function addRequest(db, user, input) {
  const title = cleanText(input.title, { name: "The title", min: 4, max: 90 });
  const body = cleanText(input.body, { name: "The description", min: 0, max: 3000 });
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
  const request = await visibleRequest(db, id);
  await countToday(db, on ? "claims" : "clicks", user);
  if (on) await db.prepare("INSERT OR REPLACE INTO claims (request_id, user_id, created) VALUES (?, ?, ?)").bind(id, user.id, now()).run();
  else await db.prepare("DELETE FROM claims WHERE request_id = ? AND user_id = ?").bind(id, user.id).run();
  return request;
}

/** `findAddon` takes the link and returns the CurseForge facts, or throws a Refusal. */
export async function addBuild(db, user, id, input, findAddon) {
  const request = await visibleRequest(db, id);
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

/** Take down a request, build or comment: its own author can, and so can the site's admin. */
export async function hide(db, user, table, id) {
  if (!TABLES.includes(table)) throw new Refusal(404, "There is nothing to remove there.");
  const { meta } = await db
    .prepare(
      `UPDATE ${table} SET hidden = CASE WHEN user_id IS ?2 THEN ${BY_AUTHOR} ELSE ${BY_ADMIN} END WHERE id = ?1 AND hidden = 0 AND (user_id = ?2 OR ?3)`,
    )
    .bind(id, user.id, user.admin ? 1 : 0)
    .run();
  if (!meta.changes) throw new Refusal(403, "Only the person who added it can remove it.");
}
