// The search for ideas, with the forums, CurseForge and the model answered here.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { findIdeas } from "../lib/finder.js";
import { D1 } from "./d1.js";

const realFetch = globalThis.fetch;
const realNow = Date.now;
const realSetTimeout = globalThis.setTimeout;
const WOW = "https://us.forums.blizzard.com/en/wow";
const SC2 = "https://us.forums.blizzard.com/en/sc2";
const TERRARIA = "https://forums.terraria.org/index.php";
const SDV = "https://forums.stardewvalley.net";
const ARCTIC = "https://arctic-shift.photon-reddit.com/api";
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
let env, answers, asked, alerts, topics, topicPages, posts, clock, waits, forumStatus, forumHeaders, reads, searches, feeds, threadPages;
let redditPosts, redditComments, redditStatus, redditHeaders, redditNull, agents;

beforeEach(() => {
  asked = [];
  alerts = [];
  waits = [];
  reads = [];
  searches = [];
  answers = [];
  forumStatus = 200;
  forumHeaders = {};
  topicPages = null;
  feeds = new Map();
  threadPages = new Map();
  redditPosts = [];
  redditComments = [];
  redditStatus = 200;
  redditHeaders = {};
  redditNull = false;
  agents = [];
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
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (url, init) => {
    if (url === env.DISCORD_WEBHOOK_URL) {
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
    agents.push(init?.headers?.["User-Agent"]);
    if (url.startsWith(ARCTIC)) {
      const status = Array.isArray(redditStatus) ? redditStatus.shift() : redditStatus;
      const headers = Array.isArray(redditHeaders) ? redditHeaders.shift() : redditHeaders;
      if (status !== 200) return new Response("", { status, headers });
      if (redditNull) return Response.json({ data: null, error: "Timeout. Maybe slow down a bit" });
      if (url.startsWith(`${ARCTIC}/posts/search`)) return Response.json({ data: redditPosts });
      if (url.startsWith(`${ARCTIC}/posts/ids`)) {
        const id = new URL(url).searchParams.get("ids");
        return Response.json({ data: redditPosts.filter((post) => post.id === id) });
      }
      if (url.startsWith(`${ARCTIC}/comments/search`)) return Response.json({ data: redditComments });
    }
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
const forumKey = (url) =>
  url.startsWith(ARCTIC) ? `reddit:${new URL(url).searchParams.get("subreddit")}` : (FEEDS.get(url) ?? url.replace(/^.*\/en\/(\w+)\/c\/(\d+).*$/, "$1:$2"));

test("a wish no addon answers goes on its game's board, and one an addon answers does not", async () => {
  answers = [{ threads: [1, 2, 9] }, { reason: "", idea: IDEA }, { addons: [] }, { reason: "", idea: IDEA }, { addons: [1] }];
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
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /World of Warcraft board: Show who rolled need[\s\S]*\/requests\/1>[\s\S]*\/t\/12>/);

  assert.deepEqual(await step(), { did: "thread", id: "wow:11", posted: false });
  assert.match(asked[3][1].content, /# Requests already on the board\n\n- Show who rolled need$/);
  assert.equal(thread("wow:11").state, "nothing");
  assert.equal(requests().length, 1);
});

test("a StarCraft II forum's wish has no version and searches that game", async () => {
  lookedAt("sc2:5");
  answers = [{ threads: [1] }, { reason: "", idea: { ...IDEA, version: "era", icon: "Hero Defense" } }, { addons: [] }];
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
    { addons: [] },
    { reason: "", idea: { ...IDEA, title: "Second", icon: "No Such Icon" } },
    { addons: [] },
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
  answers = [{ threads: [1] }, { reason: "", idea: { ...IDEA, version: "era", icon: "No Such Icon" } }, { addons: [] }];
  await step();
  await step();
  assert.deepEqual(
    requests().map(({ icon }) => icon),
    [82],
  );
});

test("each forum is looked at every six hours, and only its new threads", async () => {
  env.DB.sqlite
    .prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) SELECT value, 0, 1, NULL FROM json_each(?)")
    .run(JSON.stringify(FORUMS));
  for (let n = 0; n < 8; n++) answers.push({ threads: [] });
  for (let n = 0; n < FORUMS.length + 2; n++) await step();
  assert.deepEqual(reads.map(forumKey), FORUMS);
  clock += 7 * 3_600_000;
  await step();
  assert.equal(reads.length, FORUMS.length + 1);
  assert.equal(asked.length, 8);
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
  // Caught up and looked at just now, so it waits its six hours.
  assert.deepEqual(await step(), { did: "nothing" });
  topicPages = null;
  topics = [{ id: 103, title: "Fresh now", created_at: "2027-01-15T07:00:00Z" }];
  clock += 7 * 3_600_000;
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
  // Caught up and looked at just now, so it waits its six hours rather than being picked again.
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
  answers = [{ threads: [1] }, { reason: "", idea: { ...IDEA, version: "era", icon: "Items", searches: ["quality of life", "chests"] } }, { addons: [] }];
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
  assert.match(alerts[0], /Terraria board: Show who rolled need[\s\S]*threads\/62570\//);
});

test("a Stardew Valley feed reads CDATA titles and falls back to its Misc icon", async () => {
  lookedAt("sdv:27");
  const feedUrl = FEED_BY_KEY.get("sdv:27");
  feeds.set(feedUrl, feedXml(feedItem({ id: 19435, rawTitle: "<![CDATA[Automate & remember my crops]]>" })));
  const pageUrl = `${SDV}/threads/19435/`;
  threadPages.set(pageUrl, '<div class="bbWrapper">I&#039;m using SMAPI.</div><div class="bbWrapper"><blockquote>Quote</blockquote>Reply text</div>');
  answers = [{ threads: [1] }, { reason: "", idea: { ...IDEA, version: "era", icon: "No Such Icon", searches: ["automation", "crops"] } }, { addons: [] }];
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

test("a Reddit subreddit skips adult, removed and deleted posts, then reads a post and its replies", async () => {
  env.DB.sqlite.prepare("DELETE FROM finder_forums WHERE id = 'reddit:wowaddons'").run();
  lookedAt("reddit:wowaddons");
  const second = Math.floor(clock / 1000);
  const created = second - 600;
  redditPosts = [
    { id: "adult1", title: "Adult post", selftext: "x", created_utc: second - 60, over_18: true },
    { id: "removed1", title: "Removed post", selftext: "[removed]", created_utc: second - 120, over_18: false },
    { id: "deleted1", title: "Deleted post", selftext: "[deleted]", created_utc: second - 180, over_18: false },
    { id: "wish1", title: "A bag searcher", selftext: "I want to search my bags.", created_utc: created, over_18: false },
  ];
  redditComments = [{ body: "An addon already does that." }, { body: "Try the built in search." }];
  answers = [{ threads: [1] }, { reason: "", idea: IDEA }, { addons: [] }];
  assert.deepEqual(await step(), { did: "scan", id: "reddit:wowaddons", posted: false });
  assert.equal(reads[0], `${ARCTIC}/posts/search?subreddit=wowaddons&after=${second - 2 * 86_400}&limit=100&fields=id,title,selftext,created_utc,over_18`);
  assert.equal(agents[0], "peon.gg finder");
  assert.equal(asked[0][1].content, "1. A bag searcher");
  assert.match(asked[0][0].content, /World of Warcraft/);
  assert.deepEqual(
    { ...thread("reddit:wish1") },
    { id: "reddit:wish1", forum: "reddit:wowaddons", state: "new", tries: 0, tried: 0, created, title: "A bag searcher" },
  );
  assert.equal(forumRow("reddit:wowaddons").newest, second - 60);
  assert.equal(forumRow("reddit:wowaddons").backfill, null);

  assert.deepEqual(await step(), { did: "thread", id: "reddit:wish1", posted: true });
  assert.equal(reads[1], `${ARCTIC}/posts/ids?ids=wish1&fields=title,selftext`);
  assert.equal(reads[2], `${ARCTIC}/comments/search?link_id=wish1&after=${created - 1}&limit=8&fields=body`);
  assert.match(asked[1][1].content, /Forum: r\/wowaddons/);
  assert.match(asked[1][1].content, /Title: A bag searcher/);
  assert.match(asked[1][1].content, /First post: A bag searcher\n\nI want to search my bags\./);
  assert.match(asked[1][1].content, /Reply: An addon already does that\.\n\nReply: Try the built in search\./);
  assert.match(asked[1][0].content, /- era: Classic Era/);
  assert.deepEqual(requests(), [
    {
      game: 1,
      title: IDEA.title,
      body: IDEA.details,
      icon: 133217,
      versions: '["era"]',
      source_url: "https://www.reddit.com/comments/wish1/",
      user_id: null,
    },
  ]);
});

test("a Reddit forum scans again six hours later with its newest time and has no back-fill", async () => {
  const second = Math.floor(clock / 1000);
  env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:civ6', 0, ?, NULL)").run(second - 1000);
  lookedAt("reddit:civ6");
  redditPosts = [
    { id: "seen", title: "Seen before", selftext: "old", created_utc: second - 1000, over_18: false },
    { id: "new1", title: "A fresh wish", selftext: "new", created_utc: second - 500, over_18: false },
  ];
  answers = [{ threads: [1] }];
  assert.deepEqual(await step(), { did: "scan", id: "reddit:civ6", posted: false });
  assert.equal(reads[0], `${ARCTIC}/posts/search?subreddit=civ6&after=${second - 1000}&limit=100&fields=id,title,selftext,created_utc,over_18`);
  assert.equal(asked[0][1].content, "1. A fresh wish");
  assert.equal(thread("reddit:seen"), undefined);
  assert.equal(thread("reddit:new1").title, "A fresh wish");
  assert.equal(forumRow("reddit:civ6").newest, second - 500);
  assert.equal(forumRow("reddit:civ6").backfill, null);

  env.DB.sqlite.prepare("DELETE FROM finder_threads WHERE id = 'reddit:new1'").run();
  assert.deepEqual(await step(), { did: "nothing" });
  clock += 7 * 3_600_000;
  lookedAt("reddit:civ6");
  redditPosts = [{ id: "new2", title: "Another wish", selftext: "new", created_utc: second + 3_600, over_18: false }];
  answers = [{ threads: [1] }];
  await step();
  assert.equal(reads[1], `${ARCTIC}/posts/search?subreddit=civ6&after=${second - 500}&limit=100&fields=id,title,selftext,created_utc,over_18`);
  assert.equal(thread("reddit:new2").title, "Another wish");
});

test("a Minecraft Reddit post is read with its Java versions and facts", async () => {
  env.DB.sqlite.prepare("DELETE FROM finder_forums WHERE id = 'reddit:feedthebeast'").run();
  lookedAt("reddit:feedthebeast");
  const second = Math.floor(clock / 1000);
  redditPosts = [{ id: "mc1", title: "Search every chest", selftext: "Find one item across all my chests.", created_utc: second - 500, over_18: false }];
  answers = [
    { threads: [1] },
    { reason: "", idea: { ...IDEA, version: "minecraft-1-21", icon: "No Such Icon", searches: ["quality of life", "chests"] } },
    { addons: [] },
  ];
  await step();
  assert.deepEqual(await step(), { did: "thread", id: "reddit:mc1", posted: true });
  assert.match(asked[1][0].content, /Minecraft/);
  assert.match(asked[1][0].content, /Mojang/);
  assert.match(asked[1][0].content, /- minecraft-1-21: Java Edition 1\.21/);
  assert.match(asked[1][0].content, /"Show where I died on the map", "Search every chest for one item"/);
  assert.equal(searches[0].get("gameId"), "432");
  assert.equal(searches[0].get("gameVersionTypeId"), "77784");
  assert.deepEqual(requests(), [
    {
      game: 432,
      title: IDEA.title,
      body: IDEA.details,
      icon: 425,
      versions: '["minecraft-1-21"]',
      source_url: "https://www.reddit.com/comments/mc1/",
      user_id: null,
    },
  ]);
});

test("a Reddit listing that returns no data or times out fails", async () => {
  for (const failure of ["null", 422]) {
    redditNull = false;
    redditStatus = 200;
    alerts = [];
    reads = [];
    env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:civ6', 0, 0, NULL)").run();
    lookedAt("reddit:civ6");
    if (failure === "null") redditNull = true;
    else redditStatus = failure;
    assert.deepEqual(await step(), { did: "error" });
    assert.equal(reads.length, 1);
    assert.match(alerts[0], /arctic-shift\.photon-reddit\.com\/api\/posts\/search/);
    assert.ok(alerts[0].includes("subreddit=civ6"));
    if (failure === "null") assert.match(alerts[0], /Timeout/);
    else assert.match(alerts[0], new RegExp(String(failure)));
  }
});

test("a rate-limited Reddit scan waits for a reset within a minute and retries once", async () => {
  const cases = [() => ({ "x-ratelimit-reset": "45" }), () => ({ "retry-after": "45" }), (base) => ({ "x-ratelimit-reset-at": String(base + 45_000) })];
  for (const headers of cases) {
    clock = 1_800_000_000_000;
    redditPosts = [];
    redditStatus = [429, 200];
    redditHeaders = [headers(clock), {}];
    alerts = [];
    waits = [];
    reads = [];
    env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:civ6', 0, 0, NULL)").run();
    lookedAt("reddit:civ6");
    assert.deepEqual(await step(), { did: "scan", id: "reddit:civ6", posted: false });
    assert.equal(reads.length, 2);
    assert.deepEqual(waits, [45_000]);
    assert.equal(alerts.length, 0);
  }
});

test("a Reddit scan rate limited twice fails as usual", async () => {
  redditStatus = [429, 429];
  redditHeaders = [{ "x-ratelimit-reset": "45" }, { "x-ratelimit-reset": "45" }];
  env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:civ6', 0, 0, NULL)").run();
  lookedAt("reddit:civ6");
  const second = Math.floor(clock / 1000);
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(reads.length, 2);
  assert.deepEqual(waits, [45_000]);
  assert.match(alerts[0], /429/);
  assert.equal(forumRow("reddit:civ6").checked, second);
  assert.deepEqual(await step(), { did: "nothing" });
});

test("a 429 with a reset beyond a minute, past, zero or missing fails at once", async () => {
  const cases = [
    { "x-ratelimit-reset": "61" },
    { "x-ratelimit-reset-at": String(1_800_000_000_000 + 61_000) },
    { "x-ratelimit-reset": "0" },
    { "x-ratelimit-reset-at": String(1_800_000_000_000 - 1000) },
    { "retry-after": "Wed, 21 Oct 2015 07:28:00 GMT" },
    {},
  ];
  for (const headers of cases) {
    clock = 1_800_000_000_000;
    redditStatus = 429;
    redditHeaders = headers;
    alerts = [];
    waits = [];
    reads = [];
    env.DB.sqlite.prepare("INSERT OR REPLACE INTO finder_forums (id, checked, newest, backfill) VALUES ('reddit:civ6', 0, 0, NULL)").run();
    lookedAt("reddit:civ6");
    assert.deepEqual(await step(), { did: "error" });
    assert.equal(reads.length, 1);
    assert.equal(waits.length, 0);
    assert.match(alerts[0], /429/);
    assert.equal(forumRow("reddit:civ6").checked, Math.floor(clock / 1000));
    assert.deepEqual(await step(), { did: "nothing" });
  }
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
  clock += 7 * 3_600_000;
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
