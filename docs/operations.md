# Running the sites

peon.gg takes requests, votes and accounts from players, so it has data to lose. wow.cjber.dev stores nothing.

## Releasing

Cloudflare Pages deploys `main` to both sites within a minute or two of a merge. Nothing else deploys them.

A change to the database goes first, because Pages does not run migrations:

1. Write `db/migrations/<next number>_<name>.sql` so that the code already live still works after it. Remove a column or table only in a later release, once no live code reads it.
2. Apply it to the previews and look at the branch's preview: `npx wrangler d1 execute peon-preview --remote --config db/wrangler.jsonc --file db/migrations/<file>`.
3. Apply it to production with the owner's approval: `npx wrangler d1 migrations apply peon --remote --config db/wrangler.jsonc`.
4. Merge, then run `node scripts/smoke.js`.

## When something is wrong

Two things report a failure:

- **The private Discord channel** gets every unexpected error in peon.gg's functions, at most once in ten minutes per route and data centre, along with each new post and report.
- **A GitHub issue, "A live site is down"**, opens when `uptime.yml` cannot get a page or the list of requests after three tries, and closes itself. The workflow is scheduled every 15 minutes and GitHub can start it late. GitHub also turns schedules off after 60 days without a commit: enable it again under Actions. `versions.yml` does the same weekly with "The game versions on peon.gg are out of date".

Then:

- See what the functions log: `npx wrangler pages deployment tail --project-name peon`.
- Undo a release: in the Cloudflare dashboard open the Pages project, Deployments, and choose Rollback on the last good one. Then revert the commit on `main`, or the next merge brings the fault back.
- Only downloads or builds are failing: CurseForge is down or refuses the key. Both sites keep showing the last counts they have.
- Nobody can sign in: check the Discord application's redirect address, `https://peon.gg/api/login/callback`, and its secret.

## The database

D1 keeps every minute of the last 7 days (30 on the Workers Paid plan). To go back to a time before a mistake:

1. `npx wrangler d1 time-travel info peon --config db/wrangler.jsonc --timestamp <time>` shows the bookmark it would use.
2. `npx wrangler d1 time-travel restore peon --config db/wrangler.jsonc --timestamp <time>` replaces the whole database and prints the bookmark that undoes it. Everything posted since that time is lost, so prefer repairing single rows.

For a copy that outlives those days, or the Cloudflare account: `npx wrangler d1 export peon --remote --config db/wrangler.jsonc --output <file>`. The database cannot answer while it exports. The file holds Discord IDs, names and session hashes: keep it private, and never in this repository or its CI artifacts.

## Secrets

Encrypted variables on the Pages projects, set only by the owner. To replace one, make the new value at its source, set it under the project's Settings, Variables and Secrets, and deploy again.

| Variable | Project | Made at |
| --- | --- | --- |
| `CURSEFORGE_API_KEY` | both | console.curseforge.com |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | `peon` | discord.com/developers |
| `DISCORD_WEBHOOK_URL` | `peon` | the private channel's Integrations settings |
| `ADMIN_DISCORD_ID` | `peon` | the owner's Discord account |

## Moderation

Every post and report arrives in the private channel with its link. Signed in as the admin, Remove appears on every request, build and comment; it hides the item. To bring one back: `UPDATE requests SET hidden = 0 WHERE id = <id>` (or `builds`, `comments`) with `wrangler d1 execute`. To sign a player out everywhere and end their agent's key: `DELETE FROM sessions WHERE user_id = '<Discord ID>'`.

Posting needs a Discord account a month old, and each player has a daily limit of every kind of action, in `lib/board.js`.
