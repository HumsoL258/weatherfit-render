ALTER TABLE garments ADD COLUMN upload_key TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX garments_upload_key ON garments(user_id, upload_key);
