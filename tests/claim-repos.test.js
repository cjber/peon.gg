// The GitHub check on claim links and the daily job that clears links to deleted repositories.
import assert from "node:assert/strict";
import { test } from "node:test";

import { repoExists } from "../lib/github.js";
import { runClaimRepos } from "../scripts/claim-repos.js";
import { D1 } from "./d1.js";

const D1_URL = "https://api.cloudflare.com/client/v4/accounts/acc-1/d1/database/db-1/query";
const answers = { "/repos/ann/live": 200, "/repos/ann/gone": 404, "/repos/ann/busy": 503 };

test("a repository exists on 200, is gone on 404 and is unknown on anything else", async () => {
  const fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, "Bearer t");
    return new Response(null, { status: answers[new URL(url).pathname] });
  };
  const ask = (name) => repoExists(`https://github.com/ann/${name}`, { token: "t", fetch });
  assert.equal(await ask("live"), true);
  assert.equal(await ask("gone"), false);
  await assert.rejects(ask("busy"), /503/);
});

test("the job clears the link of a deleted repository, keeps the claim and leaves unknown ones", async () => {
  const { sqlite } = new D1();
  sqlite.prepare("INSERT INTO users (id, name) VALUES ('u1', 'Ann')").run();
  for (const id of [1, 2, 3, 4]) {
    sqlite.prepare("INSERT INTO requests (id, title, body, icon, versions, created) VALUES (?, 't', 'b', 1, '[]', 1)").run(id);
  }
  for (const [id, repo] of [
    [1, "live"],
    [2, "gone"],
    [3, "busy"],
    [4, null],
  ]) {
    sqlite.prepare("INSERT INTO claims (request_id, user_id, created, repo) VALUES (?, 'u1', 100, ?)").run(id, repo && `https://github.com/ann/${repo}`);
  }
  const fetch = async (url, init) => {
    if (url !== D1_URL) return new Response(null, { status: answers[new URL(url).pathname] });
    const body = JSON.parse(init.body);
    const statement = sqlite.prepare(body.sql);
    const select = /^\s*SELECT\b/i.test(body.sql);
    const results = select ? statement.all(...body.params).map((row) => ({ ...row })) : [];
    if (!select) statement.run(...body.params);
    return Response.json({ success: true, errors: [], messages: [], result: [{ results, success: true }] });
  };
  const errors = [];
  const code = await runClaimRepos({ fetch, account: "acc-1", token: "t", database: "db-1", github: { fetch }, log() {}, error: (line) => errors.push(line) });
  assert.equal(code, 1, "an unknown answer fails the run");
  assert.equal(errors.length, 1);
  const repos = sqlite
    .prepare("SELECT request_id, repo FROM claims ORDER BY request_id")
    .all()
    .map((row) => ({ ...row }));
  assert.deepEqual(repos, [
    { request_id: 1, repo: "https://github.com/ann/live" },
    { request_id: 2, repo: null },
    { request_id: 3, repo: "https://github.com/ann/busy" },
    { request_id: 4, repo: null },
  ]);
});
