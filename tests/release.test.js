import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { notes, prepare } from "../scripts/changelog.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("this version has release notes, and changes have a place to go", () => {
  assert.ok(notes(read("CHANGELOG.md"), JSON.parse(read("package.json")).version));
  assert.match(read("CHANGELOG.md"), /^## \[Unreleased\]$/m);
});

test("a release takes what is unreleased and leaves the rest alone", () => {
  const before = "# Changelog\n\n## [Unreleased]\n\n- Search.\n\n## [0.1.0] - 2026-12-14\n\n- The board.\n";
  const after = prepare(before, "0.2.0", "2026-12-20");
  assert.equal(notes(after, "0.2.0"), "- Search.");
  assert.equal(notes(after, "0.1.0"), "- The board.");
  assert.throws(() => prepare(after, "0.3.0", "2026-12-21"), /nothing about Unreleased/);
  assert.throws(() => notes(after, "9.9.9"), /no entry/);
});
