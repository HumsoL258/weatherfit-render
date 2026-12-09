CREATE TABLE model_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  kind TEXT NOT NULL CHECK(kind IN ('garment','avatar')),
  garment_id TEXT REFERENCES garments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  input_key TEXT,
  input_mime TEXT,
  model_key TEXT,
  options_json TEXT NOT NULL,
  report_json TEXT,
  error TEXT,
  stage TEXT NOT NULL DEFAULT '等待本机处理',
  lease_token TEXT,
  lease_until INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  request_key TEXT NOT NULL,
  UNIQUE(user_id,request_key)
);
--> statement-breakpoint
CREATE INDEX model_jobs_user_created ON model_jobs(user_id,created_at);
--> statement-breakpoint
CREATE TABLE local_model_agents (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES profiles(id),
  engine TEXT NOT NULL,
  device_name TEXT NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
