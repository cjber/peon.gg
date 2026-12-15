-- A request keeps its milestones even after the builder finishes and their claim goes away.
-- AUTOINCREMENT keeps a player's read cursor valid when old events have been removed.
CREATE TABLE request_news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  actor TEXT REFERENCES users(id) ON DELETE CASCADE,
  build_id INTEGER UNIQUE REFERENCES builds(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('claim', 'repo', 'build')),
  created INTEGER NOT NULL
);
CREATE INDEX request_news_created ON request_news(created);
CREATE INDEX request_news_request ON request_news(request_id);
CREATE INDEX request_news_actor ON request_news(actor);

ALTER TABLE users ADD COLUMN news_seen_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN legacy_news_through INTEGER NOT NULL DEFAULT 0;
ALTER TABLE votes ADD COLUMN news_after INTEGER NOT NULL DEFAULT 0;

-- Older votes use their timestamp for existing addons. New votes also remember where
-- the feed was, so voting after a milestone in the very same second never subscribes retroactively.
CREATE TRIGGER vote_news_after AFTER INSERT ON votes BEGIN
  UPDATE votes SET news_after = (SELECT COALESCE(MAX(id), 0) FROM request_news)
  WHERE request_id = NEW.request_id AND user_id = NEW.user_id;
END;

-- The repo and claim can arrive in one write. Renewing an existing claim or clearing
-- its repo has no milestone. Compare GitHub paths without regard to letter case.
CREATE TRIGGER claim_news_added AFTER INSERT ON claims BEGIN
  INSERT INTO request_news (request_id, actor, kind, created)
  VALUES (NEW.request_id, NEW.user_id, IIF(NEW.repo IS NULL, 'claim', 'repo'), NEW.created);
END;
-- An expired claim remains in the table. Starting again counts as a claim;
-- voters hear only if the builder shares a different repo.
CREATE TRIGGER claim_news_changed AFTER UPDATE ON claims
WHEN (NEW.repo IS NOT NULL AND NEW.repo IS NOT OLD.repo COLLATE NOCASE)
  OR NEW.created >= OLD.created + 14 * 86400 BEGIN
  INSERT INTO request_news (request_id, actor, kind, created)
  VALUES (NEW.request_id, NEW.user_id,
    IIF(NEW.repo IS NOT NULL AND NEW.repo IS NOT OLD.repo COLLATE NOCASE, 'repo', 'claim'), NEW.created);
END;

-- Build visibility, submitter and name are read from the build, just as in the original feed.
CREATE TRIGGER build_news_added AFTER INSERT ON builds BEGIN
  INSERT INTO request_news (request_id, build_id, kind, created) VALUES (NEW.request_id, NEW.id, 'build', NEW.created);
END;
CREATE TRIGGER build_news_restored AFTER UPDATE OF hidden ON builds
WHEN OLD.hidden <> 0 AND NEW.hidden = 0 BEGIN
  DELETE FROM request_news WHERE build_id = NEW.id;
  INSERT INTO request_news (request_id, build_id, kind, created) VALUES (NEW.request_id, NEW.id, 'build', NEW.created);
END;

INSERT INTO request_news (request_id, build_id, kind, created)
SELECT request_id, id, 'build', created FROM builds WHERE created > unixepoch() - 30 * 86400 ORDER BY created, id;

-- Limit the old timestamp receipt to events that existed when it was written.
-- Old Pages deployments can still update news_seen during the rollout.
CREATE TRIGGER legacy_news_seen AFTER UPDATE OF news_seen ON users WHEN NEW.news_seen > OLD.news_seen BEGIN
  UPDATE users SET legacy_news_through = (SELECT COALESCE(MAX(id), 0) FROM request_news) WHERE id = NEW.id;
END;
UPDATE users SET legacy_news_through = (SELECT COALESCE(MAX(id), 0) FROM request_news) WHERE news_seen > 0;
