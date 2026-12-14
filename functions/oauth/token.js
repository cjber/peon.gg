// Where a connected app gets, renews and gives back its tokens.

import { reported } from "../../lib/alerts.js";
import { authorizationServer } from "../../lib/oauth.js";

export const onRequest = reported("/oauth/token", (context) => authorizationServer(new URL(context.request.url)).fetch(context.request, context.env, context));
