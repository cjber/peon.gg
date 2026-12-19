// One request: its builds to try, the comments, and who is building it. The title, versions and text are already in the page.

import { el, slot } from "./lib/data.js";
import { GAMES } from "./lib/games.js";
import {
  api,
  askedBy,
  askToSignIn,
  banButton,
  copyOnClick,
  countButton,
  day,
  field,
  itemActions,
  openForm,
  plural,
  showError,
  showNews,
  signInUrl,
  versionList,
  voteButton,
  webUrl,
} from "./lib/requests.js";

const RATINGS = [
  ["works", "Works"],
  ["easy", "Easy to use"],
  ["looks", "Looks good"],
];

const path = "/api" + location.pathname.replace(/\/$/, "");
const byId = (id) => document.getElementById(id);
const commentForm = byId("comment-form");
const buildForm = byId("build-form");

let page;
// How many builds show before the rest are asked for.
const FIRST_BUILDS = 3;
let allBuilds = false;
// The build whose open problems the comments are narrowed to.
let problemsOf = null;
// The comments shown, and whether there are earlier ones.
let thread;
// Which comments were asked for last.
let asked;

copyOnClick(byId("copy-prompt"), byId("prompt"));
const claimForm = byId("claim-form");
claimForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const repo = claimForm.elements.repo.value.trim();
  send("build it", byId("claim-error"), async () => {
    await api("PUT", path + "/claim", { repo });
    claimForm.reset();
  });
});
byId("unclaim").addEventListener("click", () =>
  send("build it", byId("claim-error"), async () => {
    await api("DELETE", path + "/claim");
    claimForm.reset();
  }),
);
buildForm.addEventListener("submit", (event) => {
  event.preventDefault();
  send("add an addon", byId("build-error"), async () => {
    await api("POST", path + "/builds", { url: buildForm.elements.url.value });
    buildForm.reset();
    allBuilds = true;
  });
});
commentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const { body, about } = commentForm.elements;
  send("comment", byId("comment-error"), async () => {
    await api("POST", path + "/comments", { body: body.value, build: about.value ? Number(about.value) : null });
    commentForm.reset();
    problemsOf = null;
  });
});
byId("all-comments").addEventListener("click", () => showThread(null, byId("thread-error")));
byId("earlier-comments").addEventListener("click", showEarlier);
byId("more-builds").addEventListener("click", () => {
  showAllBuilds();
  byId("builds").children[FIRST_BUILDS].querySelector("h3 a").focus();
});

await load()
  .then(
    () => showNews(page.me),
    (failure) => showError(byId("page-error"), failure.message),
  )
  .finally(() => {
    for (const bone of document.querySelectorAll(".bones")) bone.remove();
  });
// A link to the builds, or to one of them, arrives before they do.
const linked = byId(location.hash.slice(1));
if (linked?.closest("#builds")) showAllBuilds();
if (linked) location.replace(location.hash);

async function load() {
  page = await api("GET", path);
  if (!page.builds.some(({ id }) => id === problemsOf)) problemsOf = null;
  thread = problemsOf ? await api("GET", `${path}/comments?build=${problemsOf}`) : page;
  const { me, request } = page;
  byId("vote").replaceChildren(voteButton(me, request, byId("page-error")));
  byId("icon").replaceChildren(slot(request.icon, "large", request.game));
  byId("asked-by").replaceChildren(askedBy(request), request.source ? "" : `, ${day(request.created)}`);
  byId("request-actions").replaceChildren(
    itemActions({
      me,
      kind: "requests",
      item: request,
      name: "this request",
      removed: () => location.assign(`/${GAMES.get(request.game).slug}`),
      removable: request.removable,
      more: [request.closed ? request.reopenable && ["Open again", openAgain] : !request.my_unneeded && ["Not needed any more", sayUnneeded]],
    }),
  );
  renderNeed();
  renderBuilds();
  renderComments();
  renderBuilders();
  byId("answers").hidden = false;
}

// Why a request is closed, or how many players say it should be.
function renderNeed() {
  const { closed, reason, settled, unneeded, my_unneeded: mine } = page.request;
  const link = settled && webUrl(settled);
  byId("need").hidden = !closed && !unneeded;
  byId("build-panel").hidden = Boolean(closed);
  byId("need").replaceChildren(
    ...(closed
      ? [
          el("b", { text: `Not needed since ${day(closed)}` }),
          el("span", { text: reason }),
          link && el("a", { href: link.href, text: link.hostname.replace(/^www\./, "") }),
        ]
      : [
          el("b", { text: `${plural(unneeded, "player")} ${unneeded === 1 ? "says" : "say"} this is not needed any more` }),
          mine && el("button", { type: "button", class: "link-button", text: "Take yours back", onclick: takeBack }),
        ]
    ).filter(Boolean),
  );
}

function sayUnneeded() {
  if (!page.me) return askToSignIn("say it is not needed");
  const reason = el("input", {
    type: "text",
    id: "reason",
    required: true,
    minlength: 3,
    maxlength: 200,
    autocomplete: "off",
    placeholder: "Blizzard added it in a patch",
  });
  const link = el("input", { type: "url", id: "link", maxlength: 500, autocomplete: "off", placeholder: "https://" });
  const note = el("p", {
    class: "dim",
    text: page.request.removable ? "It leaves the list of requests. You can open it again." : "An admin reads your reason and decides.",
  });
  openForm("Not needed any more?", [note, field("Why?", reason), field("Link to more about it (optional)", link)], "Mark as not needed", async () => {
    await api("PUT", path + "/unneeded", { reason: reason.value, link: link.value });
    return reloadTo("need");
  });
}

function takeBack() {
  send("take it back", byId("page-error"), () => api("DELETE", path + "/unneeded"));
}

function openAgain() {
  send("open it again", byId("page-error"), () => api("DELETE", path + "/closed"));
}

// Loads the page again. The heading takes the focus from what was removed.
async function reloadTo(heading) {
  await load();
  return () => byId(heading).focus();
}

function myClaim() {
  return page.claims.find(({ mine }) => mine);
}

// One change at a time, then the page as the server now has it.
async function send(action, error, change) {
  if (!page) return;
  if (!page.me) return askToSignIn(action);
  const buttons = document.querySelectorAll("main button:enabled");
  const focused = document.activeElement;
  for (const button of buttons) button.disabled = true;
  showError(error, "");
  try {
    await change();
    await load();
  } catch (failure) {
    showError(error, failure.message);
  }
  for (const button of buttons) button.disabled = false;
  focused.focus();
}

function renderBuilds() {
  const picks = [];
  const line = { busy: false };
  const cards = page.builds.map((build) => buildCard(build, picks, line));
  const rest = allBuilds ? [] : cards.slice(FIRST_BUILDS);
  for (const card of rest) card.hidden = true;
  byId("builds").replaceChildren(...cards);
  byId("more-builds").hidden = rest.length === 0;
  byId("more-builds").textContent = `Show ${plural(rest.length, "more build")}`;
  byId("no-builds").hidden = page.builds.length > 0;
  buildForm.hidden = !page.me || Boolean(page.request.closed);
  byId("build-sign-in").hidden = Boolean(page.me || page.request.closed);
  byId("build-sign-in").querySelector("a").href = signInUrl();
}

function showAllBuilds() {
  allBuilds = true;
  for (const card of byId("builds").children) card.hidden = false;
  byId("more-builds").hidden = true;
}

// Turns off the buttons that are on, and gives the way back.
function turnOff(buttons) {
  const on = buttons.filter((button) => button.on);
  for (const button of on) button.set(false);
  return () => {
    for (const button of on) button.set(true);
  };
}

// A player has one pick for a request, so `picks` holds the pick button of every build. They cannot
// both pick and downvote one build.
function buildCard(build, picks, line) {
  const { me } = page;
  const { id, name, author, image, downloads, released, versions, problems, gone } = build;
  const url = webUrl(build.url)?.href;
  const src = webUrl(image)?.href;
  const error = el("p", { class: "error", role: "alert", hidden: true });
  const pick = countButton({
    me,
    path: `/api/builds/${id}/pick`,
    action: "pick one",
    words: ["Pick", "My pick"],
    name,
    on: build.picked,
    count: build.picks,
    error,
    line,
    changed: (on) => turnOff(on ? [slop, ...picks.filter((button) => button !== pick)] : []),
  });
  const slop = countButton({
    me,
    path: `/api/builds/${id}/slop`,
    action: "downvote it",
    words: ["Downvote", "Downvote"],
    name,
    on: build.slopped,
    count: build.slops,
    error,
    line,
    changed: (on) => turnOff(on ? [pick] : []),
  });
  pick.node.className = "vote";
  slop.node.className = "vote slop";
  slop.node.prepend(el("img", { src: "/slop.webp", alt: "" })); // inv_misc_slime_01
  picks.push(pick);
  const ratings = RATINGS.map(([kind, word]) =>
    countButton({
      me,
      path: `/api/builds/${id}/marks/${kind}`,
      action: "rate it",
      words: [word, word],
      name,
      on: build["my_" + kind],
      count: build[kind],
      error,
    }),
  );
  return el(
    "li",
    { id: `build-${id}` },
    el("a", { class: "shot", href: url }, src && el("img", { src, alt: `${name} in the game` })),
    el(
      "div",
      { class: "build-info" },
      el(
        "div",
        { class: "build-top" },
        el(
          "div",
          {},
          el("h3", {}, el("a", { href: url, text: name })),
          el("p", { class: "dim", text: `${author}, ${plural(downloads, "download")}, updated ${day(released)}` }),
          versions.length > 0 && el("p", { class: "dim" }, "Made for ", versionList(versions)),
        ),
        el("div", { class: "verdict" }, pick.node, slop.node),
      ),
      el(
        "div",
        { class: "ratings" },
        ratings.map(({ node }) => node),
      ),
      error,
      el(
        "p",
        { class: "build-links" },
        gone ? el("span", { class: "dim", text: "Not on CurseForge at the moment" }) : el("a", { href: url, text: "Get it on CurseForge" }),
        problems > 0 && el("button", { type: "button", class: "link-button", text: plural(problems, "problem"), onclick: () => showThread(build, error) }),
        itemActions({ me, kind: "builds", item: build, name, removed: () => reloadTo("builds-title") }),
      ),
    ),
  );
}

// Every comment, or the open problems with one build.
async function showThread(build, error) {
  const query = build ? `?build=${build.id}` : "";
  asked = query;
  showError(error, "");
  try {
    const found = await api("GET", `${path}/comments${query}`);
    if (asked !== query) return;
    thread = found;
    problemsOf = build?.id ?? null;
  } catch (failure) {
    return showError(error, failure.message);
  }
  renderComments();
  byId("comments-title").focus();
}

async function showEarlier() {
  const from = thread;
  const query = new URLSearchParams({ before: from.comments[0].id, ...(problemsOf && { build: problemsOf }) });
  showError(byId("thread-error"), "");
  try {
    const { comments, earlier } = await api("GET", `${path}/comments?${query}`);
    if (thread !== from) return;
    thread = { comments: [...comments, ...from.comments], earlier };
  } catch (failure) {
    return showError(byId("thread-error"), failure.message);
  }
  renderComments();
  if (!thread.earlier) byId("comments-title").focus();
}

function renderComments() {
  const { me, builds } = page;
  const { comments, earlier } = thread;
  const build = builds.find(({ id }) => id === problemsOf);
  byId("comments-title").textContent = build ? `Problems with ${build.name}` : "Comments";
  byId("all-comments").hidden = !build;
  byId("earlier-comments").hidden = !earlier;
  byId("comments").replaceChildren(
    ...comments.map((comment) => {
      const about = builds.find(({ id }) => id === comment.build)?.name;
      const when = el("span", { class: "dim", text: [about, day(comment.created)].filter(Boolean).join(", ") });
      const actions = itemActions({ me, kind: "comments", item: comment, name: `the comment by ${comment.user}`, removed: () => reloadTo("comments-title") });
      return el(
        "li",
        {},
        el("p", { class: "comment-head" }, el("b", { text: comment.user }), when, actions),
        el("p", { class: "written", text: comment.body }),
      );
    }),
  );
  byId("no-comments").hidden = comments.length > 0;
  commentForm.hidden = !me;
  byId("comment-sign-in").hidden = Boolean(me);
  byId("comment-sign-in").querySelector("a").href = signInUrl();
  const { about } = commentForm.elements;
  const chosen = about.value;
  about.replaceChildren(
    el("option", { value: "", text: "The request" }),
    ...builds.map(({ id, name }) => el("option", { value: id, text: `A problem with ${name}` })),
  );
  about.value = builds.some(({ id }) => String(id) === chosen) ? chosen : "";
}

function renderBuilders() {
  const mine = myClaim();
  byId("claim").textContent = mine ? "Save the link" : "I'm building this";
  byId("unclaim").hidden = !mine;
  // A link being typed stays; an untouched field shows the saved one.
  claimForm.elements.repo.defaultValue = mine?.repo ?? "";
  byId("builders").replaceChildren(
    ...page.claims.map((claim) =>
      el(
        "li",
        {},
        el("b", { class: "line", title: claim.user, text: claim.user }),
        claim.repo && el("a", { class: "line", href: claim.repo, rel: "nofollow ugc noopener", text: claim.repo.slice("https://github.com/".length) }),
        el("span", { class: "dim", text: "since " + day(claim.created) }),
        banButton(claim, () => reloadTo("builds-title")),
      ),
    ),
  );
  byId("builders-panel").hidden = page.claims.length === 0 || Boolean(page.request.closed);
  byId("repo-note").hidden = !page.claims.some(({ repo }) => repo);
}
