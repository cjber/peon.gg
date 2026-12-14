// Everything under /api: requests, votes, builds and signing in.

import { handle } from "../../../lib/board-api.js";

export const onRequest = (context) => handle({ request: context.request, env: context.env, waitUntil: context.waitUntil.bind(context) });
