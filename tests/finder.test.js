// The search for ideas, with the forums, CurseForge and the model answered here.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { FORUMS as COVERED_FORUMS, findIdeas } from "../lib/finder.js";
import { D1 } from "./d1.js";

const realFetch = globalThis.fetch;
const realNow = Date.now;
const realSetTimeout = globalThis.setTimeout;
const WOW = "https://us.forums.blizzard.com/en/wow";
const SC2 = "https://us.forums.blizzard.com/en/sc2";
const TERRARIA = "https://forums.terraria.org/index.php";
const SDV = "https://forums.stardewvalley.net";
const IDEA = { title: "Show who rolled need", details: "A list of rolls.", version: "era", icon: "Gold Bar", searches: ["loot roll", "rolls"] };
const REDDIT_FORUMS = [
  "reddit:wowaddons",
  "reddit:feedthebeast",
  "reddit:fabricmc",
  "reddit:MinecraftMod",
  "reddit:BedrockAddons",
  "reddit:thesims4mods",
  "reddit:tModLoader",
  "reddit:StardewValleyMods",
  "reddit:HytaleModding",
  "reddit:inZOImods",
  "reddit:PalworldMods",
  "reddit:KerbalAcademy",
  "reddit:civ6",
  "reddit:FinalFantasyVI",
  "reddit:TennisElbow4",
  "reddit:Demeo",
  "reddit:MinecraftDungeons",
  "reddit:DarkestDungeon",
  "reddit:SurvivingMars",
  "reddit:Subnautica_2",
  "reddit:crosswind",
  "reddit:HelldiversModding",
  "reddit:HarryPotterGame",
  "reddit:FinalFantasyV",
  "reddit:WorldofTanks",
];
const FORUMS = [
  "wow:35",
  "wow:347",
  "wow:171",
  "wow:254",
  "wow:335",
  "wow:172",
  "sc2:5",
  "sc2:12",
  "terraria:119",
  "terraria:41",
  "sdv:27",
  "sdv:22",
  ...REDDIT_FORUMS,
];
const FEED_BY_KEY = new Map([
  ["terraria:119", "https://forums.terraria.org/index.php?forums/mods-tools.119/index.rss"],
  ["terraria:41", "https://forums.terraria.org/index.php?forums/game-suggestions.41/index.rss"],
  ["sdv:27", "https://forums.stardewvalley.net/forums/modding-discussion-creation.27/index.rss"],
  ["sdv:22", "https://forums.stardewvalley.net/forums/game-suggestions.22/index.rss"],
]);
const FEEDS = new Map([...FEED_BY_KEY].map(([key, url]) => [url, key]));
const EMPTY_FEED = '<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel></channel></rss>';
const feedItem = ({ id, title, rawTitle, date = "Thu, 14 Jan 2027 10:00:00 +0000" }) =>
  `<item><title>${rawTitle ?? title}</title><pubDate>${date}</pubDate><link>https://forums.example/threads/${id}/</link><guid isPermaLink="false">urn:xenforo:thread:${id}</guid></item>`;
const feedXml = (...items) => `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>${items.join("")}</channel></rss>`;
let env, answers, asked, alerts, hooks, topics, topicPages, posts, clock, waits, forumStatus, forumHeaders, reads, searches, feeds, threadPages;
let webhookStatus, nextRequest;

beforeEach(() => {
  asked = [];
  alerts = [];
  hooks = [];
  waits = [];
  reads = [];
  searches = [];
  answers = [];
  forumStatus = 200;
  forumHeaders = {};
  webhookStatus = 204;
  nextRequest = 1;
  topicPages = null;
  feeds = new Map();
  threadPages = new Map();
  topics = [
    { id: 11, title: "Who rolled need?", created_at: "2027-01-14T10:00:00Z" },
    { id: 12, title: "Nerf paladins", created_at: "2027-01-14T11:00:00Z" },
  ];
  posts = [{ cooked: '<aside class="quote">old words</aside><p>I can&#39;t see &amp; want to</p>' }, { cooked: "<p>Same</p>" }];
  clock = 1_800_000_000_000;
  Date.now = () => clock;
  globalThis.setTimeout = (fn, ms) => {
    waits.push(ms);
    clock += ms;
    queueMicrotask(fn);
    return 0;
  };
  env = {
    DB: new D1(),
    DISCORD_WEBHOOK_URL: "https://discord.invalid/hook",
    CURSEFORGE_API_KEY: "key",
    AI: {
      run: async (_, { messages }) => {
        asked.push(messages);
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] };
      },
    },
  };
  // The weekly digest went out just now, so a test that is not about it starts with the search.
  env.DB.sqlite.prepare("INSERT INTO finder_forums (id, checked) VALUES ('digest', ?)").run(Math.floor(clock / 1000));
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (url, init) => {
    if (url === env.DISCORD_WEBHOOK_URL) {
      hooks.push(JSON.parse(init.body).content);
      if (webhookStatus !== 204) return new Response(null, { status: webhookStatus });
      alerts.push(JSON.parse(init.body).content);
      return new Response(null, { status: 204 });
    }
    if (url.startsWith("https://api.curseforge.com/v1/mods/search")) {
      searches.push(new URL(url).searchParams);
      return Response.json({
        data: [{ name: "Roll Lister", summary: "Lists rolls", links: { websiteUrl: "https://www.curseforge.com/wow/addons/roll-lister" } }],
      });
    }
    reads.push(url);
    const status = Array.isArray(forumStatus) ? forumStatus.shift() : forumStatus;
    const headers = Array.isArray(forumHeaders) ? forumHeaders.shift() : forumHeaders;
    if (status !== 200) return new Response("", { status, headers });
    if (/\/c\/\d+\.json/.test(url)) {
      const page = new URL(url).searchParams.get("page") ?? "0";
      return Response.json({ topic_list: { topics: topicPages ? (topicPages[page] ?? []) : topics } });
    }
    if (/\.rss$/.test(url)) return new Response(feeds.get(url) ?? EMPTY_FEED, { status: 200, headers: { "Content-Type": "application/rss+xml" } });
    if (/\/t\/\d+\.json/.test(url)) return Response.json({ title: topics[0].title, post_stream: { posts } });
    if (threadPages.has(url)) return new Response(threadPages.get(url), { status: 200, headers: { "Content-Type": "text/html" } });
    throw new Error(`unexpected request to ${url}`);
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
  globalThis.setTimeout = realSetTimeout;
  delete globalThis.caches;
});

const step = () => findIdeas({ env, url: new URL("https://peon.gg/api/finder") });
const thread = (id) => env.DB.sqlite.prepare("SELECT * FROM finder_threads WHERE id = ?").get(id);
const forumRow = (id) => env.DB.sqlite.prepare("SELECT * FROM finder_forums WHERE id = ?").get(id);
const digestRow = () => forumRow("digest");
const digestDue = (seconds = 8 * 86_400) =>
  env.DB.sqlite.prepare("UPDATE finder_forums SET checked = ? WHERE id = 'digest'").run(Math.floor(clock / 1000) - seconds);
const digestSent = () => env.DB.sqlite.prepare("UPDATE finder_forums SET checked = ? WHERE id = 'digest'").run(Math.floor(clock / 1000));
const addRequest = ({ game = 1, created, hidden = 0, source } = {}) => {
  const at = created ?? Math.floor(clock / 1000) - 60;
  const url = source ?? `https://thread/${nextRequest}`;
  nextRequest += 1;
  return env.DB.sqlite
    .prepare("INSERT INTO requests (game, source_url, title, body, icon, versions, created, hidden) VALUES (?, ?, 'An idea', 'Do it.', 1, '[]', ?, ?)")
    .run(game, url, at, hidden);
};
const requests = () =>
  env.DB.sqlite
    .prepare("SELECT game, title, body, icon, versions, source_url, user_id FROM requests")
    .all()
    .map((row) => ({ ...row }));
// Every forum but these was looked at just now, and is caught up.
const lookedAt = (...left) =>
  env.DB.sqlite
    .prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) SELECT value, ?, 1, NULL FROM json_each(?)")
    .run(Math.floor(clock / 1000), JSON.stringify(FORUMS.filter((id) => !left.includes(id))));
const forumKey = (url) => FEEDS.get(url) ?? url.replace(/^.*\/en\/(\w+)\/c\/(\d+).*$/, "$1:$2");

test("a wish no addon answers goes on its game's board, and one an addon answers does not", async () => {
  answers = [
    { threads: [1, 2, 9] },
    { reason: "", idea: IDEA },
    { wish: "Who rolled need?", addons: [] },
    { reason: "", idea: IDEA },
    { wish: "Who rolled need?", addons: [1] },
  ];
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  lookedAt();
  assert.equal(reads[0], `${WOW}/c/35.json?order=created&page=0`);
  assert.equal(asked[0][1].content, "1. Who rolled need?\n2. Nerf paladins");
  assert.match(asked[0][0].content, /World of Warcraft/);
  // The newest first.
  assert.deepEqual(await step(), { did: "thread", id: "wow:12", posted: true });
  assert.equal(reads[1], `${WOW}/t/12.json`);
  assert.match(asked[1][1].content, /First post: I can't see & want to\n\nReply: Same\n\n# Requests already on the board\n\nNone yet\.$/);
  assert.match(asked[1][1].content, /Forum: UI and Macro, for every version/);
  assert.match(asked[1][0].content, /- era: Classic Era/);
  assert.match(asked[1][0].content, /a reply, a setting, a macro or a named addon already solves it/);
  assert.match(asked[1][0].content, /the thread offers or announces an addon, asks for macro text, or reports a bug that Blizzard has to fix/);
  assert.match(asked[1][0].content, /"Show who rolled need or greed", "A compact button for my bags"/);
  assert.match(asked[1][0].content, /such as "loot roll"/);
  assert.equal(searches[0].get("gameId"), "1");
  assert.equal(searches[0].get("gameVersionTypeId"), "67408");
  assert.deepEqual(requests(), [
    { game: 1, title: IDEA.title, body: IDEA.details, icon: 133217, versions: '["era"]', source_url: `${WOW}/t/12`, user_id: null },
  ]);
  assert.equal(thread("wow:12").state, "posted");
  // An idea goes on the board without a message of its own; the weekly digest gathers them.
  assert.deepEqual(alerts, []);

  assert.deepEqual(await step(), { did: "thread", id: "wow:11", posted: false });
  assert.match(asked[3][1].content, /# Requests already on the board\n\n- Show who rolled need$/);
  assert.equal(thread("wow:11").state, "nothing");
  assert.equal(requests().length, 1);
});

test("the weekly digest counts the finder's ideas per game, most first, and leaves out removed ones", async () => {
  lookedAt();
  digestDue();
  addRequest({ game: 1 });
  addRequest({ game: 1 });
  addRequest({ game: 431 });
  addRequest({ game: 1, hidden: 1 });
  env.DB.sqlite
    .prepare("INSERT INTO requests (game, source_url, title, body, icon, versions, created) VALUES (669, NULL, 'A player idea', 'Do it.', 1, '[]', ?)")
    .run(Math.floor(clock / 1000) - 60);
  assert.deepEqual(await step(), { did: "digest", sent: true, ideas: 3 });
  assert.deepEqual(alerts, ["Ideas from the forums: 3\nWorld of Warcraft: 2 <https://peon.gg/wow>\nTerraria: 1 <https://peon.gg/terraria>"]);
});

test("the digest goes once a week, and sends nothing for an empty week", async () => {
  lookedAt();
  digestDue();
  assert.deepEqual(await step(), { did: "digest", sent: false, ideas: 0 });
  assert.deepEqual(alerts, []);
  assert.equal(digestRow().checked, Math.floor(clock / 1000));
  clock += 6 * 86_400_000;
  addRequest({ game: 1 });
  assert.deepEqual(await step(), { did: "nothing" });
  clock += 2 * 86_400_000;
  assert.deepEqual(await step(), { did: "digest", sent: true, ideas: 1 });
  assert.equal(alerts.length, 1);
});

test("a refused digest is tried again and does not hold up the scan", async () => {
  lookedAt("terraria:119");
  digestDue();
  addRequest({ game: 1 });
  webhookStatus = 500;
  assert.deepEqual(await step(), { did: "scan", id: "terraria:119", posted: false });
  assert.match(hooks[0], /^Ideas from the forums: 1/);
  assert.equal(digestRow().checked, Math.floor(clock / 1000) - 8 * 86_400);
  webhookStatus = 204;
  assert.deepEqual(await step(), { did: "digest", sent: true, ideas: 1 });
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /^Ideas from the forums: 1/);
});

test("a first digest that is refused still covers only the last week when it is tried again", async () => {
  lookedAt();
  env.DB.sqlite.prepare("DELETE FROM finder_forums WHERE id = 'digest'").run();
  addRequest({ game: 1 });
  addRequest({ game: 1, created: Math.floor(clock / 1000) - 30 * 86_400 });
  webhookStatus = 500;
  await step();
  webhookStatus = 204;
  assert.deepEqual(await step(), { did: "digest", sent: true, ideas: 1 });
  assert.match(alerts[0], /^Ideas from the forums: 1\n/);
});

test("a complaint cannot become an invented request even when CurseForge has no results", async () => {
  lookedAt();
  topics[0].title = "A warning about gold";
  posts = [{ cooked: "<p>Why did I get a warning?</p>" }];
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:11', 'wow:35', ?)").run(topics[0].title);
  const baseFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => (url.startsWith("https://api.curseforge.com/") ? Response.json({ data: [] }) : baseFetch(url, init));
  const idea = { ...IDEA, title: "Warn before mailing gold", details: "Show a popup before sending gold." };
  answers = [{ idea }, { wish: idea.details, addons: [] }];
  assert.deepEqual(await step(), { did: "thread", id: "wow:11", posted: false });
  assert.equal(thread("wow:11").state, "nothing");
  assert.deepEqual(requests(), []);
  assert.deepEqual(alerts, []);
  assert.ok(asked[1][1].content.includes("Why did I get a warning?"));
  assert.ok(asked[1][1].content.includes(idea.details));
});

test("the final check can reject a showcase even if the first pass proposed an idea", async () => {
  lookedAt();
  const text = "I made an addon that resizes my bars. Should I publish it?";
  env.DB.sqlite
    .prepare("INSERT INTO finder_threads (id, forum, title, posts) VALUES ('reddit:bars', 'reddit:wowaddons', 'Any similar addons?', ?)")
    .run(JSON.stringify([text]));
  answers = [{ idea: { ...IDEA, title: "Resize my bars" } }, { wish: null, addons: [] }];
  assert.deepEqual(await step(), { did: "thread", id: "reddit:bars", posted: false });
  assert.ok(asked[1][1].content.includes(text));
  assert.deepEqual(requests(), []);
  assert.deepEqual(alerts, []);
});

test("a different wish in a reply cannot justify the proposed feature", async () => {
  lookedAt();
  topics[0].title = "Guild tools";
  posts = [{ cooked: "<p>Which tools do you use?</p>" }, { cooked: "<p>I want a calendar.</p>" }];
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:11', 'wow:35', 'Guild tools')").run();
  answers = [{ idea: IDEA }, { wish: null, addons: [] }];
  assert.deepEqual(await step(), { did: "thread", id: "wow:11", posted: false });
  assert.ok(asked[1][1].content.includes(IDEA.title));
  assert.ok(asked[1][1].content.includes("I want a calendar."));
  assert.match(asked[1][0].content, /proposed title and details/);
});

test("an invalid list of matching addons leaves the thread for retry", async () => {
  lookedAt();
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:11', 'wow:35', 'Who rolled need?')").run();
  answers = [{ idea: IDEA }, { wish: "Who rolled need?", addons: 1 }];
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(thread("wow:11").state, "new");
  assert.deepEqual(requests(), []);
});

test("a reply can supply the wish even when the original post does not", async () => {
  lookedAt();
  posts = [{ cooked: "<p>Another raid tonight</p>" }, { cooked: "<p>Please show who rolled need.</p>" }];
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:11', 'wow:35', 'Raid')").run();
  topics[0].title = "Raid";
  answers = [{ idea: IDEA }, { wish: "Please show who rolled need.", addons: [] }];
  assert.deepEqual(await step(), { did: "thread", id: "wow:11", posted: true });
  assert.ok(asked[1][1].content.includes("Please show who rolled need."));
  assert.equal(requests().length, 1);
});

test("a StarCraft II forum's wish has no version and searches that game", async () => {
  lookedAt("sc2:5");
  answers = [{ threads: [1] }, { reason: "", idea: { ...IDEA, version: "era", icon: "Hero Defense" } }, { wish: "Who rolled need?", addons: [] }];
  await step();
  assert.equal(reads[0], `${SC2}/c/5.json?order=created&page=0`);
  assert.match(asked[0][0].content, /StarCraft II/);
  await step();
  assert.equal(reads[1], `${SC2}/t/11.json`);
  assert.match(asked[1][1].content, /Forum: General Discussion/);
  assert.doesNotMatch(asked[1][0].content, /version/);
  assert.match(asked[1][0].content, /a reply, a setting or a named mod already solves it/);
  assert.match(asked[1][0].content, /the thread offers or announces a mod, or reports a bug that Blizzard has to fix/);
  assert.doesNotMatch(asked[1][0].content, /macro/);
  assert.match(asked[1][0].content, /"A co-op map where you defend a moving train", "Show each player's army value in my map"/);
  assert.match(asked[1][0].content, /such as "tower defense"/);
  assert.doesNotMatch(asked[1][0].content, /loot roll|rolled need|compact button/);
  assert.equal(searches[0].get("gameId"), "65");
  assert.equal(searches[0].get("gameVersionTypeId"), null);
  assert.deepEqual(requests(), [{ game: 65, title: IDEA.title, body: IDEA.details, icon: 80, versions: "[]", source_url: `${SC2}/t/11`, user_id: null }]);
});

test("each forum is named in the thread prompt", async () => {
  lookedAt("wow:172");
  answers = [{ threads: [1] }, { reason: "", idea: null }];
  await step();
  await step();
  assert.match(asked[1][1].content, /Forum: Classic Era\n/);

  env.DB.sqlite.prepare("UPDATE finder_forums SET checked = 0 WHERE id = 'sc2:12'").run();
  answers = [{ threads: [1] }, { reason: "", idea: null }];
  await step();
  await step();
  assert.match(asked[3][1].content, /Forum: Editor Discussion\n/);
});

test("an icon name is matched without its case and falls back to the game's own", async () => {
  answers = [
    { threads: [1, 2] },
    { reason: "", idea: { ...IDEA, title: "First", icon: "gold bar" } },
    { wish: "Who rolled need?", addons: [] },
    { reason: "", idea: { ...IDEA, title: "Second", icon: "No Such Icon" } },
    { wish: "Who rolled need?", addons: [] },
  ];
  await step();
  lookedAt();
  await step();
  await step();
  assert.deepEqual(
    requests().map(({ icon }) => icon),
    [133217, 134328],
  );
});

test("a StarCraft II icon falls back to Miscellaneous", async () => {
  lookedAt("sc2:5");
  answers = [{ threads: [1] }, { reason: "", idea: { ...IDEA, version: "era", icon: "No Such Icon" } }, { wish: "Who rolled need?", addons: [] }];
  await step();
  await step();
  assert.deepEqual(
    requests().map(({ icon }) => icon),
    [82],
  );
});

test("each forum is looked at once a week, and only its new threads", async () => {
  assert.deepEqual(FORUMS.toSorted(), [...COVERED_FORUMS.keys()].toSorted());
  const networked = FORUMS.filter((id) => !id.startsWith("reddit:"));
  env.DB.sqlite
    .prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) SELECT value, 0, 1, NULL FROM json_each(?)")
    .run(JSON.stringify(FORUMS));
  for (let n = 0; n < 8; n++) answers.push({ threads: [] });
  const scanned = [];
  for (let n = 0; n < FORUMS.length + 2; n++) {
    const result = await step();
    if (result.did === "scan") scanned.push(result.id);
  }
  assert.deepEqual(scanned.toSorted(), FORUMS.toSorted());
  assert.deepEqual(reads.map(forumKey), networked);
  clock += 6 * 86_400_000;
  assert.deepEqual(await step(), { did: "nothing" });
  clock += 2 * 86_400_000;
  digestSent();
  assert.equal((await step()).did, "scan");
  assert.equal(reads.length, networked.length + 1);
  assert.equal(asked.length, 8);
});

test("a Reddit forum scans unscanned rows, stores their posts on the queued thread, and marks them scanned", async () => {
  lookedAt();
  const second = Math.floor(clock / 1000);
  env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:wowaddons', 0, ?, NULL)").run(second + 1000);
  const stage = env.DB.sqlite.prepare("INSERT INTO finder_reddit (id, forum, created, title, posts, scanned) VALUES (?, 'reddit:wowaddons', ?, ?, ?, ?)");
  const posts = ["A fresh Reddit wish\n\nShow who rolled need.", "I would use that."];
  stage.run("reddit:old", second - 1500, "An old wish", JSON.stringify(["Old text."]), 1);
  stage.run("reddit:new", second - 500, "A fresh Reddit wish", JSON.stringify(posts), 0);
  answers = [{ threads: [1] }, { reason: "", idea: IDEA }, { wish: "Show who rolled need.", addons: [] }];
  assert.deepEqual(await step(), { did: "scan", id: "reddit:wowaddons", posted: false });
  assert.equal(reads.length, 0);
  assert.equal(asked[0][1].content, "1. A fresh Reddit wish");
  const queued = thread("reddit:new");
  assert.deepEqual(
    { ...queued, posts: JSON.parse(queued.posts) },
    { id: "reddit:new", forum: "reddit:wowaddons", state: "new", tries: 0, tried: 0, created: second - 500, title: "A fresh Reddit wish", posts },
  );
  assert.equal(thread("reddit:old"), undefined);
  assert.equal(forumRow("reddit:wowaddons").newest, second + 1000);
  assert.deepEqual(
    env.DB.sqlite
      .prepare("SELECT id, scanned FROM finder_reddit ORDER BY id")
      .all()
      .map((row) => ({ ...row })),
    [
      { id: "reddit:new", scanned: 1 },
      { id: "reddit:old", scanned: 1 },
    ],
  );

  assert.deepEqual(await step(), { did: "thread", id: "reddit:new", posted: true });
  assert.equal(reads.length, 0);
  assert.match(asked[1][1].content, /Forum: r\/wowaddons/);
  assert.match(asked[1][1].content, /First post: A fresh Reddit wish\n\nShow who rolled need\.\n\nReply: I would use that\./);
  assert.deepEqual(requests(), [
    { game: 1, title: IDEA.title, body: IDEA.details, icon: 133217, versions: '["era"]', source_url: "https://www.reddit.com/comments/new/", user_id: null },
  ]);
});

for (const { name, forum, id, game, icon } of [
  { name: "Final Fantasy VI", forum: "reddit:FinalFantasyVI", id: "ff6wish", game: 4773, icon: 5787 },
  { name: "Tennis Elbow 4", forum: "reddit:TennisElbow4", id: "te4wish", game: 84137, icon: 6546 },
  { name: "Demeo", forum: "reddit:Demeo", id: "78135wish", game: 78135, icon: 5226 },
  { name: "Minecraft Dungeons", forum: "reddit:MinecraftDungeons", id: "69271wish", game: 69271, icon: 4953 },
  { name: "Darkest Dungeon", forum: "reddit:DarkestDungeon", id: "608wish", game: 608, icon: 4614 },
  { name: "Surviving Mars", forum: "reddit:SurvivingMars", id: "61489wish", game: 61489, icon: 4670 },
  { name: "Subnautica 2", forum: "reddit:Subnautica_2", id: "99704wish", game: 99704, icon: 10815 },
  { name: "Windrose", forum: "reddit:crosswind", id: "99078wish", game: 99078, icon: 10757 },
  { name: "Helldivers 2", forum: "reddit:HelldiversModding", id: "85440wish", game: 85440, icon: 6989 },
  { name: "Hogwarts Legacy", forum: "reddit:HarryPotterGame", id: "87986wish", game: 87986, icon: 87986 },
  { name: "Final Fantasy V", forum: "reddit:FinalFantasyV", id: "5021wish", game: 5021, icon: 5873 },
  { name: "World of Tanks", forum: "reddit:WorldofTanks", id: "423wish", game: 423, icon: 187 },
]) {
  test(`${name} staged post reaches its board without a version and uses its fallback icon`, async () => {
    lookedAt(forum);
    const second = Math.floor(clock / 1000);
    env.DB.sqlite
      .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts, scanned) VALUES (?, ?, ?, ?, ?, 0)")
      .run(`reddit:${id}`, forum, second - 500, "Staged post", JSON.stringify(["Staged post\n\nMake the game do something."]));
    answers = [
      { threads: [1] },
      { reason: "", idea: { ...IDEA, version: "era", icon: "No Such Icon", searches: ["quality of life"] } },
      { wish: "Make the game do something.", addons: [] },
    ];
    assert.deepEqual(await step(), { did: "scan", id: forum, posted: false });
    if (game === 4773 || game === 5021) {
      assert.match(asked[0][0].content, /PC Pixel Remaster/);
      assert.match(asked[0][0].content, /SNES/);
    }
    assert.deepEqual(await step(), { did: "thread", id: `reddit:${id}`, posted: true });
    assert.equal(searches[0].get("gameId"), String(game));
    assert.equal(searches[0].get("gameVersionTypeId"), null);
    assert.deepEqual(requests(), [
      { game, title: IDEA.title, body: IDEA.details, icon, versions: "[]", source_url: `https://www.reddit.com/comments/${id}/`, user_id: null },
    ]);
  });
}

test("a Reddit scan marks only the rows it read, so a concurrent insert is not lost", async () => {
  lookedAt();
  const second = Math.floor(clock / 1000);
  env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:wowaddons', 0, 1, NULL)").run();
  env.DB.sqlite
    .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts) VALUES ('reddit:old', 'reddit:wowaddons', ?, 'An old wish', ?)")
    .run(second - 1000, JSON.stringify(["Old text."]));
  answers = [{ threads: [1] }];
  const run = env.AI.run;
  let inserted = false;
  env.AI.run = async (...args) => {
    if (!inserted) {
      inserted = true;
      env.DB.sqlite
        .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts) VALUES ('reddit:later', 'reddit:wowaddons', ?, 'Concurrent wish', ?)")
        .run(second - 1500, JSON.stringify(["Concurrent text."]));
    }
    return run(...args);
  };
  assert.deepEqual(await step(), { did: "scan", id: "reddit:wowaddons", posted: false });
  assert.deepEqual(
    env.DB.sqlite
      .prepare("SELECT id, scanned FROM finder_reddit ORDER BY id")
      .all()
      .map((row) => ({ ...row })),
    [
      { id: "reddit:later", scanned: 0 },
      { id: "reddit:old", scanned: 1 },
    ],
  );
  assert.equal(thread("reddit:later"), undefined);

  clock += 8 * 86_400_000;
  digestSent();
  lookedAt("reddit:wowaddons");
  answers = [{ threads: [1] }];
  assert.deepEqual(await step(), { did: "scan", id: "reddit:wowaddons", posted: false });
  assert.equal(asked[1][1].content, "1. Concurrent wish");
  assert.equal(thread("reddit:later").title, "Concurrent wish");
  assert.equal(env.DB.sqlite.prepare("SELECT scanned FROM finder_reddit WHERE id = 'reddit:later'").get().scanned, 1);
});

test("re-listing an already scanned post does not requeue it", async () => {
  lookedAt();
  const second = Math.floor(clock / 1000);
  env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:wowaddons', 0, ?, NULL)").run(second);
  env.DB.sqlite
    .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts, scanned) VALUES ('reddit:seen', 'reddit:wowaddons', ?, 'Already read', ?, 1)")
    .run(second - 500, JSON.stringify(["Text."]));
  assert.deepEqual(await step(), { did: "scan", id: "reddit:wowaddons", posted: false });
  assert.equal(reads.length, 0);
  assert.equal(asked.length, 0);
  assert.equal(thread("reddit:seen"), undefined);
  assert.equal(env.DB.sqlite.prepare("SELECT scanned FROM finder_reddit WHERE id = 'reddit:seen'").get().scanned, 1);
});

test("a due Reddit forum with no staged rows is scanned on its normal schedule", async () => {
  lookedAt();
  env.DB.sqlite.prepare("UPDATE finder_forums SET checked = ?, newest = 1 WHERE id = 'reddit:civ6'").run(Math.floor(clock / 1000) - 8 * 86_400);
  assert.deepEqual(await step(), { did: "scan", id: "reddit:civ6", posted: false });
  assert.equal(reads.length, 0);
  assert.deepEqual(await step(), { did: "nothing" });
});

test("a forum with no newest reads back a page per request until its days have passed, then scans as before", async () => {
  lookedAt("wow:35");
  topicPages = {
    0: [
      { id: 102, title: "Newer past wish", created_at: "2027-01-10T10:00:00Z" },
      { id: 101, title: "Another past wish", created_at: "2027-01-09T10:00:00Z" },
    ],
    1: [{ id: 90, title: "Half a year back", created_at: "2026-06-01T10:00:00Z" }],
    2: [
      { id: 50, title: "Inside the year", created_at: "2026-06-02T10:00:00Z" },
      { id: 40, title: "Too old", created_at: "2025-01-01T10:00:00Z" },
    ],
  };
  answers = [{ threads: [] }, { threads: [] }, { threads: [] }, { threads: [] }];
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[0], `${WOW}/c/35.json?order=created&page=0`);
  assert.match(asked[0][1].content, /Newer past wish\n2\. Another past wish/);
  assert.equal(forumRow("wow:35").backfill, 1);
  assert.equal(forumRow("wow:35").newest, 102);
  // The next back-fill page is read once no thread is queued.
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[1], `${WOW}/c/35.json?order=created&page=1`);
  assert.equal(forumRow("wow:35").backfill, 2);
  assert.equal(forumRow("wow:35").newest, 102);
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[2], `${WOW}/c/35.json?order=created&page=2`);
  assert.equal(asked[2][1].content, "1. Inside the year");
  assert.equal(forumRow("wow:35").backfill, null);
  assert.equal(forumRow("wow:35").newest, 102);
  // Caught up and looked at just now, so it waits its week.
  assert.deepEqual(await step(), { did: "nothing" });
  topicPages = null;
  topics = [{ id: 103, title: "Fresh now", created_at: "2027-01-15T07:00:00Z" }];
  clock += 8 * 86_400_000;
  digestSent();
  await step();
  assert.equal(reads[3], `${WOW}/c/35.json?order=created`);
  assert.equal(asked[3][1].content, "1. Fresh now");
});

test("an empty first Discourse page leaves the forum caught up", async () => {
  env.DB.sqlite.prepare("DELETE FROM finder_forums WHERE id = 'wow:35'").run();
  lookedAt("wow:35");
  topics = [];
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[0], `${WOW}/c/35.json?order=created&page=0`);
  assert.equal(forumRow("wow:35").backfill, null);
  assert.equal(forumRow("wow:35").newest, 1);
  // Caught up and looked at just now, so it waits its week rather than being picked again.
  assert.deepEqual(await step(), { did: "nothing" });
});

test("a back-fill page queues only threads inside its days", async () => {
  lookedAt("wow:35");
  topics = [
    { id: 8, title: "Inside the year", created_at: "2026-06-01T10:00:00Z" },
    { id: 7, title: "Too old", created_at: "2025-01-01T10:00:00Z" },
  ];
  answers = [{ threads: [1, 2] }];
  await step();
  assert.equal(asked[0][1].content, "1. Inside the year");
  assert.equal(thread("wow:8").title, "Inside the year");
  assert.equal(thread("wow:7"), undefined);
});

test("a back-fill page queues its picked threads", async () => {
  lookedAt("wow:35");
  topics = [{ id: 7, title: "A past wish", created_at: "2026-06-01T10:00:00Z" }];
  answers = [{ threads: [1] }];
  await step();
  assert.deepEqual(
    { ...thread("wow:7") },
    {
      id: "wow:7",
      forum: "wow:35",
      state: "new",
      tries: 0,
      tried: 0,
      created: Math.floor(Date.parse("2026-06-01T10:00:00Z") / 1000),
      title: "A past wish",
      posts: null,
    },
  );
});

test("the year-long forums read further back than the 14 day ones", async () => {
  const old = "2026-12-20T10:00:00Z";
  lookedAt("sc2:5");
  topics = [{ id: 5, title: "Old general wish", created_at: old }];
  answers = [{ threads: [] }];
  await step();
  assert.equal(reads[0], `${SC2}/c/5.json?order=created&page=0`);
  assert.equal(asked.length, 0);
  assert.equal(forumRow("sc2:5").backfill, null);
  assert.equal(forumRow("sc2:5").newest, 5);

  env.DB.sqlite.prepare("DELETE FROM finder_forums WHERE id = 'wow:35'").run();
  lookedAt("wow:35");
  topics = [{ id: 5, title: "Old UI wish", created_at: old }];
  answers = [{ threads: [] }];
  await step();
  assert.equal(reads[1], `${WOW}/c/35.json?order=created&page=0`);
  assert.equal(asked.length, 1);
  assert.equal(forumRow("wow:35").backfill, 1);
  assert.equal(forumRow("wow:35").newest, 5);
});

test("a back-fill stops when a page has no topics", async () => {
  lookedAt("sc2:12");
  topicPages = { 0: [{ id: 20, title: "One past editor wish", created_at: "2027-01-10T10:00:00Z" }], 1: [] };
  answers = [{ threads: [] }];
  await step();
  assert.equal(forumRow("sc2:12").backfill, 1);
  assert.equal(forumRow("sc2:12").newest, 20);
  await step();
  assert.equal(reads[1], `${SC2}/c/12.json?order=created&page=1`);
  assert.equal(asked.length, 1);
  assert.equal(forumRow("sc2:12").backfill, null);
  assert.equal(forumRow("sc2:12").newest, 20);
});

test("a Terraria feed's threads are read from their pages and posted with the game's own facts", async () => {
  lookedAt("terraria:119");
  const feedUrl = FEED_BY_KEY.get("terraria:119");
  feeds.set(
    feedUrl,
    feedXml(
      feedItem({ id: 62570, rawTitle: "Search my chests &amp; bags" }),
      feedItem({ id: 60000, title: "Older wish", date: "Wed, 13 Jan 2027 10:00:00 +0000" }),
    ),
  );
  const pageUrl = `${TERRARIA}?threads/62570/`;
  const blocks = [
    '<div class="bbWrapper"><div class="inner">I can&#039;t see &amp; want to</div></div>',
    ...Array.from({ length: 8 }, (_, n) => `<div class="bbWrapper">Reply ${n + 1}</div>`),
  ];
  threadPages.set(pageUrl, `<html><body>${blocks.join("\n")}</body></html>`);
  answers = [
    { threads: [1] },
    { reason: "", idea: { ...IDEA, version: "era", icon: "Items", searches: ["quality of life", "chests"] } },
    { wish: "Search my chests & bags", addons: [] },
  ];
  assert.deepEqual(await step(), { did: "scan", id: "terraria:119", posted: false });
  assert.equal(reads[0], feedUrl);
  assert.match(asked[0][0].content, /Terraria/);
  assert.match(asked[0][0].content, /tModLoader/);
  assert.equal(asked[0][1].content, "1. Search my chests & bags\n2. Older wish");
  assert.deepEqual(
    { ...thread("terraria:62570") },
    {
      id: "terraria:62570",
      forum: "terraria:119",
      state: "new",
      tries: 0,
      tried: 0,
      created: Math.floor(Date.parse("Thu, 14 Jan 2027 10:00:00 +0000") / 1000),
      title: "Search my chests & bags",
      posts: null,
    },
  );
  assert.equal(forumRow("terraria:119").newest, 62570);
  assert.equal(forumRow("terraria:119").backfill, null);

  assert.deepEqual(await step(), { did: "thread", id: "terraria:62570", posted: true });
  assert.equal(reads[1], pageUrl);
  assert.match(asked[1][1].content, /Forum: Mods & Tools/);
  assert.match(asked[1][1].content, /First post: I can't see & want to\n\nReply: Reply 1/);
  assert.match(asked[1][1].content, /Reply: Reply 7\n\n# Requests/);
  assert.doesNotMatch(asked[1][1].content, /Reply 8/);
  assert.match(asked[1][0].content, /Terraria/);
  assert.match(asked[1][0].content, /tModLoader/);
  assert.match(asked[1][0].content, /a reply, a setting or a named mod already solves it/);
  assert.match(asked[1][0].content, /reports a bug that Re-Logic has to fix/);
  assert.match(asked[1][0].content, /"Show every boss's health bar", "Search all my chests at once"/);
  assert.match(asked[1][0].content, /such as "quality of life"/);
  assert.equal(searches[0].get("gameId"), "431");
  assert.equal(searches[0].get("gameVersionTypeId"), null);
  assert.deepEqual(requests(), [{ game: 431, title: IDEA.title, body: IDEA.details, icon: 4745, versions: "[]", source_url: pageUrl, user_id: null }]);
  assert.equal(thread("terraria:62570").state, "posted");
  assert.deepEqual(alerts, []);
});

test("a Stardew Valley feed reads CDATA titles and falls back to its Misc icon", async () => {
  lookedAt("sdv:27");
  const feedUrl = FEED_BY_KEY.get("sdv:27");
  feeds.set(feedUrl, feedXml(feedItem({ id: 19435, rawTitle: "<![CDATA[Automate & remember my crops]]>" })));
  const pageUrl = `${SDV}/threads/19435/`;
  threadPages.set(pageUrl, '<div class="bbWrapper">I&#039;m using SMAPI.</div><div class="bbWrapper"><blockquote>Quote</blockquote>Reply text</div>');
  answers = [
    { threads: [1] },
    { reason: "", idea: { ...IDEA, version: "era", icon: "No Such Icon", searches: ["automation", "crops"] } },
    { wish: "Automate & remember my crops", addons: [] },
  ];
  assert.deepEqual(await step(), { did: "scan", id: "sdv:27", posted: false });
  assert.equal(reads[0], feedUrl);
  assert.match(asked[0][0].content, /Stardew Valley/);
  assert.match(asked[0][0].content, /SMAPI and Content Patcher/);
  assert.match(asked[0][1].content, /Automate & remember my crops/);
  assert.equal(thread("sdv:19435").title, "Automate & remember my crops");
  assert.equal(forumRow("sdv:27").newest, 19435);
  assert.equal(forumRow("sdv:27").backfill, null);
  assert.deepEqual(await step(), { did: "thread", id: "sdv:19435", posted: true });
  assert.equal(reads[1], pageUrl);
  assert.match(asked[1][1].content, /Forum: Modding Discussion & Creation/);
  assert.match(asked[1][1].content, /First post: I'm using SMAPI\./);
  assert.match(asked[1][1].content, /Reply: Quote Reply text/);
  assert.match(asked[1][0].content, /Stardew Valley/);
  assert.match(asked[1][0].content, /SMAPI and Content Patcher/);
  assert.match(asked[1][0].content, /reports a bug that ConcernedApe has to fix/);
  assert.match(asked[1][0].content, /"Automatically pet my farm animals", "Show the whole week's weather"/);
  assert.match(asked[1][0].content, /such as "automation"/);
  assert.doesNotMatch(asked[1][0].content, /tModLoader|Re-Logic/);
  assert.equal(searches[0].get("gameId"), "669");
  assert.deepEqual(requests(), [{ game: 669, title: IDEA.title, body: IDEA.details, icon: 6420, versions: "[]", source_url: pageUrl, user_id: null }]);
});

test("a XenForo post drops quotes, scripts and styles", async () => {
  lookedAt("terraria:119");
  const feedUrl = FEED_BY_KEY.get("terraria:119");
  feeds.set(feedUrl, feedXml(feedItem({ id: 62571, title: "Clean up my bags" })));
  const pageUrl = `${TERRARIA}?threads/62571/`;
  threadPages.set(
    pageUrl,
    `<html><body>
      <div class="bbWrapper">I want a bag search.<script>alert("script")</script><style>.x{color:red}</style>
        <blockquote class="bbCodeBlock bbCodeBlock--expandable bbCodeBlock--quote js-expandWatch">
          <div class="bbCodeBlock-title"><a href="/goto/post?id=1" class="bbCodeBlock-sourceJump">Player said:</a></div>
          <div class="bbCodeBlock-content"><div class="bbCodeBlock-expandContent js-expandContent">Old quoted words</div></div>
        </blockquote>
        Please make it.
      </div>
      <div class="bbWrapper"><aside class="quote">Discourse aside</aside>Reply text</div>
    </body></html>`,
  );
  answers = [{ threads: [1] }, { reason: "", idea: null }];
  await step();
  assert.deepEqual(await step(), { did: "thread", id: "terraria:62571", posted: false });
  const prompt = asked[1][1].content;
  assert.match(prompt, /First post: I want a bag search\. Please make it\./);
  assert.doesNotMatch(prompt, /alert|color:red|Old quoted words|Discourse aside/);
  assert.match(prompt, /Reply: Reply text/);
});

test("a XenForo feed reads only threads newer than newest and has no back-fill", async () => {
  lookedAt("terraria:41");
  const feedUrl = FEED_BY_KEY.get("terraria:41");
  env.DB.sqlite.prepare("INSERT INTO finder_forums (id, checked, newest) VALUES ('terraria:41', 0, 5)").run();
  feeds.set(feedUrl, feedXml(feedItem({ id: 5, title: "Already seen" }), feedItem({ id: 6, title: "New game suggestion" })));
  answers = [{ threads: [1] }];
  assert.deepEqual(await step(), { did: "scan", id: "terraria:41", posted: false });
  assert.equal(reads[0], feedUrl);
  assert.equal(asked[0][1].content, "1. New game suggestion");
  assert.equal(thread("terraria:6").title, "New game suggestion");
  assert.equal(thread("terraria:5"), undefined);
  assert.equal(forumRow("terraria:41").newest, 6);
  assert.equal(forumRow("terraria:41").backfill, null);
});

test("a XenForo feed that cannot be read fails with its address and status", async () => {
  lookedAt("sdv:22");
  forumStatus = 500;
  assert.deepEqual(await step(), { did: "error" });
  assert.ok(alerts[0].includes(FEED_BY_KEY.get("sdv:22")));
  assert.match(alerts[0], /500/);
});

test("a thread that fails is tried three times, and one that is gone is not", async () => {
  answers = [{ threads: [1] }, new Error("busy"), new Error("busy"), new Error("busy")];
  await step();
  env.DB.sqlite.prepare("DELETE FROM finder_threads WHERE id <> 'wow:11'").run();
  for (let n = 0; n < 5; n++) {
    lookedAt();
    await step();
    clock += 12 * 3_600_000 + 1000;
  }
  assert.deepEqual([thread("wow:11").state, thread("wow:11").tries], ["new", 3]);
  assert.ok(alerts.some((alert) => alert.includes("Looking for ideas")));

  env.DB.sqlite.prepare("UPDATE finder_threads SET tries = 0").run();
  lookedAt();
  forumStatus = 404;
  await step();
  assert.equal(thread("wow:11").state, "nothing");
});

test("a due forum is scanned before a queued thread", async () => {
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'A queued wish')").run();
  lookedAt("terraria:119");
  answers = [{ reason: "", idea: null }];
  assert.deepEqual(await step(), { did: "scan", id: "terraria:119", posted: false });
  assert.equal(reads[0], FEED_BY_KEY.get("terraria:119"));
  assert.deepEqual([thread("wow:1").state, thread("wow:1").tries], ["new", 0]);
  assert.deepEqual(await step(), { did: "thread", id: "wow:1", posted: false });
  assert.equal(reads[1], `${WOW}/t/1.json`);
  assert.equal(thread("wow:1").state, "nothing");
});

test("a queued thread is read before a back-fill page", async () => {
  lookedAt();
  env.DB.sqlite.prepare("UPDATE finder_forums SET newest = 102, backfill = 1 WHERE id = 'wow:35'").run();
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'A queued wish')").run();
  answers = [{ reason: "", idea: null }, { threads: [] }];
  assert.deepEqual(await step(), { did: "thread", id: "wow:1", posted: false });
  assert.equal(reads[0], `${WOW}/t/1.json`);
  assert.equal(forumRow("wow:35").backfill, 1);
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[1], `${WOW}/c/35.json?order=created&page=1`);
});

test("a back-filling forum's scheduled scan reads its newest page and keeps its back-fill cursor", async () => {
  lookedAt();
  env.DB.sqlite.prepare("UPDATE finder_forums SET newest = 102, backfill = 1, checked = 0 WHERE id = 'wow:35'").run();
  topics = [{ id: 103, title: "Fresh while back-filling", created_at: "2027-01-15T07:00:00Z" }];
  answers = [{ threads: [1] }];
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[0], `${WOW}/c/35.json?order=created`);
  assert.equal(asked[0][1].content, "1. Fresh while back-filling");
  assert.equal(thread("wow:103").title, "Fresh while back-filling");
  assert.equal(forumRow("wow:35").newest, 103);
  assert.equal(forumRow("wow:35").backfill, 1);
});

test("a failing back-fill page ends the back-fill and reports once", async () => {
  lookedAt();
  env.DB.sqlite.prepare("UPDATE finder_forums SET newest = 102, backfill = 1 WHERE id = 'wow:35'").run();
  forumStatus = 500;
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(alerts.length, 1);
  assert.deepEqual({ ...forumRow("wow:35") }, { id: "wow:35", newest: 102, checked: Math.floor(clock / 1000), backfill: null });
  assert.deepEqual(await step(), { did: "nothing" });
  assert.equal(alerts.length, 1);
  clock += 8 * 86_400_000;
  digestSent();
  forumStatus = 200;
  topics = [];
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[1], `${WOW}/c/35.json?order=created`);
  assert.equal(alerts.length, 1);
});

test("a hundred threads a day are read at most", async () => {
  const add = env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES (?, 'wow:35', 'x')");
  for (let n = 100; n < 230; n++) add.run(`wow:${n}`);
  lookedAt();
  for (let n = 0; n < 105; n++) {
    answers.push({ reason: "", idea: null });
    await step();
  }
  assert.equal(reads.length, 100);
});

test("a model answer cut off by the length limit reports its finish reason and the start of the content", async () => {
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'x')").run();
  lookedAt();
  const content = "x".repeat(250);
  env.AI.run = async () => ({ choices: [{ finish_reason: "length", message: { content } }] });
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(reads[0], `${WOW}/t/1.json`);
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes("finish\\_reason length"));
  assert.ok(alerts[0].includes("x".repeat(200)));
  assert.ok(!alerts[0].includes("x".repeat(201)));
});

test("a model answer that is not JSON reports its finish reason and content", async () => {
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'x')").run();
  lookedAt();
  const content = "I think it is a loot roll tracker";
  env.AI.run = async () => ({ choices: [{ finish_reason: "stop", message: { content } }] });
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(reads[0], `${WOW}/t/1.json`);
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes("finish\\_reason stop"));
  assert.ok(alerts[0].includes(content));
});

test("an empty model answer reports its finish reason", async () => {
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'x')").run();
  lookedAt();
  env.AI.run = async () => ({ choices: [{ finish_reason: "stop", message: { content: "" } }] });
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(reads[0], `${WOW}/t/1.json`);
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes("finish\\_reason stop"));
});

test("a forum that cannot be read fails with its address and status", async () => {
  lookedAt("wow:35");
  forumStatus = 404;
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes(`${WOW}/c/35.json?order=created&page=0`));
  assert.match(alerts[0], /404/);
  // A first back-fill page that fails ends the back-fill instead of trying again at once.
  assert.deepEqual({ ...forumRow("wow:35") }, { id: "wow:35", newest: 1, checked: Math.floor(clock / 1000), backfill: null });
  assert.deepEqual(await step(), { did: "nothing" });
  assert.equal(alerts.length, 1);
});

test("without the model nothing is looked for", async () => {
  delete env.AI;
  assert.deepEqual(await step(), { did: "nothing" });
  assert.deepEqual(reads, []);
});
