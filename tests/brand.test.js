// The parts of .agents/skills/peon-brand/SKILL.md that are plain facts about the files.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { GAMES } from "../public/lib/games.js";
import { ICON_CHOICES } from "../public/lib/icon-choices.js";
import { VERSIONS } from "../public/lib/versions.js";

const root = new URL("../public/", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");
const PAGES = [
  "index.html",
  "game/index.html",
  "404.html",
  "requests/index.html",
  "privacy/index.html",
  "leaderboard/index.html",
  "build/index.html",
  "account/index.html",
  "authorize/index.html",
];
const SCRIPTS = [
  "home.js",
  "game.js",
  "request.js",
  "account/account.js",
  "build/build.js",
  "lib/data.js",
  "lib/icon-choices.js",
  "lib/key.js",
  "lib/leaders.js",
  "lib/requests.js",
  "lib/versions.js",
  "lib/village.js",
  "leaderboard/leaderboard.js",
];
const css = read("tools.css").replace(/\/\*[\s\S]*?\*\//g, "");

test("colours are named once, in :root", () => {
  const rules = css.replace(/:root\s*\{[^}]*\}/g, "");
  assert.deepEqual(rules.match(/#[0-9a-f]{3,8}\b(?=[^{}]*\})|rgba?\(|hsla?\(/gi) ?? [], []);
});

test("corners are square", () => {
  assert.deepEqual(css.match(/border-radius:(?! 0;)[^;]*/g) ?? [], []);
});

test("the stylesheet uses the two brand faces and files that exist", () => {
  const faces = [...css.matchAll(/@font-face\s*\{[^}]*?font-family:\s*"([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(faces)].sort(), ["Alegreya Sans", "Grenze"]);
  const files = new Set([...css.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]));
  for (const path of files) assert.ok(fs.existsSync(new URL(path, root)), path);
  for (const name of fs.readdirSync(new URL("fonts/", root)).filter((entry) => !entry.endsWith(".txt"))) {
    assert.ok(files.has(`fonts/${name}`), `fonts/${name} is unused`);
  }
});

test("text stays large enough to read", () => {
  const sizes = (text) => [...text.matchAll(/font(?:-size)?:[^;]*?([\d.]+)px/g)].map((match) => Number(match[1]));
  assert.ok(Math.min(...sizes(css)) >= 14);
  const links = [...css.matchAll(/\.site-nav a \{[^}]*\}/g)].flatMap(([rule]) => sizes(rule));
  assert.ok(links.length > 0 && Math.min(...links) >= 18, `header links are ${links}px`);
});

test("the icons a player can choose are the only ones kept", () => {
  const wanted = [...ICON_CHOICES.keys()].map((id) => `${id}.webp`);
  assert.deepEqual(fs.readdirSync(new URL("icons/", root)).sort(), wanted.sort());
});

test("every game version has its icon", () => {
  const wanted = [...VERSIONS.values()].filter(({ icon }) => icon).map(({ icon }) => icon.replace("/versions/", ""));
  assert.deepEqual(fs.readdirSync(new URL("versions/", root)).sort(), wanted.sort());
});

test("the village has every picture it can ask for, and no other", () => {
  const layout = JSON.parse(read("data/village.json"));
  const wanted = Object.entries(layout).flatMap(([view, { plots, orcs }]) =>
    [...Array(plots.length + 1).keys(), ...Object.keys(orcs)].map((name) => `${view}-${name}.webp`),
  );
  assert.deepEqual(fs.readdirSync(new URL("village/", root)).sort(), wanted.sort());
});

test("no page loads a third-party file or styles itself inline", () => {
  for (const page of PAGES) {
    const html = read(page);
    const loaded = [...html.matchAll(/<(?:script|img|link)\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => !tag.includes('rel="canonical"'));
    for (const tag of loaded) assert.doesNotMatch(tag, /(?:src|href)="(?:https?:)?\/\//, `${page}: ${tag}`);
    assert.doesNotMatch(html, /<style|\sstyle=/, page);
  }
});

test("pages share one header and footer", () => {
  const part = (html, tag) =>
    html
      .match(new RegExp(`<${tag} class="site-[\\s\\S]*?</${tag}>`))[0]
      .replace(/ aria-current="(?:page|true)"/g, "")
      .replace(/href="(?!https?:)[^"]*"/g, "href");
  const first = read(PAGES[0]);
  for (const page of PAGES) {
    for (const tag of ["header", "footer"]) assert.equal(part(read(page), tag), part(first, tag), `${page} ${tag}`);
  }
});

test("titles and descriptions are unique and fit a search result", () => {
  const titles = new Set();
  const descriptions = new Set();
  const indexed = PAGES.filter((page) => page !== "404.html");
  for (const page of indexed) {
    const html = read(page);
    const title = html.match(/<title>(.*?)<\/title>/)[1];
    const description = html.match(/<meta name="description" content="(.*?)">/)[1];
    assert.ok(title.length <= 65, `${page} title is ${title.length}`);
    assert.ok(description.length <= 160, `${page} description is ${description.length}`);
    titles.add(title);
    descriptions.add(description);
  }
  assert.equal(titles.size, indexed.length);
  assert.equal(descriptions.size, indexed.length);
});

test("no page or script contains a dash, arrow or emoji, nor a middle dot except between two counts", () => {
  for (const path of [...PAGES, ...SCRIPTS]) {
    const found = read(path)
      .replaceAll(/\$\{plural\([^)]*\)\} · \$\{plural\(/g, "")
      .match(/[\u2013\u2014\u00b7\u2190-\u21ff\u2600-\u27bf]|&(?:mdash|ndash|middot|rarr);|\p{Extended_Pictographic}/u);
    assert.equal(found, null, `${path}: ${found?.[0]}`);
  }
});

test("a page loads its module's imports with it", () => {
  const imports = (path) => {
    const found = [...read(path).matchAll(/^(?:import|\}) .*?from "(.+)";$/gm)].map(([, name]) =>
      new URL(name, new URL(path, root)).href.slice(root.href.length),
    );
    return found.flatMap((name) => [name, ...imports(name)]);
  };
  for (const page of PAGES) {
    const html = read(page);
    const module = html.match(/<script type="module"(?: blocking="render")? src="\/?(.+?)">/)?.[1];
    const named = [...html.matchAll(/rel="modulepreload" href="\/(.+?)"/g)].map(([, name]) => name);
    assert.deepEqual(named, module ? [...new Set(imports(module))].sort() : [], page);
  }
});

test("the CSP lets in every game's box art and icons", () => {
  const allowed = read("_headers")
    .match(/img-src ([^;]+)/)[1]
    .split(" ");
  for (const { tile, icon, icons } of GAMES.values())
    for (const url of [tile, icon, ...icons.map(([, , src]) => src)].filter(Boolean)) assert.ok(allowed.includes(new URL(url).origin), url);
});

test("each line in _headers sets one header", () => {
  for (const line of read("_headers")
    .split("\n")
    .filter((text) => text.startsWith("  "))) {
    assert.equal(line.match(/(?:^|\s)[A-Z][A-Za-z-]+: /g)?.length, 1, line);
  }
});

test("pages for players say nothing about AI", () => {
  for (const page of ["index.html", "game/index.html"]) {
    assert.doesNotMatch(read(page), /\bAI\b|\bagents?\b|clanker|slop|Claude|Codex/i, page);
  }
});
