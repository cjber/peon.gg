-- When a player last looked at the new addons on requests they asked or voted for. Those added since are counted beside "Account".
ALTER TABLE users ADD COLUMN news_seen INTEGER NOT NULL DEFAULT 0;
