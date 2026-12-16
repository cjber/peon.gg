import assert from "node:assert/strict";
import test from "node:test";
import { checkBuildArchives, refreshBuilds } from "../lib/board.js";
import { D1 } from "./d1.js";

function placement() {
  const db = new D1();
  db.sqlite.exec(`INSERT INTO requests (title, body, icon, versions, created) VALUES ('Test', '', 1, '["era"]', 1);
    INSERT INTO builds (request_id, project_id, url, name, author, image, downloads, versions, released, checked, created, selected_files)
    VALUES (1, 77, '', 'Test', 'Author', '', 1, '["era"]', 1, 1, 1, '{"era":10}');`);
  return db;
}

const facts = (id) => ({
  game: 1,
  project: 77,
  url: "",
  name: "Test",
  author: "Author",
  image: "",
  downloads: 1,
  files: { era: { id, released: 1, archive: { id } } },
});
const inspected = { noToc: true, noLua: false };
const checks = (db) => db.sqlite.prepare("SELECT file_id, findings, retry_after FROM wow_archive_checks ORDER BY file_id").all();

test("concurrent checks share a claim and cannot publish a replaced file", async () => {
  const db = placement();
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const first = checkBuildArchives(db, facts(10), () => {
    started.resolve();
    return finish.promise;
  });
  await started.promise;
  await checkBuildArchives(db, facts(10), assert.fail);
  await refreshBuilds(
    db,
    [{ project: 77 }],
    async () => [facts(11)],
    async () => inspected,
  );
  finish.resolve(inspected);
  await first;
  const [old, current] = checks(db);
  assert.equal(old.findings, null);
  assert.deepEqual([current.file_id, JSON.parse(current.findings)], [11, { revision: 1, ...inspected }]);
  await checkBuildArchives(db, facts(11), assert.fail);
});

test("a delayed refresh cannot replace a newer selection, even within a second", async () => {
  const db = placement();
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const first = refreshBuilds(
    db,
    [{ project: 77 }],
    () => {
      started.resolve();
      return finish.promise;
    },
    assert.fail,
  );
  await started.promise;
  await refreshBuilds(
    db,
    [{ project: 77 }],
    async () => [facts(12)],
    async () => "unsupported",
  );
  finish.resolve([facts(11)]);
  await first;
  assert.deepEqual(JSON.parse(db.sqlite.prepare("SELECT selected_files FROM builds").get().selected_files), { era: 12 });
  await checkBuildArchives(db, facts(12), assert.fail);
  assert.equal(checks(db)[0].findings, null);
});

test("a failed download can retry after the lease and a hidden request cannot publish", async () => {
  const db = placement();
  await checkBuildArchives(db, facts(10), async () => null);
  await checkBuildArchives(db, facts(10), assert.fail);
  db.sqlite.exec("UPDATE wow_archive_checks SET retry_after = 1");
  let tries = 0;
  await checkBuildArchives(db, facts(10), async () => {
    tries++;
    db.sqlite.exec("UPDATE requests SET hidden = 1");
    return inspected;
  });
  assert.equal(tries, 1);
  assert.equal(checks(db)[0].findings, null);
});
