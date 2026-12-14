// Shared helpers for the peon.gg pages.

import { GAMES } from "./games.js";

// Fetches one of the JSON files in ../data/, resolved from this module so every page can call it.
export async function loadData(name) {
  const url = new URL("../data/" + name, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Could not load " + name + " (HTTP " + response.status + ").");
  }
  return response.json();
}

// props: class, text, dataset, aria-* and other attributes, and event names (or on<event>) as
// functions. Children may be nodes, strings or nested arrays.
export function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === "function") {
      node.addEventListener(key.startsWith("on") ? key.slice(2) : key, value);
    } else if (key === "class") {
      node.className = value;
    } else if (key === "text") {
      node.textContent = value;
    } else if (key === "dataset") {
      Object.assign(node.dataset, value);
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

// A request's framed icon: World of Warcraft's own, by its file ID in the game, or a category's from CurseForge for any other
// game. size is "large" or nothing.
export function slot(icon, size, game = 1) {
  const src = game === 1 ? new URL(`../icons/${icon}.webp`, import.meta.url).href : GAMES.get(game).icons.find(([id]) => id === icon)?.[2];
  return el("img", { class: size ? `slot ${size}` : "slot", src, alt: "", loading: "lazy" });
}
