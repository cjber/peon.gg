// The versions of World of Warcraft people play, by the name the API uses. `curseforge` is its version type in
// /v1/games/1/version-types, and `branch` has its interface code in github.com/Gethe/wow-ui-source. Patch numbers
// are left out because they change every few weeks; scripts/check-versions.js notices when this list has to.
export const VERSIONS = new Map([
  ["forever", { name: "Forever", curseforge: 88568, branch: "forever" }],
  ["retail", { name: "Retail", curseforge: 517, branch: "live" }],
  ["mists", { name: "Mists Classic", curseforge: 79434, branch: "classic" }],
  ["tbc", { name: "TBC Anniversary", curseforge: 73246, branch: "classic_anniversary" }],
  ["era", { name: "Classic Era", curseforge: 67408, branch: "classic_era" }],
]);

/** "Forever, Retail" */
export const versionNames = (versions) => versions.map((version) => VERSIONS.get(version).name).join(", ");
