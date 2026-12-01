CREATE TABLE IF NOT EXISTS owner_login (
  workspace_id TEXT PRIMARY KEY NOT NULL,
  provider_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS owner_email_requests (
  workspace_id TEXT PRIMARY KEY NOT NULL,
  verifier_hash TEXT NOT NULL UNIQUE,
  session_hash TEXT NOT NULL,
  old_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
