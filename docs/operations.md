# Running the site

peon.gg takes requests, votes and accounts from players, so it has data to lose.

## Releasing

A merge to `main` goes to https://staging.peon-f4l.pages.dev, and a signed `vX.Y.Z` tag goes to https://peon.gg:

1. Every change that a player or builder would notice adds a line under `## [Unreleased]` in `CHANGELOG.md`.
2. On a branch, `node scripts/release.js patch` (or `minor`) commits the next version with those lines as its notes. Merge that pull request.
3. Look at staging. With `origin/main` checked out, `node scripts/release.js tag` signs the tag. Push it once CI has passed on `main`.
4. `release.yml` deploys the tag, runs `scripts/smoke.js` and publishes the notes as a [GitHub release](https://github.com/cjber/peon.gg/releases).

https://peon.gg/release.json names the version and commit that are live. Staging and previews share the preview database and cannot sign anyone in.

A pull request that is ready for review goes to a preview, at `https://<branch>.peon-f4l.pages.dev` with every character but letters and digits turned into a hyphen. Cloudflare's own deploys from Git are switched off in the Pages project, under Settings, Build, Branch control.

A change to the database goes first, because Pages does not run migrations:

1. Write `db/migrations/<next number>_<name>.sql` so that the code already live still works after it. Remove a column or table only in a later release, once no live code reads it.
2. Apply it to the previews and look at the branch's preview: `npx wrangler d1 migrations apply peon-preview --env preview --remote`.
3. Apply it to production with the owner's approval: `npx wrangler d1 migrations apply peon --remote`.
4. Merge, then release.

## When something is wrong

Two things report a failure:

- **The private Discord channel** gets every unexpected error in peon.gg's functions, at most once in ten minutes per route and data centre, along with each new player post, ban and report, and the finder's weekly digest of the ideas it posted.
- **A GitHub issue, "peon.gg is down"**, opens when `uptime.yml` cannot get a page or the list of requests after three tries, and closes itself. The workflow is scheduled every 15 minutes and GitHub can start it late. GitHub also turns schedules off after 60 days without a commit: enable it again under Actions. `versions.yml` does the same weekly with "The game versions on peon.gg are out of date", and `reddit.yml` weekly with "Reddit ideas from Arctic Shift are not being scanned", and `claims.yml` daily with "Claim repositories are not being checked".

Then:

- See what the functions log: `npx wrangler pages deployment tail --project-name peon`.
- Undo a release: run the Release workflow on the last good tag, under Actions, or `gh workflow run release.yml --ref <tag>`. If GitHub is down, open the Pages project in the Cloudflare dashboard, Deployments, and choose Rollback on that version. Then revert the commit on `main`, or the next release brings the fault back. A database change stays, so the older version must still work with it.
- Only downloads or builds are failing: CurseForge is down or refuses the key. The site keeps showing the last counts it has.
- Nobody can sign in: check the Discord application's redirect address, `https://peon.gg/api/login/callback`, and its secret.

## The database

D1 keeps every minute of the last 7 days (30 on the Workers Paid plan). To go back to a time before a mistake:

1. `npx wrangler d1 time-travel info peon --timestamp <time>` shows the bookmark it would use.
2. `npx wrangler d1 time-travel restore peon --timestamp <time>` replaces the whole database and prints the bookmark that undoes it. Everything posted since that time is lost, so prefer repairing single rows.

For a copy that outlives those days, or the Cloudflare account, `backup.yml` exports the database every Monday at 04:41 UTC and keeps the copy for 90 days as the `peon-database` artifact of its run. The database cannot answer while it exports, for a second or two. The export holds Discord IDs, names and session hashes, so the job encrypts it to the SSH keys in `.github/backup-recipients` before uploading; an unencrypted export never goes in this repository or its artifacts. A failed run emails the owner, like any failed workflow. To restore one:

1. Download the artifact from the run and unzip it.
2. `age -d -i ~/.ssh/id_ed25519 -o peon.sql peon-<date>.sql.age`, with the private half of one of those keys.
3. Load it into an empty database: `npx wrangler d1 create peon-restored`, then `npx wrangler d1 execute peon-restored --remote --file peon.sql`, and point `database_id` in `wrangler.jsonc` at it.

When the owner's keys change, update `.github/backup-recipients` from https://github.com/cjber.keys, or the next copies are encrypted to keys nobody holds.

## Claim repositories

A claim's GitHub link must be a public repository: `setClaim` asks GitHub when the link is saved and refuses one that answers 404. A repository can be deleted afterwards, so `claims.yml` runs `scripts/claim-repos.js` daily. It reads every distinct `claims.repo` from D1 with `CLOUDFLARE_D1_TOKEN`, asks the GitHub REST API (with the run's `GITHUB_TOKEN`) and sets `repo = NULL` on every claim whose repository returns 404. The claim stays, without a link. Any other answer from GitHub leaves the link for the next run and fails the job, which opens the issue. Pages show the change within the cache's two minutes.

## Secrets

`CLOUDFLARE_API_TOKEN`, which `deploy` uses, and `CLOUDFLARE_D1_TOKEN`, which `backup` uses to export, `reddit` uses to read staged post ids and stage Reddit posts in D1, and `claims` uses to clear dead claim links, are Actions secrets of this repository. `.tally.yaml` says what each may do, and `tally.yml` opens an issue before it expires.

The rest are encrypted variables on the Pages project, set only by the owner. To replace one, make the new value at its source, set it under the project's Settings, Variables and Secrets, and deploy again.

| Variable | Made at |
| --- | --- |
| `CURSEFORGE_API_KEY` | console.curseforge.com |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | discord.com/developers |
| `DISCORD_WEBHOOK_URL` | the private channel's Integrations settings |
| `ADMIN_DISCORD_ID` | the owner's Discord account, made an admin on their next sign-in or app connection |

## Ideas from the forums

`lib/finder.js` reads new threads on Blizzard's World of Warcraft forums (UI and Macro, and each version's forum) and StarCraft II forums (General and Editor Discussion), the XenForo forums of Terraria (Mods & Tools and Game Suggestions) and Stardew Valley (Modding Discussion & Creation and Game Suggestions), and Reddit subreddits for those and other games, with a model on Workers AI (`@cf/openai/gpt-oss-120b`). The Blizzard forums are read through Discourse's JSON. A Discourse forum with `newest = 0` reads back over its past threads once, one page per request: 365 days for UI and Macro and Editor Discussion, 14 days for the other versions' forums and General Discussion, until a page's oldest thread is older than that or there are no more threads. The Terraria and Stardew Valley forums are read through RSS feeds of their newest 20 threads and their thread pages, so there is no back-fill there.

Reddit is read through the Arctic Shift archive (`https://arctic-shift.photon-reddit.com`), which is free and keyless and refuses Cloudflare Workers egress with 429s and 422s. A scheduled GitHub Actions job (`reddit.yml`, every Monday and on demand) runs `scripts/reddit.js`, which imports the `reddit:*` forums from `FORUMS` in `lib/finder.js`. For each forum it reads the ids already staged in `finder_reddit` from D1 through the D1 HTTP API with `CLOUDFLARE_D1_TOKEN`, using bound parameters. It lists the subreddit's posts from the last two days from Arctic Shift (always sending `after=`), and skips adult, removed and deleted posts. It fetches text and comments from the same archive only for ids not already in `finder_reddit`, waiting for `X-RateLimit-Reset-At` on a 429 and retrying a 422 a couple of times after a short wait. Then it stages each post in `finder_reddit` (migration `0010_finder_reddit.sql`) with an `INSERT OR IGNORE` whose values are bound parameters, never spliced into SQL, so an already scanned row keeps its `scanned` value. It deletes rows older than two weeks (`created < now - 14 days`), which keeps the table small and leaves each weekly scan time to read a batch even after another run. A post whose text or comments fail after the retries is logged and skipped, and only a run within two days of the post retries it, and a forum whose listing fails is logged and skipped. The job exits 1 (and opens the issue) only when no forum's listing succeeded in the run. The Worker never fetches Arctic Shift. The finder scans Reddit forums on the same weekly schedule: `listReddit` reads the rows with `scanned = 0` for the forum, the usual title pick queues them with their texts in `finder_threads.posts`, and the scan marks exactly the rows it read `scanned = 1` in the same batch. It never deletes staged rows. When it judges a Reddit thread, `readThread` reads the stored posts from D1. The archive has no back-fill.

A scheduled Worker (`workers/finder`, deployed by hand with `npx wrangler deploy -c workers/finder/wrangler.jsonc` when it changes) POSTs to `https://peon.gg/api/finder` every five minutes, and that route runs one small step to completion and returns what it did. It sends the weekly digest when it is due; otherwise it scans a forum due on its weekly schedule for its newest threads, then reads a queued thread, and only reads a back-fill page when neither is due. An idea that no addon on CurseForge already answers goes straight on its game's board with a link to its thread and starts with no votes. The finder gathers what it posted into one weekly digest in the private channel, one line per game with its count and a link to that game's board, most ideas first, instead of a message for each idea; a week with none sends nothing. The digest is claimed in `finder_forums` under the id `digest`, so it goes out once a week even with several visitors, and a refused message is tried again on the next request without holding up the search. To take one down, remove the request; the finder will not post the same idea again.

It reads at most 100 threads a day: on the Workers Paid plan each thread costs roughly half a cent, so the cap is a cost ceiling. A thread that fails is tried again 12 hours later, three times in all. It sees the newest 30 threads of each Discourse forum once a week, and the Reddit job stages posts from the last two days for each subreddit once a week and the finder reads the newest first, so a busy forum is sampled, not covered. A forum still reading back over its past threads is still scanned for new threads on its weekly schedule, and has one back-fill page read per request once no forum is due and no thread is queued. A back-fill page that fails ends the back-fill so it is not retried on every request. To turn it off, remove `ai` from `wrangler.jsonc` (the route then returns `nothing`) or remove the Worker's cron trigger; to stop Reddit scans, disable or remove `reddit.yml`. What it has seen: `SELECT forum, state, COUNT(*) FROM finder_threads GROUP BY forum, state`.

## WoW build archives

On submission and metadata refresh, each WoW placement stores its selected CurseForge file IDs by edition. Migration `0011_build_archives.sql` preserves existing builds and version lists. Existing placements acquire their IDs on refresh. An older deployment can still update a placement. Its metadata writes clear the selection until a newer deployment refreshes it.

In the background the site checks files whose project permits distribution and supplies an exact download URL, size and SHA-1. Revision 1 checks the names in matching local and central ZIP directories, up to 8 MiB and 4,096 entries per archive. A result identifies a missing .toc or .lua filename across the entire archive. A TOC's presence does not establish that a client loads it, and XML can contain scripts. The check uses no API inventory or client annotations.

The request detail API exposes each edition's file and its check. A null check means there is no verified finding or completed directory listing available for that edition. Request markdown lists confirmed absences for requested editions. A file shared by several placements or editions is checked once per checker revision. A failed download can retry on a later refresh after one hour. A verified file with an unsupported ZIP layout waits for a new checker revision. The usual detail cache expiry applies.

## Traffic

A rate limiting rule on the peon.gg zone (Security, WAF, Rate limiting rules) blocks an IP address for 10 seconds once it sends more than 50 requests to `/api/` in 10 seconds. That stops a script hammering the database without touching players: a page reads a handful of answers, most of them cached. Static files are served by Pages and are not counted. The free plan allows this one rule, with a 10 second window and block.

## Moderation

Admin is stored on the account (`users.admin`). `ADMIN_DISCORD_ID` names the owner and makes that account admin when it signs in or connects an app. Add another admin with `UPDATE users SET admin = 1 WHERE id = '<Discord ID>'` using `wrangler d1 execute`; clear a non-owner admin with `admin = 0`. To remove the owner, change or clear `ADMIN_DISCORD_ID` as well. Admins have no daily limit, including actions taken by their key or connected app. Admin controls are on the signed-in site and in the admin tools of an admin's connected MCP app; a key still carries no admin rights.

A request that is solved or pointless stays with its votes: as the admin, choose "Not needed any more" on its page and give the reason. Remove is for a single bad post, and Ban is for a player who spams or cheats.

Every post by a player and every report arrives in the private channel with its link; ideas from the finder are counted there once a week, with a link to each game's board. Signed in as the admin, Remove appears on every request, build and comment; it hides the item. To bring one back: `UPDATE requests SET hidden = 0 WHERE id = <id>` (or `builds`, `comments`) with `wrangler d1 execute`.

Ban beside a post or a claim removes everything that player posted and voted for and stops them signing in again. It cannot be undone. The channel gets their Discord ID: to let them sign in again, with an empty account, run `DELETE FROM bans WHERE user_id = '<Discord ID>'`. A player who deletes their account first takes every request and build that nobody else used with them. Remove reaches the rest. Ban them if they come back and post: their daily limits carry on from before.

When players say a request is not needed any more, the channel hears of the first one and they all wait on the admin's account page. Read the link before accepting: accepting shows the reason and link to everybody. Dismissing keeps the request open, and those players cannot say it again.

Posting needs a Discord account a month old, and each player has a daily limit of every kind of action, in `lib/board.js`; admins are exempt.
