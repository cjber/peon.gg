// The GitHub Actions job that reads Reddit through Arctic Shift and stages recent posts in D1 for the finder.
import assert from "node:assert/strict";
import { test } from "node:test";

import { arctic, d1Query, databaseId, listNew, postPosts, redditText, runReddit, scanForum } from "../scripts/reddit.js";
import { D1 } from "./d1.js";

const ARCTIC = "https://arctic-shift.photon-reddit.com/api";
const D1_URL = "https://api.cloudflare.com/client/v4/accounts/acc-1/d1/database/db-1/query";
const forum = { site: "reddit", subreddit: "civ6", game: 727, version: null, name: "r/civ6" };

function d1Fetch(db, log) {
  return async (url, init) => {
    if (url !== D1_URL) throw new Error(`unexpected D1 request to ${url}`);
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer token-1");
    assert.equal(init.headers["Content-Type"], "application/json");
    const body = JSON.parse(init.body);
    log?.push(body);
    const statement = db.sqlite.prepare(body.sql);
    let results = [];
    if (/^\s*SELECT\b/i.test(body.sql)) {
      results = statement.all(...body.params).map((row) => ({ ...row }));
    } else {
      statement.run(...body.params);
    }
    return Response.json({ success: true, errors: [], messages: [], result: [{ results, success: true }] });
  };
}

const scanOptions = (fetch, now) => ({
  fetch,
  now: () => now,
  sleep: async () => {},
  account: "acc-1",
  token: "token-1",
  database: "db-1",
});

test("Arctic Shift posts are filtered down to visible threads", () => {
  const posts = [
    { id: "adult1", title: "Adult", selftext: "x", created_utc: 1_799_999_100, over_18: true },
    { id: "removed1", title: "Removed", selftext: "[removed]", created_utc: 1_799_999_090, over_18: false },
    { id: "deleted1", title: "Deleted", selftext: "[deleted]", created_utc: 1_799_999_080, over_18: false },
    { id: "wish1", title: "A bag searcher", selftext: "I want to search my bags.", created_utc: 1_799_999_070, over_18: false },
    { id: "old1", title: "An older wish", selftext: "old", created_utc: 1_799_900_000, over_18: false },
  ];
  assert.deepEqual(listNew(posts), [
    { id: "wish1", title: "A bag searcher", created: 1_799_999_070 },
    { id: "old1", title: "An older wish", created: 1_799_900_000 },
  ]);
});

test("a post's text puts its title and body first, then its comments, cut to length", () => {
  const long = "x".repeat(2000);
  assert.equal(redditText(long).length, 1500);
  assert.deepEqual(
    postPosts({ title: "A bag searcher", selftext: "I want to search my bags." }, [{ body: "Same here." }, { body: "  " }, { body: long }], "Fallback"),
    ["A bag searcher\n\nI want to search my bags.", "Same here.", "x".repeat(1500)],
  );
});

test("the D1 database id comes from wrangler.jsonc", () => {
  assert.equal(databaseId(), "0c5b5e8a-24a8-4930-a503-8f1bb0bdec2c");
  assert.equal(databaseId('{ "database_name": "peon", "database_id": "other" }'), "other");
});

test("a 429 waits for x-ratelimit-reset-at and retries", async () => {
  const waits = [];
  let now = 1_800_000_000_000;
  const responses = [new Response("", { status: 429, headers: { "x-ratelimit-reset-at": String(now + 45_000) } }), Response.json({ data: [] })];
  const data = await arctic(`${ARCTIC}/posts/search`, {
    fetch: async () => responses.shift(),
    sleep: async (ms) => {
      waits.push(ms);
      now += ms;
    },
    now: () => now,
  });
  assert.deepEqual(data, []);
  assert.deepEqual(waits, [45_000]);
});

test("a 422 waits a short while and retries a couple of times", async () => {
  const waits = [];
  const responses = [new Response("", { status: 422 }), new Response("", { status: 422 }), Response.json({ data: [{ id: "wish1" }] })];
  let calls = 0;
  const data = await arctic(`${ARCTIC}/posts/search`, {
    fetch: async () => {
      calls += 1;
      return responses.shift();
    },
    sleep: async (ms) => waits.push(ms),
    now: () => 1_800_000_000_000,
  });
  assert.deepEqual(data, [{ id: "wish1" }]);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [5_000, 5_000]);

  const always = [];
  await assert.rejects(
    arctic(`${ARCTIC}/posts/search`, {
      fetch: async () => new Response("", { status: 422 }),
      sleep: async (ms) => always.push(ms),
      now: () => 1_800_000_000_000,
    }),
    /422/,
  );
  assert.deepEqual(always, [5_000, 5_000]);
});

test("a missing post or comments returns null when gone, and bad data fails", async () => {
  assert.equal(
    await arctic(`${ARCTIC}/posts/ids`, {
      gone: true,
      fetch: async () => new Response("", { status: 404 }),
      now: () => 1_800_000_000_000,
    }),
    null,
  );
  await assert.rejects(
    arctic(`${ARCTIC}/posts/search`, {
      fetch: async () => Response.json({ data: null, error: "Timeout. Maybe slow down a bit" }),
      now: () => 1_800_000_000_000,
    }),
    /Timeout/,
  );
  await assert.rejects(
    d1Query(
      { account: "acc-1", token: "token-1", database: "db-1", fetch: async () => Response.json({ success: false, errors: [{ message: "bad" }] }) },
      "SELECT id FROM finder_reddit WHERE forum = ?",
      ["reddit:civ6"],
    ),
    /D1 refused the query: bad/,
  );
});

test("a forum's recent posts, text and comments are staged in D1 with bound parameters, and old rows deleted", async () => {
  const now = 1_800_000_000_000;
  const second = now / 1000;
  const db = new D1();
  db.sqlite
    .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts, scanned) VALUES (?, ?, ?, 'Old', '[]', 1)")
    .run("reddit:ancient", "reddit:civ6", second - 14 * 86_400 - 1);
  // Last week's batch, waiting for the finder's weekly scan, outlives this run.
  db.sqlite
    .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts) VALUES (?, ?, ?, 'Last week', '[]')")
    .run("reddit:lastweek", "reddit:civ6", second - 9 * 86_400);
  const requests = [];
  const d1 = [];
  const archive = async (url) => {
    requests.push(url);
    if (url.startsWith(`${ARCTIC}/posts/search`)) {
      return Response.json({
        data: [
          { id: "adult1", title: "Adult", selftext: "x", created_utc: second - 60, over_18: true },
          { id: "removed1", title: "Removed", selftext: "[removed]", created_utc: second - 120, over_18: false },
          { id: "deleted1", title: "Deleted", selftext: "[deleted]", created_utc: second - 180, over_18: false },
          { id: "gone1", title: "Gone", selftext: "gone", created_utc: second - 300, over_18: false },
          {
            id: "wish1",
            title: "A bag searcher'; DROP TABLE finder_reddit; --",
            selftext: "I want to search my bags.",
            created_utc: second - 500,
            over_18: false,
          },
        ],
      });
    }
    if (url.startsWith(`${ARCTIC}/posts/ids?ids=wish1`)) {
      return Response.json({ data: [{ title: "A bag searcher'; DROP TABLE finder_reddit; --", selftext: "I want to search my bags." }] });
    }
    if (url.startsWith(`${ARCTIC}/posts/ids?ids=gone1`)) return new Response("", { status: 404 });
    if (url.startsWith(`${ARCTIC}/comments/search?link_id=wish1`))
      return Response.json({ data: [{ body: "An addon already does that." }, { body: "Try the built in search." }] });
    throw new Error(`unexpected request to ${url}`);
  };
  const fetch = async (url, init) => (url === D1_URL ? d1Fetch(db, d1)(url, init) : archive(url, init));
  const result = await scanForum(forum, "reddit:civ6", scanOptions(fetch, now));
  assert.deepEqual(result, { staged: 1, listed: true });
  assert.equal(requests[0], `${ARCTIC}/posts/search?subreddit=civ6&after=${second - 2 * 86_400}&limit=100&fields=id,title,selftext,created_utc,over_18`);
  assert.deepEqual(requests, [
    `${ARCTIC}/posts/search?subreddit=civ6&after=${second - 2 * 86_400}&limit=100&fields=id,title,selftext,created_utc,over_18`,
    `${ARCTIC}/posts/ids?ids=gone1&fields=title,selftext`,
    `${ARCTIC}/posts/ids?ids=wish1&fields=title,selftext`,
    `${ARCTIC}/comments/search?link_id=wish1&after=${second - 501}&limit=8&fields=body`,
  ]);
  assert.equal(d1[0].sql, "SELECT id FROM finder_reddit WHERE forum = ?");
  assert.deepEqual(d1[0].params, ["reddit:civ6"]);
  assert.equal(d1[1].sql, "INSERT OR IGNORE INTO finder_reddit (id, forum, created, title, posts) VALUES (?, ?, ?, ?, ?)");
  assert.ok(!d1[1].sql.includes("bag") && !d1[1].sql.includes("DROP"));
  assert.deepEqual(d1[1].params, [
    "reddit:wish1",
    "reddit:civ6",
    second - 500,
    "A bag searcher'; DROP TABLE finder_reddit; --",
    JSON.stringify(["A bag searcher'; DROP TABLE finder_reddit; --\n\nI want to search my bags.", "An addon already does that.", "Try the built in search."]),
  ]);
  assert.equal(d1[2].sql, "DELETE FROM finder_reddit WHERE created < ?");
  assert.deepEqual(d1[2].params, [second - 14 * 86_400]);
  const rows = db.sqlite
    .prepare("SELECT id, scanned FROM finder_reddit ORDER BY id")
    .all()
    .map((row) => ({ ...row }));
  assert.deepEqual(rows, [
    { id: "reddit:lastweek", scanned: 0 },
    { id: "reddit:wish1", scanned: 0 },
  ]);
});

test("a failing post is skipped and the others staged", async () => {
  const now = 1_800_000_000_000;
  const second = now / 1000;
  const db = new D1();
  let secondDown = true;
  const requested = [];
  const errors = [];
  const archive = async (url) => {
    requested.push(url);
    if (url.startsWith(`${ARCTIC}/posts/search`)) {
      return Response.json({
        data: [
          { id: "first1", title: "First wish", selftext: "first", created_utc: second - 100, over_18: false },
          { id: "second2", title: "Second wish", selftext: "second", created_utc: second - 200, over_18: false },
        ],
      });
    }
    if (url.startsWith(`${ARCTIC}/posts/ids?ids=first1`)) return Response.json({ data: [{ title: "First wish", selftext: "first" }] });
    if (url.startsWith(`${ARCTIC}/comments/search?link_id=first1`)) return Response.json({ data: [] });
    if (url.startsWith(`${ARCTIC}/posts/ids?ids=second2`)) {
      if (secondDown) return new Response("", { status: 422 });
      return Response.json({ data: [{ title: "Second wish", selftext: "second" }] });
    }
    if (url.startsWith(`${ARCTIC}/comments/search?link_id=second2`)) return Response.json({ data: [] });
    throw new Error(`unexpected request to ${url}`);
  };
  const fetch = async (url, init) => (url === D1_URL ? d1Fetch(db)(url, init) : archive(url, init));
  const options = { ...scanOptions(fetch, now), error: (message) => errors.push(message) };

  assert.deepEqual(await scanForum(forum, "reddit:civ6", options), { staged: 1, listed: true });
  assert.deepEqual(
    db.sqlite
      .prepare("SELECT id, scanned FROM finder_reddit")
      .all()
      .map((row) => ({ ...row })),
    [{ id: "reddit:first1", scanned: 0 }],
  );
  assert.equal(requested.filter((url) => url.includes("ids=second2")).length, 3);
  assert.ok(errors.some((message) => message.includes("reddit:second2") && message.includes("422")));

  secondDown = false;
  assert.deepEqual(await scanForum(forum, "reddit:civ6", options), { staged: 1, listed: true });
  assert.deepEqual(
    db.sqlite
      .prepare("SELECT id, scanned FROM finder_reddit ORDER BY id")
      .all()
      .map((row) => ({ ...row })),
    [
      { id: "reddit:first1", scanned: 0 },
      { id: "reddit:second2", scanned: 0 },
    ],
  );
  assert.equal(requested.filter((url) => url.includes("ids=first1")).length, 1);
  assert.equal(requested.filter((url) => url.includes("ids=second2")).length, 4);
});

test("all forum listings failing exits nonzero", async () => {
  const now = 1_800_000_000_000;
  const db = new D1();
  const errors = [];
  const fetch = async (url, init) => {
    if (url === D1_URL) return d1Fetch(db)(url, init);
    if (url.startsWith(`${ARCTIC}/posts/search`)) return new Response("", { status: 422 });
    throw new Error(`unexpected request to ${url}`);
  };
  const forums = [
    ["reddit:civ6", forum],
    ["reddit:stardew", { ...forum, subreddit: "StardewValley", name: "r/StardewValley" }],
  ];
  const code = await runReddit(forums, {
    ...scanOptions(fetch, now),
    log: () => {},
    error: (message) => errors.push(message),
  });
  assert.equal(code, 1);
  assert.equal(errors.length, 2);
  assert.ok(errors.every((message) => message.includes("listing failed") && message.includes("422")));
});

test("some forum listings failing exits zero", async () => {
  const now = 1_800_000_000_000;
  const db = new D1();
  const errors = [];
  const logs = [];
  const fetch = async (url, init) => {
    if (url === D1_URL) return d1Fetch(db)(url, init);
    if (url.startsWith(`${ARCTIC}/posts/search?subreddit=civ6`)) return new Response("", { status: 422 });
    if (url.startsWith(`${ARCTIC}/posts/search?subreddit=StardewValley`)) return Response.json({ data: [] });
    throw new Error(`unexpected request to ${url}`);
  };
  const forums = [
    ["reddit:civ6", forum],
    ["reddit:stardew", { ...forum, subreddit: "StardewValley", name: "r/StardewValley" }],
  ];
  const code = await runReddit(forums, {
    ...scanOptions(fetch, now),
    log: (message) => logs.push(message),
    error: (message) => errors.push(message),
  });
  assert.equal(code, 0);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes("reddit:civ6") && errors[0].includes("listing failed"));
  assert.ok(logs.includes("reddit:stardew: 0 new thread(s) staged"));
});

test("re-listing an already scanned post does not reset it or fetch it again", async () => {
  const now = 1_800_000_000_000;
  const second = now / 1000;
  const db = new D1();
  db.sqlite
    .prepare("INSERT INTO finder_reddit (id, forum, created, title, posts, scanned) VALUES (?, ?, ?, 'Seen wish', ?, 1)")
    .run("reddit:seen", "reddit:civ6", second - 500, JSON.stringify(["Old text."]));
  const requested = [];
  const d1 = [];
  const archive = async (url) => {
    requested.push(url);
    if (url.startsWith(`${ARCTIC}/posts/search`)) {
      return Response.json({
        data: [
          { id: "seen", title: "Seen wish", selftext: "old", created_utc: second - 500, over_18: false },
          { id: "new1", title: "A fresh wish", selftext: "new", created_utc: second - 400, over_18: false },
        ],
      });
    }
    if (url.startsWith(`${ARCTIC}/posts/ids?ids=new1`)) return Response.json({ data: [{ title: "A fresh wish", selftext: "new" }] });
    if (url.startsWith(`${ARCTIC}/comments/search?link_id=new1`)) return Response.json({ data: [] });
    throw new Error(`unexpected request to ${url}`);
  };
  const fetch = async (url, init) => (url === D1_URL ? d1Fetch(db, d1)(url, init) : archive(url, init));
  assert.deepEqual(await scanForum(forum, "reddit:civ6", scanOptions(fetch, now)), { staged: 1, listed: true });
  assert.ok(!requested.some((url) => url.includes("ids=seen")));
  assert.deepEqual(
    d1.filter(({ sql }) => sql.startsWith("INSERT")).flatMap(({ params }) => params.filter((_, index) => index === 0)),
    ["reddit:new1"],
  );
  assert.deepEqual(
    db.sqlite
      .prepare("SELECT id, posts, scanned FROM finder_reddit ORDER BY id")
      .all()
      .map((row) => ({ ...row })),
    [
      { id: "reddit:new1", posts: JSON.stringify(["A fresh wish\n\nnew"]), scanned: 0 },
      { id: "reddit:seen", posts: JSON.stringify(["Old text."]), scanned: 1 },
    ],
  );
});
