-- A request keeps its own count of votes and its place in the order "hot", so that a list reads only the requests it shows.
-- In heat a vote counts twice as much as one from a week before it. Counting up from a fixed day instead of down to the
-- present gives the same order, and a kept number that never has to be worked out again. A vote on a player's own request
-- counts twice a vote on an idea found elsewhere, and their request starts with three more.
ALTER TABLE requests ADD COLUMN votes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE requests ADD COLUMN heat REAL NOT NULL DEFAULT 0;

CREATE TRIGGER request_added AFTER INSERT ON requests WHEN NEW.source_url IS NULL BEGIN
  UPDATE requests SET heat = heat + 3 * POW(2, (NEW.created - 1767225600) / 604800.0) WHERE id = NEW.id;
END;
CREATE TRIGGER vote_added AFTER INSERT ON votes BEGIN
  UPDATE requests SET votes = votes + 1, heat = heat + IIF(source_url IS NULL, 2, 1) * POW(2, (NEW.created - 1767225600) / 604800.0) WHERE id = NEW.request_id;
END;
-- Added up again from the votes that are left: taking one away from the sum would leave its rounding error behind.
CREATE TRIGGER vote_removed AFTER DELETE ON votes BEGIN
  UPDATE requests SET votes = votes - 1,
    heat = IIF(source_url IS NULL, 3 * POW(2, (created - 1767225600) / 604800.0), 0)
      + IIF(source_url IS NULL, 2, 1) * (SELECT COALESCE(SUM(POW(2, (v.created - 1767225600) / 604800.0)), 0) FROM votes v WHERE v.request_id = OLD.request_id)
  WHERE id = OLD.request_id;
END;

-- After the triggers, so that no vote falls between them.
UPDATE requests SET
  votes = (SELECT COUNT(*) FROM votes v WHERE v.request_id = requests.id),
  heat = IIF(source_url IS NULL, 3 * POW(2, (created - 1767225600) / 604800.0), 0)
    + IIF(source_url IS NULL, 2, 1) * (SELECT COALESCE(SUM(POW(2, (v.created - 1767225600) / 604800.0)), 0) FROM votes v WHERE v.request_id = requests.id);

-- The three orders of the list.
CREATE INDEX requests_hot ON requests (heat DESC, created DESC, id DESC) WHERE hidden = 0;
CREATE INDEX requests_new ON requests (created DESC, id DESC) WHERE hidden = 0;
CREATE INDEX requests_top ON requests (votes DESC, created DESC, id DESC) WHERE hidden = 0;

-- What is new on the home page, the votes of a day, week or month, and an addon's facts read again.
CREATE INDEX votes_created ON votes (created);
CREATE INDEX claims_created ON claims (created);
CREATE INDEX builds_created ON builds (created);
CREATE INDEX builds_project ON builds (project_id);

-- What one player has, for their account page and for deleting it. Their points are under their addons' author.
CREATE INDEX requests_user ON requests (user_id);
CREATE INDEX builds_user ON builds (user_id);
CREATE INDEX builds_author ON builds (author);
CREATE INDEX votes_user ON votes (user_id);
CREATE INDEX claims_user ON claims (user_id);
CREATE INDEX picks_user ON picks (user_id);
CREATE INDEX marks_user ON marks (user_id);
CREATE INDEX comments_user ON comments (user_id);
CREATE INDEX reports_user ON reports (user_id);
CREATE INDEX sessions_user ON sessions (user_id);
