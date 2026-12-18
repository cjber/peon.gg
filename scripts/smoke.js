// Asks the live site for the things it must always answer. Exits 1 and names what failed.
// node scripts/smoke.js [peon.gg's origin, such as a preview's] [the commit it must be serving]

const peon = new URL(process.argv[2] ?? "https://peon.gg").origin;
const commit = process.argv[3];
const WAIT_MS = 20_000;
// A deployment's own address can answer its static files minutes before its functions (404 on /api/*), so a deploy gets about four minutes; the live site, about forty seconds.
const TRIES = commit ? 13 : 3;

const ok = (value, message) => {
  if (!value) throw new Error(message);
};

async function get(url, options) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "manual", ...options });
  ok(response.status === 200, `answered ${response.status}`);
  return response;
}

const CHECKS = {
  [`${peon}/`]: async (url) => {
    const response = await get(url);
    ok(response.headers.get("content-security-policy")?.includes("default-src 'none'"), "has no content security policy");
    ok((await response.text()).includes('id="all-games"'), "does not list the games");
  },
  // A game's page, from functions/[game].js, with its board.
  [`${peon}/wow`]: async (url) => ok((await (await get(url)).text()).includes('id="requests"'), "is not the board"),
  // Reads the database, so it fails when a migration is missing too.
  [`${peon}/api/board`]: async (url) => ok((await (await get(url)).json()).requests.length > 0, "lists no requests"),
  [`${peon}/api/leaders`]: async (url) => ok((await (await get(url)).json()).month, "has no leaderboard"),
  [`${peon}/requests.md`]: async (url) => ok((await (await get(url)).text()).includes("/requests/"), "lists no requests"),
  [`${peon}/llms.txt`]: (url) => get(url),
  [`${peon}/mcp`]: async (url) => {
    const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    ok((await (await get(url, { method: "POST", headers, body })).text()).includes("list_requests"), "lists no tools");
  },
  [`${peon}/.well-known/oauth-authorization-server`]: async (url) =>
    ok((await (await get(url)).json()).client_id_metadata_document_supported, "cannot connect an AI app"),
  // A browser that keeps an old script or stylesheet mixes it with new ones after a release.
  [`${peon}/tools.css`]: async (url) =>
    ok(!/max-age=[1-9]/.test((await get(url)).headers.get("cache-control")), "can be kept: set the zone's Browser Cache TTL to Respect Existing Headers"),
  ...(commit && {
    [`${peon}/release.json`]: async (url) => {
      const release = await (await get(url)).json();
      ok(release.commit === commit, `is still ${release.version} from ${release.commit}`);
    },
  }),
};

// A single slow answer is not an outage, so a check fails only when every try does.
async function check([url, run]) {
  for (let left = TRIES - 1; ; left--) {
    try {
      await run(url);
      return console.log(`ok      ${url}`);
    } catch (error) {
      if (!left) {
        process.exitCode = 1;
        return console.log(`FAILED  ${url} ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    }
  }
}

await Promise.all(Object.entries(CHECKS).map(check));
