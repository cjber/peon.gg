# Agents guide

Two static sites for WoW: Forever players. `site/` is the addon page at wow.cjber.dev and `peon/` is peon.gg: a board of addon requests that players post, vote on and build, and web tools (route planner, profession calculator, gathering maps). Cloudflare Pages deploys each from `main` with no build step and previews every branch: project `wow-cjber-dev` serves `site/` with the functions, and project `peon` (root directory `peon`) serves the site, with its own functions in `peon/functions/`. Pages Functions in `functions/` (shared code in `lib/stats.js`) fill in live CurseForge download counts and serve `/stats.json` and the shields badges under `/badges/`. `site/_redirects` sends the tools' former `/tools/` addresses to peon.gg. `pages.yml` also publishes `site/` to GitHub Pages at cjber.github.io/wow.cjber.dev, a static mirror without the functions.

## Commands

- `scripts/gate`: syntax of every function, page module, script and shell file, then `node --test tests/*.test.js`; `scripts/gate --changed` limits the syntax checks to files changed against `origin/main`.
- `scripts/tools-data/`: regenerate the committed data in `peon/data/` from local addon checkouts; each script's header gives its usage and inputs. Never edit that data by hand. CI tests the committed files and does not regenerate them.
- `wrangler pages dev site` (with `CURSEFORGE_API_KEY=...` from `pass show dev/CURSEFORGE_CORE_API_KEY` in the gitignored `.dev.vars`): serve the site and its functions locally. The local workerd may support only an older compatibility date than Cloudflare's: pass `--compatibility-date` with the date its error names. A new addon section needs `data-curseforge` on its `<article>` and a `data-downloads` element; nothing else lists the addons. ForeverCore is left out: it is a dependency, so it would count players twice. The production key is an encrypted variable on the Pages project, set only by the user.
- `wrangler pages dev . --d1 DB=<any uuid> --persist-to <dir>` from `peon/`: serve peon.gg with a local database. Create its tables by running `db/migrations/*.sql` against the sqlite file wrangler makes under `<dir>/v3/d1/`. To act as a signed-in player, insert a row in `users` and one in `sessions` with the SHA-256 of a token, and send the token as the `__Host-session` cookie.
- `wrangler d1 migrations apply peon --config db/wrangler.jsonc --remote`: change the production tables. Apply a migration before merging the code that needs it, and run the same file against the previews' database with `wrangler d1 execute peon-preview --remote --file <file>`.
- `scripts/sync-screenshots.sh`: copy each addon's `docs/screenshots/<name>.png` into `site/img/` and update the `<img>` sizes (needs `gh` and ImageMagick); `--check` exits 1 while a copy is stale. The weekly Screenshots workflow runs `--check`.
- `python3 scripts/sync-credits.py`: rebuild the Made with players section in `site/index.html` from each addon's `THIRD_PARTY.md` on main; `--check` exits 1 while it is stale. The weekly Screenshots workflow runs `--check`.

CI (`ci.yml`) runs `workflows` (actionlint, zizmor), `secrets` (gitleaks) and `tests` (`scripts/gate`) on every pull request that is not a draft; the ruleset requires the first two by name.

## Addon requests

- `peon/functions/` routes to `lib/board.js` (requests, builds, votes, comments), `lib/session.js` (Discord sign-in) and `lib/curseforge.js`; `tests/peon-board.test.js` runs the API against SQLite. Everything under `/requests/` goes to a function, so assets for those pages live elsewhere.
- The `peon` Pages project needs the D1 binding `DB` and the encrypted variables `CURSEFORGE_API_KEY`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_WEBHOOK_URL` (a private channel that gets every new post and report) and `ADMIN_DISCORD_ID` (who can remove anything). Previews have none of these and bind `DB` to the separate database `peon-preview`, so a preview shows the board but cannot sign anyone in.
- A build must be a public CurseForge addon with a file for WoW: Forever and a screenshot. Its name, author and picture come from CurseForge.

## Web tools

- Each page in `peon/<name>/` is static HTML with one module; its logic is in `peon/lib/`, free of the DOM and tested. The CSP allows no inline script, and URLs within the site are relative.
- World coordinates are yards: x grows north, y grows west. `lib/map.js` turns them into map pixels.
- Before changing how a page looks or reads, load `.agents/skills/peon-brand/SKILL.md`: the identity, the rules against generated-looking design and copy, and the checks.
- A new page goes in `peon/index.html`, every page's nav and `peon/sitemap.xml`. The home page also lists every gathering zone; a test compares it with the data.

## Standards

- `repo-standards`: the RS-* requirements every cjber and agent-labs-dev repo meets; its `audit.py` checks this repo.
