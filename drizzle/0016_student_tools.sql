CREATE TABLE IF NOT EXISTS recycle_entries (
  owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY(owner,id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS recycle_expiry ON recycle_entries(removed);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS recycle_parts (
  owner TEXT NOT NULL, batch_id TEXT NOT NULL, entity TEXT NOT NULL, payload TEXT NOT NULL,
  FOREIGN KEY(owner,batch_id) REFERENCES recycle_entries(owner,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS recycle_batch ON recycle_parts(owner,batch_id,entity);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS share_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, share_id TEXT NOT NULL, author TEXT NOT NULL,
  posted INTEGER NOT NULL DEFAULT (unixepoch()), message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 1600)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS thread_comments ON share_comments(share_id,id);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS erase_record_thread AFTER DELETE ON section_shares
BEGIN
  DELETE FROM share_comments WHERE share_id=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS erase_table_thread AFTER DELETE ON table_shares
BEGIN
  DELETE FROM share_comments WHERE share_id=OLD.id;
END;
