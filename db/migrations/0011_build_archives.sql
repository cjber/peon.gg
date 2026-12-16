-- Existing placements learn their file IDs on the next CurseForge refresh.
ALTER TABLE builds ADD COLUMN selected_files TEXT NOT NULL DEFAULT '{}';
ALTER TABLE builds ADD COLUMN refresh_token TEXT;

-- A writer from before this migration can change the metadata without supplying file IDs.
CREATE TRIGGER builds_old_file_selection AFTER UPDATE OF versions, gone ON builds
WHEN NEW.refresh_token IS OLD.refresh_token
BEGIN
  UPDATE builds SET selected_files = '{}', refresh_token = NULL WHERE id = NEW.id;
END;

CREATE TABLE wow_archive_checks (
  project_id INTEGER NOT NULL,
  file_id INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  -- NULL after a completed inspection, including a verified but unsupported archive.
  retry_after INTEGER,
  findings TEXT,
  PRIMARY KEY (project_id, file_id, revision)
);
