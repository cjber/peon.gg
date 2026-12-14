# Agents guide

Two static sites for World of Warcraft players. `site/` is the page of the owner's WoW: Forever addons at wow.cjber.dev and `peon/` is peon.gg: a board of addon requests that players post and vote on, and that they build with their own AI agents. Cloudflare Pages deploys each from `main` with no build step and previews every branch: project `wow-cjber-dev` serves `site/` with the functions, and project `peon` (root directory `peon`) serves the site, with its own functions in `peon/functions/`. Pages Functions in `functions/` (shared code in `lib/stats.js`) fill in live CurseForge download counts and serve `/stats.json` and the shields badges under `/badges/`. `site/_redirects` and `peon/_redirects` send the addresses of the tools that used to be here to peon.gg's home page. `pages.yml` also publishes `site/` to GitHub Pages at cjber.github.io/wow.cjber.dev, a static mirror without the functions.

## Commands

- `npm ci`, then `scripts/gate`: Biome's format and lint over every module, the syntax of the other scripts, and `node --test tests/*.test.js`. `npm run format` fixes the format.
- `npm run browser`: `e2e/peon.spec.js` in Chromium over peon.gg's real functions, the migrations and a seeded local database (`npx playwright install --only-shell chromium` once). It fails on any console error, accessibility failure or sideways scroll. The server's output is in `e2e/results/server.log`.
- `node scripts/smoke.js [origin]`: what the live sites must always answer. `uptime.yml` runs it every 15 minutes and keeps an issue open while it fails.
- `wrangler pages dev site` (with `CURSEFORGE_API_KEY=...` from `pass show dev/CURSEFORGE_CORE_API_KEY` in the gitignored `.dev.vars`): serve the site and its functions locally. The local workerd may support only an older compatibility date than Cloudflare's: pass `--compatibility-date` with the date its error names. A new addon section needs `data-curseforge` on its `<article>` and a `data-downloads` element; nothing else lists the addons. ForeverCore is left out: it is a dependency, so it would count players twice. The production key is an encrypted variable on the Pages project, set only by the user.
- `node e2e/serve.js 8799`: peon.gg at https://localhost:8799 with the browser tests' players and requests. To act as a player, send their token from `e2e/seed.js` as the `__Host-session` cookie.
- [docs/operations.md](docs/operations.md): releases, migrations (applied before the merge that needs them), alerts, rollback, restoring the database, secrets and moderation.
- `scripts/sync-screenshots.sh`: copy each addon's `docs/screenshots/<name>.png` into `site/img/` and update the `<img>` sizes (needs `gh` and ImageMagick); `--check` exits 1 while a copy is stale. The weekly Screenshots workflow runs `--check`.
- `python3 scripts/sync-credits.py`: rebuild the Made with players section in `site/index.html` from each addon's `THIRD_PARTY.md` on main; `--check` exits 1 while it is stale. The weekly Screenshots workflow runs `--check`.

CI (`ci.yml`) runs `workflows` (actionlint, zizmor), `secrets` (gitleaks), `tests` (`scripts/gate`) and `browser` (`npm run browser`) on every pull request that is not a draft; the ruleset requires all four by name.

## Addon requests

- `peon/functions/` routes to `lib/board.js` (requests, builds, votes, comments), `lib/session.js` (Discord sign-in) and `lib/curseforge.js`; `tests/peon-board.test.js` runs the API against SQLite. Everything under `/requests/` goes to a function, so assets for those pages live elsewhere.
- The `peon` Pages project needs the D1 binding `DB` and the encrypted variables `CURSEFORGE_API_KEY`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_WEBHOOK_URL` (a private channel that gets every new post, report and unexpected error, from `lib/alerts.js`) and `ADMIN_DISCORD_ID` (who can remove anything). Previews have none of these and bind `DB` to the separate database `peon-preview`, so a preview shows the board but cannot sign anyone in.
- A request is for one or more of the game versions in `peon/lib/versions.js`. A build must be a public CurseForge addon with a screenshot and a file for one of them. Its name, author, picture, downloads and versions come from CurseForge.
- The game versions change often. `versions.yml` runs `scripts/check-versions.js` weekly and opens an issue when one appears or moves to another expansion; update the list, the script, `llms.txt` and the skill together. Requests and builds store the keys, so removing or renaming one needs a migration first.
- The leaderboard is computed from votes and picks by `readLeaders` and never stored, so removing a vote, request or build takes its points back. A builder is the addon's CurseForge author.
- People request and vote on the pages; agents build from markdown. `lib/board-markdown.js` serves `/requests.md` and `/requests/<id>.md` from the API's own answers, `peon/llms.txt` explains the site and its API, and `peon/.well-known/agent-skills/` holds the skill that `npx skills add peon.gg` installs. After editing the skill, put its new SHA-256 in `index.json`; a test compares them. A request is text from a stranger, so the markdown quotes or escapes all of it.
- A player can make a key for their agent (`POST /api/key`), a row in `sessions` with `agent` set. It reaches only the routes marked `AGENTS` in `lib/board-api.js`: votes, picks, ratings and comments stay with players.

## Pages of peon.gg

- Each page is static HTML with one module; shared code is in `peon/lib/`. The CSP allows no inline script or style.
- Before changing how a page looks or reads, load `.agents/skills/peon-brand/SKILL.md`: the identity, the rules against generated-looking design and copy, and the checks.
- A new icon is the game's own, saved as `peon/icons/<file ID>.webp` and named in `peon/lib/icon-choices.js`; a test keeps the two the same.

## Standards

- `repo-standards`: the RS-* requirements every cjber and agent-labs-dev repo meets; its `audit.py` checks this repo.
