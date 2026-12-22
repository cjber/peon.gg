// peon.gg in a real browser, over the real functions and database.
import { createHash } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { test as base, expect } from "@playwright/test";

import { APP, HOSTILE, PLAYERS } from "./seed.js";

// Every test fails on an uncaught error, a blocked script or style, or a missing file.
const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => message.type() === "error" && errors.push(`${message.text()} ${message.location().url}`));
    await page.route("https://media.forgecdn.net/**", (route) => route.fulfill({ path: new URL("../public/icons/136243.webp", import.meta.url).pathname }));
    await use(page);
    expect(errors).toEqual([]);
  },
});

const signIn = (page, { token }, baseURL) =>
  page.context().addCookies([{ name: "__Host-session", value: token, url: baseURL, secure: true, httpOnly: true, sameSite: "Lax" }]);
const accessibilityFailures = async (page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(" "))]);
};

const PATHS = ["/", "/wow", "/requests/1", "/build/", "/leaderboard/", "/account/", "/privacy/"];
const VERIFIER = "v".repeat(64);
const authorize = (baseURL, client = APP) =>
  `/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: `${baseURL}/leaderboard/`,
    code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${baseURL}/mcp`,
  })}`;
const fits = async (page) => {
  expect(await accessibilityFailures(page)).toEqual([]);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect([width, await page.evaluate(() => document.documentElement.scrollWidth - document.body.offsetWidth)]).toEqual([width, 0]);
  }
};
const requestRow = (page, title) => page.locator("#requests tr", { hasText: title });

test("a visitor reads the board and a request, and is asked to sign in to vote", async ({ page }) => {
  await page.goto("/wow");
  await expect(page.locator("#requests tr")).toHaveCount(20);
  await expect(page.locator("#requests tr").first()).toContainText("Mail subject from the item");
  await expect(page.locator("#village a")).toHaveText(["Warn me before my buffs run outBeing built", "Bob", "Example Mail"]);
  await page.locator("#requests .vote").first().click();
  await expect(page.getByRole("dialog")).toContainText("Sign in with Discord to vote");
  await page.getByRole("button", { name: "Cancel" }).click();
  await requestRow(page, "Mail subject").getByRole("link", { name: "Mail subject from the item" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mail subject from the item");
  await expect(page.locator("#builds")).toContainText("Example Mail");
  await expect(page.locator("#builds")).toContainText("12,840 downloads");
  await expect(page.locator("#prompt")).toContainText("/requests/1.md");
});

test("what a player typed is shown as text", async ({ page }) => {
  await page.goto("/wow");
  await expect(requestRow(page, "loot")).toContainText(HOSTILE);
  await page.goto("/requests/3");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOSTILE);
  await expect(page).toHaveTitle(`${HOSTILE}, an addon request on peon.gg`);
});

test("a player posts a request and keeps it after a reload", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.ann, baseURL);
  await page.goto("/wow");
  await page.locator("#ask [name=title]").fill("Low ammo warning");
  await page.locator("#ask button").click();
  await page.locator("#post-form [name=now]").fill("I run out in the middle of a dungeon.");
  await page.locator("#post-form [name=want]").fill("A warning at 200 arrows.");
  await page.getByRole("checkbox", { name: "Classic Era" }).check();
  await page.locator("#post-submit").click();
  await expect(page).toHaveURL(/\/requests\/\d+$/);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Low ammo warning");
  await expect(page.locator("#request-body")).toHaveText("What happens now: I run out in the middle of a dungeon. What it should do: A warning at 200 arrows.");
  await expect(page.locator("#request-versions")).toHaveText(/^For World of Warcraft:\s+Forever,\s+Classic Era$/);
  await expect(page.locator("#vote")).toContainText("1");
  await page.getByRole("button", { name: "Remove this request" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page).toHaveURL("/wow");
  await expect(requestRow(page, "Mail subject")).toBeVisible();
  await expect(requestRow(page, "Low ammo warning")).toHaveCount(0);
});

test("a player marks their request as not needed, and opens it again", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto("/requests/4");
  await page.getByRole("button", { name: "Not needed any more" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Why?").fill("Blizzard added it in a patch.");
  await dialog.getByLabel("Link to more about it").fill("https://us.forums.blizzard.com/en/wow/t/1");
  expect(await accessibilityFailures(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Mark as not needed" }).click();
  await expect(page.locator("#need")).toContainText("Blizzard added it in a patch.");
  await expect(page.locator("#need")).toBeFocused();
  await expect(page.locator("#need").getByRole("link")).toHaveAttribute("href", "https://us.forums.blizzard.com/en/wow/t/1");
  await expect(page.locator("#claim")).toBeHidden();
  await expect(page.locator("#build-form")).toBeHidden();
  await fits(page);
  await page.goto("/wow");
  await expect(requestRow(page, "Mail subject")).toBeVisible();
  await expect(requestRow(page, "Show which of my alts")).toHaveCount(0);
  await page.getByLabel("Progress").selectOption("Not needed");
  await expect(requestRow(page, "Show which of my alts")).toContainText("Not needed");

  await page.goto("/requests/4");
  await page.getByRole("button", { name: "Open again" }).click();
  await expect(page.locator("#need")).toBeHidden();
  await expect(page.locator("#claim")).toBeVisible();
});

test("players say a request is not needed, and the admin accepts it", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto("/requests/5");
  const say = async (reason) => {
    await page.getByRole("button", { name: "Not needed any more" }).click();
    await page.getByRole("dialog").getByLabel("Why?").fill(reason);
    await page.getByRole("dialog").getByRole("button", { name: "Mark as not needed" }).click();
  };
  await say("The game does this.");
  await expect(page.locator("#need")).toContainText("1 player says this is not needed any more");
  await expect(page.locator("#need")).toBeFocused();
  await fits(page);
  await page.getByRole("button", { name: "Take yours back" }).click();
  await expect(page.locator("#need")).toBeHidden();
  await say("The game does this now.");
  await expect(page.locator("#need")).toBeVisible();
  await page.goto("/account/");
  await expect(page.locator("#mine")).toBeVisible();
  await expect(page.locator("#unneeded-panel")).toBeHidden();

  await signIn(page, PLAYERS.admin, baseURL);
  await page.goto("/account/");
  await expect(page.locator("#unneeded li")).toContainText("The game does this now.");
  await fits(page);
  await page.getByRole("button", { name: "Accept: Warn me before my buffs run out" }).click();
  await expect(page.getByRole("dialog").getByLabel("Why?")).toHaveValue("The game does this now.");
  await page.getByRole("dialog").getByRole("button", { name: "Mark as not needed" }).click();
  await expect(page.locator("#no-unneeded")).toBeVisible();
  await page.goto("/requests/5");
  await expect(page.locator("#need")).toContainText("The game does this now.");
  await page.getByRole("button", { name: "Open again" }).click();
  await expect(page.locator("#need")).toBeHidden();
});

test("the admin bans a player from their comment", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.admin, baseURL);
  await page.goto("/requests/5");
  await expect(page.locator("#comments")).toContainText("Buy gold here");
  await fits(page);
  await page.locator("#comments").getByRole("button", { name: "Ban Spammer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ban Spammer" }).click();
  await expect(page.locator("#comments")).not.toContainText("Buy gold here");
});

test("a visitor reads more requests and earlier comments", async ({ page }) => {
  await page.goto("/wow");
  const more = page.getByRole("button", { name: "Show more requests" });
  const read = page.waitForRequest((request) => request.url().includes("/api/requests"));
  await more.click();
  expect(new URL((await read).url()).searchParams.get("game")).toBe("1");
  await expect(page.locator("#requests tr")).toHaveCount(30);
  await expect(page.locator("#requests tr").nth(20).getByRole("link").first()).toBeFocused();
  await expect(more).toBeHidden();
  await page.getByText("New", { exact: true }).click();
  await expect(page.locator("#requests tr")).toHaveCount(20);
  await expect(more).toBeVisible();

  await page.goto("/requests/3");
  await expect(page.locator("#comments li")).toHaveCount(50);
  await page.getByRole("button", { name: "Show earlier comments" }).click();
  await expect(page.locator("#comments li")).toHaveCount(60);
  await expect(page.locator("#comments .written").first()).toHaveText("Comment 1");
  await expect(page.locator("#comments-title")).toBeFocused();
});

test("a visitor sees only the requests for their version of the game", async ({ page }) => {
  await page.goto("/wow");
  await page.getByLabel("Game version").selectOption("Retail");
  await expect(page.locator("#requests tr")).toHaveCount(1);
  await expect(requestRow(page, "Mail subject").getByRole("img", { name: "Forever" })).toBeVisible();
  await expect(requestRow(page, "Mail subject").getByRole("img", { name: "Retail" })).toBeVisible();
  await page.getByLabel("Game version").selectOption("Classic Era");
  await expect(page.locator("#no-requests")).toHaveText("Nobody has asked for a Classic Era addon yet.");
});

test("a game's page has its own address, its requests and a form for its mods", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Minecraft 1 request" }).first().click();
  await expect(page).toHaveURL("/minecraft");
  await expect(page).toHaveTitle("peon.gg: request a Minecraft mod");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/minecraft$/);
  for (const meta of ['meta[name="description"]', 'meta[property="og:description"]'])
    await expect(page.locator(meta)).toHaveAttribute("content", /^Ask for a Minecraft mod, .* and download what gets built\.$/);
  await expect(page.getByRole("heading", { name: "Minecraft requests" })).toBeVisible();
  await expect(page.locator("#requests tr")).toHaveCount(1);
  await expect(requestRow(page, "Sort my chests")).toContainText("1.21");
  await page.getByLabel("Game version").selectOption("26.4");
  await expect(page.locator("#no-requests")).toHaveText("Nobody has asked for a 26.4 mod yet.");
  await page.locator("#ask [name=title]").fill("Show my coordinates");
  await page.locator("#ask button").click();
  await expect(page.locator("#post-heading")).toHaveText("Request a mod");
  await expect(page.getByRole("checkbox", { name: "26.4" })).toBeChecked();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/stardewvalley");
  await expect(page.locator("#no-requests")).toBeVisible();
  await expect(page.getByLabel("Game version")).toBeHidden();
  await page.locator("#ask [name=title]").fill("Sort the chests");
  await page.locator("#ask button").click();
  await expect(page.locator("#versions-field")).toBeHidden();
});

test("the home page shows every game, the most asked for first, and finds one by name", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#top-games .tile-name")).toHaveText(["World of Warcraft", "Minecraft"]);
  await expect(page.locator("#all-games a", { hasText: "Stardew Valley" })).toContainText("Be the first to ask");
  const find = page.getByLabel("Find a game");
  await find.fill("stardew");
  await expect(page.locator("#all-games a:visible")).toHaveCount(1);
  await expect(page.locator("#top-panel")).toBeHidden();
  await find.fill("no such game");
  await expect(page.locator("#no-games")).toBeVisible();
  await find.fill("");
  await expect(page.locator("#top-panel")).toBeVisible();
  await page.locator("#top-games a").first().click();
  await expect(page).toHaveURL("/wow");
});

test("the most asked for games fill one row on a wide screen and scroll on a phone", async ({ page }) => {
  await page.route("**/api/games", (route) => route.fulfill({ json: { games: [1, 64, 65, 335, 423, 424, 431, 432, 454, 455].map((id, n) => [id, 20 - n]) } }));
  await page.goto("/");
  const tiles = page.locator("#top-games li");
  await expect(tiles.first()).toBeVisible();
  for (const width of [1440, 1280, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    const rows = () => tiles.evaluateAll((items) => new Set(items.filter((item) => !item.hidden).map((item) => item.getBoundingClientRect().top)).size);
    await expect.poll(rows, { message: `one row at ${width}` }).toBe(1);
    expect(await tiles.filter({ visible: true }).count(), `a full row at ${width}`).toBeGreaterThan(2);
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(tiles.filter({ visible: true })).toHaveCount(10);
  expect(await page.locator("#top-games").evaluate((row) => row.scrollWidth > row.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.body.offsetWidth)).toBe(0);
});

test("a visitor finds the requests nobody is building", async ({ page }) => {
  await page.goto("/wow");
  const row = requestRow(page, "Mail subject");
  await expect(row.getByRole("button", { name: "1 build for Mail subject" })).toBeVisible();
  await expect(requestRow(page, "Keep my action bars")).toContainText("Unclaimed");
  await page.getByLabel("Game version").selectOption("Forever");
  const progress = page.getByLabel("Progress");
  await progress.selectOption("Unclaimed");
  await expect(page.locator("#requests tr")).toHaveCount(3);
  await progress.selectOption("Being built");
  await expect(page.locator("#requests tr")).toHaveCount(1);
  await page.getByLabel("Game version").selectOption("Classic Era");
  await expect(page.locator("#no-requests")).toHaveText("No requests match.");
});

test("a search narrows the requests, and one that finds nothing starts a request", async ({ page }) => {
  await page.goto("/wow");
  await expect(page.locator("#requests tr")).toHaveCount(20);
  const search = page.getByRole("searchbox", { name: "Search the requests" });
  await search.fill("buffs WARN");
  await expect(page.locator("#requests tr")).toHaveCount(1);
  await expect(page.locator("#requests")).toContainText("Warn me before my buffs run out");
  await search.fill("a <b>fishing</b> log");
  await page.getByRole("button", { name: 'Request "a <b>fishing</b> log"' }).click();
  await expect(page.getByRole("dialog").getByLabel("What should it do?")).toHaveValue("a <b>fishing</b> log");
  await page.getByRole("button", { name: "Cancel" }).click();
  await search.fill("");
  await expect(page.locator("#requests tr")).toHaveCount(20);
});

test("the header counts the request updates a player has not seen, until their account page has shown them", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.cat, baseURL);
  const account = page.locator(".site-nav a[href='/account/']");
  for (const path of ["/", "/build/", "/leaderboard/", "/requests/2"]) {
    await page.goto(path);
    await expect(account).toHaveText("1 new update, Account");
  }
  expect(await accessibilityFailures(page)).toEqual([]);
  const seen = page.waitForResponse((response) => response.url().endsWith("/api/me/news"));
  await account.click();
  await expect(page.locator("#news li")).toHaveCount(1);
  await expect(page.locator("#news")).toContainText("You voted for Mail subject from the item");
  await expect(page.locator("#news a")).toContainText("Example Mail is on CurseForge");
  await expect(page.locator("#news a")).toHaveAttribute("href", "/requests/1");
  expect((await seen).ok()).toBe(true);
  await page.goto("/requests/2");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Keep my action bars when I change spec");
  await expect(account).toHaveText("Account");
  await page.goto("/account/");
  await expect(page.locator("#news li")).toHaveCount(1);
});

test("the top requests can be those voted for since a chosen time", async ({ page }) => {
  await page.goto("/wow");
  const period = page.getByLabel("Votes from");
  const rows = page.locator("#requests tr");
  await expect(rows).toHaveCount(20);
  await expect(period).toBeHidden();
  const order = page.locator("#order");
  for (const width of [1440, 1180, 1100, 768, 650, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.getByText("Hot", { exact: true }).click();
    const list = await page.locator("table.requests").boundingBox();
    const before = await order.boundingBox();
    await page.getByText("Top", { exact: true }).click();
    const after = await order.boundingBox();
    expect(after.x + after.width, `the right of the order at ${width}`).toBeCloseTo(before.x + before.width, 0);
    expect((await page.locator("table.requests").boundingBox()).y, `the top of the list at ${width}`).toBe(list.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `no sideways scroll at ${width}`).toBeLessThanOrEqual(width);
  }
  await period.selectOption("This week");
  await expect(rows).toHaveCount(1);
  await page.getByText("New", { exact: true }).click();
  await expect(rows).toHaveCount(20);
  await expect(period).toBeHidden();
});

test("a press on a request shows its builds, and its links still open", async ({ page }) => {
  await page.goto("/wow");
  const row = requestRow(page, "Mail subject");
  const button = row.getByRole("button", { name: "1 build" });
  const builds = page.locator(".row-builds");
  const build = builds.getByRole("link", { name: "Example Mail" });
  await row.locator(".facts").click({ position: { x: 2, y: 2 } });
  await expect(builds).toContainText("1 pick · 12,840 downloads");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Show more requests" }).click();
  await expect(page.locator("#requests tr")).toHaveCount(31);
  await expect(build).toBeVisible();
  await button.press("Enter");
  await expect(builds).toHaveCount(0);
  await button.click();
  await row.locator(".facts").selectText();
  await row.locator(".facts").dispatchEvent("click");
  await expect(builds).toHaveCount(1);
  await button.press("Enter");
  await expect(builds).toHaveCount(0);
  await row.getByRole("button", { name: "Vote: Mail subject" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await requestRow(page, "Keep my action bars").locator(".facts").click();
  await expect(builds).toHaveCount(0);
  await button.click();
  await fits(page);
  await builds.locator("li").click({ position: { x: 5, y: 5 } });
  await expect(page).toHaveURL(/\/requests\/1#build-1$/);
  await expect(page.locator("#build-1")).toBeInViewport();
  await page.goBack();
  await row.getByRole("link", { name: "Mail subject" }).click();
  await expect(page).toHaveURL(/\/requests\/1$/);
});

test("a request with many builds shows the first three until asked", async ({ page }) => {
  // The page arrives with the request's answer in it.
  await page.route(
    (url) => url.pathname === "/requests/1",
    async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const [, sent] = html.match(/data-api="\/api\/requests\/1">(.*?)<\/script>/s);
      const answer = JSON.parse(sent);
      const builds = [1, 2, 3, 4, 5].map((id) => ({ ...answer.builds[0], id, name: `Example Mail ${id}` }));
      await route.fulfill({ response, body: html.replace(sent, () => JSON.stringify({ ...answer, builds }).replaceAll("<", "\\u003c")) });
    },
  );
  const cards = page.locator("#builds > li:visible");
  await page.goto("/requests/1");
  await expect(cards).toHaveCount(3);
  await page.getByRole("button", { name: "Show 2 more builds" }).click();
  await expect(cards).toHaveCount(5);
  await expect(page.getByRole("link", { name: "Example Mail 4", exact: true })).toBeFocused();
  await page.goto("/");
  await page.goto("/requests/1#build-5");
  await expect(cards).toHaveCount(5);
  await expect(page.locator("#build-5")).toBeInViewport();
});

test("a vote stays on the request when the order changes", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.ann, baseURL);
  await page.goto("/wow");
  const vote = requestRow(page, "Keep my action bars").getByRole("button");
  // A press while the one before it is being saved does nothing.
  const saved = page.waitForResponse((answer) => answer.url().endsWith("/vote"));
  await vote.click();
  await saved;
  const listed = page.waitForResponse((answer) => answer.url().includes("order=top"));
  await page.getByText("Top", { exact: true }).click();
  await listed;
  await expect(vote).toContainText("1");
  await expect(vote).toHaveAttribute("aria-pressed", "true");
  await vote.click();
  await expect(vote).toContainText("0");
});

test("rows are one height and controls on a line are another, at every width", async ({ page }) => {
  await page.goto("/wow");
  await expect(page.locator("#requests tr")).toHaveCount(20);
  await page
    .locator("#requests .version")
    .first()
    .evaluate((image) => image.decode());
  const boxes = (selector) => page.locator(selector).evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  for (const width of [1440, 1100, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const rows = (await boxes("#requests tr")).map(({ height }) => height);
    expect(Math.max(...rows) - Math.min(...rows), `row heights at ${width}`).toBeLessThanOrEqual(1);
    await expect(page.getByText("Unclaimed", { exact: true }).last(), `the progress at ${width}`).toBeVisible();
    const title = await requestRow(page, "Show which of my alts").locator(".ask").boundingBox();
    expect(title.width, `the title at ${width}`).toBeGreaterThan(150);
    expect((await boxes("#version, #progress, #order, #ask input, #ask button")).map(({ height }) => height)).toEqual([40, 40, 40, 40, 40]);
    const [version, progress] = await boxes("#version, #progress");
    expect(version.top, `the lists side by side at ${width}`).toBe(progress.top);
  }
});

test("the leaderboard shows who earned points", async ({ page }) => {
  await page.goto("/wow");
  await expect(page.locator("#best-requests")).toContainText("Ann");
  await page.getByRole("navigation").getByRole("link", { name: "Leaderboard" }).click();
  await expect(page.locator("#requests")).toContainText("Mail subject from the item");
  await expect(page.locator("#builds")).toContainText("Example Author");
  await expect(page.locator("#builds")).toContainText("Friendly");
  await page.getByText("All time").click();
  await page.setViewportSize({ width: 390, height: 800 });
  const name = await page.locator("#requests").getByText("Ann", { exact: true }).boundingBox();
  expect(name.width).toBeGreaterThan(100);
});

test("a player votes, claims and comments", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.ann, baseURL);
  await page.goto("/requests/4");
  const vote = page.locator("#vote").getByRole("button");
  await vote.click();
  await expect(vote).toHaveAttribute("aria-pressed", "true");
  await page.locator("#claim").click();
  await expect(page.locator("#builders")).toContainText("Ann");
  await expect(page.locator("#repo-note")).toBeHidden();
  // A real public repository: the claim is checked against GitHub when the link is saved.
  await page.locator("#claim-repo").fill("https://github.com/cjber/peon.gg.git");
  await page.getByRole("button", { name: "Save the link" }).click();
  await expect(page.locator("#builders").getByRole("link", { name: "cjber/peon.gg" })).toHaveAttribute("href", "https://github.com/cjber/peon.gg");
  await expect(page.locator("#repo-note")).toBeVisible();
  await page.locator("#comment-form [name=body]").fill("I would use this daily.");
  await page.locator("#comment-form button").click();
  await expect(page.locator("#comments")).toContainText("I would use this daily.");
  await page.reload();
  await expect(vote).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#builders")).toContainText("Ann");
  await page.getByRole("button", { name: "Report this request" }).click();
  await page.getByLabel("What is wrong with it?").fill("It is in here twice.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("dialog")).toContainText("Report sent");
  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto("/account/");
  const updates = page.locator('#news a[href="/requests/4"]');
  await expect(updates).toHaveCount(2);
  await expect(updates.first()).toContainText("Ann shared a GitHub repo");
  await expect(updates.last()).toContainText("Ann started building");
});

test("only a signed-in player gets the form for adding an addon, so a pasted link is not lost", async ({ page, baseURL }) => {
  await page.goto("/requests/4");
  await expect(page.locator("#build-sign-in")).toBeVisible();
  await expect(page.locator("#build-form")).toBeHidden();
  await signIn(page, PLAYERS.ann, baseURL);
  await page.reload();
  await expect(page.getByLabel("Know an addon that does this?")).toBeVisible();
  await expect(page.locator("#build-sign-in")).toBeHidden();
});

test("a player downvotes a build, which takes back their pick", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.ann, baseURL);
  await page.goto("/requests/1");
  const pick = page.getByRole("button", { name: "Pick: Example Mail" });
  const slop = page.getByRole("button", { name: "Downvote: Example Mail" });
  await expect(pick).toHaveAttribute("aria-pressed", "true");
  const saved = page.waitForResponse((response) => response.url().endsWith("/slop"));
  await slop.click();
  await expect(slop).toHaveAttribute("aria-pressed", "true");
  await expect(pick).toHaveAttribute("aria-pressed", "false");
  await saved;
  await page.reload();
  await expect(slop).toHaveText(/^1/);
  await expect(pick).toHaveText(/^0/);
});

test("a press on Downvote waits until the pick is saved", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto("/requests/1");
  const pick = page.getByRole("button", { name: "Pick: Example Mail" });
  const slop = page.getByRole("button", { name: "Downvote: Example Mail" });
  let answer;
  const held = new Promise((resolve) => {
    answer = resolve;
  });
  await page.route("**/pick", async (route) => {
    await held;
    await route.continue();
  });
  const saved = page.waitForResponse((response) => response.url().endsWith("/pick"));
  await pick.click();
  await slop.click();
  await expect(pick).toHaveAttribute("aria-pressed", "true");
  await expect(slop).toHaveAttribute("aria-pressed", "false");
  answer();
  expect((await saved).ok()).toBe(true);
});

test("a player sees what is theirs, signs out and is asked to sign in", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto("/account/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bob");
  await expect(page.locator("#account")).toHaveText("Signed in with Discord.");
  await expect(page.locator("#requests li")).toHaveCount(2);
  await expect(page.locator("#requests")).toContainText(HOSTILE);
  await expect(page.locator("#claims")).toContainText("Warn me before my buffs run out");
  await expect(page.locator("#builds")).toContainText("1 pick");
  await expect(page.locator("#points li")).toHaveCount(1);
  expect(await accessibilityFailures(page)).toEqual([]);
  await page.getByRole("heading", { level: 1 }).evaluate((name) => (name.textContent = "W".repeat(32)));
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect([width, await page.evaluate(() => document.documentElement.scrollWidth - document.body.offsetWidth)]).toEqual([width, 0]);
  }
  // The server is told nothing, so the other tests keep this session.
  await page.route("**/api/logout", (route) => route.fulfill({ status: 204 }));
  await page.context().clearCookies();
  const signedOut = page.waitForRequest("**/api/logout");
  await page.getByRole("button", { name: "Sign out" }).click();
  expect((await signedOut).method()).toBe("POST");
  await expect(page.getByRole("link", { name: "Sign in with Discord" })).toBeVisible();
  await expect(page.locator("#mine")).toBeHidden();
});

test("the account page says what to do when it cannot load", async ({ page }) => {
  await page.route("**/account/account.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/account/");
  await expect(page.getByText("reload the page")).toBeVisible();
});

test("a player who deletes their account is told it is gone", async ({ page, baseURL }) => {
  await signIn(page, PLAYERS.bob, baseURL);
  await page.setViewportSize({ width: 390, height: 600 });
  await page.route("**/api/me", (route) => (route.request().method() === "DELETE" ? route.fulfill({ json: {} }) : route.continue()));
  await page.goto("/account/");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText("Your account has been deleted.")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Account");
});

test("the build page lists what nobody is building", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Build an addon" }).click();
  await expect(page.locator("#unclaimed li")).toHaveCount(8);
  await page.setViewportSize({ width: 390, height: 844 });
  const cut = await page
    .locator("#unclaimed b")
    .first()
    .evaluate((title) => {
      title.textContent = "Show which of my alts can still use a lockout this week and tell me who is already saved x";
      return title.scrollHeight - title.clientHeight;
    });
  expect(cut, "a long title is whole").toBeLessThanOrEqual(1);
  await page.locator("#unclaimed").getByRole("link", { name: "Keep my action bars" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Keep my action bars when I change spec");
});

test("a page arrives with the answers it draws first", async ({ page }) => {
  const asked = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) asked.push(request.url());
  });
  for (const path of ["/wow", "/minecraft", "/requests/1", "/build/", "/leaderboard/", "/account/"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect.soft(page.locator(".bones"), `${path} drew without waiting`).toHaveCount(0);
  }
  expect(asked).toEqual([]);
});

test("nothing jumps when an answer is slow", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  await page.addInitScript(() => {
    window.shifts = [];
    new PerformanceObserver((list) => {
      for (const { value, sources } of list.getEntries())
        window.shifts.push([value, ...sources.map(({ node }) => node?.id || node?.className || node?.nodeName)]);
    }).observe({ type: "layout-shift", buffered: true });
  });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    for (const path of PATHS) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect.soft(page.locator(".bones"), `${path} drops its placeholders`).toHaveCount(0);
      const shifts = await page.evaluate(() => window.shifts);
      expect
        .soft(
          shifts.reduce((sum, [value]) => sum + value, 0),
          `${path} at ${viewport.width}: ${JSON.stringify(shifts)}`,
        )
        .toBeLessThan(0.01);
    }
  }
});

test("the header stays where it is from page to page", async ({ page }) => {
  // A page whose font comes late keeps the system's for that visit, which has other widths.
  await page.route("**/tools.css", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll("font-display: optional", "font-display: block") });
  });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    const headers = new Set();
    for (const path of PATHS) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      headers.add(JSON.stringify(await page.locator(".site-nav a").evaluateAll((links) => links.map((link) => link.getBoundingClientRect().x))));
    }
    expect([...headers], `header positions at ${viewport.width}`).toHaveLength(1);
  }
});

test("a key lets an agent claim and not vote, and a new key ends it", async ({ page, baseURL, playwright }) => {
  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto("/build/");
  const getKey = async () => {
    await page.locator("#get-key").click();
    await page.getByRole("dialog").getByRole("button", { name: "Get a key" }).click();
    const key = await page.locator("dialog .prompt code").textContent();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("#get-key")).toBeFocused();
    return key;
  };
  const key = await getKey();
  const agent = await playwright.request.newContext({ baseURL, ignoreHTTPSErrors: true, extraHTTPHeaders: { Authorization: `Bearer ${key}` } });
  expect((await agent.put("/api/requests/2/claim")).status()).toBe(200);
  expect((await agent.put("/api/requests/2/vote")).status()).toBe(403);
  await getKey();
  expect((await agent.delete("/api/requests/2/claim")).status()).toBe(401);
  await agent.dispose();
});

test("a player connects an app, which votes for them until they disconnect it", async ({ page, baseURL, request }) => {
  await page.goto(authorize(baseURL));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connect Test Helper to peon.gg?");
  await expect(page.getByRole("link", { name: "Sign in with Discord" }).last()).toHaveAttribute("href", /^\/api\/login\?to=%2Fauthorize%3Fresponse_type/);
  await fits(page);

  await signIn(page, PLAYERS.bob, baseURL);
  await page.goto(authorize(baseURL));
  await expect(page.locator("#player")).toHaveText("Bob");
  await fits(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/leaderboard\/\?error=access_denied/);

  // Another site can have the player's browser send a form, and cannot give it the cookie that came with this page.
  await page.goto(authorize(baseURL));
  const consent = (await page.context().cookies()).filter(({ name }) => name.startsWith("__Host-oauth-consent"));
  expect(consent).not.toEqual([]);
  for (const { name } of consent) await page.context().clearCookies({ name });
  const forged = await page.request.post(authorize(baseURL), {
    form: { handle: await page.locator("#handle").inputValue(), answer: "connect" },
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(400);

  await page.goto(authorize(baseURL));
  await page.getByRole("button", { name: "Connect this app" }).click();
  await expect(page).toHaveURL(/\/leaderboard\/\?code=/);
  const token = await request.post("/oauth/token", {
    form: {
      grant_type: "authorization_code",
      code: new URL(page.url()).searchParams.get("code"),
      client_id: APP,
      redirect_uri: `${baseURL}/leaderboard/`,
      code_verifier: VERIFIER,
    },
  });
  const { access_token } = await token.json();
  const vote = (on) =>
    request.post("/mcp", {
      headers: { Authorization: `Bearer ${access_token}`, Accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "vote", arguments: { request: 2, on } } },
    });
  expect(await (await vote(true)).text()).not.toContain("isError");
  await page.goto("/requests/2");
  await expect(page.getByRole("button", { name: /vote/i, pressed: true })).toBeVisible();
  await vote(false);

  await page.goto("/account/");
  await expect(page.locator("#apps li")).toContainText("Test Helper");
  await page.locator("#apps").getByRole("button").click();
  await expect(page.locator("#no-apps")).toBeVisible();
  expect((await vote(true)).status()).toBe(401);
});

test("a player is told when an app cannot be connected", async ({ request, baseURL }) => {
  const answer = await request.get(authorize(baseURL, "https://app.invalid/nobody.json"));
  expect(answer.status()).toBe(400);
  expect(await answer.text()).toContain("This app could not be connected");
});

test("an agent reads the site as markdown", async ({ request }) => {
  const board = await request.get("/requests.md");
  expect(board.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
  expect(await board.text()).toContain("Keep my action bars when I change spec");
  const asked = await request.get("/requests/1", { headers: { Accept: "text/markdown" } });
  expect(asked.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
  expect(await asked.text()).toBe(await (await request.get("/requests/1.md")).text());
  expect((await request.get("/llms.txt")).status()).toBe(200);
  expect((await request.get("/requests/999.md")).status()).toBe(404);
  expect(await (await request.get("/sitemap.xml")).text()).toContain("<loc>https://peon.gg/requests/1</loc>");
});

test("signing in goes to Discord, and old addresses go home or to their game", async ({ request }) => {
  const login = await request.get("/api/login", { maxRedirects: 0 });
  expect(login.headers().location).toMatch(/^https:\/\/discord\.com\/oauth2\/authorize\?client_id=client&/);
  for (const old of ["/route", "/route/", "/professions/cooking", "/gathering"]) {
    const answer = await request.get(old, { maxRedirects: 0 });
    expect([old, answer.status(), answer.headers().location]).toEqual([old, 302, "/"]);
  }
  const slash = await request.get("/wow/", { maxRedirects: 0 });
  expect([slash.status(), new URL(slash.headers().location).pathname]).toEqual([301, "/wow"]);
  expect((await request.get("/no-such-game")).status()).toBe(404);
});

test("a game's old address on the home page goes to the game's own", async ({ page }) => {
  await page.goto("/?game=minecraft");
  await expect(page).toHaveURL("/minecraft");
});

test("the request form keeps what was typed, has no accessibility failures and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/wow");
  await page.locator("#ask [name=title]").fill("Low ammo warning");
  await page.locator("#ask button").click();
  await expect(page.locator("#post-title")).toHaveValue("Low ammo warning");
  expect(await accessibilityFailures(page)).toEqual([]);
  expect(await page.locator("#post").evaluate((form) => form.scrollWidth - form.clientWidth)).toBe(0);
});

for (const path of PATHS) {
  test(`${path} has no accessibility failures and fits a phone`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await accessibilityFailures(page)).toEqual([]);
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect([width, await page.evaluate(() => document.documentElement.scrollWidth - document.body.offsetWidth)]).toEqual([width, 0]);
    }
  });
}
