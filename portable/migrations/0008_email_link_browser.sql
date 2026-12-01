CREATE TABLE IF NOT EXISTS email_link_requests (
  state_hash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS email_link_requests_expiry ON email_link_requests(expires_at);
