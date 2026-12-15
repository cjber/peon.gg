-- The finder reads finder_forums and finder_threads now, so the old tables it copied from are no longer needed.
DROP INDEX IF EXISTS ideas_state;
DROP TABLE IF EXISTS ideas;
DROP TABLE IF EXISTS forums;
