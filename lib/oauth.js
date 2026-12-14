// Connecting an AI app to a player's account. The app signs in on /authorize, the player agrees there, and its tokens work on /mcp only.

import { OAuthAuthorizationServer } from "@cloudflare/workers-oauth-provider";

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
    accessTokenTTL: DAY,
    refreshTokenTTL: 60 * DAY,
    // Each use starts the 60 days again.
    refreshTokenIdleTTL: 60 * DAY,
  });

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
export const readApps = async (url, user, env) =>
  (await grantsOf(url, user, env))
    .map(({ id, metadata, createdAt }) => ({ id, name: metadata.name, domain: metadata.domain, connected: createdAt }))
    .sort((a, b) => b.connected - a.connected);

/** Ends an app's tokens. Only the player's own grants are looked up, so another player's id does nothing. */
export const disconnect = (url, user, env, grant) => authorizationServer(url).getOAuthApi(env).revokeGrant(grant, user.id);

export async function disconnectAll(url, user, env) {
  for (const { id } of await grantsOf(url, user, env)) await disconnect(url, user, env, id);
}
