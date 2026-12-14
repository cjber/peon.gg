// The home page: the village, the form to ask for an addon, and the board of requests.

import { el, slot } from "./lib/data.js";
import { ICON_CHOICES } from "./lib/icon-choices.js";
import {
  accountLine,
  api,
  askedBy,
  askToSignIn,
  confirmAction,
  copyOnClick,
  day,
  latestWork,
  openDialog,
  plural,
  showError,
  signInUrl,
  voteButton,
  webUrl,
} from "./lib/requests.js";
import { openVillage } from "./lib/village.js";

const FIRST_ROWS = 12;
const DRAFT = "request-draft";
// The optional questions of the request form, and what each answer is called in the request.
const QUESTIONS = { now: "What happens now", want: "What it should do", close: "Addons that come close" };

const byId = (id) => document.getElementById(id);
const requestLink = (id, text, className) => el("a", { href: `/requests/${id}`, class: className ?? "", text });

const ask = byId("ask");
const post = byId("post");
const postForm = byId("post-form");
const boardError = byId("board-error");
const order = byId("order");

let board = { me: null, requests: [], claims: [], builds: [] };
let showAll = false;

const village = openVillage(byId("village")).catch((failure) => {
  console.error(failure);
  return () => {};
});
fillIconPicker();
ask.addEventListener("submit", (event) => {
  event.preventDefault();
  openPost({ ...readPost(), title: ask.elements.title.value });
});
postForm.addEventListener("submit", sendPost);
byId("post-cancel").addEventListener("click", () => post.close());
byId("post-sign-in").addEventListener("click", () => sessionStorage.setItem(DRAFT, JSON.stringify(readPost())));
copyOnClick(byId("copy-prompt"), byId("prompt"));
byId("get-key").addEventListener("click", getKey);
order.addEventListener("change", renderRequests);
byId("show-all").addEventListener("click", () => {
  showAll = true;
  renderRequests();
});

if (new URLSearchParams(location.search).has("sign-in")) {
  showError(boardError, "Discord could not sign you in. Try again.");
  history.replaceState(null, "", "/");
}
try {
  board = await api("GET", "/api/board");
  render();
  restoreDraft();
} catch (failure) {
  showError(boardError, failure.message);
}

function render() {
  const { me, requests, claims, builds } = board;
  byId("account").replaceChildren(accountLine(me));
  village.then((show) => show(villageBoard(board)));
  renderLeader(requests[0], claims);
  renderRequests();
  const work = latestWork(claims, builds);
  byId("latest").replaceChildren(...work.slice(0, 6).map(workRow));
  byId("latest-panel").hidden = work.length === 0;
  byId("released").replaceChildren(...builds.slice(0, 2).map(releasedRow));
  byId("released-panel").hidden = builds.length === 0;
}

// The house being built is the request somebody claimed last, or the top one while nobody has claimed any.
function villageBoard({ requests, claims, builds }) {
  const href = (id) => `/requests/${id}`;
  const [claim] = claims;
  const [top] = requests;
  const once = (list) => list.filter(({ name }, index) => list.findIndex((other) => other.name === name) === index);
  return {
    site: claim
      ? { name: claim.title, note: "Being built", href: href(claim.request) }
      : top && { name: top.title, note: "Needs a builder", href: href(top.id) },
    builders: once(claims.map(({ user, request }) => ({ name: user, href: href(request) }))),
    houses: once(builds.map(({ name, request }) => ({ name, href: href(request) }))),
  };
}

// The request at the top of the board, which the server puts in order.
function renderLeader(request, claims) {
  const bar = byId("leader");
  bar.hidden = !request?.votes;
  if (bar.hidden) return;
  const builders = claims.filter((claim) => claim.request === request.id).map(({ user }) => user);
  const count = plural(request.votes, "vote") + (request.builds ? `, ${plural(request.builds, "build")} to try` : "");
  const names = new Intl.ListFormat("en-GB").format(builders);
  bar.replaceChildren(
    el("h2", {}, requestLink(request.id, request.title)),
    el("span", { text: count }),
    el("span", { text: builders.length ? `${names} ${builders.length === 1 ? "is" : "are"} building it` : "" }),
  );
}

function renderRequests() {
  const newest = order.elements.order.value === "new";
  const sorted = newest ? board.requests.toSorted((a, b) => b.created - a.created || b.id - a.id) : board.requests;
  const shown = showAll ? sorted : sorted.slice(0, FIRST_ROWS);
  byId("requests").replaceChildren(...shown.map(requestRow));
  byId("no-requests").hidden = sorted.length > 0;
  byId("show-all").hidden = shown.length === sorted.length;
  byId("show-all").textContent = `Show all ${sorted.length} requests`;
}

function requestRow(request) {
  const { id, title, body, icon, source, created, builds } = request;
  const text = el("span", {}, requestLink(id, title, "ask"), body && el("small", { text: body }));
  return el(
    "tr",
    {},
    el("td", { class: "vote-cell" }, voteButton(board.me, request, boardError)),
    el("td", {}, el("span", { class: "item" }, slot(icon), text)),
    el("td", { class: "when" }, askedBy(request), !source && `, ${day(created)}`, builds > 0 && el("b", { text: plural(builds, "build") })),
  );
}

function workRow({ who, did, what, request, created }) {
  return el("li", {}, el("time", { text: day(created) }), el("span", {}, el("b", { text: who }), ` ${did} `, requestLink(request, what)));
}

function releasedRow({ request, name, author, image, downloads, picks, created }) {
  const href = `/requests/${request}`;
  const src = webUrl(image)?.href;
  return el(
    "li",
    {},
    src && el("a", { class: "shot", href }, el("img", { src, alt: `${name} in the game`, loading: "lazy" })),
    el(
      "span",
      {},
      el("a", { href, text: name }),
      el("small", { text: [author, plural(downloads, "download"), picks > 0 && `picked by ${plural(picks, "player")}`].filter(Boolean).join(", ") }),
    ),
    el("span", { class: "dim", text: day(created) }),
  );
}

function getKey() {
  if (!board.me) return askToSignIn("get a key");
  confirmAction("Get a key for your agent?", "You can have one key. If you got one before, it stops working.", "Get a key", async () =>
    showKey(await api("POST", "/api/key")),
  );
}

/** Returns the button that gets the focus. */
function showKey({ key }) {
  const code = el("code", { text: key });
  const copy = el("button", { type: "button", class: "button", text: "Copy" });
  copyOnClick(copy, code);
  const close = el("button", { type: "button", class: "button-quiet", text: "Close", onclick: () => dialog.close() });
  const dialog = openDialog(
    "A key for your agent",
    el("p", { text: "Save it as PEON_KEY where your agent runs. It is shown only now and works for 60 days." }),
    el("div", { class: "prompt" }, code, copy),
    el("p", {
      class: "dim",
      text: "Whoever has it can request addons, claim them and add builds in your name. It cannot vote for other requests, rate or comment.",
    }),
    el("div", { class: "actions" }, close),
  );
  return copy;
}

function fillIconPicker() {
  const first = Math.floor(Math.random() * ICON_CHOICES.size);
  byId("icons").replaceChildren(
    ...[...ICON_CHOICES].map(([id, name], index) =>
      el("label", { title: name }, el("input", { type: "radio", name: "icon", value: id, "aria-label": name, checked: index === first }), slot(id)),
    ),
  );
}

function readPost() {
  return Object.fromEntries(new FormData(postForm));
}

function openPost(answers) {
  for (const [name, value] of Object.entries(answers)) postForm.elements[name].value = value;
  byId("post-submit").hidden = !board.me;
  byId("post-sign-in").hidden = Boolean(board.me);
  byId("post-sign-in").href = signInUrl();
  showError(byId("post-error"), "");
  post.showModal();
  postForm.elements.now.focus();
  postForm.querySelector("#icons :checked").scrollIntoView({ block: "nearest" });
}

// What was typed before leaving to sign in.
function restoreDraft() {
  const draft = JSON.parse(sessionStorage.getItem(DRAFT));
  if (!draft) return;
  sessionStorage.removeItem(DRAFT);
  ask.elements.title.value = draft.title;
  openPost(draft);
}

async function sendPost(event) {
  event.preventDefault();
  if (!board.me) return byId("post-sign-in").click();
  const submit = byId("post-submit");
  submit.disabled = true;
  try {
    const { title, icon, ...answers } = readPost();
    const body = Object.entries(QUESTIONS)
      .filter(([name]) => answers[name].trim())
      .map(([name, heading]) => `${heading}: ${answers[name].trim()}`)
      .join("\n\n");
    const { id } = await api("POST", "/api/requests", { title, body, icon: Number(icon) });
    location.href = `/requests/${id}`;
  } catch (failure) {
    showError(byId("post-error"), failure.message);
    submit.disabled = false;
  }
}
