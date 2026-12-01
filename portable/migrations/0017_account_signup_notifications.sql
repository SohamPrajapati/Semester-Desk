CREATE TABLE IF NOT EXISTS site_account_signups (
  workspace_id TEXT PRIMARY KEY NOT NULL,
  email TEXT,
  signed_in_at INTEGER
);

INSERT OR IGNORE INTO site_account_signups (workspace_id)
SELECT user_id FROM email_sessions
UNION SELECT owner FROM records
UNION SELECT workspace_id FROM invited_workspaces
UNION SELECT workspace_id FROM invited_account_email
UNION SELECT workspace_id FROM desk_passkeys;

CREATE INDEX IF NOT EXISTS site_account_signups_recent
ON site_account_signups(signed_in_at DESC,workspace_id) WHERE signed_in_at IS NOT NULL;
