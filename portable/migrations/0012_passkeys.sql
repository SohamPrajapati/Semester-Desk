CREATE TABLE IF NOT EXISTS desk_passkeys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE INDEX IF NOT EXISTS desk_passkeys_account ON desk_passkeys(workspace_id, email);

CREATE TABLE IF NOT EXISTS desk_passkey_challenges (
  token_hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  challenge TEXT NOT NULL,
  session_hash TEXT,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS desk_passkey_challenge_expiry ON desk_passkey_challenges(expires_at);
