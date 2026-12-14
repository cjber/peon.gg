-- Times are Unix seconds. A user is a Discord account; deleting one keeps its requests and builds without a name.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

-- The cookie holds the token; only its SHA-256 is stored. agent is set on a key a player gave to their AI agent, which
-- may do less than they can.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires INTEGER NOT NULL,
  agent INTEGER NOT NULL DEFAULT 0
);

-- source_url is set on ideas peon.gg collected from elsewhere, which have no user. versions is a JSON list of the names
-- in public/lib/versions.js: the versions of the game a request is for.
CREATE TABLE requests (
  id INTEGER PRIMARY KEY,
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  source_url TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  icon INTEGER NOT NULL,
  versions TEXT NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE votes (
  request_id INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  PRIMARY KEY (request_id, user_id)
) WITHOUT ROWID;

CREATE TABLE claims (
  request_id INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  PRIMARY KEY (request_id, user_id)
) WITHOUT ROWID;

-- name, author, image, downloads, versions (those it has files for) and released are CurseForge's, read again when
-- checked is over an hour old. gone is set while CurseForge does not list the addon or its screenshots.
CREATE TABLE builds (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  project_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  name TEXT NOT NULL,
  author TEXT NOT NULL,
  image TEXT NOT NULL,
  downloads INTEGER NOT NULL,
  versions TEXT NOT NULL,
  released INTEGER NOT NULL,
  checked INTEGER NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  gone INTEGER NOT NULL DEFAULT 0,
  UNIQUE (request_id, project_id)
);

-- One favourite build per player and request.
CREATE TABLE picks (
  request_id INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  build_id INTEGER NOT NULL REFERENCES builds (id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  PRIMARY KEY (request_id, user_id)
) WITHOUT ROWID;
CREATE INDEX picks_build ON picks (build_id);

-- The players who called a build slop.
CREATE TABLE slops (
  build_id INTEGER NOT NULL REFERENCES builds (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (build_id, user_id)
) WITHOUT ROWID;
CREATE INDEX slops_user ON slops (user_id);

CREATE TABLE marks (
  build_id INTEGER NOT NULL REFERENCES builds (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('works', 'easy', 'looks')),
  PRIMARY KEY (build_id, kind, user_id)
) WITHOUT ROWID;

-- A comment with a build_id is a problem with that build.
CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  build_id INTEGER REFERENCES builds (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX comments_request ON comments (request_id);
CREATE INDEX comments_build ON comments (build_id);

CREATE TABLE reports (
  kind TEXT NOT NULL CHECK (kind IN ('requests', 'builds', 'comments')),
  item_id INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (kind, item_id, user_id)
) WITHOUT ROWID;

-- How much a player has done today (days since 1970). It outlives a deleted account, so deleting one does not
-- reset it, and rows from earlier days are removed at the next sign-in by anyone.
CREATE TABLE limits (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  day INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, day)
) WITHOUT ROWID;
