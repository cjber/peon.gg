// Connecting an AI app to a player's account. The app signs in on /authorize, the player agrees there, and its tokens work on /mcp only.

import { OAuthAuthorizationServer } from "@cloudflare/workers-oauth-provider";

import { countToday } from "./board.js";

const DAY = 86400;

export const mcpAddress = (url) => `${url.origin}/mcp`;

/** An app is known by the https address of its own details (a Client ID Metadata Document), so nothing is registered here first. */
export const authorizationServer = (url) =>
  new OAuthAuthorizationServer({
    issuer: url.origin,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    resources: [mcpAddress(url)],
    clientIdMetadataDocumentEnabled: true,
    // It would store every document a stranger names, and they could use up the day's writes.
    clientIdMetadataDocumentFallback: false,
    accessTokenTTL: DAY,
    refreshTokenTTL: 60 * DAY,
    // Each use starts the 60 days again.
    refreshTokenIdleTTL: 60 * DAY,
  });

// Says a player has connected an app at some time, so that looking for their apps, of which a day allows few, is kept for them.
const mark = (user) => `apps:${user.id}`;

/** Connects the app that asked, now that the player has agreed, and answers with the address that takes them back to it. */
export async function connect(url, user, env, asked, metadata) {
  await env.OAUTH_KV.put(mark(user), "1");
  const oauth = authorizationServer(url).getOAuthApi(env);
  return (await oauth.completeAuthorization({ request: asked, userId: user.id, metadata, scope: [], props: {} })).redirectTo;
}

/** An app that renewed its token while it was being disconnected still holds one, which has to stop working too. */
export async function isConnected(token, env) {
  const [user, grant] = token.split(":");
  return (await env.OAUTH_KV.get(`grant:${user}:${grant}`)) !== null;
}

async function grantsOf(url, user, env) {
  const helpers = authorizationServer(url).getOAuthApi(env);
  const grants = [];
  let cursor;
  do {
    const page = await helpers.listUserGrants(user.id, { cursor });
    grants.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return grants;
}

/** The apps a player has connected, newest first. */
export async function readApps(url, user, env) {
  if ((await env.OAUTH_KV.get(mark(user))) === null) return [];
  await countToday(env.DB, "apps", user);
  return (await grantsOf(url, user, env))
    .map(({ id, metadata, createdAt }) => ({ id, name: metadata.name, domain: metadata.domain, connected: createdAt }))
    .sort((a, b) => b.connected - a.connected);
}

/** Ends an app's tokens. Only the player's own grants are looked up, so another player's id does nothing. */
export async function disconnect(url, user, env, grant) {
  if ((await env.OAUTH_KV.get(`grant:${user.id}:${grant}`)) === null) return;
  await authorizationServer(url).getOAuthApi(env).revokeGrant(grant, user.id);
}

export async function disconnectAll(url, user, env) {
  for (const { id } of await grantsOf(url, user, env)) await disconnect(url, user, env, id);
  await env.OAUTH_KV.delete(mark(user));
}
