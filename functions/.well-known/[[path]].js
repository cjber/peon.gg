// What an AI app reads to learn where to sign in: the details of /mcp and of the server that gives its tokens.

import { reported } from "../../lib/alerts.js";
import { serveMcp } from "../../lib/mcp.js";
import { authorizationServer } from "../../lib/oauth.js";

export const onRequest = reported("/.well-known", (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) return serveMcp(context);
  return authorizationServer(url).fetch(request, env, context);
});
