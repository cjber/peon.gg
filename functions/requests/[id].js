// One request's page: the static template with the request's own title and description, for search
// results and link previews. The page's module fills in the rest.

import { Refusal, visibleRequest } from "../../../lib/board.js";

export async function onRequestGet({ params, env, request }) {
  const page = (path) => env.ASSETS.fetch(new URL(path, request.url));
  let found;
  try {
    if (!/^[1-9]\d{0,14}$/.test(params.id)) throw new Refusal(404, "");
    found = await visibleRequest(env.DB, Number(params.id));
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    // Built from the asset's response, which carries the headers set in _headers.
    const missing = await page("/404");
    return new Response(missing.body, { status: 404, headers: missing.headers });
  }
  const { title, body } = found;
  const url = new URL(`/requests/${params.id}`, request.url).href;
  const set = (value) => ({ element: (element) => void element.setAttribute("content", value) });
  return new HTMLRewriter()
    .on("title", { element: (element) => void element.setInnerContent(`${title}, an addon request on peon.gg`) })
    .on('meta[name="description"], meta[property="og:description"]', set(body.slice(0, 155) || "An addon request for WoW: Forever."))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:url"]', set(url))
    .on('link[rel="canonical"]', { element: (element) => void element.setAttribute("href", url) })
    .on("h1", { element: (element) => void element.setInnerContent(title) })
    .on("#request-body", { element: (element) => void element.setInnerContent(body) })
    .transform(await page("/requests/"));
}
