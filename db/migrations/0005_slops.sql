-- The players who called a build slop.
CREATE TABLE slops (
  build_id INTEGER NOT NULL REFERENCES builds (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (build_id, user_id)
) WITHOUT ROWID;
CREATE INDEX slops_user ON slops (user_id);
