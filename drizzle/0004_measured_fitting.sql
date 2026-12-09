CREATE TABLE body_measurements (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES profiles(id),
  measurements_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE garment_size_charts (
  garment_id TEXT PRIMARY KEY NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  chart_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX garment_charts_user ON garment_size_charts(user_id);
