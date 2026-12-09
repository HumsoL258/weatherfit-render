CREATE TABLE profiles (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'hangzhou',
  style TEXT NOT NULL DEFAULT '简约自然',
  sensitivity INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE garments (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  color TEXT NOT NULL,
  warmth INTEGER NOT NULL DEFAULT 2,
  style TEXT NOT NULL DEFAULT '百搭',
  status TEXT NOT NULL DEFAULT '可穿',
  image_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX garments_user_created ON garments(user_id,created_at);
--> statement-breakpoint
CREATE TABLE favorites (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  title TEXT NOT NULL,
  garment_ids TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX favorites_user ON favorites(user_id);
--> statement-breakpoint
CREATE TABLE weather_cache (
  city TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
