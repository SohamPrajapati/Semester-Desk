CREATE TABLE IF NOT EXISTS push_reminder_preferences (
  owner TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled BETWEEN 0 AND 15)
);

CREATE TABLE IF NOT EXISTS site_invite_links (
  token_hash TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  use_limit INTEGER NOT NULL CHECK (use_limit BETWEEN 1 AND 50),
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS site_invite_links_owner ON site_invite_links(owner,created_at DESC);

CREATE TABLE IF NOT EXISTS site_invite_claims (
  link_hash TEXT NOT NULL REFERENCES site_invite_links(token_hash) ON DELETE CASCADE,
  email TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (link_hash,email)
);

CREATE TRIGGER IF NOT EXISTS enroll_site_invite_claim
AFTER INSERT ON site_invite_claims
BEGIN
  INSERT INTO email_invites (email,added_at) VALUES (new.email,new.claimed_at);
END;
