CREATE TABLE IF NOT EXISTS table_shares (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  table_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  UNIQUE (owner, table_id, recipient_email),
  FOREIGN KEY (owner, table_id) REFERENCES custom_tables(owner, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS table_shares_recipient ON table_shares(recipient_email);
