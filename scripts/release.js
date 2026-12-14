// Prepares a release on a pull request's branch, then tags the merged commit. Pushing the tag puts it on peon.gg.
//
//   node scripts/release.js patch|minor|major   commit the next version and its dated CHANGELOG.md entry
//   node scripts/release.js tag                 sign the tag for the commit at origin/main
//   node scripts/release.js notes <version>     print that version's CHANGELOG.md entry, the release's notes
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { notes, prepare } from "./changelog.js";

const [action, argument] = process.argv.slice(2);
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const changelog = () => readFileSync("CHANGELOG.md", "utf8");
const version = () => JSON.parse(readFileSync("package.json", "utf8")).version;

process.chdir(new URL("..", import.meta.url).pathname);
if (action === "notes") {
  console.log(notes(changelog(), argument));
} else if (action === "tag") {
  if (git("status", "--porcelain")) stop("The working tree has changes that are not committed.");
  git("fetch", "origin", "main");
  if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) stop("Tag the merged commit: check out origin/main first.");
  const tag = `v${version()}`;
  notes(changelog(), version());
  if (!/^## \[Unreleased\]\s+## \[/m.test(changelog())) stop("CHANGELOG.md has changes that are not in a version yet. Prepare the next one first.");
  git("tag", "-s", tag, "-m", `peon.gg ${tag}`);
  console.log(`Tagged ${tag}. Once CI has passed on main, run git push origin ${tag}`);
} else if (["patch", "minor", "major"].includes(action)) {
  if (git("status", "--porcelain")) stop("The working tree has changes that are not committed.");
  if (["", "main"].includes(git("branch", "--show-current"))) stop("Prepare a release on a pull request's branch.");
  const [major, minor, patch] = version().split(".").map(Number);
  const next = { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[action];
  const text = prepare(changelog(), next, new Date().toISOString().slice(0, 10));
  writeFileSync("CHANGELOG.md", text);
  execFileSync("npm", ["version", next, "--no-git-tag-version"], { stdio: "ignore" });
  git("commit", "-S", "-m", `chore: release ${next}`, "package.json", "package-lock.json", "CHANGELOG.md");
  console.log(`Prepared ${next}. Merge it, then run node scripts/release.js tag from origin/main.`);
} else stop("usage: node scripts/release.js patch|minor|major|tag|notes <version>");
