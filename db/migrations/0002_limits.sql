-- How much a player has done today (days since 1970). It outlives a deleted account, so deleting one does not
-- reset it, and rows from earlier days are removed at the next sign-in by anyone.
CREATE TABLE limits (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  day INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, day)
) WITHOUT ROWID;

-- Set while CurseForge does not list the addon or its screenshots.
ALTER TABLE builds ADD COLUMN gone INTEGER NOT NULL DEFAULT 0;

CREATE INDEX comments_build ON comments (build_id);
