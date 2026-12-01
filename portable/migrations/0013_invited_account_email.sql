CREATE TABLE IF NOT EXISTS invited_account_email (
  workspace_id TEXT PRIMARY KEY NOT NULL,
  provider_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS pending_email_address ON owner_email_requests(new_email);
