# wow.cjber.dev

The site for the World of Warcraft: Forever addons by Cillian Berragan, served at https://wow.cjber.dev, and https://peon.gg, where players request addons, vote for them and build them, with a route planner, a profession calculator and gathering maps.

Cloudflare Pages (project `wow-cjber-dev`) deploys `site/` from `main` as is: static HTML, CSS and images, with no build step. Pages Functions in `functions/` add the live download counts. A second project, `peon`, deploys `peon/` the same way. Its functions in `peon/functions/` store the requests in a Cloudflare D1 database (`db/`), sign players in with Discord and read each build from CurseForge.

The tools read committed data in `peon/data/`, generated from the addons by `scripts/tools-data/`. The icons in `peon/icons/` are the game's own and belong to Blizzard Entertainment, outside this repository's MIT licence. Sources and licences are in [the data's README](peon/data/README.md).

![The home page with a form to request an addon beside a village where a house is being built](docs/screenshots/home.webp)
![The route planner showing a journey from Thunder Bluff to Undercity](docs/screenshots/route.webp)
![The profession calculator planning Alchemy from 1 to 300](docs/screenshots/professions.webp)
![The gathering map of possible herb and ore spawn points](docs/screenshots/gathering.webp)

Screenshots under `site/img/` are copies of each addon's `docs/screenshots/<name>.png`. After an addon's screenshots change, run `scripts/sync-screenshots.sh` (needs `gh` and ImageMagick) to replace the stale ones and their `<img>` sizes; `--check` exits 1 while any copy is stale, and the weekly Screenshots workflow runs it.

Download counts come from the CurseForge Core API, read at request time by `lib/stats.js`. Each addon's `<article>` carries its `data-curseforge` project ID, so the page itself is the list of addons. One request covers them all, cached at the edge for an hour. Three routes run a function, as `site/_routes.json` sets; every other file is served without one:

- `/`: the page, with every `data-downloads` element rewritten to the current count. If CurseForge cannot be reached, the page keeps the counts committed in `index.html`.
- `/stats.json`: exact downloads per addon and in total.
- `/badges/total.json` and `/badges/<addon>.json`: [shields.io endpoint](https://shields.io/badges/endpoint-badge) badges, for example `https://img.shields.io/endpoint?url=https://wow.cjber.dev/badges/total.json`.

The functions read the key from `CURSEFORGE_API_KEY`, an encrypted variable on the Pages project. To run them locally, put `CURSEFORGE_API_KEY=...` in `.dev.vars` (gitignored) and run `wrangler pages dev site`.
