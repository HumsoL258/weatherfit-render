ALTER TABLE ai_jobs ADD COLUMN provider TEXT NOT NULL DEFAULT 'openai';
--> statement-breakpoint
ALTER TABLE ai_jobs ADD COLUMN stage TEXT;
--> statement-breakpoint
ALTER TABLE ai_jobs ADD COLUMN lease_token TEXT;
--> statement-breakpoint
ALTER TABLE ai_jobs ADD COLUMN lease_until INTEGER;
--> statement-breakpoint
ALTER TABLE ai_jobs ADD COLUMN local_snapshot_json TEXT;
--> statement-breakpoint
ALTER TABLE local_model_agents ADD COLUMN ai_capabilities_json TEXT NOT NULL DEFAULT '[]';
