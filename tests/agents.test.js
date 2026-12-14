// What AI agents read on peon.gg: llms.txt, the skill and the index that names it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";

import { ICON_CHOICES } from "../public/lib/icon-choices.js";

const root = new URL("../public/", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("the skill index matches the skill it points at", () => {
  const { skills } = JSON.parse(read(".well-known/agent-skills/index.json"));
  for (const { name, description, url, digest } of skills) {
    const skill = read(url.slice(1));
    assert.equal(digest, `sha256:${createHash("sha256").update(skill).digest("hex")}`);
    assert.ok(skill.startsWith(`---\nname: ${name}\ndescription: ${description}\n---\n`));
  }
});

test("llms.txt links to files that exist and shows an icon a request can have", () => {
  const text = read("llms.txt");
  const served = new Set(["requests.md"]); // by a function
  for (const [, path] of text.matchAll(/\]\((?!https:)([^)]+)\)/g)) assert.ok(served.has(path) || fs.existsSync(new URL(path, root)), path);
  assert.ok(ICON_CHOICES.has(Number(text.match(/"icon": (\d+)/)[1])));
});
