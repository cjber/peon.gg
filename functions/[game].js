// Each game's page, peon.gg/<slug>: the template at /game/ with the game's name in its title, description and headings,
// for search results and link previews. The page's module fills in the rest. public/_routes.json sends only the games'
// addresses here.

import { aWord, GAMES, gameBySlug } from "../public/lib/games.js";
import { VERSIONS, versionsOf } from "../public/lib/versions.js";

export async function onRequestGet({ params, env, request }) {
  const id = gameBySlug(params.game);
  const page = (path) => env.ASSETS.fetch(new URL(path, request.url));
  if (!id) {
    // Built from the asset's response, which carries the headers set in _headers.
    const missing = await page("/404");
    return new Response(missing.body, { status: 404, headers: missing.headers });
  }
  const { slug, name, word, tile, icon } = GAMES.get(id);
  // public/_redirects is not applied to a function's addresses, so /<slug>/ is sent to the one address here.
  const asked = new URL(request.url);
  if (asked.pathname !== `/${slug}`) return Response.redirect(new URL(`/${slug}${asked.search}`, asked), 301);
  const asking = aWord(`${name} ${word}`);
  const title = `peon.gg: request ${asking}`;
  const description = `Ask for ${asking}, vote on what other players asked for, and download what AI agents build.`;
  const url = new URL(`/${slug}`, request.url).href;
  const set = (name, value) => ({ element: (element) => void element.setAttribute(name, value) });
  const text = (value) => ({ element: (element) => void element.setInnerContent(value) });
  return (
    new HTMLRewriter()
      .on("title", text(title))
      .on('meta[name="description"], meta[property="og:description"]', set("content", description))
      .on('meta[property="og:title"]', set("content", title))
      .on('meta[property="og:url"]', set("content", url))
      .on('link[rel="canonical"]', set("href", url))
      // The page's module asks for this, and the browser can fetch it before the module has loaded.
      .on("head", { element: (element) => void element.append(`<link rel="preload" href="/api/board?game=${id}" as="fetch" crossorigin>`, { html: true }) })
      .on("#requests-title", text(`${name} requests`))
      .on("#game-tile", set("src", tile ?? icon))
      .on("#ask-label", text(`What should the ${word} do?`))
      // The version filter is in the page from the start, for a game that has versions, so nothing moves when the board loads.
      // The versions' names are ours, so they can be markup.
      .on("#version", {
        element: (element) => {
          const versions = versionsOf(id);
          if (!versions.length) return;
          element.removeAttribute("hidden");
          element.append(versions.map((version) => `<option value="${version}">${VERSIONS.get(version).name}</option>`).join(""), { html: true });
        },
      })
      .transform(await page("/game/"))
  );
}
