// The village on the home page: one picture for each number of released addons, with the orcs moving in front of it
// and names over the houses and builders. data/village.json says where everything stands, as shares of the picture.

import { el, loadData } from "./data.js";

const FRAMES = 12;
const STEPS = `steps(${FRAMES}, jump-none)`;
const SWING = 1000;
const BREATH = 2467;
const STRIDE = 1066;
// How many of the picture's yards an orc covers in a second, and the seconds before it comes back.
const PACE = 6.9;
const AWAY = 5;
const BUILDERS = ["w0", "w1", "w2", "w3"];

const percent = (share) => `${share * 100}%`;

/**
 * What the village shows of a board: the house being built is the request somebody claimed last, or the top one without a
 * build while nobody has claimed any.
 */
export function villageOf({ requests, claims, builds }) {
  const href = (id) => `/requests/${id}`;
  const [claim] = claims;
  const top = requests.find(({ builds }) => !builds);
  const once = (list) => list.filter(({ name }, index) => list.findIndex((other) => other.name === name) === index);
  return {
    site: claim
      ? { name: claim.title, note: "Being built", href: href(claim.request) }
      : top && { name: top.title, note: "Needs a builder", href: href(top.id) },
    builders: once(claims.map(({ user, request }) => ({ name: user, href: href(request) }))),
    houses: once(builds.map(({ name, request }) => ({ name, href: href(request) }))),
  };
}

/**
 * Fills `root`, which holds the picture. Returns a function that shows the board: `site` is the request on the
 * half-built house ({ name, note, href }), `builders` and `houses` are lists of { name, href }, newest first.
 */
export async function openVillage(root) {
  const layout = await loadData("village.json");
  const phone = matchMedia("(max-width: 820px)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const picture = root.querySelector("picture");
  let board = { site: null, builders: [], houses: [] };

  function show() {
    const view = phone.matches ? "phone" : "wide";
    const { orcs, site, plots, yard } = layout[view];
    const houses = board.houses.slice(0, plots.length).reverse();
    const builders = board.builders.slice(0, BUILDERS.length);
    const orc = (name, time) => sprite(`/village/${view}-${name}.webp`, orcs[name].rect, still.matches ? 0 : time);

    picture.querySelector("source").srcset = `/village/phone-${houses.length}.webp`;
    picture.querySelector("img").src = `/village/wide-${houses.length}.webp`;
    root.replaceChildren(
      picture,
      ...builders.map((_, index) => orc(BUILDERS[index], SWING)),
      orc("guard", BREATH),
      ...(still.matches ? [] : walkers(orc("right", STRIDE), orc("left", STRIDE), orcs, yard)),
      // In the order they keep their place when two would overlap.
      ...(board.site ? [nameplate({ ...board.site, className: "is-site" }, site)] : []),
      ...builders.map((builder, index) => nameplate(builder, orcs[BUILDERS[index]].head)),
      ...houses.map((house, index) => nameplate(house, plots[index])),
    );
    placeNames(root);
  }

  phone.addEventListener("change", show);
  still.addEventListener("change", show);
  new ResizeObserver(() => placeNames(root)).observe(root.parentElement);
  document.fonts.addEventListener("loadingdone", () => placeNames(root));
  show();
  return (next) => {
    board = next;
    show();
  };
}

function sprite(src, [x, y, width, height], time) {
  const node = el("div", { class: "orc" });
  Object.assign(node.style, {
    left: percent(x),
    top: percent(y),
    width: percent(width),
    height: percent(height),
    backgroundImage: `url("${src}")`,
    backgroundSize: `${FRAMES * 100}% 100%`,
  });
  if (time) node.animate({ backgroundPositionX: ["0%", "100%"] }, { duration: time, iterations: Infinity, easing: STEPS });
  return node;
}

// One orc crosses the yard to the right, then comes back.
function walkers(right, left, orcs, yard) {
  const crossing = (1 + orcs.right.rect[2] * 2) / (yard * PACE);
  const round = 2 * (crossing + AWAY);
  const cross = (node, [x, , width], from, to, start) => {
    const at = (edge) => `translateX(${((edge - x) / width) * 100}%)`;
    const begin = start / round;
    const end = (start + crossing) / round;
    const path = [
      { transform: at(from), offset: 0 },
      { transform: at(from), offset: begin },
      { transform: at(to), offset: end },
      { transform: at(to), offset: 1 },
    ];
    node.animate(path, { duration: round * 1000, iterations: Infinity });
    return node;
  };
  return [cross(right, orcs.right.rect, -orcs.right.rect[2], 1, 0), cross(left, orcs.left.rect, 1, -orcs.left.rect[2], crossing + AWAY)];
}

function nameplate({ name, note, href, className = "" }, [x, y]) {
  const node = el("a", { class: `nameplate ${className}`, href }, name, note && el("small", { text: note }));
  node.dataset.x = x;
  node.dataset.y = y;
  return node;
}

// Keeps every name inside the yard. One that would cover the yard's box or a name placed before it moves up a line, and is
// left out if that covers something too.
function placeNames(root) {
  const scene = root.getBoundingClientRect();
  const yard = root.parentElement.getBoundingClientRect();
  const taken = [root.parentElement.querySelector(".ask-box").getBoundingClientRect()];
  for (const node of root.querySelectorAll(".nameplate")) {
    const { offsetWidth: width, offsetHeight: height } = node;
    const x = scene.left + node.dataset.x * scene.width;
    const left = Math.min(Math.max(x - width / 2, yard.left + 6), yard.right - width - 6);
    const foot = scene.top + node.dataset.y * scene.height;
    // With room at the sides, so two names never read as one.
    const box = [foot - height, foot - 2 * height]
      .map((y) => Math.max(y, yard.top + 6))
      .map((top) => ({ left: left - 4, top, right: left + width + 4, bottom: top + height }))
      .find((spot) => !taken.some((other) => overlap(spot, other)));
    const shown = box && x > yard.left && x < yard.right;
    node.style.visibility = shown ? "" : "hidden";
    if (!shown) continue;
    node.style.left = `${left - scene.left}px`;
    node.style.top = `${box.top - scene.top}px`;
    taken.push(box);
  }
}

function overlap(one, other) {
  return one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;
}
