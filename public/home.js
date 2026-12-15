// The home page: the village, what a peon is, and every game, each opening its own page of requests.

import { el } from "./lib/data.js";
import { GAMES, gameBySlug } from "./lib/games.js";
import { api, plural, showError, showNews } from "./lib/requests.js";
import { openVillage, villageOf } from "./lib/village.js";

const byId = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// A game's page was at /?game=<slug> before it had its own address.
const moved = gameBySlug(params.get("game"));
if (moved) location.replace(`/${GAMES.get(moved).slug}`);
const signIn = params.get("sign-in");
if (signIn) {
  showError(byId("sign-in-error"), signIn === "banned" ? "This Discord account is banned from peon.gg." : "Discord could not sign you in. Try again.");
  history.replaceState(null, "", "/");
}

const byName = [...GAMES].toSorted(([, a], [, b]) => a.name.localeCompare(b.name));
const top = byId("top-games");
const find = byId("find");
// Each game's tile in the list of every game, by id.
const tiles = new Map(byName.map(([id]) => [id, tile(id)]));
byId("all-games").replaceChildren(...tiles.values());
// A browser that reloads the page puts back what was typed.
filter();
find.addEventListener("input", filter);
new ResizeObserver(fitTop).observe(top);

Promise.all([openVillage(byId("village")), api("GET", "/api/board")])
  .then(([show, board]) => {
    show(villageOf(board));
    showNews(board.me);
  })
  .catch(console.error);
const counts = await api("GET", "/api/games")
  .then(({ games }) => new Map(games))
  .catch((failure) => {
    console.error(failure);
  });
// Without the counts, no game is said to have none.
if (counts) for (const [id, item] of tiles) item.querySelector(".tile-count").textContent = asked(counts.get(id));
top.replaceChildren(...[...(counts?.keys() ?? [])].filter((id) => GAMES.has(id)).map((id) => tile(id, asked(counts.get(id)))));
filter();
fitTop();

function tile(id, count = "") {
  const { slug, name, tile: art, icon } = GAMES.get(id);
  return el(
    "li",
    {},
    el(
      "a",
      { class: "tile", href: `/${slug}` },
      // A game without box art on CurseForge's servers shows its square icon.
      el("img", { class: art ? null : "is-icon", src: art ?? icon, alt: "", width: 285, height: 380, loading: "lazy" }),
      el("span", { class: "tile-name", text: name }),
      el("span", { class: "tile-count", text: count }),
    ),
  );
}

function asked(requests) {
  return requests ? plural(requests, "request") : "Be the first to ask";
}

// The most asked for fill one row, as many as fit across the window. On a phone the row runs in columns of its own and
// scrolls sideways instead.
function fitTop() {
  const style = getComputedStyle(top);
  const fit = style.gridAutoFlow.startsWith("column") ? Infinity : style.gridTemplateColumns.split(" ").length;
  for (const [index, item] of [...top.children].entries()) item.hidden = index >= fit;
}

function filter() {
  const words = find.value.trim().toLowerCase();
  for (const [id, item] of tiles) item.hidden = !GAMES.get(id).name.toLowerCase().includes(words);
  byId("top-panel").hidden = Boolean(words) || top.children.length === 0;
  byId("no-games").hidden = [...tiles.values()].some((item) => !item.hidden);
}
