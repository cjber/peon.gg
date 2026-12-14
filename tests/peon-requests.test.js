// The parts of the request pages that need no browser.
import assert from "node:assert/strict";
import test from "node:test";

import { day, latestWork, plural, webUrl } from "../peon/lib/requests.js";

test("a date shows its year only when it is not this year", () => {
  const today = new Date(2026, 11, 14);
  assert.equal(day(new Date(2026, 11, 6, 12) / 1000, today), "6 Dec");
  assert.equal(day(new Date(2025, 11, 6, 12) / 1000, today), "6 Dec 2025");
});

test("only web addresses become links", () => {
  assert.equal(webUrl("https://www.curseforge.com/wow/addons/x").hostname, "www.curseforge.com");
  for (const text of ["javascript:alert(1)", "data:text/html,x", "/wow", ""]) assert.equal(webUrl(text), null, text);
});

test("counts read as one or many", () => {
  assert.equal(plural(1, "build"), "1 build");
  assert.equal(plural(3, "problem"), "3 problems");
});

test("claims and builds are listed together, newest first", () => {
  const claims = [{ request: 1, title: "low ammo warning", user: "Ann", created: 20 }];
  const builds = [
    { request: 2, name: "Ready Check", title: "ready check with a timer", created: 30 },
    { request: 3, name: "Bags", title: "one big bag", created: 10 },
  ];
  assert.deepEqual(latestWork(claims, builds).map(({ who, did, what }) => [who, did, what].join(" ")), [
    "Ready Check was added to ready check with a timer",
    "Ann is building low ammo warning",
    "Bags was added to one big bag",
  ]);
});
