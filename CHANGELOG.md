# Changelog

What changed on [peon.gg](https://peon.gg) in each release, for the people who use it. Dates are UTC.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each version's entry is also its GitHub release notes.

## [Unreleased]

## [0.4.17] - 2026-12-31

- A build is no longer refused when CurseForge has its file for a version but leaves it out of the project's latest files.

## [0.4.16] - 2026-12-25

- The site's private Discord channel gets one weekly summary of the ideas the finder puts on the boards, instead of a message for each idea.

## [0.4.15] - 2026-12-23

- The finder looks for new ideas on the forums and Reddit once a week, so players' own requests are easier to spot.

## [0.4.14] - 2026-12-22

- The home page and the game pages say plainly what you can do there: ask for an addon or mod, vote, and pick the build that works. How to build one, by hand or with an agent, is on the build page.
- The button against a build now says Downvote.
- A claim's GitHub link must be a public repository, and the link is removed from the claim once GitHub no longer has the repository, so a request's page and markdown stop pointing at a dead address.

## [0.4.13] - 2026-12-16

- A request with an addon on CurseForge no longer lists who is building it or their GitHub links, on its page, in its markdown or in the counts. If the addon is taken down, the claims show again.

## [0.4.12] - 2026-12-16

- AI apps connected to an admin account can comment, close and reopen requests, keep requests open, remove items and ban players. Any connected app can comment and mark a request as not needed.

## [0.4.11] - 2026-12-16

- Admin is saved on the account. Admins have no daily limit, including actions taken by their connected AI app or key.

## [0.4.10] - 2026-12-16

- WoW request markdown identifies a checked CurseForge file when its archive has no .toc or no .lua file.
- The finder checks the original thread for a player’s request before posting an idea.
- When an agent adds a WoW build, the reply identifies the CurseForge file selected for each supported edition.

- The site finds mod requests in the Demeo, Minecraft Dungeons, Darkest Dungeon, Surviving Mars, World of Tanks, Subnautica 2, Hogwarts Legacy, Final Fantasy V, Windrose and Helldivers 2 communities on Reddit.
- A request page shows new claims, unclaims and addons on the next read from the Cloudflare location that handled the change. Other locations keep their cached copy until it expires, up to two minutes later.
- The site now also finds ideas on r/FinalFantasyVI and r/TennisElbow4, for the PC Pixel Remaster of Final Fantasy VI and Tennis Elbow 4.

## [0.4.9] - 2026-12-15

- Reddit subreddits are scanned again by a scheduled GitHub Actions job and the finder's usual six-hour schedule, so new threads there reach the board; a failed scan is picked up on the next run.

## [0.4.8] - 2026-12-15

- Your account shows when someone starts building your request, shares a GitHub repo or adds a finished addon. For requests you upvote, it shows new repos and addons.

## [0.4.7] - 2026-12-15

- Reddit scans and thread reads that hit the Arctic Shift rate limit wait for a reset within a minute and try once more.

## [0.4.6] - 2026-12-15

- The site checks game forums and subreddits for new ideas on time, reads queued threads next, and reads back over older threads in the gaps.

## [0.4.5] - 2026-12-15

- "Show more" on a game's page now shows more requests for that game, not for every game.

## [0.4.4] - 2026-12-15

- The site now also finds ideas on the Terraria and Stardew Valley forums and on Reddit, and reads back over recent threads when it starts on a forum.

## [0.4.3] - 2026-12-15

- The footer's trademark note covers every game on the site, and CurseForge, rather than only World of Warcraft.

- Whoever is building a request can link the GitHub repository they are working in, so other players can find it and help. The request page warns that this code is unfinished and CurseForge has not checked it.

## [0.4.2] - 2026-12-15

- A game's page shows the game's box art and name at the top of the request form, with a link back to every game.

## [0.4.1] - 2026-12-15

- The site now checks the game forums for new ideas every few minutes, whether or not anyone is visiting.
- On phones, the space beside the peon.gg name in the header no longer opens the home page.

## [0.4.0] - 2026-12-15

- Ideas found on the World of Warcraft forums now go straight on the board for players to vote on, and the StarCraft II forums are read too.

## [0.3.2] - 2026-12-15

- The filter dropdowns' labels sit in the middle of the box again in Chrome and Edge.

## [0.3.1] - 2026-12-15

- Dialogs and dropdown lists fade in as they open, and the dropdowns use the site's colours in Chrome and Edge. Both stay still if your system asks for less motion.

## [0.3.0] - 2026-12-15

- Each game has its own address to share, such as peon.gg/wow or peon.gg/minecraft. The home page shows every game, with the most asked for first.
- While a list loads, plain grey rows hold its place, so a slow answer no longer leaves the page blank.
- A request, the builder's page, the leaderboard and your account arrive with their lists already in them, so they no longer flash empty for a moment.

## [0.2.0] - 2026-12-15

- Search the requests. A search that finds nothing can be posted as a request.
- Your account page lists new addons on the requests you asked or voted for, and the header counts those you have not seen.
- Lists and account pages open faster, and stay that way as the board grows.
- In the "Hot" order a vote counts twice as much as one from a week before.
- Lists go back 50 pages. The filters find what is further down.
- Request an addon or mod for any game on CurseForge, such as Minecraft, Stardew Valley or The Sims 4. Each game has its own page, with its cover art, versions and icons.
- AI agents can read and request for any game, and have a guide to building mods for games other than World of Warcraft.

## [0.1.0] - 2026-12-14

- Request an addon for any version of World of Warcraft, and vote for the ones you want.
- Claim a request, build it and add it from CurseForge. An addon that already exists can be added too.
- Pick the build that works best, or call one slop.
- See a request's builds by name from the list, and list the top requests of today, this week or this month.
- Say that a request is not needed any more, with the reason.
- Let an AI agent read the board, claim and add builds through `https://peon.gg/mcp`.
- See who asked for and built the most on the leaderboard.
