CREATE TABLE IF NOT EXISTS custom_views (
  owner TEXT NOT NULL,
  table_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  options TEXT NOT NULL,
  PRIMARY KEY(owner,table_id,id),
  FOREIGN KEY(owner,table_id) REFERENCES custom_tables(owner,id) ON DELETE CASCADE
);
