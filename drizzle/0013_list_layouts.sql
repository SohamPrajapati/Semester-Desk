CREATE TABLE IF NOT EXISTS workspace_list_layouts (
  owner TEXT NOT NULL,
  list_key TEXT NOT NULL,
  layout TEXT NOT NULL,
  PRIMARY KEY(owner,list_key)
);
