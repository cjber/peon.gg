// One request's page: the static template with the request's own title and description, for search
// results and link previews. The page's module fills in the rest. An AI agent gets it as markdown, at
// the same address with .md or when it asks for that type.

import { report } from "../../lib/alerts.js";
import { Refusal, visibleRequest } from "../../lib/board.js";
import { requestMarkdown, wantsMarkdown } from "../../lib/board-markdown.js";
import { VERSIONS } from "../../public/lib/versions.js";

const versionHtml = (id) => `<span class="named"><img class="version" src="/versions/${id}.webp" alt="" width="22" height="22">${VERSIONS.get(id).name}</span>`;

export async function onRequestGet(context) {
  const { params, env, request } = context;
  const id = params.id.replace(/\.md$/, "");
  const page = (path) => env.ASSETS.fetch(new URL(path, request.url));
  let found;
  try {
    if (!/^[1-9]\d{0,14}$/.test(id)) throw new Refusal(404, "");
    if (id !== params.id || wantsMarkdown(request)) return await requestMarkdown(context, id);
    found = await visibleRequest(env.DB, Number(id));
  } catch (error) {
    const refused = error instanceof Refusal;
    if (!refused) context.waitUntil(report({ env, url: new URL(request.url) }, "GET /requests/:id", error));
    // Built from the asset's response, which carries the headers set in _headers. After a failure the plain page asks the API again and shows its answer.
    const instead = await page(refused ? "/404" : "/requests/");
    return new Response(instead.body, { status: refused ? 404 : 500, headers: instead.headers });
  }
  const { title, body, versions } = found;
  const url = new URL(`/requests/${id}`, request.url).href;
  const set = (value) => ({ element: (element) => void element.setAttribute("content", value) });
  const html = new HTMLRewriter()
    .on("title", { element: (element) => void element.setInnerContent(`${title}, an addon request on peon.gg`) })
    .on('meta[name="description"], meta[property="og:description"]', set(body.slice(0, 155) || "An addon request for World of Warcraft."))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:url"]', set(url))
    .on('link[rel="canonical"], link[rel="alternate"]', {
      element: (element) => void element.setAttribute("href", url + (element.getAttribute("rel") === "alternate" ? ".md" : "")),
    })
    // The page's module asks for this, and the browser can fetch it before the module has loaded.
    .on("head", { element: (element) => void element.append(`<link rel="preload" href="/api/requests/${id}" as="fetch" crossorigin>`, { html: true }) })
    .on("h1", { element: (element) => void element.setInnerContent(title) })
    .on("#prompt", { element: (element) => void element.setInnerContent(`Read ${url}.md and build the addon it asks for.`) })
    .on("#request-versions", { element: (element) => void element.setInnerContent(`Wanted in ${versions.map(versionHtml).join(", ")}`, { html: true }) })
    .on("#request-body", { element: (element) => void element.setInnerContent(body) })
    .transform(await page("/requests/"));
  const response = new Response(html.body, html);
  response.headers.set("Vary", "Accept");
  return response;
}
