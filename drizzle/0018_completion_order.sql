ALTER TABLE completions ADD COLUMN completed_at INTEGER;
UPDATE completions SET completed_at=rowid WHERE completed_at IS NULL;
