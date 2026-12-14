// Where a player agrees to connect an AI app to their account. The page is static and filled in here.

import { AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";

import { reported } from "../lib/alerts.js";
import { countToday, Refusal } from "../lib/board.js";
import { authorizationServer, connect } from "../lib/oauth.js";
import { currentUser } from "../lib/session.js";

const STATES = ["ask", "sign-in", "problem"];
const text = (value) => ({ element: (element) => void element.setInnerContent(value) });
const gone = { element: (element) => void element.remove() };

/** The page in one of its states. `fill` adds the handlers that put the app's details in. */
async function page({ request, env }, state, fill, { status = 200, headers = [] } = {}) {
  const rewriter = new HTMLRewriter();
  for (const other of STATES) if (other !== state) rewriter.on(`#${other}`, gone);
  const html = fill(rewriter).transform(await env.ASSETS.fetch(new URL("/authorize/", request.url)));
  const response = new Response(html.body, { status, headers: html.headers });
  // The form answers with a redirect to the app, whose address no policy here can name, and a window the app opened has to stay its own.
  response.headers.set("Content-Security-Policy", response.headers.get("Content-Security-Policy").replace(" form-action 'none';", ""));
  response.headers.delete("Cross-Origin-Opener-Policy");
  response.headers.set("Cache-Control", "no-store");
  for (const [name, value] of headers) if (name.toLowerCase() === "set-cookie") response.headers.append(name, value);
  return response;
}

/** Tells the app about a bad request when its address is known to be its own, and the player otherwise. */
async function refuse(context, error) {
  if (!(error instanceof AuthorizationError || error instanceof CimdFetchError || error instanceof Refusal)) throw error;
  if (error.redirectTo) return Response.redirect(error.redirectTo, 302);
  return page(
    context,
    "problem",
    (rewriter) =>
      rewriter
        .on("h1", text("This app could not be connected"))
        .on("#app", gone)
        .on("#reason", text(error.description ?? error.message)),
    { status: error instanceof Refusal ? error.status : 400 },
  );
}

async function show(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const oauth = authorizationServer(url).getOAuthApi(env);
  const asked = await oauth.parseAuthRequest(request);
  const { clientName, clientDomain, redirectHost, redirectIsLoopback } = await oauth.describeConsent(asked);
  const about = (rewriter) => {
    rewriter
      .on("h1", text(`Connect ${clientName.slice(0, 60)} to peon.gg?`))
      .on("#domain", text(clientDomain))
      .on("#back", text(redirectHost));
    return redirectIsLoopback ? rewriter : rewriter.on("#loopback", gone);
  };
  const user = await currentUser(request, env);
  if (!user) {
    const back = `/api/login?to=${encodeURIComponent(url.pathname + url.search)}`;
    return page(context, "sign-in", (rewriter) => about(rewriter).on("#sign-in a", { element: (element) => void element.setAttribute("href", back) }));
  }
  await countToday(env.DB, "apps", user);
  const { handle, headers } = await oauth.beginConsent(asked);
  return page(
    context,
    "ask",
    (rewriter) =>
      about(rewriter)
        .on("#player", text(user.name))
        .on("#handle", { element: (element) => void element.setAttribute("value", handle) }),
    { headers },
  );
}

async function answer({ request, env }) {
  const url = new URL(request.url);
  const user = await currentUser(request, env);
  if (!user) return Response.redirect(url, 303);
  const oauth = authorizationServer(url).getOAuthApi(env);
  const form = await request.formData();
  const handle = String(form.get("handle"));
  if (form.get("answer") !== "connect") return new Response(null, { status: 302, headers: (await oauth.denyConsent(request, handle)).headers });
  const { request: asked, headers } = await oauth.approveConsent(request, handle);
  const { clientName, clientDomain } = await oauth.describeConsent(asked);
  headers.set("Location", await connect(url, user, env, asked, { name: clientName.slice(0, 60), domain: clientDomain }));
  return new Response(null, { status: 302, headers });
}

const serve = (act) => reported("/authorize", (context) => act(context).catch((error) => refuse(context, error)));
export const onRequestGet = serve(show);
export const onRequestPost = serve(answer);
