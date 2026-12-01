CREATE TABLE email_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX email_session_expiry ON email_sessions(expires_at);
CREATE TABLE email_code_requests (
  email TEXT PRIMARY KEY NOT NULL,
  requested_at INTEGER NOT NULL
);
