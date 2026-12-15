// A game's page, peon.gg/<slug>: the village, the form to ask for an addon or mod, and the game's board of requests.

import { el, slot } from "./lib/data.js";
import { aWord, GAMES, gameBySlug } from "./lib/games.js";
import { ICON_CHOICES } from "./lib/icon-choices.js";
import { month, placed } from "./lib/leaders.js";
import { api, askedBy, day, latestWork, plural, progressOf, showError, showNews, signInUrl, versionIcon, voteButton, webUrl } from "./lib/requests.js";
import { VERSIONS, versionsOf } from "./lib/versions.js";
import { openVillage, villageOf } from "./lib/village.js";

const DRAFT = "request-draft";
// The optional questions of the request form, and what each answer is called in the request.
const QUESTIONS = { now: "What happens now", want: "What it should do", close: (word) => `${word[0].toUpperCase()}${word.slice(1)}s that come close` };

const byId = (id) => document.getElementById(id);
const requestLink = (id, text, className) => el("a", { href: `/requests/${id}`, class: className, title: text, text });

const ask = byId("ask");
const post = byId("post");
const postForm = byId("post-form");
const boardError = byId("board-error");
const order = byId("order");
const period = byId("period");
const version = byId("version");
const progress = byId("progress");
// The game this page is for, by the slug in its address. The template is at /game/ too, which is no game's page.
const game = gameBySlug(location.pathname.split("/")[1]);
if (!game) {
  location.replace("/");
  await new Promise(() => {});
}
const { word } = GAMES.get(game);
const search = byId("search");

let board = { me: null, requests: [], claims: [], builds: [], best: [] };
// The requests in the list, the choices it was read with, whether the server has more, and how many of its pages are here.
let list = { requests: [], choice: "", more: false, page: 1 };
// One object for each request, so a vote stays on it when the list changes.
const known = new Map();

const village = openVillage(byId("village")).catch((failure) => {
  console.error(failure);
  return () => {};
});
byId("best-addons-title").textContent = `Best ${word}s`;
if (game !== 1) ask.elements.title.placeholder = "";
fillVersions();
fillPost();
ask.addEventListener("submit", (event) => {
  event.preventDefault();
  startPost(ask.elements.title.value);
});
postForm.addEventListener("submit", sendPost);
byId("post-cancel").addEventListener("click", () => post.close());
byId("post-sign-in").addEventListener("click", () => sessionStorage.setItem(DRAFT, JSON.stringify(readPost())));

const leaders = api("GET", "/api/leaders").catch(console.error);
try {
  board = await api("GET", `/api/board?game=${game}`);
  showNews(board.me);
  board.requests = board.requests.map(know);
  list = { ...list, requests: board.requests, more: board.more };
  render();
  for (const choice of [order, period, version, progress]) choice.addEventListener("change", changeList);
  let typing;
  search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(changeList, 250);
  });
  byId("show-more").addEventListener("click", showMore);
  // A browser that reloads a page keeps what was chosen on it.
  if (order.elements.order.value !== "hot" || version.value || progress.value || search.value) changeList();
  restoreDraft();
  renderColumn(await leaders);
} catch (failure) {
  byId("requests").replaceChildren();
  showError(boardError, failure.message);
}

function render() {
  village.then((show) => show(villageOf(board)));
  renderRequests();
}

// The panels beside the requests, all at once so that none of them moves another.
function renderColumn(leaders) {
  const { claims, builds, best } = board;
  if (leaders) renderBest(leaders);
  const work = latestWork(claims, builds);
  byId("latest").replaceChildren(...work.slice(0, 6).map(workRow));
  byId("latest-panel").hidden = work.length === 0;
  byId("best-addons").replaceChildren(...best.map(addonRow));
  byId("best-addons-panel").hidden = best.length === 0;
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

function know(request) {
  const before = known.get(request.id) ?? request;
  known.set(request.id, Object.assign(before, request, { votes: before.votes, voted: before.voted }));
  return before;
}

const chosen = () =>
  new URLSearchParams({
    game,
    order: order.elements.order.value,
    period: period.value,
    version: version.value,
    progress: progress.value,
    search: search.value,
  }).toString();

// One page of a list, or nothing when it could not be read.
async function readPage(choice, page) {
  showError(boardError, "");
  try {
    const { requests, more } = await api("GET", `/api/requests?${choice}&page=${page}`);
    return { requests: requests.map(know), choice, more, page };
  } catch (failure) {
    // Another choice may have been made, and read, since.
    if (choice === chosen()) showError(boardError, failure.message);
  }
}

async function changeList() {
  period.hidden = order.elements.order.value !== "top";
  const choice = chosen();
  const first = await readPage(choice, 1);
  // Another choice was made before the answer came.
  if (!first || choice !== chosen()) return;
  list = first;
  renderRequests();
}

async function showMore() {
  const before = list;
  const next = await readPage(before.choice, before.page + 1);
  if (!next || list !== before) return;
  // A request that moved down since the last page was read comes again.
  const added = next.requests.filter((request) => !before.requests.includes(request));
  list = { ...next, requests: [...before.requests, ...added] };
  const rows = added.map(requestRow);
  byId("requests").append(...rows);
  byId("show-more").hidden = !next.more;
  (rows[0]?.querySelector("a") ?? byId("requests-title")).focus();
}

function renderRequests() {
  byId("requests").replaceChildren(...list.requests.map(requestRow));
  byId("show-more").hidden = !list.more;
  byId("no-requests").hidden = list.requests.length > 0;
  byId("no-requests").replaceChildren(...nothingFound(search.value.trim()));
}

// A search that finds nothing can be posted as a request.
function nothingFound(searched) {
  if (searched)
    return ["No requests match. ", el("button", { type: "button", class: "link-button", text: `Request "${searched}"`, onclick: () => startPost(searched) })];
  if (progress.value || (period.value && !period.hidden)) return ["No requests match."];
  return [`Nobody has asked for ${aWord(`${VERSIONS.get(version.value)?.name ?? GAMES.get(game).name} ${word}`)} yet.`];
}

function requestRow(request) {
  const { id, title, body, icon, source, created, versions } = request;
  const text = el("span", {}, requestLink(id, title, "ask line"), body && el("small", { class: "line", text: body }));
  return el(
    "tr",
    { role: "row", onclick: opens(request) && ((event) => toggleBuilds(event, request)) },
    el("td", { class: "vote-cell", role: "cell" }, voteButton(board.me, request, boardError)),
    el("td", { role: "cell" }, el("span", { class: "item" }, slot(icon, undefined, request.game), text)),
    el(
      "td",
      { class: "when", role: "cell" },
      el("span", { class: "line", title: source ? "" : (request.user ?? "") }, askedBy(request), !source && `, ${day(created)}`),
      el(
        "span",
        { class: "facts" },
        versions.map((id) => versionIcon(id, VERSIONS.get(id).name)),
        progressCell(request),
      ),
    ),
  );
}

// "1 build, 1 building", on a button that shows the builds when there are any.
function progressCell(request) {
  const status = progressOf(request);
  if (opens(request)) {
    const named = el("span", { class: "visually-hidden", text: ` for ${request.title}` });
    return el("b", {}, el("button", { type: "button", class: "open-builds", "aria-expanded": "false" }, status, named));
  }
  return el("b", { class: status ? null : "unclaimed", text: status || "Unclaimed" });
}

function opens({ builds, closed }) {
  return builds > 0 && !closed;
}

// A press anywhere on the row does the same as its button, except on the row's links and its vote, or at the end of
// selecting its text.
function toggleBuilds(event, request) {
  if (event.target.closest("a, .vote")) return;
  if (!event.target.closest("button") && getSelection().type === "Range") return;
  const row = event.currentTarget;
  const button = row.querySelector(".open-builds");
  const open = button.getAttribute("aria-expanded") === "false";
  button.setAttribute("aria-expanded", open);
  if (open) row.after(buildsRow(request));
  else row.nextElementSibling.remove();
}

function buildsRow({ id, best, builds }) {
  const href = `/requests/${id}`;
  return el(
    "tr",
    { class: "row-builds", role: "row" },
    el(
      "td",
      { colspan: 3, role: "cell" },
      el(
        "ul",
        {},
        best.map((build) =>
          el(
            "li",
            {},
            el(
              "span",
              { class: "line" },
              el("a", { href: `${href}#build-${build.id}`, title: build.name, text: build.name }),
              el("small", { text: build.author }),
            ),
            el("small", { text: standing(build) }),
          ),
        ),
        builds > best.length && el("li", {}, el("a", { href: `${href}#builds`, text: `See all ${builds} builds` })),
      ),
    ),
  );
}

function standing({ picks, downloads }) {
  return `${plural(picks, "pick")} · ${plural(downloads, "download")}`;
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
      el("small", { class: "line", text: standing({ picks, downloads }) }),
    ),
  );
}

// The version filter, for a game that has versions.
function fillVersions() {
  version.append(...versionsOf(game).map((id) => el("option", { value: id, text: VERSIONS.get(id).name })));
  version.hidden = version.options.length === 1;
}

// The request form's versions, icons and words for this game.
function fillPost() {
  byId("post-heading").textContent = `Request ${aWord(word)}`;
  byId("post-close-label").textContent = `Which ${word}s come close, and what do they get wrong?`;
  const versions = versionsOf(game);
  byId("versions-field").hidden = versions.length === 0;
  byId("versions").replaceChildren(
    ...versions.map((id) => el("label", {}, el("input", { type: "checkbox", name: "versions", value: id }), versionIcon(id, ""), VERSIONS.get(id).name)),
  );
  const icons = game === 1 ? [...ICON_CHOICES] : GAMES.get(game).icons;
  const first = Math.floor(Math.random() * icons.length);
  byId("icons").replaceChildren(
    ...icons.map(([id, name], index) =>
      el(
        "label",
        { title: name },
        el("input", { type: "radio", name: "icon", value: id, "aria-label": name, checked: index === first }),
        slot(id, undefined, game),
      ),
    ),
  );
  if (game !== 1) for (const field of postForm.querySelectorAll(".wow-only")) field.placeholder = "";
}

function readPost() {
  const data = new FormData(postForm);
  return { ...Object.fromEntries(data), versions: data.getAll("versions") };
}

function startPost(title) {
  const answers = readPost();
  const fallback = version.value || versionsOf(game)[0];
  if (!answers.versions.length && fallback) answers.versions.push(fallback);
  openPost({ ...answers, title });
}

function openPost({ versions, ...answers }) {
  for (const box of postForm.querySelectorAll('[name="versions"]')) box.checked = versions.includes(box.value);
  for (const [name, value] of Object.entries(answers)) postForm.elements[name].value = value;
  byId("post-submit").hidden = !board.me;
  byId("post-sign-in").hidden = Boolean(board.me);
  byId("post-sign-in").href = signInUrl();
  showError(byId("post-error"), "");
  post.showModal();
  (postForm.querySelector('[name="versions"]') ?? postForm.elements.title).focus();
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
      .map(([name, heading]) => `${typeof heading === "function" ? heading(word) : heading}: ${answers[name].trim()}`)
      .join("\n\n");
    const { id } = await api("POST", "/api/requests", { game, title, body, versions, icon: Number(icon) });
    location.href = `/requests/${id}`;
  } catch (failure) {
    showError(byId("post-error"), failure.message);
    submit.disabled = false;
  }
}
