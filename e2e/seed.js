// The players and requests the browser tests start from.
import { createHash } from "node:crypto";

const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);

// Discord ids from 2015, so the accounts are old enough to post.
export const PLAYERS = {
  ann: { id: "80351110224678912", name: "Ann", token: "a".repeat(64) },
  bob: { id: "80351110224678913", name: "Bob", token: "b".repeat(64) },
  admin: { id: "80351110224678914", name: "Thrall", token: "c".repeat(64) },
  // Voted for a request before its addon came, and has not looked since.
  cat: { id: "80351110224678916", name: "Cat", token: "d".repeat(64) },
};

// An app that signs in. Nothing answers at its address, so its details wait in the cache, as they do after a first visit.
export const APP = "https://app.invalid/mcp.json";
export const appDetails = (origin) => ({
  client_id: APP,
  client_name: "Test Helper",
  redirect_uris: [`${origin}/leaderboard/`],
  token_endpoint_auth_method: "none",
});

export const HOSTILE = '<img src=x onerror="document.title=1"> **loot** list';

const text = (value) => `'${value.replaceAll("'", "''")}'`;
const { ann, bob, cat } = PLAYERS;

export const SQL = [
  ...Object.values(PLAYERS).flatMap(({ id, name, token }) => [
    `INSERT INTO users (id, name) VALUES ('${id}', ${text(name)});`,
    `INSERT INTO sessions (token_hash, user_id, expires) VALUES ('${createHash("sha256").update(token).digest("hex")}', '${id}', ${now + DAY});`,
  ]),
  ...[
    [1, ann.id, null, "Mail subject from the item", "Fill it in when I attach something."],
    [2, null, "https://us.forums.blizzard.com/en/wow/t/1", "Keep my action bars when I change spec", "The game adds abilities to them every time."],
    [3, bob.id, null, HOSTILE, HOSTILE],
    [4, bob.id, null, "Show which of my alts can still use a lockout this week, with the bosses each one has left", ""],
    [5, ann.id, null, "Warn me before my buffs run out", ""],
  ].map(
    ([id, user, source, title, body]) =>
      `INSERT INTO requests (id, user_id, source_url, title, body, icon, versions, created) VALUES (${id}, ${user}, ${source && text(source)}, ${text(title)}, ${text(body)}, 136243, '["forever"]', ${now - id * 60});`,
  ),
  ...[ann.id, bob.id].map((id) => `INSERT INTO votes (request_id, user_id, created) VALUES (1, '${id}', ${now});`),
  `INSERT INTO votes (request_id, user_id, created) VALUES (1, '${cat.id}', ${now - 7200});`,
  // Enough old ideas for a second page of requests, and enough comments for a second page of those.
  ...Array.from(
    { length: 25 },
    (_, n) =>
      `INSERT INTO requests (id, source_url, title, body, icon, versions, created) VALUES (${100 + n}, 'https://example.com/${n}', 'Old idea ${n}', '', 136243, '["mists"]', ${now - 60 * DAY - n});`,
  ),
  ...Array.from(
    { length: 60 },
    (_, n) => `INSERT INTO comments (request_id, user_id, body, created) VALUES (3, '${ann.id}', 'Comment ${n + 1}', ${now - DAY + n});`,
  ),
  // A request for another game, older than the rest so the World of Warcraft lists stay as they were.
  `INSERT INTO requests (id, user_id, game, title, body, icon, versions, created) VALUES (6, '${ann.id}', 432, 'Sort my chests by item type', '', 420, '["minecraft-1-21"]', ${now - 90 * DAY});`,
  // Somebody for the admin to ban.
  "INSERT INTO users (id, name) VALUES ('80351110224678915', 'Spammer');",
  `INSERT INTO comments (request_id, user_id, body, created) VALUES (5, '80351110224678915', 'Buy gold here', ${now});`,
  `INSERT INTO claims VALUES (1, '${bob.id}', ${now - 60});`,
  `INSERT INTO builds (id, request_id, user_id, project_id, url, name, author, image, downloads, versions, released, checked, created)
   VALUES (1, 1, '${bob.id}', 77, 'https://www.curseforge.com/wow/addons/example-mail', 'Example Mail', 'Example Author', 'https://media.forgecdn.net/example.png', 12840, '["forever"]', ${now - DAY}, ${now}, ${now - 3600});`,
  `INSERT INTO picks (request_id, user_id, build_id, created) VALUES (1, '${ann.id}', 1, ${now});`,
  `UPDATE requests SET versions = '["forever","retail"]' WHERE id = 1;`,
  ...[
    [21, "Show who rolled need or greed"],
    [22, "Make every quest easier"],
  ].map(
    ([thread, title]) =>
      `INSERT INTO ideas (thread, forum, state, title, body, icon, versions, near) VALUES (${thread}, 172, 'waiting', '${title}', 'A list of every roll on an item.', 133217, '["era"]', '[{"name":"Roll Lister","url":"https://www.curseforge.com/wow/addons/roll-lister"}]');`,
  ),
].join("\n");
