CREATE TABLE section_shares (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  record_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  UNIQUE (owner, record_id, recipient_email),
  FOREIGN KEY (owner, record_id) REFERENCES records(owner, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX section_shares_recipient ON section_shares(recipient_email);
