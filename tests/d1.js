import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = new URL("../db/migrations/", import.meta.url);
const schema = fs
  .readdirSync(migrations)
  .sort()
  .map((name) => fs.readFileSync(new URL(name, migrations), "utf8"))
  .join("\n");

/** The part of D1's interface the site uses, over node's SQLite with the real migrations. */
export class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec(schema);
  }
  prepare(sql) {
    const statement = this.sqlite.prepare(sql);
    const changes = this.sqlite.prepare("SELECT changes() AS changes");
    const bound = (values) => ({
      bind: (...next) => bound(next),
      first: async () => statement.get(...values) ?? null,
      all: async () => ({ results: statement.all(...values) }),
      run: async () => ({ results: statement.all(...values), meta: changes.get() }),
    });
    return bound([]);
  }
  batch(statements) {
    return Promise.all(statements.map((statement) => statement.run()));
  }
}
