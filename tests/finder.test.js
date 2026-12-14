// The search for ideas, with the forum, CurseForge and the model answered here.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { addIdea, dropIdea, findIdeas, readIdeas } from "../lib/finder.js";
import { D1 } from "./d1.js";

const realFetch = globalThis.fetch;
const realNow = Date.now;
const FORUM = "https://us.forums.blizzard.com/en/wow";
const IDEA = { title: "Show who rolled need", details: "A list of rolls.", version: "era", icon: "Gold Bar", searches: ["loot roll", "rolls"] };
let env, answers, asked, alerts, topics, posts, clock, forumStatus, reads;

beforeEach(() => {
  asked = [];
  alerts = [];
  reads = [];
  answers = [];
  forumStatus = 200;
  topics = [
    { id: 11, title: "Who rolled need?" },
    { id: 12, title: "Nerf paladins" },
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
        asked.push(messages[1].content);
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return { choices: [{ message: { content: JSON.stringify(answer) } }] };
      },
    },
  };
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (url, init) => {
    if (url === env.DISCORD_WEBHOOK_URL) {
      alerts.push(JSON.parse(init.body).content);
      return new Response(null, { status: 204 });
    }
    if (url.startsWith("https://api.curseforge.com/v1/mods/search"))
      return Response.json({
        data: [{ name: "Roll Lister", summary: "Lists rolls", links: { websiteUrl: "https://www.curseforge.com/wow/addons/roll-lister" } }],
      });
    reads.push(url);
    if (forumStatus !== 200) return new Response("", { status: forumStatus });
    if (url.startsWith(`${FORUM}/c/`)) return Response.json({ topic_list: { topics } });
    if (url.startsWith(`${FORUM}/t/`)) return Response.json({ title: topics[0].title, post_stream: { posts } });
    throw new Error(`unexpected request to ${url}`);
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
  delete globalThis.caches;
});

const step = () => findIdeas({ env, url: new URL("https://peon.gg/api/board") });
const idea = () => env.DB.sqlite.prepare("SELECT * FROM ideas WHERE thread = 11").get();

test("a thread with a wish becomes an idea, and a request once the admin adds it", async () => {
  answers = [{ threads: [1, 9] }, { reason: "", idea: IDEA }, { addons: [1] }];
  await step();
  assert.equal(reads[0], `${FORUM}/c/35.json?order=created`);
  assert.equal(asked[0], "1. Who rolled need?\n2. Nerf paladins");
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM ideas").get().n, 1);
  await step();
  assert.match(asked[1], /First post: I can't see & want to\n\nReply: Same\n\n# Requests already on the board\n\nNone yet\.$/);
  const near = [{ name: "Roll Lister", url: "https://www.curseforge.com/wow/addons/roll-lister" }];
  const source = `${FORUM}/t/11`;
  assert.deepEqual(await readIdeas(env.DB), [{ id: 11, title: IDEA.title, body: IDEA.details, icon: 133217, versions: ["era"], near, source }]);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /Show who rolled need[\s\S]*Roll Lister[\s\S]*\/account\//);

  const { id } = await addIdea(env.DB, 11, { title: "Show every roll", body: "" });
  const { title, source_url, user_id, versions } = env.DB.sqlite.prepare("SELECT * FROM requests WHERE id = ?").get(id);
  assert.deepEqual([title, source_url, user_id, versions], ["Show every roll", source, null, '["era"]']);
  assert.deepEqual(await readIdeas(env.DB), []);
  await assert.rejects(addIdea(env.DB, 11, { title: "Show every roll", body: "" }), /not waiting/);
  await assert.rejects(dropIdea(env.DB, 11), /not waiting/);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM requests").get().n, 1);
});

test("a forum is looked at every six hours, and only its new threads", async () => {
  for (let n = 0; n < 6; n++) answers.push({ threads: [] });
  for (let n = 0; n < 8; n++) await step();
  assert.deepEqual(
    reads.map((url) => url.match(/\d+/)[0]),
    ["35", "347", "171", "254", "335", "172"],
  );
  clock += 7 * 3_600_000;
  await step();
  assert.equal(reads.length, 7);
  assert.equal(asked.length, 6);
});

test("a thread that fails is tried three times, and one that is gone is not", async () => {
  answers = [{ threads: [1] }, new Error("busy"), new Error("busy"), new Error("busy")];
  await step();
  for (let n = 0; n < 5; n++) {
    env.DB.sqlite.prepare("UPDATE forums SET checked = ?").run(Math.floor(clock / 1000));
    env.DB.sqlite.prepare("INSERT OR IGNORE INTO forums (id, checked) SELECT value, ? FROM json_each('[347,171,254,335,172]')").run(Math.floor(clock / 1000));
    await step();
    clock += 12 * 3_600_000 + 1000;
  }
  assert.deepEqual([idea().state, idea().tries], ["new", 3]);
  assert.ok(alerts.some((alert) => alert.includes("Looking for ideas")));

  env.DB.sqlite.prepare("UPDATE ideas SET tries = 0").run();
  forumStatus = 404;
  await step();
  assert.equal(idea().state, "nothing");
});

test("twenty threads a day are read at most", async () => {
  const add = env.DB.sqlite.prepare("INSERT INTO ideas (thread, forum, title) VALUES (?, 35, 'x')");
  for (let n = 100; n < 130; n++) add.run(n);
  env.DB.sqlite.prepare("INSERT INTO forums (id, checked) SELECT value, ? FROM json_each('[35,347,171,254,335,172]')").run(Math.floor(clock / 1000));
  for (let n = 0; n < 25; n++) {
    answers.push({ reason: "", idea: null });
    await step();
  }
  assert.equal(reads.length, 20);
});

test("without the model nothing is looked for", async () => {
  delete env.AI;
  await step();
  assert.deepEqual(reads, []);
});
