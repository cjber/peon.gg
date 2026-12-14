// The home page: the village, the form to ask for an addon, and the board of requests.

import { el, slot } from "./lib/data.js";
import { ICON_CHOICES } from "./lib/icon-choices.js";
import { month, placed } from "./lib/leaders.js";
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
  versionIcon,
  voteButton,
  webUrl,
} from "./lib/requests.js";
import { VERSIONS } from "./lib/versions.js";
import { openVillage } from "./lib/village.js";

const FIRST_ROWS = 12;
const DRAFT = "request-draft";
// The optional questions of the request form, and what each answer is called in the request.
const QUESTIONS = { now: "What happens now", want: "What it should do", close: "Addons that come close" };
// What each choice of the progress list shows.
const PROGRESS = {
  unclaimed: ({ builds, builders }) => !builds && !builders,
  building: ({ builders }) => builders > 0,
  built: ({ builds }) => builds > 0,
};

const byId = (id) => document.getElementById(id);
const requestLink = (id, text, className) => el("a", { href: `/requests/${id}`, class: className, title: text, text });

const ask = byId("ask");
const post = byId("post");
const postForm = byId("post-form");
const boardError = byId("board-error");
const order = byId("order");
const version = byId("version");
const progress = byId("progress");

let board = { me: null, requests: [], claims: [], builds: [], best: [] };
let showAll = false;

const village = openVillage(byId("village")).catch((failure) => {
  console.error(failure);
  return () => {};
});
fillIconPicker();
fillVersions();
ask.addEventListener("submit", (event) => {
  event.preventDefault();
  const answers = readPost();
  if (!answers.versions.length) answers.versions.push(version.value || "forever");
  openPost({ ...answers, title: ask.elements.title.value });
});
postForm.addEventListener("submit", sendPost);
byId("post-cancel").addEventListener("click", () => post.close());
byId("post-sign-in").addEventListener("click", () => sessionStorage.setItem(DRAFT, JSON.stringify(readPost())));
copyOnClick(byId("copy-prompt"), byId("prompt"));
byId("get-key").addEventListener("click", getKey);
order.addEventListener("change", renderRequests);
version.addEventListener("change", renderRequests);
progress.addEventListener("change", renderRequests);
byId("show-all").addEventListener("click", () => {
  showAll = true;
  renderRequests();
});

if (new URLSearchParams(location.search).has("sign-in")) {
  showError(boardError, "Discord could not sign you in. Try again.");
  history.replaceState(null, "", "/");
}
api("GET", "/api/leaders").then(renderBest, console.error);
try {
  board = await api("GET", "/api/board");
  render();
  restoreDraft();
} catch (failure) {
  showError(boardError, failure.message);
}

function render() {
  const { me, requests, claims, builds, best } = board;
  byId("account").replaceChildren(accountLine(me));
  village.then((show) => show(villageBoard(board)));
  renderLeader(requests[0], claims);
  renderRequests();
  const work = latestWork(claims, builds);
  byId("latest").replaceChildren(...work.slice(0, 6).map(workRow));
  byId("latest-panel").hidden = work.length === 0;
  byId("best-addons").replaceChildren(...best.map(addonRow));
  byId("best-addons-panel").hidden = best.length === 0;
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

// The three best of this month in each list.
function renderBest({ month: best }) {
  byId("best-title").textContent = `${month()}'s best`;
  for (const [list, leaders] of Object.entries(best)) {
    byId(`best-${list}`).replaceChildren(
      ...placed(leaders.slice(0, 3)).map(({ place, name, score }) =>
        el("li", {}, el("span", { text: place }), el("span", { class: "line", title: name, text: name }), el("b", { text: score })),
      ),
    );
    byId(`best-${list}-title`).hidden = byId(`best-${list}`).hidden = leaders.length === 0;
  }
  byId("best-panel").hidden = !best.requests.length && !best.builds.length;
}

function renderRequests() {
  const wanted = board.requests.filter(
    (request) => (!version.value || request.versions.includes(version.value)) && (!progress.value || PROGRESS[progress.value](request)),
  );
  const newer = (a, b) => b.created - a.created || b.id - a.id;
  const orders = { hot: wanted, new: wanted.toSorted(newer), top: wanted.toSorted((a, b) => b.votes - a.votes || newer(a, b)) };
  const sorted = orders[order.elements.order.value];
  const shown = showAll ? sorted : sorted.slice(0, FIRST_ROWS);
  byId("requests").replaceChildren(...shown.map(requestRow));
  byId("no-requests").hidden = sorted.length > 0;
  byId("no-requests").textContent = progress.value
    ? "No requests match."
    : version.value
      ? `Nobody has asked for a ${VERSIONS.get(version.value).name} addon yet.`
      : "No requests yet.";
  byId("show-all").hidden = shown.length === sorted.length;
  byId("show-all").textContent = `Show all ${sorted.length} requests`;
}

function progressOf({ builds, builders }) {
  return [builds && plural(builds, "build"), builders && `${builders} building`].filter(Boolean).join(", ");
}

function requestRow(request) {
  const { id, title, body, icon, source, created, versions } = request;
  const status = progressOf(request);
  const text = el("span", {}, requestLink(id, title, "ask line"), body && el("small", { class: "line", text: body }));
  return el(
    "tr",
    { role: "row" },
    el("td", { class: "vote-cell", role: "cell" }, voteButton(board.me, request, boardError)),
    el("td", { role: "cell" }, el("span", { class: "item" }, slot(icon), text)),
    el(
      "td",
      { class: "when", role: "cell" },
      el("span", { class: "line", title: source ? "" : (request.user ?? "") }, askedBy(request), !source && `, ${day(created)}`),
      el(
        "span",
        { class: "facts" },
        versions.map((id) => versionIcon(id, VERSIONS.get(id).name)),
        el("b", { class: status ? "line" : "line unclaimed", title: status, text: status || "Unclaimed" }),
      ),
    ),
  );
}

function workRow({ who, did, what, request, created }) {
  return el(
    "li",
    {},
    el("time", { text: day(created) }),
    el(
      "span",
      {},
      el("span", { class: "did" }, el("b", { class: "line", title: who, text: who }), el("span", { text: did })),
      requestLink(request, what, "line"),
    ),
  );
}

function addonRow({ request, name, author, image, downloads, picks }) {
  const href = `/requests/${request}`;
  const src = webUrl(image)?.href;
  return el(
    "li",
    {},
    src && el("a", { class: "shot", href }, el("img", { src, alt: `${name} in the game`, loading: "lazy" })),
    el(
      "span",
      {},
      el("a", { class: "line", href, title: name, text: name }),
      el("small", { class: "line", title: author, text: author }),
      el("small", { class: "line", text: `${plural(picks, "pick")}, ${plural(downloads, "download")}` }),
    ),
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

function fillVersions() {
  const choices = [...VERSIONS].map(([id, { name }]) => ({ id, name }));
  version.append(...choices.map(({ id, name }) => el("option", { value: id, text: name })));
  byId("versions").replaceChildren(
    ...choices.map(({ id, name }) => el("label", {}, el("input", { type: "checkbox", name: "versions", value: id }), versionIcon(id, ""), name)),
  );
}

function readPost() {
  const data = new FormData(postForm);
  return { ...Object.fromEntries(data), versions: data.getAll("versions") };
}

function openPost({ versions, ...answers }) {
  for (const box of postForm.elements.versions) box.checked = versions.includes(box.value);
  for (const [name, value] of Object.entries(answers)) postForm.elements[name].value = value;
  byId("post-submit").hidden = !board.me;
  byId("post-sign-in").hidden = Boolean(board.me);
  byId("post-sign-in").href = signInUrl();
  showError(byId("post-error"), "");
  post.showModal();
  postForm.elements.versions[0].focus();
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
    const { title, icon, versions, ...answers } = readPost();
    const body = Object.entries(QUESTIONS)
      .filter(([name]) => answers[name].trim())
      .map(([name, heading]) => `${heading}: ${answers[name].trim()}`)
      .join("\n\n");
    const { id } = await api("POST", "/api/requests", { title, body, versions, icon: Number(icon) });
    location.href = `/requests/${id}`;
  } catch (failure) {
    showError(byId("post-error"), failure.message);
    submit.disabled = false;
  }
}
