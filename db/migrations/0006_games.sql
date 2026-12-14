-- The game a request is for, by its CurseForge id in public/lib/games.js. Every request before this was for World of Warcraft.
ALTER TABLE requests ADD COLUMN game INTEGER NOT NULL DEFAULT 1;

-- The three orders of one game's list.
CREATE INDEX requests_game_hot ON requests (game, heat DESC, created DESC, id DESC) WHERE hidden = 0;
CREATE INDEX requests_game_new ON requests (game, created DESC, id DESC) WHERE hidden = 0;
CREATE INDEX requests_game_top ON requests (game, votes DESC, created DESC, id DESC) WHERE hidden = 0;
