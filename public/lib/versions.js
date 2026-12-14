// The versions of each game that players choose between, by the name the API uses. `game` is the game's CurseForge id and
// `curseforge` the version type in /v1/games/<game>/version-types. A game that is not here has no choice of version: CurseForge
// gives most games one version type, "Game", that every file has.
//
// For World of Warcraft, `branch` has the version's interface code in github.com/Gethe/wow-ui-source, `forum` is its forum's
// number on us.forums.blizzard.com and `icon` the game's own icon for it. Patch numbers are left out because they change every
// few weeks; scripts/check-versions.js notices when the WoW list has to change, and scripts/update-games.js when another game
// gets a new version type.
export const VERSIONS = new Map([
  ["forever", { game: 1, name: "Forever", curseforge: 88568, branch: "forever", forum: 347, icon: "/versions/forever.webp" }],
  ["retail", { game: 1, name: "Retail", curseforge: 517, branch: "live", forum: 171, icon: "/versions/retail.webp" }],
  ["mists", { game: 1, name: "Mists Classic", curseforge: 79434, branch: "classic", forum: 254, icon: "/versions/mists.webp" }],
  ["tbc", { game: 1, name: "TBC Anniversary", curseforge: 73246, branch: "classic_anniversary", forum: 335, icon: "/versions/tbc.webp" }],
  ["era", { game: 1, name: "Classic Era", curseforge: 67408, branch: "classic_era", forum: 172, icon: "/versions/era.webp" }],
  ["minecraft-26-4", { game: 432, name: "26.4", curseforge: 90730 }],
  ["minecraft-26-3", { game: 432, name: "26.3", curseforge: 88556 }],
  ["minecraft-26-2", { game: 432, name: "26.2", curseforge: 86297 }],
  ["minecraft-26-1", { game: 432, name: "26.1", curseforge: 83806 }],
  ["minecraft-1-21", { game: 432, name: "1.21", curseforge: 77784 }],
  ["minecraft-1-20", { game: 432, name: "1.20", curseforge: 75125 }],
]);

/** The names of a game's versions in the order above, or none when it has no choice of version. */
export const versionsOf = (game) => [...VERSIONS].filter(([, version]) => version.game === game).map(([id]) => id);

/** "Forever, Retail" */
export const versionNames = (versions) => versions.map((version) => VERSIONS.get(version).name).join(", ");
