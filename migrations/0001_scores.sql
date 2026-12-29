-- Best lap per player on each leaderboard (track:weather). `player` is a random number made in the
-- browser; it never leaves the server again. No addresses or other personal details are stored.
CREATE TABLE scores (
  season INTEGER NOT NULL,
  board TEXT NOT NULL,
  player TEXT NOT NULL,
  name TEXT NOT NULL,
  car INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (season, board, player)
);
CREATE INDEX scores_order ON scores (season, board, ms, at);
