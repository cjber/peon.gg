-- closed is when somebody said a request is not needed any more, with their reason and a link to what settled it.
ALTER TABLE requests ADD COLUMN closed INTEGER;
ALTER TABLE requests ADD COLUMN closed_reason TEXT;
ALTER TABLE requests ADD COLUMN closed_url TEXT;

-- The forums lib/finder.js reads, by their number on us.forums.blizzard.com: the newest thread it has seen in each.
CREATE TABLE forums (
  id INTEGER PRIMARY KEY,
  newest INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL
);

-- Forum threads that may hold an idea. A thread is new until it has been read, then waiting for the admin when it holds
-- one. They add it to the board, which makes a request of it, or drop it. near is a JSON list of addons that come close.
CREATE TABLE ideas (
  thread INTEGER PRIMARY KEY,
  forum INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'nothing', 'waiting', 'added', 'dropped')),
  tries INTEGER NOT NULL DEFAULT 0,
  tried INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  icon INTEGER,
  versions TEXT,
  near TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX ideas_state ON ideas (state);
