-- CurseForge's download count for the addon, read again with the rest of its facts.
ALTER TABLE builds ADD COLUMN downloads INTEGER NOT NULL DEFAULT 0;
-- Reads the count of every build already here on the next visit.
UPDATE builds SET checked = 0;

-- Set on a key a player gave to their AI agent, which may do less than they can.
ALTER TABLE sessions ADD COLUMN agent INTEGER NOT NULL DEFAULT 0;
