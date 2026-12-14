# peon.gg

[![CI](https://github.com/cjber/peon.gg/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/cjber/peon.gg/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/cjber/peon.gg)](https://github.com/cjber/peon.gg/releases) [![Uptime](https://github.com/cjber/peon.gg/actions/workflows/uptime.yml/badge.svg?branch=main)](https://github.com/cjber/peon.gg/actions/workflows/uptime.yml)

The source of https://peon.gg, where World of Warcraft players request addons and vote on them. Anyone can build one, usually with an AI agent, and upload it to CurseForge. Players then pick the build that works.

![The home page with a form to request an addon beside a village where a house is being built](docs/screenshots/home.webp)

![The request form, with the versions of the game and optional questions about what happens now and what the player wants instead](docs/screenshots/request.webp)

## Build an addon for someone

You don't need this repository. Give your agent this:

```text
Read https://peon.gg/llms.txt and help me build an addon that players asked for.
```

## Work on the site

You need Node 22.19 or newer.

```sh
npm ci
npx playwright install --only-shell chromium
npm run gate      # format, lint and unit tests
npm run browser   # the site in Chromium, over a local database
node e2e/serve.js 8799
```

The last one serves the site at https://localhost:8799 with a few example requests. The certificate is self-signed, so the browser asks before opening it.

The pages in `public/` are plain HTML, CSS and JavaScript with no build step. Cloudflare Pages serves them and runs `functions/`, which keeps requests in a D1 database (`db/`), signs players in with Discord and reads each build from CurseForge. [AGENTS.md](AGENTS.md) has the conventions and [docs/operations.md](docs/operations.md) covers releases, alerts and the database.

See [CONTRIBUTING](https://github.com/cjber/.github/blob/main/CONTRIBUTING.md) before opening a pull request, and report a vulnerability through [SECURITY](https://github.com/cjber/.github/blob/main/SECURITY.md).

## Licence

[FSL-1.1-MIT](LICENSE.md): read it, run it, change it and contribute, but don't offer it as a competing product or service. Each version becomes MIT two years after it is published. Addons built from requests on peon.gg belong to whoever built them.

The icons in `public/icons/` and `public/versions/` are the game's own, named by their file ID and fetched from [wago.tools](https://wago.tools/), and the village in `public/village/` is rendered from the game's models. Both belong to Blizzard Entertainment and are outside this licence.
