-- The finder reads forums of more than one site and game, so forums and threads go by a key such as "wow:35" or "wow:2428349",
-- and what it finds goes straight on the board. The old forums and ideas tables stay until the release after this one, so
-- that the code still live while this runs keeps working.
CREATE TABLE finder_forums (
  id TEXT PRIMARY KEY,
  newest INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0
);

-- state: new until read; nothing when it held no idea for the board; posted once its idea is on the board.
CREATE TABLE finder_threads (
  id TEXT PRIMARY KEY,
  forum TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'nothing', 'posted')),
  tries INTEGER NOT NULL DEFAULT 0,
  tried INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL
);

INSERT INTO finder_forums (id, newest, checked) SELECT 'wow:' || id, newest, checked FROM forums;

-- An idea that was waiting for the admin is read again, and now goes on the board if it still holds one.
INSERT INTO finder_threads (id, forum, state, tries, tried, created, title)
SELECT 'wow:' || thread, 'wow:' || forum,
  CASE state WHEN 'added' THEN 'posted' WHEN 'new' THEN 'new' WHEN 'waiting' THEN 'new' ELSE 'nothing' END,
  CASE WHEN state = 'waiting' THEN 0 ELSE tries END,
  CASE WHEN state = 'waiting' THEN 0 ELSE tried END,
  tried, title
FROM ideas;
