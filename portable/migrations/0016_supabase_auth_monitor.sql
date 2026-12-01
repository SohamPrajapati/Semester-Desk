CREATE TABLE IF NOT EXISTS supabase_auth_health (
  project TEXT PRIMARY KEY NOT NULL,
  checked_at INTEGER NOT NULL,
  failures INTEGER NOT NULL,
  issue TEXT,
  incident_at INTEGER
);
