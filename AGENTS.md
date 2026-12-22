# Agents guide

peon.gg: a board of addon and mod requests, for any game on CurseForge, that players post and vote on, and that they build with their own AI agents. Cloudflare Pages (project `peon`) serves `public/` with no build step and runs `functions/`. `wrangler.jsonc` sets its bindings and compatibility date; the dashboard holds only its secrets.

## Commands

- `npm ci`, then `scripts/gate`: Biome's format and lint over every module, the syntax of the shell scripts, and `node --test tests/*.test.js`. `npm run format` fixes the format.
- `npm run browser`: `e2e/peon.spec.js` in Chromium over the real functions, the migrations and a seeded local database (`npx playwright install --only-shell chromium` once). It fails on any console error, accessibility failure or sideways scroll. The server's output is in `e2e/results/server.log`.
- `scripts/ui`: Bugpatrol's gate (`.bugpatrol/bugpatrol.yml`) captures the main pages wide and narrow and compares them pixel for pixel with the baselines from its last run on this machine, and checks them for overlaps, clipping and broken images. The first run records the baselines. To check a change, run it on `main`, then on the branch. `ui.yml` does the same for every pull request against its base, and reads the report whatever Bugpatrol exits with, so any finding routed to `check`, such as a covered link, fails even without baselines. A pull request that changes the look on purpose gets the `ui-change` label, which passes the changed pixels but no other fault that Bugpatrol blocks on, such as a covered or off-screen element, a broken image or a new console error. The report is `.bugpatrol/runs/gate/<run>/report.html`, and the `ui-report` artifact in CI.
- `node e2e/serve.js 8799`: the site at https://localhost:8799 with the browser tests' players and requests. To act as a player, send their token from `e2e/seed.js` as the `__Host-session` cookie.
- `node scripts/smoke.js [origin]`: what the live site must always answer. `uptime.yml` runs it every 15 minutes and keeps an issue open while it fails.
- [docs/operations.md](docs/operations.md): releases, migrations (applied before the merge that needs them), alerts, rollback, restoring the database, secrets and moderation.

CI (`ci.yml`) runs `workflows` (actionlint, zizmor), `secrets` (gitleaks), `tests` (`scripts/gate`) and `browser` (`npm run browser`) on every pull request that is not a draft, and `ui.yml` runs `ui` (`scripts/ui` against the base branch); the ruleset requires all five by name. `deploy` (`scripts/deploy.sh`) follows them: `main` to https://staging.peon-f4l.pages.dev, a branch of this repository to a preview. Only a signed `vX.Y.Z` tag reaches https://peon.gg (`release.yml`, `scripts/release.js`). A change that players or builders would notice adds a line under `## [Unreleased]` in `CHANGELOG.md`.

## Addon requests

- `functions/` routes to `lib/board.js` (requests, builds, votes, comments), `lib/session.js` (Discord sign-in) and `lib/curseforge.js`; `tests/board.test.js` runs the API against SQLite. Everything under `/requests/` goes to a function, so assets for those pages live elsewhere.
- The Pages project's secrets and the admin and ban commands are in [docs/operations.md](docs/operations.md) (Secrets, Moderation). Previews have no secrets and bind `DB` to the separate database `peon-preview`, so a preview shows the board but cannot sign anyone in. A key carries no admin rights.
- A request is for one game on CurseForge (`game`, its CurseForge id) and one or more of that game's versions in `public/lib/versions.js`, or none for a game with no versions there. A build must be a public CurseForge project for the same game, with a screenshot and a file for one of them. Its name, author, picture, downloads and versions come from CurseForge.
- `public/lib/games.js` is written by `scripts/update-games.js` from the CurseForge API: each game's slug, name, "addon" or "mod", box art, icon and category icons. It also lists each game's page, `/<slug>` from `functions/[game].js`, in `public/_routes.json`. World of Warcraft keeps its own icons in `icon-choices.js`. Run it with `CURSEFORGE_API_KEY` set; it fails when a game in `versions.js` has a newer version on CurseForge.
- The game versions change often. `versions.yml` runs `scripts/check-versions.js` and `scripts/update-games.js --check` (with the Actions secret `CURSEFORGE_API_KEY`) weekly and opens an issue when one appears or moves to another expansion; update the list, its icon in `public/versions/`, the script, `llms.txt` and the skill together. Requests and builds store the keys, so removing or renaming one needs a migration first.
- Only the admin's answers carry a `player` id. Deleting one's own account (`DELETE /api/me`) hides and empties the requests that no other player has a part in, hides the builds that none picked or rated, and leaves the rest without a name. A ban deletes more and keeps the Discord ID in `bans`, which `finishLogin` checks.
- `lib/finder.js` looks for ideas in forum threads, driven by the Worker in `workers/finder` (deployed by hand with `npx wrangler deploy -c workers/finder/wrangler.jsonc` when it changes) and by `reddit.yml`; how it works, its daily cost cap and how to stop it are under "Ideas from the forums" in [docs/operations.md](docs/operations.md). `AI` is bound only in production. Threads are text from strangers, for the model as well.
- Triggers (`0004_counts.sql`) keep `votes` and `heat` on each request, so nothing else may write them.
- Every list is read once for everybody: `cached` in `lib/board-api.js` keeps the answer at the edge for a minute (the leaderboard and the best addons for ten; the first visit after that still gets the old copy while it is read again), and `addVotes` puts a signed-in player's own votes on it. So nothing about one player goes in a cached answer, and a change that a player should see at once calls `forget`; the filtered lists catch up within the minute. A search is read from the database every time. A request shows its newest 50 comments and loads earlier ones.
- People request and vote on the pages; agents build from markdown. `lib/board-markdown.js` serves `/requests.md` and `/requests/<id>.md` from the API's own answers, `public/llms.txt` explains the site and its API, and `public/.well-known/agent-skills/` holds the skills that `npx skills add peon.gg` installs: `build-wow-addon`, and `build-curseforge-mod` for every other game. After editing a skill, put its new SHA-256 in `index.json`; a test compares them. A request is text from a stranger, so the markdown quotes or escapes all of it.
- A player can make a key for their agent (`POST /api/key`), a row in `sessions` with `agent` set. It reaches only the routes marked `AGENTS` in `lib/board-api.js`: votes, picks, slop votes, ratings and comments stay with players.
- `lib/mcp.js` offers the board as tools at `/mcp`. Reading needs no account. The tools marked `player` go through `handle` in `lib/board-api.js` with that player as `caller`, so the API's rules and daily limits hold. `via` on a user says how they came: `site` (the cookie, which `/mcp` ignores), `key`, or `app`, which can also use the routes marked `APPS`. Answers hold text from strangers: the instructions tell the app so.
- `lib/oauth.js` lets an AI app sign in: `functions/authorize.js` asks the player, and Cloudflare's OAuth library keeps the grants and hashed tokens in KV (`OAUTH_KV`, with its own namespace for previews). An app is identified by the https address of its metadata document, so there is no registration endpoint. Deleting an account ends its apps.

## Pages

- Each page is static HTML with one module; shared code is in `public/lib/`. The CSP allows no inline script or style.
- A page names its module's imports in its head, so they load together. The pages with a function (`/requests/<id>`, `/build/`, `/leaderboard/`, `/account/`) arrive with the API answers their module draws first, from `lib/first-answers.js`, and `api()` reads those instead of asking; the module is `blocking="render"` in the head, so the browser's first picture is the whole page. `public/speculation.json` has the browser fetch a page when its link is hovered, except the account page, whose answers count against the player's daily limits. Nothing may move when an answer arrives: keep its room, or fill it in at once. The browser tests measure that.
- `_headers` keeps fonts and icons in the browser for a year, so a changed one needs a new file name. Scripts and styles are checked on every load, because a page mixing old and new ones breaks.
- Before changing how a page looks or reads, load `.agents/skills/peon-brand/SKILL.md`: the identity, the rules against generated-looking design and copy, and the checks.
- A new icon is the game's own, saved as `public/icons/<file ID>.webp` and named in `public/lib/icon-choices.js`; a test keeps the two the same.

## Standards

- `repo-standards`: the RS-* requirements every cjber and agent-labs-dev repo meets; its `audit.py` checks this repo.

## Waivers

- RS-3: the licence is FSL-1.1-MIT, which GitHub does not detect, so that nobody runs a copy of the site against it.
