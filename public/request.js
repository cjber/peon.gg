// One request: its builds to try, the comments, and who is building it. The title and text are already in the page.

import { el, slot } from "./lib/data.js";
import { SLOP_ICON } from "./lib/icon-choices.js";
import {
  accountLine,
  api,
  askedBy,
  askToSignIn,
  copyOnClick,
  countButton,
  day,
  itemActions,
  plural,
  showError,
  signInUrl,
  voteButton,
  webUrl,
} from "./lib/requests.js";
import { versionNames } from "./lib/versions.js";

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
// The build whose open problems the comments are narrowed to.
let problemsOf = null;

copyOnClick(byId("copy-prompt"), byId("prompt"));
byId("claim").addEventListener("click", () => send("build it", byId("claim-error"), () => api(myClaim() ? "DELETE" : "PUT", path + "/claim")));
buildForm.addEventListener("submit", (event) => {
  event.preventDefault();
  send("add a build", byId("build-error"), async () => {
    await api("POST", path + "/builds", { url: buildForm.elements.url.value });
    buildForm.reset();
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
byId("all-comments").addEventListener("click", () => {
  problemsOf = null;
  renderComments();
  byId("comments-title").focus();
});

await load().catch((failure) => showError(byId("page-error"), failure.message));

async function load() {
  page = await api("GET", path);
  const { me, request } = page;
  if (me) byId("account").replaceChildren(accountLine(me));
  byId("vote").replaceChildren(voteButton(me, request, byId("page-error")));
  byId("icon").replaceChildren(slot(request.icon, "large"));
  byId("asked-by").replaceChildren(askedBy(request), request.source ? "" : `, ${day(request.created)}`);
  byId("request-versions").textContent = `Wanted in ${versionNames(request.versions)}`;
  byId("request-actions").replaceChildren(itemActions({ me, kind: "requests", item: request, name: "this request", removed: () => location.assign("/") }));
  renderBuilds();
  renderComments();
  renderBuilders();
}

// Loads the page again and gives the heading that takes the focus from what was removed.
async function reloadTo(heading) {
  await load();
  return byId(heading);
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
  byId("builds").replaceChildren(...page.builds.map((build) => buildCard(build, picks, line)));
  byId("no-builds").hidden = page.builds.length > 0;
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
// pick a build and call it slop.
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
    words: ["Slop", "Slop"],
    name,
    on: build.slopped,
    count: build.slops,
    error,
    line,
    changed: (on) => turnOff(on ? [pick] : []),
  });
  pick.node.className = "vote";
  slop.node.className = "vote slop";
  slop.node.prepend(slot(SLOP_ICON));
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
    {},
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
          el("p", { class: "dim", text: `Made for ${versionNames(versions)}` }),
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
        problems > 0 && el("button", { type: "button", class: "link-button", text: plural(problems, "problem"), onclick: () => showProblems(build) }),
        itemActions({ me, kind: "builds", item: build, name, removed: () => reloadTo("builds-title") }),
      ),
    ),
  );
}

function showProblems(build) {
  problemsOf = build.id;
  renderComments();
  byId("comments-title").focus();
}

function renderComments() {
  const { me, builds, comments } = page;
  const build = builds.find(({ id }) => id === problemsOf);
  const shown = build ? comments.filter((comment) => comment.build === build.id && comment.created > build.released) : comments;
  byId("comments-title").textContent = build ? `Problems with ${build.name}` : "Comments";
  byId("all-comments").hidden = !build;
  byId("comments").replaceChildren(
    ...shown.map((comment) => {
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
  byId("no-comments").hidden = shown.length > 0;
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
  const claim = byId("claim");
  claim.textContent = myClaim() ? "Stop building this" : "I'm building this";
  byId("builders").replaceChildren(
    ...page.claims.map(({ user, created }) => el("li", {}, el("b", { text: user }), el("span", { class: "dim", text: "since " + day(created) }))),
  );
  byId("builders-panel").hidden = page.claims.length === 0;
}
