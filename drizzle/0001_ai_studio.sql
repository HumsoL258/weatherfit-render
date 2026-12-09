ALTER TABLE garments ADD COLUMN cutout_key TEXT;
--> statement-breakpoint
ALTER TABLE garments ADD COLUMN analysis_json TEXT;
--> statement-breakpoint
CREATE TABLE style_preferences (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES profiles(id),
  preferences TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE ai_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  kind TEXT NOT NULL CHECK(kind IN ('analyze','cutout','tryon','advice')),
  status TEXT NOT NULL CHECK(status IN ('queued','processing','succeeded','failed','cancelled')),
  garment_ids TEXT NOT NULL DEFAULT '[]',
  input_key TEXT,
  input_mime TEXT,
  result_key TEXT,
  result_json TEXT,
  request_json TEXT NOT NULL,
  error TEXT,
  model TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  UNIQUE(user_id,idempotency_key)
);
--> statement-breakpoint
CREATE INDEX ai_jobs_user_created ON ai_jobs(user_id,created_at);
