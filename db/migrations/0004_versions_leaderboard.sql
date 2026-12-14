-- The versions of the game a request is for, and those a build has files for: JSON lists of the names in
-- peon/lib/versions.js. Everything from before this was for WoW: Forever.
ALTER TABLE requests ADD COLUMN versions TEXT NOT NULL DEFAULT '["forever"]';
ALTER TABLE builds ADD COLUMN versions TEXT NOT NULL DEFAULT '["forever"]';

-- When a vote or pick was made, for the leaderboard's month. Earlier ones count for all time only.
ALTER TABLE votes ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE picks ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
