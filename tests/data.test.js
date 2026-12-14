import assert from "node:assert/strict";
import { test } from "node:test";
import { el, loadData } from "../public/lib/data.js";

class FakeElement {
  constructor(tag) {
    this.tagName = tag;
    this.attributes = {};
    this.dataset = {};
    this.children = [];
    this.listeners = [];
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  addEventListener(type, listener) {
    this.listeners.push({ type, listener });
  }

  append(...nodes) {
    this.children.push(...nodes);
  }
}

function withFakeDocument(t) {
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => new FakeElement(tag) };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
}

test("loadData fetches the data file beside the module", async (t) => {
  const requested = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (input) => {
    requested.push(String(input));
    return { ok: true, status: 200, json: async () => ({ wide: { plots: [] } }) };
  };
  t.after(() => {
    globalThis.fetch = previous;
  });

  assert.deepEqual(await loadData("village.json"), { wide: { plots: [] } });
  assert.equal(requested.length, 1);
  assert.match(requested[0], /\/public\/data\/village\.json$/);
});

test("loadData throws on a bad status", async (t) => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  t.after(() => {
    globalThis.fetch = previous;
  });

  await assert.rejects(loadData("village.json"), /village\.json.*404/);
});

test("el maps props and children onto an element", (t) => {
  withFakeDocument(t);
  const clicks = [];
  const presses = [];

  const node = el(
    "div",
    {
      class: "panel",
      text: "Build it",
      dataset: { step: "1", mode: "brief" },
      "aria-live": "polite",
      onclick: () => clicks.push("click"),
      keydown: (event) => presses.push(event),
    },
    "Request",
    null,
    ["by", el("span", { text: "Ann" })],
  );

  assert.equal(node.tagName, "div");
  assert.equal(node.className, "panel");
  assert.equal(node.textContent, "Build it");
  assert.deepEqual(node.dataset, { step: "1", mode: "brief" });
  assert.equal(node.attributes["aria-live"], "polite");
  assert.equal(node.children.length, 3);
  assert.equal(node.children[0], "Request");
  assert.equal(node.children[1], "by");
  assert.equal(node.children[2].tagName, "span");
  assert.equal(node.children[2].textContent, "Ann");

  assert.deepEqual(
    node.listeners.map((listener) => listener.type),
    ["click", "keydown"],
  );
  node.listeners[0].listener();
  assert.deepEqual(clicks, ["click"]);
  node.listeners[1].listener("Enter");
  assert.deepEqual(presses, ["Enter"]);
});

test("el sets plain attributes and keeps zero values", (t) => {
  withFakeDocument(t);

  const link = el("a", { href: "requests/", id: "plan", "data-count": 0, hidden: true, title: null });
  assert.equal(link.attributes.href, "requests/");
  assert.equal(link.attributes.id, "plan");
  assert.equal(link.attributes["data-count"], "0");
  assert.equal(link.attributes.hidden, "");
  assert.equal("title" in link.attributes, false);
  assert.deepEqual(link.children, []);
});
