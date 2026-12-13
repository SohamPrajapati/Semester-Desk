CREATE TABLE IF NOT EXISTS registration_receipts (
  workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES site_account_signups(workspace_id) ON DELETE CASCADE
);
