// Fails when the versions in public/lib/versions.js are no longer the ones people play: a version moved to another
// expansion, or a new one appeared. Both show in the branches of the game's interface code, one for each version.
import { VERSIONS } from "../public/lib/versions.js";

const REPO = "Gethe/wow-ui-source";
// How the patch numbers of each version start. Retail is whatever is newest.
const PATCHES = { forever: "1.60.", retail: "", mists: "5.5.", tbc: "2.5.", era: "1.15." };
// Titan is only sold in China. The rest are test versions and the repository's own.
const LEFT_OUT = /^(classic_titan|automation|beta|ptr\d*|.*_(beta|ptr))$/;

async function get(url) {
  const response = await fetch(url, {
    headers: process.env.GH_TOKEN && url.includes("api.github.com") ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {},
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

const wrong = [];
for (const [version, { name, branch }] of [...VERSIONS].filter(([, { branch }]) => branch)) {
  const patch = (await (await get(`https://raw.githubusercontent.com/${REPO}/${branch}/version.txt`)).text()).trim();
  console.log(name, patch);
  if (!patch.startsWith(PATCHES[version])) wrong.push(`${name} is now ${patch}`);
}
const known = [...VERSIONS.values()].map(({ branch }) => branch).filter(Boolean);
for (const { name } of await (await get(`https://api.github.com/repos/${REPO}/branches?per_page=100`)).json()) {
  if (!known.includes(name) && !LEFT_OUT.test(name)) wrong.push(`${name} is a new version`);
}
for (const line of wrong) console.error(line);
process.exitCode = wrong.length ? 1 : 0;
