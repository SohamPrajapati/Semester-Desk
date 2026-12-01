CREATE TABLE IF NOT EXISTS reminder_settings (
  owner TEXT PRIMARY KEY NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes IN (0, 60, 1440))
);
