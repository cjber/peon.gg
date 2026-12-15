// A page that arrives with the API answers its module asks for first, so the browser draws it whole instead of
// drawing it empty and filling it in a moment later. The module's api() reads them from the page instead of asking.

import { handle } from "./board-api.js";

/** page: the page's response. paths: the GET calls its module makes before it draws anything. */
export async function withAnswers(context, page, paths) {
  const { request, env } = context;
  const waitUntil = context.waitUntil.bind(context);
  const answers = await Promise.all(
    paths.map(async (path) => {
      // The player's own cookie, so an answer about them is theirs.
      const response = await handle({ request: new Request(new URL(path, request.url), { headers: request.headers }), env, waitUntil });
      // A refusal or a failure is left to the module, which asks again and shows the answer.
      return response.ok ? [path, await response.text()] : null;
    }),
  );
  // JSON in a script element ends at the first "</", so every "<" is written as its escape.
  const scripts = answers
    .filter(Boolean)
    .map(([path, text]) => `<script type="application/json" data-api="${path}">${text.replaceAll("<", "\\u003c")}</script>`)
    .join("");
  const html = new HTMLRewriter().on("head", { element: (element) => void element.append(scripts, { html: true }) }).transform(page);
  const response = new Response(html.body, html);
  // It holds the player's own votes, name and apps, which the API never lets a browser keep either. The static file's
  // ETag would let a browser revalidate an old copy.
  response.headers.set("Cache-Control", "no-store");
  response.headers.delete("ETag");
  return response;
}

/** A static page under public/ with its answers. */
export const staticWithAnswers = (path, paths) => async (context) =>
  withAnswers(context, await context.env.ASSETS.fetch(new URL(path, context.request.url)), paths);
