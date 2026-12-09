CREATE TABLE auth_email_codes (
  challenge TEXT PRIMARY KEY NOT NULL,
  digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX auth_email_codes_expiry ON auth_email_codes(expires_at);
