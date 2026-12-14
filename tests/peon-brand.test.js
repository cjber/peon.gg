// The parts of .agents/skills/peon-brand/SKILL.md that are plain facts about the files.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { formatMoney } from "../peon/lib/data.js";
import { ICON_CHOICES } from "../peon/lib/icon-choices.js";
import { nodeKind, nodesInZone } from "../peon/lib/gathering.js";
import { planProfession } from "../peon/lib/profession.js";

const root = new URL("../peon/", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");
const PAGES = [
  "index.html",
  "404.html",
  "route/index.html",
  "professions/index.html",
  "gathering/index.html",
  "requests/index.html",
  "privacy/index.html",
];
const SCRIPTS = [
  "home.js",
  "route/route.js",
  "professions/professions.js",
  "gathering/gathering.js",
  "request.js",
  "privacy/privacy.js",
  "lib/map.js",
  "lib/requests.js",
  "lib/village.js",
  "lib/icon-choices.js",
];
const css = read("tools.css").replace(/\/\*[\s\S]*?\*\//g, "");

test("colours are named once, in :root", () => {
  const rules = css.replace(/:root\s*\{[^}]*\}/g, "");
  assert.deepEqual(rules.match(/#[0-9a-f]{3,8}\b(?=[^{}]*\})|rgba?\(|hsla?\(/gi) ?? [], []);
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

test("every way to travel is drawn, and nothing else", () => {
  const drawn = [...read("glyphs.svg").matchAll(/<symbol id="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(drawn.sort(), ["boat", "flight", "lift", "portal", "tram", "walk", "zeppelin"]);
});

test("every item, recipe, profession and node has its icon, and no other icon is kept", () => {
  const icons = JSON.parse(read("data/icons.json"));
  const { professions } = JSON.parse(read("data/professions.json"));
  const recipes = professions.map(({ slug }) => JSON.parse(read(`data/profession-${slug}.json`)));
  const wanted = {
    professions: professions.map(({ slug }) => slug),
    nodes: JSON.parse(read("data/gathering.json")).nodes.map(({ id }) => String(id)),
    items: recipes.flatMap((data) => Object.keys(data.items)),
    spells: recipes.flatMap((data) => data.recipes.filter(({ output }) => !output).map(({ id }) => String(id))),
  };
  for (const [group, ids] of Object.entries(wanted)) {
    assert.deepEqual(Object.keys(icons[group]).sort(), [...new Set(ids)].sort(), group);
  }
  const named = new Set(Object.values(icons).flatMap((group) => Object.values(group)).map((id) => `${id}.webp`));
  assert.deepEqual(fs.readdirSync(new URL("icons/", root)).sort(), [...named].sort());
  for (const id of ICON_CHOICES.keys()) assert.ok(named.has(`${id}.webp`), `icon choice ${id}`);
});

test("the home page's icons are the ones the tools show", () => {
  const icons = JSON.parse(read("data/icons.json"));
  const html = read("index.html");
  const professionIcons = [...html.matchAll(/p=([a-z-]+)"><img class="slot" src="icons\/(\d+)\.webp"/g)];
  assert.equal(professionIcons.length, Object.keys(icons.professions).length);
  for (const [, slug, icon] of professionIcons) assert.equal(Number(icon), icons.professions[slug], slug);
  const { nodes } = JSON.parse(read("data/gathering.json"));
  const nodeIcons = [...html.matchAll(/class="slot small" src="icons\/(\d+)\.webp"[^>]*>([^<]+)</g)];
  assert.equal(nodeIcons.length, homeTable("gather-zones").length * 2);
  for (const [, icon, name] of nodeIcons) assert.equal(Number(icon), icons.nodes[nodes.find((node) => node.name === name).id], name);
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
      .replaceAll(' aria-current="page"', "")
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

test("no page or script contains a dash, arrow, middle dot or emoji", () => {
  for (const path of [...PAGES, ...SCRIPTS]) {
    const found = read(path).match(/[\u2013\u2014\u00b7\u2190-\u21ff\u2600-\u27bf]|&(?:mdash|ndash|middot|rarr);|\p{Extended_Pictographic}/u);
    assert.equal(found, null, `${path}: ${found?.[0]}`);
  }
});

test("the home page lists every zone the gathering maps can open", () => {
  const { zones } = JSON.parse(read("data/gathering.json"));
  const linked = [...read("index.html").matchAll(/href="gathering\/\?z=(\d+)"/g)].map((match) => Number(match[1]));
  assert.deepEqual([...new Set(linked)].sort((a, b) => a - b), Object.keys(zones).map(Number).sort((a, b) => a - b));
});

// The text of each body cell in one table on the home page.
function homeTable(id) {
  const body = read("index.html").match(new RegExp(`<table id="${id}">[\\s\\S]*?<tbody>([\\s\\S]*?)</tbody>`))[1];
  return body
    .trim()
    .split("\n")
    .map((row) => ({
      link: row.match(/href="([^"]+)"/)[1],
      cells: [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((match) => match[1].replace(/<[^>]+>/g, "")),
    }));
}

test("the home page's profession costs are what the calculator gives, cheapest first", () => {
  const { professions } = JSON.parse(read("data/professions.json"));
  const expected = professions
    .map(({ name, slug, ranks }) => {
      const sources = { trainer: true, vendor: true, known: true };
      const plan = planProfession(JSON.parse(read(`data/profession-${slug}.json`)), ranks, { from: 1, to: 300, prices: {}, sell: false, sources });
      const ranges = [];
      for (const { from, to } of plan.steps) {
        if (ranges.at(-1)?.[1] === from) ranges.at(-1)[1] = to;
        else ranges.push([from, to]);
      }
      return { total: plan.total, link: `professions/?p=${slug}`, cells: [name, ranges.map((range) => range.join(" to ")).join(", "), formatMoney(plan.total)] };
    })
    .sort((a, b) => a.total - b.total)
    .map(({ link, cells }) => ({ link, cells }));
  assert.deepEqual(homeTable("profession-costs"), expected);
});

test("the home page's top herb and ore have the most places in each zone", () => {
  const gathering = JSON.parse(read("data/gathering.json"));
  const zones = Object.values(JSON.parse(read("data/maps.json"))).flatMap((map) => map.zones);
  const rows = homeTable("gather-zones");
  assert.ok(rows.length > 0);
  for (const { link, cells } of rows) {
    const zone = zones.find(({ id }) => link === `gathering/?z=${id}`);
    const entries = nodesInZone(gathering, String(zone.id)).sort((a, b) => b.count - a.count);
    const top = (kind) => entries.find((entry) => nodeKind(entry.node) === kind).node.name;
    assert.deepEqual(cells, [zone.name, `${zone.low} to ${zone.high}`, top("herb"), top("ore")]);
  }
});

test("each line in _headers sets one header", () => {
  for (const line of read("_headers").split("\n").filter((text) => text.startsWith("  "))) {
    assert.equal(line.match(/(?:^|\s)[A-Z][A-Za-z-]+: /g)?.length, 1, line);
  }
});
