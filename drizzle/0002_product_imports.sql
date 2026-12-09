ALTER TABLE garments ADD COLUMN source_json TEXT;
--> statement-breakpoint
CREATE TABLE product_imports (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  product_json TEXT NOT NULL,
  images_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  garment_id TEXT REFERENCES garments(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX product_imports_user_created ON product_imports(user_id,created_at);
