// Lists recent Reddit posts through the Arctic Shift archive from a GitHub Actions runner, off Cloudflare Workers' shared
// egress, and stages each subreddit's posts and comments in D1 for the finder on peon.gg. The Worker keeps choosing
// titles, judging threads and posting ideas on its weekly schedule. The workflow runs this job weekly with
// CLOUDFLARE_D1_TOKEN, and staged rows stay for two weeks, so a weekly scan finds them even after another run.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { FORUMS } from "../lib/finder.js";

const ARCTIC = "https://arctic-shift.photon-reddit.com/api";
const POSTS = 8;
const POST_LENGTH = 1500;
const TRIES = 3;
// Arctic Shift answers 422 when its query times out or it is overloaded. Waiting a few seconds often gets it through.
const RETRY_422_MS = 5_000;
// A 429 names its reset; ignore one further away than this instead of hanging the job.
const MAX_RESET_WAIT_MS = 5 * 60_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The archive's reset headers: x-ratelimit-reset-at is milliseconds since the epoch, and the older headers are seconds
// or an HTTP date.
export function resetWait(response, nowMs) {
  const at = response.headers.get("x-ratelimit-reset-at");
  if (at !== null && at.trim() !== "" && Number.isFinite(Number(at))) {
    const wait = Number(at) - nowMs;
    return wait > 0 && wait <= MAX_RESET_WAIT_MS ? wait : null;
  }
  let reset;
  for (const header of ["x-ratelimit-reset", "retry-after"]) {
    const value = response.headers.get(header);
    if (value === null) continue;
    const seconds = Number(value);
    if (value.trim() !== "" && Number.isFinite(seconds)) {
      reset = nowMs + seconds * 1000;
      break;
    }
    const date = Date.parse(value);
    if (Number.isFinite(date)) {
      reset = date;
      break;
    }
  }
  if (reset === undefined) return null;
  const wait = reset - nowMs;
  return wait > 0 && wait <= MAX_RESET_WAIT_MS ? wait : null;
}

// One Arctic Shift request. 429 waits for its reset and retries; 422 waits a few seconds and retries a couple of times.
// With `gone`, a 403 or 404 means the post was moderated away and returns null.
export async function arctic(url, { gone = false, fetch: fetchImpl = globalThis.fetch, sleep: sleepImpl = sleep, now = () => Date.now() } = {}) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetchImpl(url, { headers: { "User-Agent": "peon.gg reddit job", Accept: "application/json" } });
    if (gone && (response.status === 403 || response.status === 404)) return null;
    if (response.status === 429 && attempt < TRIES) {
      const wait = resetWait(response, now());
      if (wait !== null) {
        await sleepImpl(wait);
        continue;
      }
    }
    if (response.status === 422 && attempt < TRIES) {
      await sleepImpl(RETRY_422_MS);
      continue;
    }
    if (!response.ok) throw new Error(`Arctic Shift answered ${response.status} for ${url}`);
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error(`Arctic Shift answered ${response.status} without JSON for ${url}`);
    }
    if (!Array.isArray(body?.data)) throw new Error(`Arctic Shift answered ${response.status} for ${url}: ${body?.error ?? "no data"}`);
    return body.data;
  }
}

// Arctic Shift's post search returns a subreddit's posts newest first. `after` is always sent, because the archive times
// out without it; each run looks two days back. Adult posts and those removed or deleted are skipped.
export function listNew(posts) {
  const threads = [];
  for (const { id, title, selftext, created_utc: created, over_18 } of posts) {
    if (!Number.isFinite(created)) continue;
    if (over_18 || selftext === "[removed]" || selftext === "[deleted]") continue;
    threads.push({ id, title, created });
  }
  return threads;
}

export const redditText = (text) =>
  String(text ?? "")
    .trim()
    .slice(0, POST_LENGTH);

// A post's title and text first, then its comments, as the finder's prompt expects them.
export function postPosts(post, comments, title) {
  const own = redditText([post.title ?? title, post.selftext].filter(Boolean).join("\n\n"));
  return [own, ...comments.map(({ body }) => redditText(body))].filter(Boolean);
}

export function databaseId(source = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")) {
  const match = source.match(/"database_name"\s*:\s*"peon"\s*,\s*"database_id"\s*:\s*"([^"]+)"/);
  if (!match) throw new Error("wrangler.jsonc has no database_id for peon");
  return match[1];
}

// One D1 query through Cloudflare's HTTP API. Values always travel in params, never in the SQL text.
export async function d1Query({ account, token, database, fetch: fetchImpl = globalThis.fetch }, sql, params = []) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sql, params }),
  });
  if (!response.ok) throw new Error(`D1 answered ${response.status} for ${sql}`);
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`D1 answered ${response.status} without JSON for ${sql}`);
  }
  if (!body?.success || body.result === undefined) throw new Error(`D1 refused the query: ${body?.errors?.[0]?.message ?? "no result"}`);
  const entries = Array.isArray(body.result) ? body.result : [body.result];
  for (const entry of entries) {
    if (entry?.success === false) throw new Error(`D1 refused the query: ${entry.errors?.[0]?.message ?? "failed"}`);
  }
  return entries.flatMap((entry) => entry?.results ?? []);
}

// Lists one Reddit forum's posts from the last two days, fetches text and comments only for ids not already staged,
// stages them in D1 with bound parameters, and deletes rows older than two weeks. Returns how many posts were staged
// and whether the forum's listing succeeded.
export async function scanForum(
  forum,
  forumId,
  { fetch: fetchImpl = globalThis.fetch, sleep: sleepImpl = sleep, now = () => Date.now(), account, token, database, error = console.error } = {},
) {
  const archive = { fetch: fetchImpl, sleep: sleepImpl, now };
  const d1 = { account, token, database, fetch: fetchImpl };
  const known = new Set((await d1Query(d1, "SELECT id FROM finder_reddit WHERE forum = ?", [forumId])).map(({ id }) => id));
  const nowSeconds = Math.floor(now() / 1000);
  const url = `${ARCTIC}/posts/search?subreddit=${encodeURIComponent(forum.subreddit)}&after=${nowSeconds - 2 * 86_400}&limit=100&fields=id,title,selftext,created_utc,over_18`;
  let posts;
  try {
    posts = await arctic(url, archive);
  } catch (err) {
    error(`${forumId}: listing failed: ${err.message}`);
    return { staged: 0, listed: false };
  }
  const listed = listNew(posts).filter(({ id }) => !known.has(`reddit:${id}`));
  let staged = 0;
  for (const { id, created, title } of listed) {
    let post;
    let comments;
    try {
      post = (await arctic(`${ARCTIC}/posts/ids?ids=${encodeURIComponent(id)}&fields=title,selftext`, { ...archive, gone: true }))?.[0];
      if (!post) continue;
      comments = await arctic(`${ARCTIC}/comments/search?link_id=${encodeURIComponent(id)}&after=${created - 1}&limit=${POSTS}&fields=body`, {
        ...archive,
        gone: true,
      });
      if (!comments) continue;
    } catch (err) {
      error(`${forumId}: skipped post reddit:${id}: ${err.message}`);
      continue;
    }
    const texts = postPosts(post, comments, title);
    try {
      await d1Query(d1, "INSERT OR IGNORE INTO finder_reddit (id, forum, created, title, posts) VALUES (?, ?, ?, ?, ?)", [
        `reddit:${id}`,
        forumId,
        created,
        title,
        JSON.stringify(texts),
      ]);
    } catch (err) {
      error(`${forumId}: skipped post reddit:${id}: ${err.message}`);
      continue;
    }
    staged += 1;
  }
  try {
    await d1Query(d1, "DELETE FROM finder_reddit WHERE created < ?", [nowSeconds - 14 * 86_400]);
  } catch (err) {
    error(`${forumId}: could not delete old posts: ${err.message}`);
  }
  return { staged, listed: true };
}

// Scans each Reddit forum and returns the process exit code. Exit 1 only when no forum's listing succeeded in the run,
// since that is when Reddit is really not being scanned; a skipped post is retried only by a run within two days of it.
export async function runReddit(forums, { log = console.log, error = console.error, ...config } = {}) {
  let listedAny = false;
  for (const [forumId, forum] of forums) {
    if (forum.site !== "reddit") continue;
    try {
      const result = await scanForum(forum, forumId, { ...config, error });
      if (!result.listed) continue;
      listedAny = true;
      log(`${forumId}: ${result.staged} new thread(s) staged`);
    } catch (err) {
      error(`${forumId}: ${err.message}`);
    }
  }
  return listedAny ? 0 : 1;
}

async function main() {
  const config = {
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
    database: databaseId(),
  };
  if (!config.account || !config.token) throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are needed");
  process.exitCode = await runReddit(FORUMS, config);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
