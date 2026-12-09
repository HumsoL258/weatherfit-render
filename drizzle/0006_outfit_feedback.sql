CREATE TABLE outfit_feedback (
  user_id TEXT NOT NULL REFERENCES profiles(id),
  job_id TEXT NOT NULL REFERENCES ai_jobs(id) ON DELETE CASCADE,
  outfit_id TEXT NOT NULL,
  reaction TEXT NOT NULL CHECK(reaction IN ('like','dislike')),
  dimensions_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  context_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id, job_id, outfit_id)
);
--> statement-breakpoint
CREATE INDEX outfit_feedback_recent ON outfit_feedback(user_id,updated_at DESC);
