CREATE TABLE IF NOT EXISTS supabase_dashboard_checks (
  owner TEXT PRIMARY KEY NOT NULL,
  checked_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS supabase_check_deliveries (
  endpoint TEXT PRIMARY KEY NOT NULL,
  cycle INTEGER NOT NULL,
  FOREIGN KEY(endpoint) REFERENCES push_devices(endpoint) ON DELETE CASCADE
);
