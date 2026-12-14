// One addon's facts from the CurseForge Core API, for the builds on peon.gg.

import { VERSIONS } from "../public/lib/versions.js";
import { Refusal } from "./board.js";

const API = "https://api.curseforge.com/v1";
const WOW = 1;
const ADDONS = 1;

async function call(path, key, init = {}) {
  const response = await fetch(API + path, { ...init, headers: { ...init.headers, "x-api-key": key } });
  if (!response.ok) throw new Error(`CurseForge answered ${response.status} for ${path}`);
  return (await response.json()).data;
}

// When the addon's newest file for each version of the game came out, like { forever: 1765000000 }.
function releases(mod) {
  const newest = {};
  for (const [version, { curseforge }] of VERSIONS) {
    const files = mod.latestFiles.filter((file) => file.sortableGameVersions.some(({ gameVersionTypeId }) => gameVersionTypeId === curseforge));
    if (files.length) newest[version] = Math.floor(Math.max(...files.map((file) => Date.parse(file.fileDate))) / 1000);
  }
  return newest;
}

const facts = (mod) => ({
  project: mod.id,
  url: mod.links.websiteUrl,
  name: mod.name,
  author: mod.authors[0].name,
  image: mod.screenshots[0].url,
  downloads: mod.downloadCount,
  released: releases(mod),
});

/** The slug in a link to an addon's CurseForge page, or a Refusal. */
export function slugFrom(link) {
  let url;
  try {
    url = new URL(String(link).trim());
  } catch {
    throw new Refusal(400, "Paste the link to the addon's page on CurseForge.");
  }
  const slug = url.pathname.match(/^\/wow\/addons\/([a-z0-9-]+)(?:\/|$)/)?.[1];
  if (!/^(www\.)?curseforge\.com$/.test(url.hostname) || !slug) {
    throw new Refusal(400, "That is not an addon's page on CurseForge. The link looks like curseforge.com/wow/addons/name.");
  }
  return slug;
}

export async function findAddon(link, key) {
  const slug = slugFrom(link);
  const mods = await call(`/mods/search?gameId=${WOW}&classId=${ADDONS}&slug=${slug}`, key);
  const mod = mods.find((entry) => entry.slug === slug && entry.isAvailable);
  if (!mod) throw new Refusal(404, "CurseForge has no public addon at that link yet. New projects show up once they are approved.");
  if (!mod.screenshots.length) throw new Refusal(400, `${mod.name} has no screenshot on CurseForge. Once its author adds one, you can add it here.`);
  return facts(mod);
}

/** The addons CurseForge finds for these words, with a file for this version of the game. */
export async function searchAddons(words, version, key) {
  const query = new URLSearchParams({
    gameId: WOW,
    classId: ADDONS,
    gameVersionTypeId: VERSIONS.get(version).curseforge,
    searchFilter: words,
    pageSize: 8,
  });
  return (await call(`/mods/search?${query}`, key)).map((mod) => ({ name: mod.name, summary: mod.summary, url: mod.links.websiteUrl }));
}

/** Current facts for addons already added. One that could no longer be added is left out. */
export async function readAddons(projects, key) {
  const mods = await call("/mods", key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modIds: projects }),
  });
  return mods.filter((mod) => mod.isAvailable && mod.screenshots.length).map(facts);
}
