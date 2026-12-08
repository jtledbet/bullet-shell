-- The board: one row per score that made it (a top 10 overall or in its class when posted).
CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initials TEXT NOT NULL CHECK (length(initials) = 3),
  class TEXT NOT NULL CHECK (class IN ('hard', 'calm', 'rage', 'none')),
  time REAL NOT NULL,
  level INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('heaven', 'hell')),
  version TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX scores_by_time ON scores (time DESC, id);
CREATE INDEX scores_by_class ON scores (class, time DESC, id);
