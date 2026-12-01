CREATE TABLE IF NOT EXISTS diary_encryption (
  owner TEXT PRIMARY KEY NOT NULL,
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL
);
