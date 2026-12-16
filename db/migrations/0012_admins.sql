-- Admin is stored on the account. ADMIN_DISCORD_ID names the owner's account and makes it admin on sign-in or
-- connection; grant or remove another admin with: UPDATE users SET admin = 1|0 WHERE id = '<Discord ID>'.
ALTER TABLE users ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
