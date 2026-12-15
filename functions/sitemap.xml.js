// Every page a search engine should find: the site's own, one for each game and one for each request.

import { report } from "../lib/alerts.js";
import { GAMES } from "../public/lib/games.js";

const SITE = "https://peon.gg";
const PAGES = ["/", ...[...GAMES.values()].map(({ slug }) => `/${slug}`), "/build/", "/leaderboard/", "/privacy/"];

export async function onRequestGet({ request, env, waitUntil }) {
  let requests;
  try {
    ({ results: requests } = await env.DB.prepare("SELECT id FROM requests WHERE hidden = 0 ORDER BY id").all());
  } catch (error) {
    waitUntil(report({ env, url: new URL(request.url) }, "GET /sitemap.xml", error));
    return new Response(null, { status: 500 });
  }
  const paths = [...PAGES, ...requests.map(({ id }) => `/requests/${id}`)];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>${SITE}${path}</loc></url>`).join("\n")}
</urlset>
`,
    { headers: { "Content-Type": "application/xml; charset=utf-8", "X-Content-Type-Options": "nosniff" } },
  );
}
