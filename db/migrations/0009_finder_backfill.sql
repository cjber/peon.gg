-- A Discourse forum reads back over its past threads once, one page at a time: backfill is the next page to read, and NULL
-- once it is caught up.
ALTER TABLE finder_forums ADD COLUMN backfill INTEGER;
