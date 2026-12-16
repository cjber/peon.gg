// Signing in to peon.gg with Discord. Only the account's id and display name are read and kept.

import { report } from "./alerts.js";
import { ALONE, BY_ADMIN, BY_AUTHOR, CLAIM_SECONDS, MONTH, now, Refusal, today } from "./board.js";

const SESSION = "__Host-session";
const LOGIN = "__Host-login";
const SESSION_SECONDS = 60 * 86_400;
const LOGIN_SECONDS = 600;
// A key for a player's AI agent starts with this, so a leaked one can be recognised.
const KEY = "peon_";
const DISCORD = "https://discord.com/api/v10";
// A Discord id carries its creation time: milliseconds since 2015 in the bits above the 22nd.
const DISCORD_EPOCH = 1_420_070_400_000n;
const MIN_AGE_SECONDS = 30 * 86_400;

const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;

function readCookie(request, name) {
  const found = (request.headers.get("Cookie") ?? "").split("; ").find((pair) => pair.startsWith(name + "="));
  return found?.slice(name.length + 1);
}

const redirect = (location, cookies) =>
  new Response(null, { status: 302, headers: [["Location", location], ["Cache-Control", "no-store"], ...cookies.map((value) => ["Set-Cookie", value])] });

const accountAge = (id) => now() - Number(((BigInt(id) >> 22n) + DISCORD_EPOCH) / 1000n);

const holder = async (env, token, agent) =>
  env.DB.prepare("SELECT u.id, u.name, u.admin FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND s.agent = ?")
    .bind(await hash(token), now(), agent)
    .first();

export const isKey = (token) => token.startsWith(KEY);

/** Whether `user` is an admin, either stored on the account or named as the owner by ADMIN_DISCORD_ID. */
export const isAdmin = (user, env) =>
  Boolean(user?.admin) || (Boolean(env?.ADMIN_DISCORD_ID) && String(user?.id) === String(env.ADMIN_DISCORD_ID));

/** Records the owner as an admin on their account the first time they act, and returns whether the account is admin. */
export async function promoteAdmin(user, env) {
  const admin = isAdmin(user, env);
  if (admin && !user.admin) await env.DB.prepare("UPDATE users SET admin = 1 WHERE id = ?").bind(user.id).run();
  return admin;
}

/** The player who gave this key to their AI agent. A key never carries the admin's rights, but an admin's key is not limited. */
export async function keyUser(key, env) {
  const user = await holder(env, key, 1);
  if (!user) return null;
  const unlimited = await promoteAdmin(user, env);
  return { ...user, via: "key", admin: false, unlimited };
}

/** The player behind the cookie, or behind the key their AI agent sends. */
export async function currentUser(request, env) {
  const header = request.headers.get("Authorization");
  if (header !== null) {
    const user = await keyUser(header.replace(/^Bearer\s+/i, ""), env);
    if (!user) throw new Refusal(401, "That key does not work, or is over 60 days old. Its player can get a new one on https://peon.gg/account/.");
    return user;
  }
  const token = readCookie(request, SESSION);
  const user = token ? await holder(env, token, 0) : null;
  if (!user) return null;
  const admin = await promoteAdmin(user, env);
  return { ...user, via: "site", admin };
}

/** A new key for the player's agent. It replaces their last one, and only its hash is stored. */
export async function createKey(user, env) {
  const key = KEY + randomToken();
  const ends = now() + SESSION_SECONDS;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND agent = 1").bind(user.id),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires, agent) VALUES (?, ?, ?, 1)").bind(await hash(key), user.id, ends),
  ]);
  return { key, ends };
}

/** When the key of the player's agent stops working, or null when they have none. */
export async function keyEnds(user, env) {
  const key = await env.DB.prepare("SELECT expires FROM sessions WHERE user_id = ? AND agent = 1 AND expires > ?").bind(user.id, now()).first();
  return key?.expires ?? null;
}

export function signedIn(user) {
  if (!user) throw new Refusal(401, "Sign in with Discord first.");
  return user;
}

/** The signed-in player, for anything that posts or votes. */
export function requireUser(user) {
  signedIn(user);
  if (accountAge(user.id) < MIN_AGE_SECONDS) throw new Refusal(403, "Your Discord account has to be a month old to post or vote.");
  return user;
}

const callbackUrl = (url) => new URL("/api/login/callback", url).href;

export function startLogin(url, env) {
  const back = URL.parse(url.searchParams.get("to") ?? "/", url);
  const to = back?.origin === url.origin ? back.pathname + back.search : "/";
  const state = randomToken();
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: callbackUrl(url),
    response_type: "code",
    scope: "identify",
    prompt: "none",
    state,
  });
  return redirect(`https://discord.com/oauth2/authorize?${params}`, [cookie(LOGIN, state + encodeURIComponent(to), LOGIN_SECONDS)]);
}

export async function finishLogin({ request, url, env, waitUntil }) {
  const login = readCookie(request, LOGIN) ?? "";
  const state = login.slice(0, 64);
  // Joined as text: a path that starts with two slashes would resolve to another site.
  const to = url.origin + (decodeURIComponent(login.slice(64)) || "/");
  const clear = cookie(LOGIN, "", 0);
  // The browser is on this address itself, so a failure goes back to a page that can say so.
  const failed = (why = "failed") => redirect(`/?sign-in=${why}`, [clear]);
  const refused = (message) => {
    waitUntil(report({ env, url }, "Signing in with Discord", new Error(message)));
    return failed();
  };
  if (!state || url.searchParams.get("state") !== state) return failed();
  // Cancelling on Discord's page comes back without a code.
  const code = url.searchParams.get("code");
  if (!code) return redirect(to, [clear]);

  const grant = await fetch(`${DISCORD}/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl(url),
    }),
  });
  if (!grant.ok) return refused(`Discord refused the code with ${grant.status}`);
  const { access_token: access } = await grant.json();
  const answer = await fetch(`${DISCORD}/users/@me`, { headers: { Authorization: `Bearer ${access}` } });
  if (!answer.ok) return refused(`Discord answered ${answer.status} for the account`);
  const account = await answer.json();

  const token = randomToken();
  // A banned account gets no row here, and so no session below.
  const [player] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, name, admin) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM bans WHERE user_id = ?1)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name,
         admin = CASE WHEN users.admin = 1 OR excluded.admin = 1 THEN 1 ELSE 0 END RETURNING id`,
    ).bind(account.id, account.global_name ?? account.username, isAdmin({ id: account.id }, env) ? 1 : 0),
    env.DB.prepare("DELETE FROM sessions WHERE expires <= ?").bind(now()),
    env.DB.prepare("DELETE FROM limits WHERE day < ?").bind(today()),
    env.DB.prepare("DELETE FROM request_news WHERE created <= ?").bind(now() - MONTH),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires) SELECT ?, id, ? FROM users WHERE id = ?").bind(
      await hash(token),
      now() + SESSION_SECONDS,
      account.id,
    ),
  ]);
  if (!player.results.length) return failed("banned");
  return redirect(to, [clear, cookie(SESSION, token, SESSION_SECONDS)]);
}

export const signedOut = () => new Response(null, { status: 204, headers: { "Set-Cookie": cookie(SESSION, "", 0) } });

export async function endSession(request, env) {
  const token = readCookie(request, SESSION);
  if (token)
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await hash(token))
      .run();
  return signedOut();
}

// The newest requests that show a player's name, whose kept pages have to be read again once it goes.
const touchedBy = (db, id) =>
  db
    .prepare(
      `SELECT id FROM requests WHERE user_id = ?1 UNION SELECT request_id FROM builds WHERE user_id = ?1
       UNION SELECT request_id FROM comments WHERE user_id = ?1 UNION SELECT request_id FROM claims WHERE user_id = ?1
       ORDER BY id DESC LIMIT 40`,
    )
    .bind(id);

/**
 * Deletes a player's account. The requests and addons that nobody else used go with it, and the others stay without a name.
 * A request's row stays, empty, so that its number is never given to another. Returns the requests that showed the name.
 */
export async function deleteAccount({ id }, env) {
  const [touched] = await env.DB.batch([
    touchedBy(env.DB, id),
    env.DB.prepare(
      `UPDATE builds AS b SET hidden = ${BY_AUTHOR} WHERE user_id = ?1 AND hidden = 0
         AND NOT EXISTS (SELECT 1 FROM picks p WHERE p.build_id = b.id AND p.user_id <> ?1)
         AND NOT EXISTS (SELECT 1 FROM marks m WHERE m.build_id = b.id AND m.user_id <> ?1)`,
    ).bind(id),
    // After the builds, since one that stays keeps its request. A problem with a build goes with it, and so does not count here.
    env.DB.prepare(
      `UPDATE requests AS r SET hidden = ${BY_AUTHOR} WHERE user_id = ?1 AND hidden = 0 AND ${ALONE}
         AND NOT EXISTS (SELECT 1 FROM builds b WHERE b.request_id = r.id AND b.hidden = 0)
         AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.request_id = r.id AND c.user_id <> ?1 AND c.created > ?2)
         AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.request_id = r.id AND c.build_id IS NULL AND c.hidden = 0 AND c.user_id <> ?1)`,
    ).bind(id, now() - CLAIM_SECONDS),
    env.DB.prepare("UPDATE requests SET title = '', body = '', closed_reason = NULL, closed_url = NULL WHERE user_id = ? AND hidden > 0").bind(id),
    env.DB.prepare("UPDATE unneeded SET state = 'taken back', reason = NULL, url = NULL WHERE user_id = ? AND state = 'waiting'").bind(id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ]);
  return touched.results.map(({ id }) => id);
}

/** The player an admin is about to ban. Admins cannot be banned. */
export async function bannable(id, env) {
  const user = await env.DB.prepare("SELECT id, name, admin FROM users WHERE id = ?").bind(String(id)).first();
  if (!user) throw new Refusal(404, "That account is not here any more.");
  if (isAdmin(user, env)) throw new Refusal(400, "Admins cannot be banned.");
  return user;
}

/**
 * Keeps an account from signing in again and takes away all it did. Its votes, comments, sessions and key go with its user.
 * Its requests and addons are hidden, and somebody else can add the addons again. Returns the requests that showed its name.
 */
export async function ban({ id }, env) {
  const [touched] = await env.DB.batch([
    touchedBy(env.DB, id),
    env.DB.prepare("INSERT OR IGNORE INTO bans (user_id, created) VALUES (?, ?)").bind(id, now()),
    env.DB.prepare(`UPDATE requests SET hidden = ${BY_ADMIN} WHERE user_id = ? AND hidden = 0`).bind(id),
    env.DB.prepare(`UPDATE builds SET hidden = ${BY_AUTHOR} WHERE user_id = ? AND hidden = 0`).bind(id),
    env.DB.prepare("DELETE FROM unneeded WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ]);
  return touched.results.map(({ id }) => id);
}
