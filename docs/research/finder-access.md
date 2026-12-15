# How the finder can read Reddit, Steam discussions, CurseForge comments and Discourse forums

Research for cjber/peon.gg#34 (part of #42). Checked 15 Dec 2026, from primary sources only. Where a number comes from a live request rather than a document, it says so. Nothing was posted to any of these sites.

## Answer in brief

| Source | Official way in | Verdict |
| --- | --- | --- |
| Reddit | Data API, app-only OAuth, approval required first | Allowed only after Reddit approves a request; not a sign-up that works the same day. Free tier is 100 queries a minute per client id. |
| Steam Community discussions | None | No API or feed covers discussions. The Subscriber Agreement bans "scripts, bots, macros" against Steam services. Rule out unless the owner accepts a grey area. |
| CurseForge comments | None | The Core API v1 has no comments or reviews endpoint. Ruled out through the API. |
| Discourse forums | Public JSON, no key | Works today for Blizzard's forum. Limits are per IP. Each publisher's own terms still apply and were not reviewed per game. |

## Reddit

### What governs it

- Data API Terms (last revised 20 July 2026): https://redditinc.com/policies/data-api-terms
- Responsible Builder Policy: https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy
- Data API wiki (rules, limits): https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki
- Accessing Reddit data: https://support.reddithelp.com/hc/en-us/articles/14945211791892-Developer-Platform-Accessing-Reddit-Data
- OAuth2 (app types, tokens): https://github.com/reddit-archive/reddit/wiki/OAuth2

### Approval comes first

- "Approval is required: You must request access and get explicit approval before accessing any Reddit data through our API, and you must agree to comply with all applicable terms." (Responsible Builder Policy)
- Non-commercial access: "To use Reddit's Data API for non-commercial purposes, you need to sign-up here." That links to the ticket form https://support.reddithelp.com/hc/en-us/requests/new?ticket_form_id=14868593862164 ("Data Access Request"; asks for an email and "Which role best describes your reason for requesting data access?", with attachments). The policy page does not list approval criteria: "our team will be in touch if your proposal fits our criteria."
- Commercial use needs "explicit written approval" and a contract, via a separate form (the "contact us here" link in the same policy).
- The policy also says developers should build with Reddit's own Developer Platform (Devvit) and "If your use case is not supported by Devvit, file a ticket". A server that reads subreddits for an outside site is not a Devvit use case, so it takes the ticket route.

### Commercial or not

- "We consider commercial purposes to include any use of our services by a business or on behalf of a business or as part of a monetized product or service." (Accessing Reddit data page)
- peon.gg's footer links to Ko-fi (public/index.html and public/privacy/index.html in the repo). Whether a donation link makes the site a "monetized product" is Reddit's call, not settled by any document. The request form should state it plainly. See Open questions.
- The Data API Terms (3.2) also bar anyone from deriving revenues from the Data APIs "whether for direct commercial or monetary gain unless there is express written approval from Reddit".

### App type and OAuth for a server

- App types: web app ("Runs as part of a web service on a server you control. Can keep a secret."), installed app (no secret), script app (own hardware, only your own account). Source: OAuth2 wiki above.
- A server that reads public listings and acts for no user uses a confidential client (web app or script) with the app-only `client_credentials` grant. Installed apps are not eligible for it.
- Token endpoint: `https://www.reddit.com/api/v1/access_token`. Tokens last one hour and app-only requests never get a refresh token. Calls go to `https://oauth.reddit.com`, not www.reddit.com. (OAuth2 wiki)
- Self-service app creation at reddit.com/prefs/apps was not verified: the Responsible Builder Policy says apps must "register" at https://developers.reddit.com/app-registration for a profile label, and does not say how the client id is issued. The owner should expect the approval email to say.

### Free tier and rules that bind a reader

From the Data API wiki:
- "Clients must authenticate with a registered OAuth token. We can and will freely throttle or block unidentified Data API users."
- "The limit is: 100 queries per minute (QPM) per OAuth client id", averaged over a window (currently 10 minutes). Headers X-Ratelimit-Used, -Remaining and -Reset report it.
- "Traffic not using OAuth or login credentials will be blocked."
- User-Agent must be unique and descriptive: `<platform>:<app ID>:<version string> (by /u/<reddit username>)`. "NEVER lie about your User-Agent." The Data API Terms (2.8) add that the user agent and OAuth identity must not be masked.
- Deleted content must be deleted: "You must remove any user content in your possession that has been deleted from Reddit", with a recommendation to purge stored content "within 48 hours". Retention of deleted content, even anonymised, "is a violation".

From the Data API Terms:
- 2.4: user content may be copied and displayed "solely as necessary to develop, deploy, distribute, and run your App"; no use "for training a machine learning or AI model". Reading a thread with a model to decide whether it holds an idea is not training, but the request should say the model only reads and does not learn.
- 3.2: "use or retain any User Content, Materials, or data accessed through the Data APIs beyond your approved use case, and you must immediately delete any data not required for it."
- 4.2: attribution as the developer documentation requires; the Reddit wordmark only as "<name> for Reddit".
- 6: on termination, delete cached or stored content "including any data or models that were derived from User Content".
- 3.1: Reddit "reserves the right to charge fees for future use", and 5.2 lets it change or end the API at any time.

### Scraping instead of the API

- https://www.reddit.com/robots.txt is `User-agent: *` then `Disallow: /`, pointing at the Public Content Policy.
- The Data API Terms apply to Materials "you access from our Services, whether using the Data APIs or not". The .json and .rss routes are therefore not a loophole.
- Live check from this machine (one request, `/r/wow/new.json?limit=1`, honest user agent, no OAuth): HTTP 403 from Reddit's edge. This machine is not a Cloudflare Worker, so it does not prove what a Worker would get, but it matches the wiki's "will be blocked".

### What a Cloudflare Worker can call

- Any HTTPS host, so `oauth.reddit.com` and the token host are reachable. The repo already sets `global_fetch_strictly_public` (wrangler.jsonc), which only limits calls to our own zone.
- Budget: one token request plus one listing per run; the token (one hour) can sit in `OAUTH_KV`. Workers' subrequest limit is 50 per request on the free plan, 10,000 on paid (https://developers.cloudflare.com/workers/platform/limits/index.md). 100 QPM is far above what a scan of a few subreddits per game needs, so rate is not the constraint, approval is.
- Pages has no timer (AGENTS.md), so the existing "one step when /api/board is read" design carries over; Workers' own Cron Triggers (5 per account on free, same limits page) are not available to this Pages project.

### Verdict

Possible, not automatic. It needs an approved request before a single call, a registered OAuth client, a deletion path for removed posts, and attribution. Auto-posting ideas with no admin review means a post removed on Reddit must also disappear from the board, which the finder must store thread ids to support.

## Steam Community discussions

- Steam Web API Terms of Use (July 2010): https://steamcommunity.com/dev/apiterms
- Steamworks Web API overview: https://partner.steamgames.com/doc/webapi_overview
- Steam news interface: https://partner.steamgames.com/doc/webapi/ISteamNews
- Steam Subscriber Agreement: https://store.steampowered.com/subscriber_agreement/
- robots.txt: https://steamcommunity.com/robots.txt

Findings:
- No official API or feed for community discussions. The only news interface is `ISteamNews/GetNewsForApp` (https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/), which returns the developer's news posts for an app, not player threads. The Steamworks overview lists no discussions interface.
- One fetch of https://steamcommunity.com/app/570/discussions/ returned HTTP 200 and 15 topics in HTML, and its head has no RSS or Atom link. So there is no feed to read, only page scraping.
- The Web API terms cover only the Web API: free, a personal key kept confidential, "limited to one hundred thousand (100,000) calls to the Steam Web API per day", and Steam Data may be shown to end users "for their personal use". They give no right to scrape the website.
- Subscriber Agreement, section on Automation: "You may not use any form of scripts, bots, macros, or other non-human-controlled systems ("Automation") to interact with Content and Services on Steam in any manner, including but not limited to:" followed by account creation, faked gameplay statistics, earning rewards without genuine input and automated peer review. The list is about abuse, but the lead sentence is broad and an automated reader of Steam Community is "non-human-controlled" access to a Steam service.
- robots.txt disallows only /actions/, /linkfilter/, /tradeoffer/, /trade/ and /email/. Discussion pages are not blocked, but robots.txt is not permission.

Verdict: rule out. There is nothing sanctioned to read, and the page route sits against the Subscriber Agreement's Automation clause. If the owner wants Steam anyway, it is a scraper with no official support, and Valve can block it without notice. Nothing needs signing up for.

## CurseForge comments

- Core API docs: https://docs.curseforge.com/rest-api/
- API key (the docs say a key "can be generated in the CurseForge for Studios developer console"; third parties "click here to apply for a key" via https://forms.monday.com/forms/dce5ccb7afda9a1c21dab1a1aa1d84eb?r=use1)

Findings:
- Endpoint groups in the v1 docs: Games, Categories, Mods (search, get, bulk get, featured, description), Files (get, list, changelog, download-url), Fingerprints, Minecraft. None returns comments, discussions or reviews. The Mod object carries only `rating` ("The mod's Rating") and `thumbsUpCount`.
- Live check with the repository's existing key on mod 1796337: `GET /v1/mods/1796337` returned 200, `/v1/mods/1796337/comments` and `/v1/mods/1796337/reviews` returned 404.
- The documented rate limit: none stated beyond paging ("The maximum page size is 50 results per page and capped at 10000 total results").
- Terms visible in the docs are the CurseForge for Studios Terms of Use, which license use "solely for the purpose of integrating in-game UGC support for Developer's game". The separate third-party API terms page I tried (https://support.curseforge.com/en/support/solutions/articles/9000207282-curseforge-3rd-party-api-terms-and-conditions) returned a 404, so those terms were not read. peon.gg already uses a key for game and mod data (AGENTS.md).

Verdict: ruled out through the API. Comments exist only on curseforge.com pages. https://www.curseforge.com/robots.txt answered 403 to a plain request, so its crawl rules were not read, and scraping its pages is outside the API terms the owner agreed to. Replace this source with something CurseForge does expose: a project's own issue tracker or source link (`links.issuesUrl`, `links.sourceUrl` in the Mod object) or the Discourse and Reddit sources above.

## Discourse forums

- Rate limits: https://meta.discourse.org/t/rate-limits-and-throttling/78612
- API reference (OpenAPI): https://docs.discourse.org/openapi.json
- Blizzard's forum rules: https://us.forums.blizzard.com/robots.txt

Findings:
- Reading is public and needs no key. The reference lists `/latest.json`, `/top.json`, `/categories.json`, `/c/{slug}/{id}.json`, `/t/{id}.json`, `/posts.json` and `/search.json`. The finder already reads `/c/<id>.json?order=created` and `/t/<id>.json` anonymously (lib/finder.js).
- Live check, one request: `/en/wow/c/35.json?order=created` returned HTTP 301 to `/en/wow/c/guides/ui-macro/35.json?order=created`, then 200 with 30 topics (title, created_at, posts_count, views, tags, excerpt). A client must follow redirects or use the slug path.
- Default limits, per IP: 200 requests a minute and 50 per ten seconds (`DISCOURSE_MAX_REQS_PER_IP_PER_MINUTE`, `..._PER_10_SECONDS`); over the limit the server answers 429 and clients "should respect it and slow down". Admins can change them, and hosted free, starter, pro and business plans cannot. Limits are per site and per IP, and a Worker's requests leave from Cloudflare addresses we do not control, so the exact headroom on a given forum is unverified.
- Blizzard's robots.txt blocks `/search`, `/t/*/*.rss`, `/c/*.rss`, `/admin/`, `/session` and `api_key` URLs; the JSON listing and topic routes are not blocked. Blizzard's own terms of use were not reviewed here.
- Which of the 37 games on peon.gg run Discourse was not checked. A forum is Discourse when its responses carry `x-discourse-route`, as Blizzard's do. Other forum software (XenForo, Vanilla and similar) needs its own check and may have no public JSON.

Verdict: usable now with no sign-up, within polite limits (a few requests a minute per forum) and each publisher's terms.

## What the owner must sign up for

1. Reddit: a Data Access Request through the ticket form above, describing the finder, naming it non-commercial (and disclosing the Ko-fi link), and asking for app-only read access; then a registered OAuth client (id and secret) stored as Pages secrets.
2. Steam: nothing, because the source is ruled out.
3. CurseForge: nothing for this purpose. The existing API key stays as is.
4. Discourse: nothing, except that each non-Blizzard forum's terms need a read once the games are chosen.

## Open questions

- Does the Ko-fi link make peon.gg "a monetized product" to Reddit? Ask in the request rather than guess. If the answer is commercial, Reddit wants a contract and the source is likely not worth it.
- Reddit's deletion rule means found ideas need a recheck that the source thread still exists, and removal when it does not. The finder's `ideas` table would need the thread id and a periodic check.
- Which games on the list have a Discourse forum, and which have a subreddit worth reading. This map issue's later tickets can use this note for the access side only.
