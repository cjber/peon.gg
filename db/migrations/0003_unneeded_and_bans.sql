-- A player who says a request is not needed any more, with their reason and a link. It waits for the admin, who settles it by
-- closing the request or keeping it open. A player who takes it back keeps the row, so saying it again tells nobody twice.
CREATE TABLE unneeded (
  request_id INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'taken back', 'settled')),
  reason TEXT NOT NULL,
  url TEXT,
  created INTEGER NOT NULL,
  PRIMARY KEY (request_id, user_id)
) WITHOUT ROWID;

-- Set when the admin closed the request, which the player who asked cannot undo.
ALTER TABLE requests ADD COLUMN closed_by_admin INTEGER NOT NULL DEFAULT 0;

-- Discord accounts that cannot sign in. Banning one deletes its user, so this does not refer to users.
CREATE TABLE bans (
  user_id TEXT PRIMARY KEY,
  created INTEGER NOT NULL
) WITHOUT ROWID;
