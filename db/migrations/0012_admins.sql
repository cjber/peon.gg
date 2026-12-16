-- Admin is stored on the account. ADMIN_DISCORD_ID names the owner's account and makes it admin on sign-in or
-- app connection. Grant another admin with UPDATE users SET admin = 1 WHERE id = '<Discord ID>'; removing the
-- owner also needs ADMIN_DISCORD_ID changed or cleared.
ALTER TABLE users ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
