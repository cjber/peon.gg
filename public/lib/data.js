// Shared helpers for the peon.gg tools.

// Fetches one of the JSON files in ../data/, resolved from this module so every page can call it.
export async function loadData(name) {
  const url = new URL("../data/" + name, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Could not load " + name + " (HTTP " + response.status + ").");
  }
  return response.json();
}

// Durations are whole seconds; hours drop the seconds, everything shorter keeps them.
export function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "unknown";
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) return hours + "h " + minutes + "m";
  if (minutes > 0) return minutes + "m " + rest + "s";
  return rest + "s";
}

// Copper in, the game's gold, silver and copper out, without zero parts.
export function formatMoney(copper) {
  if (!Number.isFinite(copper)) return "unknown";
  const rounded = Math.round(copper);
  const total = Math.abs(rounded);
  const gold = Math.floor(total / 10000);
  const silver = Math.floor((total % 10000) / 100);
  const rest = total % 100;
  const parts = [];
  if (gold > 0) parts.push(gold + "g");
  if (silver > 0) parts.push(silver + "s");
  if (rest > 0) parts.push(rest + "c");
  if (parts.length === 0) return "0c";
  return (rounded < 0 ? "-" : "") + parts.join(" ");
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

const SVG = "http://www.w3.org/2000/svg";

// One drawing from glyphs.svg, in the colour of the text around it.
export function glyph(name) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", new URL("../glyphs.svg#" + name, import.meta.url).href);
  svg.append(use);
  return svg;
}

// A framed game icon, by its file ID in icons.json. size is "small", "large" or nothing; a quality colours the
// frame as a bag does.
export function slot(icon, size, quality) {
  const src = new URL(`../icons/${icon}.webp`, import.meta.url).href;
  const classes = ["slot", size, quality > 1 && "quality-" + quality].filter(Boolean).join(" ");
  return el("img", { class: classes, src, alt: "", loading: "lazy" });
}

// The same text as formatMoney, with each unit in its coin's colour.
export function money(copper) {
  const parts = formatMoney(copper).split(/([gsc])(?= |$)/);
  return el(
    "span",
    { class: "money" },
    parts.map((part) => (/^[gsc]$/.test(part) ? el("span", { class: "unit-" + part, text: part }) : part)),
  );
}
