CREATE TABLE IF NOT EXISTS invited_workspaces (
  provider_id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL UNIQUE
);
