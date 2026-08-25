ALTER TABLE leaderboard_runs
  ADD COLUMN seed INTEGER CHECK (seed BETWEEN 1 AND 4294967295);

ALTER TABLE leaderboard_runs
  ADD COLUMN engine_version INTEGER CHECK (engine_version >= 1);

ALTER TABLE leaderboard_runs
  ADD COLUMN transcript_hash TEXT;

ALTER TABLE leaderboard_runs
  ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'legacy_unverified'
  CHECK (verification_status IN ('legacy_unverified', 'verified'));

CREATE INDEX IF NOT EXISTS idx_leaderboard_runs_verified_score
  ON leaderboard_runs (score DESC, highest_stage DESC, best_combo DESC, created_at ASC)
  WHERE verification_status = 'verified';

CREATE INDEX IF NOT EXISTS idx_leaderboard_runs_verified_daily
  ON leaderboard_runs (created_at, score DESC)
  WHERE verification_status = 'verified';
