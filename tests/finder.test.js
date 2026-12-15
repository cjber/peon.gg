// The search for ideas, with the forums, CurseForge and the model answered here.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { findIdeas } from "../lib/finder.js";
import { D1 } from "./d1.js";

const realFetch = globalThis.fetch;
const realNow = Date.now;
const WOW = "https://us.forums.blizzard.com/en/wow";
const SC2 = "https://us.forums.blizzard.com/en/sc2";
const IDEA = { title: "Show who rolled need", details: "A list of rolls.", version: "era", icon: "Gold Bar", searches: ["loot roll", "rolls"] };
const FORUMS = ["wow:35", "wow:347", "wow:171", "wow:254", "wow:335", "wow:172", "sc2:5", "sc2:12"];
let env, answers, asked, alerts, topics, posts, clock, forumStatus, reads, searches;

beforeEach(() => {
  asked = [];
  alerts = [];
  reads = [];
  searches = [];
  answers = [];
  forumStatus = 200;
  topics = [
    { id: 11, title: "Who rolled need?", created_at: "2026-12-01T10:00:00Z" },
    { id: 12, title: "Nerf paladins", created_at: "2026-12-01T11:00:00Z" },
  ];
  posts = [{ cooked: '<aside class="quote">old words</aside><p>I can&#39;t see &amp; want to</p>' }, { cooked: "<p>Same</p>" }];
  clock = 1_800_000_000_000;
  Date.now = () => clock;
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
    if (forumStatus !== 200) return new Response("", { status: forumStatus });
    if (/\/c\/\d+\.json/.test(url)) return Response.json({ topic_list: { topics } });
    if (/\/t\/\d+\.json/.test(url)) return Response.json({ title: topics[0].title, post_stream: { posts } });
    throw new Error(`unexpected request to ${url}`);
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
  delete globalThis.caches;
});

const step = () => findIdeas({ env, url: new URL("https://peon.gg/api/finder") });
const thread = (id) => env.DB.sqlite.prepare("SELECT * FROM finder_threads WHERE id = ?").get(id);
const requests = () =>
  env.DB.sqlite
    .prepare("SELECT game, title, body, icon, versions, source_url, user_id FROM requests")
    .all()
    .map((row) => ({ ...row }));
// Every forum but these was looked at just now.
const lookedAt = (...left) =>
  env.DB.sqlite
    .prepare("INSERT OR REPLACE INTO finder_forums (id, checked) SELECT value, ? FROM json_each(?)")
    .run(Math.floor(clock / 1000), JSON.stringify(FORUMS.filter((id) => !left.includes(id))));

test("a wish no addon answers goes on its game's board, and one an addon answers does not", async () => {
  answers = [{ threads: [1, 2, 9] }, { reason: "", idea: IDEA }, { addons: [] }, { reason: "", idea: IDEA }, { addons: [1] }];
  assert.deepEqual(await step(), { did: "scan", id: "wow:35", posted: false });
  assert.equal(reads[0], `${WOW}/c/35.json?order=created`);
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
  assert.equal(reads[0], `${SC2}/c/5.json?order=created`);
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
  for (let n = 0; n < FORUMS.length; n++) answers.push({ threads: [] });
  for (let n = 0; n < FORUMS.length + 2; n++) await step();
  assert.deepEqual(
    reads.map((url) => url.replace(/^.*\/en\/(\w+)\/c\/(\d+).*$/, "$1:$2")),
    FORUMS,
  );
  clock += 7 * 3_600_000;
  await step();
  assert.equal(reads.length, FORUMS.length + 1);
  assert.equal(asked.length, FORUMS.length);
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
  forumStatus = 404;
  await step();
  assert.equal(thread("wow:11").state, "nothing");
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
  const content = "x".repeat(250);
  env.AI.run = async () => ({ choices: [{ finish_reason: "length", message: { content } }] });
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes("finish\\_reason length"));
  assert.ok(alerts[0].includes("x".repeat(200)));
  assert.ok(!alerts[0].includes("x".repeat(201)));
});

test("a model answer that is not JSON reports its finish reason and content", async () => {
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'x')").run();
  const content = "I think it is a loot roll tracker";
  env.AI.run = async () => ({ choices: [{ finish_reason: "stop", message: { content } }] });
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes("finish\\_reason stop"));
  assert.ok(alerts[0].includes(content));
});

test("an empty model answer reports its finish reason", async () => {
  env.DB.sqlite.prepare("INSERT INTO finder_threads (id, forum, title) VALUES ('wow:1', 'wow:35', 'x')").run();
  env.AI.run = async () => ({ choices: [{ finish_reason: "stop", message: { content: "" } }] });
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes("finish\\_reason stop"));
});

test("a forum that cannot be read fails with its address and status", async () => {
  lookedAt("wow:35");
  forumStatus = 404;
  assert.deepEqual(await step(), { did: "error" });
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes(`${WOW}/c/35.json?order=created`));
  assert.match(alerts[0], /404/);
});

test("without the model nothing is looked for", async () => {
  delete env.AI;
  assert.deepEqual(await step(), { did: "nothing" });
  assert.deepEqual(reads, []);
});
