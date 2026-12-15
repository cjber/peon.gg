// The home page. A game's page was at /?game=<slug> before it had its own address, so those links get the new one.

import { GAMES, gameBySlug } from "../public/lib/games.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const moved = gameBySlug(url.searchParams.get("game"));
  if (moved) return Response.redirect(new URL(`/${GAMES.get(moved).slug}`, url), 301);
  return env.ASSETS.fetch(request);
}
