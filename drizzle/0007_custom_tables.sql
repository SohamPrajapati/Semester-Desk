CREATE TABLE IF NOT EXISTS custom_tables (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  PRIMARY KEY(owner,id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS custom_columns (
  owner TEXT NOT NULL,
  table_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('text','number','date','checkbox','module','project','table')),
  target_table TEXT,
  PRIMARY KEY(owner,table_id,id),
  FOREIGN KEY(owner,table_id) REFERENCES custom_tables(owner,id) ON DELETE CASCADE,
  FOREIGN KEY(owner,target_table) REFERENCES custom_tables(owner,id) ON DELETE RESTRICT,
  CHECK((kind='table' AND target_table IS NOT NULL AND table_id<>target_table) OR (kind<>'table' AND target_table IS NULL))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS custom_rows (
  owner TEXT NOT NULL,
  table_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  PRIMARY KEY(owner,table_id,id),
  FOREIGN KEY(owner,table_id) REFERENCES custom_tables(owner,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS custom_cells (
  owner TEXT NOT NULL,
  table_id TEXT NOT NULL,
  row_id TEXT NOT NULL,
  column_id TEXT NOT NULL,
  value TEXT NOT NULL,
  linked_table TEXT,
  linked_row TEXT,
  linked_record TEXT,
  PRIMARY KEY(owner,table_id,row_id,column_id),
  FOREIGN KEY(owner,table_id,row_id) REFERENCES custom_rows(owner,table_id,id) ON DELETE CASCADE,
  FOREIGN KEY(owner,table_id,column_id) REFERENCES custom_columns(owner,table_id,id) ON DELETE CASCADE,
  FOREIGN KEY(owner,linked_table,linked_row) REFERENCES custom_rows(owner,table_id,id) ON DELETE CASCADE,
  FOREIGN KEY(owner,linked_record) REFERENCES records(owner,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS custom_cells_column ON custom_cells(owner,table_id,column_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS custom_cells_linked_row ON custom_cells(owner,linked_table,linked_row);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS custom_cells_linked_record ON custom_cells(owner,linked_record);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS custom_columns_linked_table ON custom_columns(owner,target_table);
