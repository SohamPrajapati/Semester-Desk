CREATE TABLE IF NOT EXISTS private_calendars (
  owner TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_devices (
  endpoint TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  email TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_devices_owner ON push_devices(owner);
CREATE TABLE IF NOT EXISTS push_deliveries (
  endpoint TEXT NOT NULL,
  event_key TEXT NOT NULL,
  delivered_at INTEGER NOT NULL,
  PRIMARY KEY(endpoint,event_key),
  FOREIGN KEY(endpoint) REFERENCES push_devices(endpoint) ON DELETE CASCADE
);
