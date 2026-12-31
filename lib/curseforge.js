// One addon's or mod's facts from the CurseForge Core API, for the builds on peon.gg.

import { aWord, GAMES } from "../public/lib/games.js";
import { VERSIONS } from "../public/lib/versions.js";
import { Refusal } from "./board.js";

const API = "https://api.curseforge.com/v1";

async function call(path, key, init = {}) {
  const response = await fetch(API + path, { ...init, headers: { ...init.headers, "x-api-key": key } });
  if (!response.ok) throw new Error(`CurseForge answered ${response.status} for ${path}`);
  return (await response.json()).data;
}

/**
 * latestFiles holds only a few of a project's files, while latestFilesIndexes names the newest one for each game version.
 * Read the ones latestFiles leaves out, so that facts() sees a file for every version the project has.
 */
async function withIndexedFiles(mods, key) {
  const types = new Set([...VERSIONS.values()].map(({ game, curseforge }) => `${game} ${curseforge}`));
  const missing = mods.flatMap((mod) => {
    const listed = new Set(mod.latestFiles.map((file) => file.id));
    return (mod.latestFilesIndexes ?? [])
      .filter((index) => types.has(`${mod.gameId} ${index.gameVersionTypeId}`) && !listed.has(index.fileId))
      .map((index) => index.fileId);
  });
  if (!missing.length) return mods;
  const files = await call("/mods/files", key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileIds: [...new Set(missing)] }),
  });
  return mods.map((mod) => ({ ...mod, latestFiles: [...mod.latestFiles, ...files.filter((file) => file.modId === mod.id)] }));
}

function facts(mod) {
  // Keep full precision while ordering. Two uploads can have the same fileDate, in which case
  // the larger file ID gives a stable choice even if CurseForge reorders latestFiles.
  const latest = mod.latestFiles
    .filter((file) => file.isAvailable && Number.isSafeInteger(file.id) && file.id > 0)
    .map((file) => ({ ...file, uploaded: Date.parse(file.fileDate) }))
    .filter((file) => Number.isFinite(file.uploaded))
    .sort((a, b) => b.uploaded - a.uploaded || b.id - a.id);
  const files = {};
  for (const [version, { game, curseforge }] of VERSIONS) {
    if (game !== mod.gameId) continue;
    const file = latest.find((file) => file.sortableGameVersions.some(({ gameVersionTypeId }) => gameVersionTypeId === curseforge));
    if (file) {
      files[version] = { id: file.id, released: Math.floor(file.uploaded / 1000) };
      if (mod.gameId === 1 && mod.allowModDistribution === true && file.downloadUrl && file.modId === mod.id) files[version].archive = file;
    }
  }
  return {
    project: mod.id,
    game: mod.gameId,
    url: mod.links.websiteUrl,
    name: mod.name,
    author: mod.authors[0].name,
    image: mod.screenshots[0].url,
    downloads: mod.downloadCount,
    files,
    newest: latest.length ? Math.floor(latest[0].uploaded / 1000) : null,
  };
}

/** The path and slug of a link to a project's CurseForge page for this game, in any of its classes, or a Refusal. */
function slugFrom(link, game) {
  const { slug: gameSlug, word } = GAMES.get(game);
  const example = `curseforge.com/${gameSlug}/${word}s/name`;
  let url;
  try {
    url = new URL(String(link).trim());
  } catch {
    throw new Refusal(400, `Paste the link to the ${word}'s page on CurseForge.`);
  }
  const [, path, linkGame, slug] = url.pathname.match(/^(\/([a-z0-9-]+)\/[a-z0-9-]+\/([a-z0-9-]+))(?:\/|$)/) ?? [];
  if (!/^(www\.)?curseforge\.com$/.test(url.hostname) || linkGame !== gameSlug) {
    throw new Refusal(400, `That is not ${aWord(word)}'s page on CurseForge. The link looks like ${example}.`);
  }
  return { path, slug };
}

/** The facts of the project at this link, for this game. */
export async function findAddon(link, game, key) {
  const { path, slug } = slugFrom(link, game);
  const { word } = GAMES.get(game);
  const mods = await call(`/mods/search?${new URLSearchParams({ gameId: game, slug })}`, key);
  // Two classes of a game can each have a project with this slug: the one linked is at the same path.
  const mod = mods.find((entry) => entry.slug === slug && entry.isAvailable && new URL(entry.links.websiteUrl).pathname.replace(/\/$/, "") === path);
  if (!mod) throw new Refusal(404, `CurseForge has no public ${word} at that link yet. New projects show up once they are approved.`);
  if (!mod.screenshots.length) throw new Refusal(400, `${mod.name} has no screenshot on CurseForge. Once its author adds one, you can add it here.`);
  const [read] = await withIndexedFiles([mod], key);
  return facts(read);
}

/** The addons or mods for this game that CurseForge finds for these words, with a file for this version of it when it has versions. */
export async function searchAddons(words, game, version, key) {
  const query = new URLSearchParams({ gameId: game, searchFilter: words, pageSize: 8 });
  if (version) query.set("gameVersionTypeId", VERSIONS.get(version).curseforge);
  return (await call(`/mods/search?${query}`, key)).map((mod) => ({ name: mod.name, summary: mod.summary, url: mod.links.websiteUrl }));
}

/** Current facts for addons already added. One that could no longer be added is left out. */
export async function readAddons(projects, key) {
  const mods = await call("/mods", key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modIds: projects }),
  });
  const listed = mods.filter((mod) => mod.isAvailable && mod.screenshots.length);
  return (await withIndexedFiles(listed, key)).map(facts);
}
