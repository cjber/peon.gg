import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { checkWowArchive } from "../lib/wow-archive.js";

test("archive evidence requires matching bytes and a complete directory", async (t) => {
  const bytes = Buffer.alloc(22);
  bytes.writeUInt32LE(0x06054b50);
  const file = { downloadUrl: "https://edge.forgecdn.net/files/example.zip", fileLength: bytes.length };
  const check = () => checkWowArchive({ ...file, hashes: [{ algo: 1, value: createHash("sha1").update(bytes).digest("hex") }] });
  t.mock.method(globalThis, "fetch", async () => new Response(bytes));
  assert.deepEqual(await check(), { noToc: true, noLua: true });
  assert.equal(await checkWowArchive({ ...file, hashes: [{ algo: 1, value: "0".repeat(40) }] }), null);
  bytes.writeUInt16LE(1, 10);
  assert.equal(await check(), "unsupported");
});

test("recognizes manifest and Lua names independently", async (t) => {
  let archive;
  t.mock.method(globalThis, "fetch", async () => new Response(archive));
  for (const [path, expected] of [
    ["Addon/Addon.TOC", { noToc: false, noLua: true }],
    ["Addon/main.LUA", { noToc: true, noLua: false }],
  ]) {
    const name = Buffer.from(path);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12);
    end.writeUInt32LE(local.length + name.length, 16);
    archive = Buffer.concat([local, name, central, name, end]);
    const check = () =>
      checkWowArchive({
        downloadUrl: "https://edge.forgecdn.net/files/example.zip",
        fileLength: archive.length,
        hashes: [{ algo: 1, value: createHash("sha1").update(archive).digest("hex") }],
      });
    assert.deepEqual(await check(), expected);
    archive[30] ^= 1;
    assert.equal(await check(), "unsupported");
  }
});

test("fetches only HTTPS provider hosts across redirects", async (t) => {
  const bytes = Buffer.alloc(22);
  bytes.writeUInt32LE(0x06054b50);
  const file = {
    downloadUrl: "https://edge.forgecdn.net/files/example.zip",
    fileLength: bytes.length,
    hashes: [{ algo: 1, value: createHash("sha1").update(bytes).digest("hex") }],
  };
  let target = "https://mediafilez.forgecdn.net/files/example.zip";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url.href);
    assert.equal(options.redirect, "manual");
    return url.href === file.downloadUrl ? Response.redirect(target) : new Response(bytes);
  });
  assert.deepEqual(await checkWowArchive(file), { noToc: true, noLua: true });
  assert.deepEqual(calls, [file.downloadUrl, target]);
  for (target of ["http://mediafilez.forgecdn.net/files/x", "https://forgecdn.net.example.org/files/x"]) {
    calls.length = 0;
    assert.equal(await checkWowArchive(file), null);
    assert.deepEqual(calls, [file.downloadUrl]);
    assert.equal(await checkWowArchive({ ...file, downloadUrl: target }), null);
    assert.deepEqual(calls, [file.downloadUrl]);
  }
});
