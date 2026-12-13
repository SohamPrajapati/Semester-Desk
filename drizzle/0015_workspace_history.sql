CREATE TABLE IF NOT EXISTS note_versions (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL, note_id TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL,
  saved_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY(owner,note_id) REFERENCES records(owner,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS versions_for_note ON note_versions(owner,note_id,version DESC);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS keep_note_version AFTER UPDATE OF body,title ON records
WHEN OLD.type='note' AND (OLD.title IS NOT NEW.title OR OLD.body IS NOT NEW.body)
BEGIN
  INSERT INTO note_versions(owner,note_id,title,body) VALUES(OLD.owner,OLD.id,OLD.title,coalesce(nullif(OLD.body,''),'[]'));
  DELETE FROM note_versions WHERE owner=OLD.owner AND note_id=OLD.id AND version IN (
    SELECT version FROM note_versions WHERE owner=OLD.owner AND note_id=OLD.id ORDER BY version DESC LIMIT -1 OFFSET 30
  );
END;

-- The editor context exists only inside the same atomic batch as the authorized write.
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS share_writer (owner TEXT NOT NULL, item TEXT NOT NULL, actor TEXT NOT NULL, PRIMARY KEY(owner,item));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS share_events (
  event INTEGER PRIMARY KEY AUTOINCREMENT, share_id TEXT NOT NULL, owner TEXT NOT NULL,
  actor TEXT NOT NULL, item TEXT NOT NULL, kind TEXT NOT NULL, changed_at INTEGER NOT NULL DEFAULT (unixepoch())
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS events_for_share ON share_events(share_id,event DESC);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS forget_share_events AFTER DELETE ON section_shares
BEGIN
  DELETE FROM share_events WHERE share_id=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS forget_table_events AFTER DELETE ON table_shares
BEGIN
  DELETE FROM share_events WHERE share_id=OLD.id;
END;
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS shared_record_scope AS
SELECT share.id AS share_id,root.owner,root.title AS root_title,share.recipient_email,
       child.id AS item,child.title AS item_title,child.type AS kind
FROM section_shares share
JOIN records root ON root.owner=share.owner AND root.id=share.record_id
JOIN records child ON child.owner=root.owner AND child.type NOT IN ('profile','diary','appearance','gradeComponent')
LEFT JOIN records project ON project.owner=child.owner AND project.type='project'
  AND project.id=CASE WHEN child.type='projectTask' THEN child.parent WHEN child.type='note' THEN child.project_id END
LEFT JOIN records course ON course.owner=child.owner AND course.type='module'
  AND (course.id=child.parent OR course.id=project.parent)
WHERE child.id=root.id
  OR (root.type='project' AND project.id=root.id)
  OR (root.type='module' AND course.id=root.id)
  OR (root.type='semester' AND ((child.type='module' AND child.parent=root.id)
      OR (share.semester_details=1 AND course.parent=root.id)));
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS record_shared_edit AFTER UPDATE ON records
WHEN NEW.type IN ('module','project','assignment','assessment','class','projectTask','task','note','study','revision','habit','semester')
  AND (OLD.title IS NOT NEW.title OR OLD.date IS NOT NEW.date OR OLD.time IS NOT NEW.time
    OR OLD.end_time IS NOT NEW.end_time OR OLD.weekday IS NOT NEW.weekday OR OLD.location IS NOT NEW.location
    OR OLD.format IS NOT NEW.format OR OLD.repeat IS NOT NEW.repeat
    OR (OLD.body IS NOT NEW.body AND NEW.type NOT IN ('module','assessment')))
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT DISTINCT scope.share_id,NEW.owner,coalesce(writer.actor,NEW.owner),NEW.id,NEW.type
    FROM shared_record_scope scope LEFT JOIN share_writer writer ON writer.owner=NEW.owner AND writer.item=NEW.id
   WHERE scope.owner=NEW.owner AND scope.item=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS prune_share_events AFTER INSERT ON share_events
BEGIN
  DELETE FROM share_events WHERE event IN (
    SELECT event FROM share_events WHERE share_id=NEW.share_id ORDER BY event DESC LIMIT -1 OFFSET 100
  );
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_tables_update AFTER UPDATE ON custom_tables
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_rows_update AFTER UPDATE ON custom_rows
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_rows_insert AFTER INSERT ON custom_rows
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_rows_delete AFTER DELETE ON custom_rows
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=OLD.owner AND table_id=OLD.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_columns_update AFTER UPDATE ON custom_columns
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_columns_insert AFTER INSERT ON custom_columns
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_columns_delete AFTER DELETE ON custom_columns
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=OLD.owner AND table_id=OLD.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_cells_update AFTER UPDATE ON custom_cells
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_cells_insert AFTER INSERT ON custom_cells
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=NEW.owner AND table_id=NEW.table_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS shared_custom_cells_delete AFTER DELETE ON custom_cells
BEGIN
  INSERT INTO share_events(share_id,owner,actor,item,kind)
  SELECT id,owner,owner,table_id,'table' FROM table_shares WHERE owner=OLD.owner AND table_id=OLD.table_id;
END;
