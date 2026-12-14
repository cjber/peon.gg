// One addon's facts from the CurseForge Core API, for the builds on peon.gg.

import { Refusal } from "./board.js";

const API = "https://api.curseforge.com/v1";
const WOW = 1;
const ADDONS = 1;
// CurseForge's version type for WoW: Forever, from /v1/games/1/version-types.
const FOREVER = 88568;

async function call(path, key, init = {}) {
  const response = await fetch(API + path, { ...init, headers: { ...init.headers, "x-api-key": key } });
  if (!response.ok) throw new Error(`CurseForge answered ${response.status} for ${path}`);
  return (await response.json()).data;
}

const foreverFiles = (mod) => mod.latestFiles.filter((file) => file.sortableGameVersions.some((version) => version.gameVersionTypeId === FOREVER));

// `released` is the newest file for WoW: Forever; an addon for several versions of the game has others.
const facts = (mod) => ({
  project: mod.id,
  url: mod.links.websiteUrl,
  name: mod.name,
  author: mod.authors[0].name,
  image: mod.screenshots[0].url,
  downloads: mod.downloadCount,
  released: Math.floor(Math.max(...foreverFiles(mod).map((file) => Date.parse(file.fileDate))) / 1000),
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
  if (!foreverFiles(mod).length) throw new Refusal(400, `${mod.name} has no file for WoW: Forever yet.`);
  if (!mod.screenshots.length) throw new Refusal(400, `Add an in-game screenshot to ${mod.name} on CurseForge first, so people can see it.`);
  return facts(mod);
}

/** Current facts for addons already added. One that could no longer be added is left out. */
export async function readAddons(projects, key) {
  const mods = await call("/mods", key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modIds: projects }),
  });
  return mods.filter((mod) => mod.isAvailable && mod.screenshots.length && foreverFiles(mod).length).map(facts);
}
