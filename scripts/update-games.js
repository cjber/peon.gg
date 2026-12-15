// Writes public/lib/games.js from the CurseForge Core API: every game it serves, with its cover art and the category icons
// a request can wear. Then fails when a game in public/lib/versions.js has a version type newer than the newest there,
// since CurseForge numbers version types in the order it adds them.
//
//   CURSEFORGE_API_KEY=... node scripts/update-games.js [--check]
//
// --check writes nothing, and fails when games.js is out of date too.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { GAMES } from "../public/lib/games.js";
import { VERSIONS } from "../public/lib/versions.js";

const check = process.argv.includes("--check");

const API = "https://api.curseforge.com/v1";
const key = process.env.CURSEFORGE_API_KEY;
if (!key) throw new Error("Set CURSEFORGE_API_KEY");

async function call(path) {
  const response = await fetch(API + path, { headers: { "x-api-key": key } });
  if (!response.ok) throw new Error(`CurseForge answered ${response.status} for ${path}`);
  return (await response.json()).data;
}

// What players ask for: "addon" in the games where CurseForge calls them that, such as World of Warcraft, and "mod" in the rest.
const wordFor = (classes) => (classes.some(({ name }) => name === "Addons") && !classes.some(({ name }) => name === "Mods") ? "addon" : "mod");

// Every game CurseForge serves, 50 at a time.
const served = [];
for (let index = 0; ; index += 50) {
  const page = await call(`/games?index=${index}&pageSize=50`);
  served.push(...page);
  if (page.length < 50) break;
}

// Box art only from CurseForge's own servers, the only others the site loads pictures from.
const TILE_HOSTS = new Set(["media.forgecdn.net", "cfcore-assets.forgecdn.net"]);
const tileOf = (url) => (url && TILE_HOSTS.has(URL.parse(url)?.hostname) ? url : null);

const games = [];
for (const game of served) {
  const categories = await call(`/categories?gameId=${game.id}`);
  const classes = categories.filter(({ isClass }) => isClass);
  // The categories at the top of its mods or addons, or of every class in a game that has neither, once each by name. A game
  // whose categories have no icons gets its own.
  const main = classes.filter(({ name }) => /^(mods?|addons)$/i.test(name));
  const asked = new Set((main.length ? main : classes).map(({ id }) => id));
  const icons = [
    ...new Map(
      categories
        .filter(({ isClass, parentCategoryId, classId, iconUrl }) => !isClass && parentCategoryId === classId && asked.has(classId) && iconUrl)
        .toSorted((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
        .map(({ id, name, iconUrl }) => [name, [id, name, iconUrl]]),
    ).values(),
  ];
  if (!icons.length) icons.push([game.id, game.name, game.assets.iconUrl]);
  games.push({
    id: game.id,
    slug: game.slug,
    name: game.name,
    word: wordFor(classes),
    tile: tileOf(game.assets.tileUrl),
    icon: game.assets.iconUrl,
    icons,
  });
}

// A game or icon that CurseForge stops serving stays, so that the requests already made for it still show.
for (const [id, kept] of GAMES) {
  const game = games.find((served) => served.id === id);
  if (!game) games.push({ id, ...kept });
  else game.icons.push(...kept.icons.filter(([icon]) => !game.icons.some(([id]) => id === icon)));
}
games.sort((a, b) => a.id - b.id);

const wrong = [];
const lines = games.map(({ id, ...game }) => `  [${id}, ${JSON.stringify(game)}],`);
if (check && JSON.stringify(games.map(({ id, ...game }) => [id, game])) !== JSON.stringify([...GAMES]))
  wrong.push("public/lib/games.js is out of date: run scripts/update-games.js");
if (!check)
  writeFileSync(
    new URL("../public/lib/games.js", import.meta.url),
    `// Written by scripts/update-games.js from the CurseForge Core API; run it again rather than editing this file. Each game by its
// CurseForge id: \`word\` is what its players call what they ask for ("addon" or "mod"), \`tile\` its box art (null when CurseForge
// keeps none on its own servers), \`icon\` its square icon, and \`icons\` the category icons a request for it can wear, as
// [category id, name, address]. World of Warcraft's requests wear the game's own icons instead,
// from icon-choices.js.
export const GAMES = new Map([
${lines.join("\n")}
]);

/** A game by the slug in its CurseForge links, such as "minecraft". */
export const gameBySlug = (slug) => [...GAMES].find(([, game]) => game.slug === slug)?.[0];

/** Words with "a" or "an" before them: "an addon", "a Minecraft mod". */
export const aWord = (words) => \`\${/^[aeiou]/i.test(words) ? "an" : "a"} \${words}\`;
`,
  );
console.log(`${games.length} games`);

// Each game's page is peon.gg/<slug>, from functions/[game].js. Only the paths in public/_routes.json reach a function, so each
// game's path is listed there. A slug can never be a page's own folder or file, which it would hide.
const taken = readdirSync(new URL("../public", import.meta.url)).map((name) => name.replace(/\.[^.]*$/, ""));
for (const { slug } of games) if (taken.includes(slug)) wrong.push(`The game slug ${slug} is the name of something in public/`);
const routesFile = new URL("../public/_routes.json", import.meta.url);
const routes = JSON.parse(readFileSync(routesFile, "utf8"));
const before = new Set([...GAMES.values()].map(({ slug }) => `/${slug}`));
routes.include = [...routes.include.filter((path) => !before.has(path)), ...games.map(({ slug }) => `/${slug}`)];
const routesText = `${JSON.stringify(routes, null, 2)}\n`;
const sameRoutes = JSON.stringify(routes) === JSON.stringify(JSON.parse(readFileSync(routesFile, "utf8")));
if (check && !sameRoutes) wrong.push("public/_routes.json is out of date: run scripts/update-games.js");
if (!check) writeFileSync(routesFile, routesText);

for (const game of new Set([...VERSIONS.values()].map((version) => version.game))) {
  const newest = Math.max(...[...VERSIONS.values()].filter((version) => version.game === game).map(({ curseforge }) => curseforge));
  for (const type of await call(`/games/${game}/version-types`)) {
    if (type.id > newest && type.status === 1)
      wrong.push(`${games.find(({ id }) => id === game)?.name ?? game} has a new version type: ${type.name} (${type.id})`);
  }
}
for (const line of wrong) console.error(line);
process.exitCode = wrong.length ? 1 : 0;
