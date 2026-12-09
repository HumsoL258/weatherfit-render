CREATE TABLE weather_locations (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  timezone TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE weather_schedule (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id),
  city TEXT NOT NULL,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  scene TEXT NOT NULL,
  setting TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX weather_schedule_day ON weather_schedule(user_id,city,date,start_time);
