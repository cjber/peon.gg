-- The Reddit job reads recent posts' text and comments off Arctic Shift, which refuses Workers egress, and stages them
-- for the finder to scan on its six-hour schedule. The finder marks each row scanned once it has read it, and the job
-- deletes rows older than four days. The finder stores the texts on the queued thread and reads them back from there
-- when it judges the thread.
CREATE TABLE finder_reddit (
  id TEXT PRIMARY KEY,
  forum TEXT NOT NULL,
  created INTEGER NOT NULL,
  title TEXT NOT NULL,
  posts TEXT NOT NULL,
  scanned INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE finder_threads ADD COLUMN posts TEXT;
