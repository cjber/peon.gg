# Agents guide

The site for the WoW: Forever addons: the addon page at the root and the web tools under `site/tools/` (route planner, profession calculator, gathering maps). Cloudflare Pages (project `wow-cjber-dev`, which owns the wow.cjber.dev domain) deploys `site/` from `main` with no build step, and previews every branch. Pages Functions in `functions/` (shared code in `lib/stats.js`) fill in live CurseForge download counts and serve `/stats.json` and the shields badges under `/badges/`. `pages.yml` also publishes `site/` to GitHub Pages at cjber.github.io/wow.cjber.dev, a static mirror without the functions.

## Commands

- `scripts/gate`: syntax of every function, page module, script and shell file, then `node --test tests/*.test.js`; `scripts/gate --changed` limits the syntax checks to files changed against `origin/main`.
- `scripts/tools-data/`: regenerate the committed data in `site/tools/data/` from local addon checkouts; each script's header gives its usage and inputs. Never edit that data by hand. CI tests the committed files and does not regenerate them.
- `wrangler pages dev site` (with `CURSEFORGE_API_KEY=...` from `pass show dev/CURSEFORGE_CORE_API_KEY` in the gitignored `.dev.vars`): serve the site and its functions locally. The local workerd may support only an older compatibility date than Cloudflare's: pass `--compatibility-date` with the date its error names. A new addon section needs `data-curseforge` on its `<article>` and a `data-downloads` element; nothing else lists the addons. ForeverCore is left out: it is a dependency, so it would count players twice. The production key is an encrypted variable on the Pages project, set only by the user.
- `scripts/sync-screenshots.sh`: copy each addon's `docs/screenshots/<name>.png` into `site/img/` and update the `<img>` sizes (needs `gh` and ImageMagick); `--check` exits 1 while a copy is stale. The weekly Screenshots workflow runs `--check`.
- `python3 scripts/sync-credits.py`: rebuild the Made with players section in `site/index.html` from each addon's `THIRD_PARTY.md` on main; `--check` exits 1 while it is stale. The weekly Screenshots workflow runs `--check`.

CI (`ci.yml`) runs `workflows` (actionlint, zizmor), `secrets` (gitleaks) and `tests` (`scripts/gate`) on every pull request that is not a draft; the ruleset requires the first two by name.

## Web tools

- Each page in `site/tools/<name>/` is static HTML with one module; its logic is in `site/tools/lib/`, free of the DOM and tested. The CSP allows no inline script, and URLs are relative because the GitHub Pages mirror serves the site under a sub-path.
- World coordinates are yards: x grows north, y grows west. `lib/map.js` turns them into map pixels.
- A new page goes in `site/tools/index.html`, every tool page's nav and `site/sitemap.xml`.

## Standards

- `repo-standards`: the RS-* requirements every cjber and agent-labs-dev repo meets; its `audit.py` checks this repo.
