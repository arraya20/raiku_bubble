CREATE TABLE IF NOT EXISTS bubble_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL CHECK (length(username) BETWEEN 3 AND 16),
  username_key TEXT NOT NULL CHECK (length(username_key) BETWEEN 3 AND 16),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 10000000),
  highest_stage INTEGER NOT NULL CHECK (highest_stage BETWEEN 1 AND 10),
  best_combo INTEGER NOT NULL CHECK (best_combo BETWEEN 1 AND 1000),
  outcome TEXT NOT NULL CHECK (outcome IN ('victory', 'gameover')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bubble_runs_score
  ON bubble_runs (score DESC, highest_stage DESC, best_combo DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_bubble_runs_daily
  ON bubble_runs (created_at, score DESC);

CREATE INDEX IF NOT EXISTS idx_bubble_runs_username_best
  ON bubble_runs (username_key, score DESC, highest_stage DESC, best_combo DESC, created_at ASC);
