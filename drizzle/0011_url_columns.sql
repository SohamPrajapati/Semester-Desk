ALTER TABLE custom_columns ADD COLUMN is_url INTEGER NOT NULL DEFAULT 0
  CHECK(is_url IN (0,1) AND (is_url=0 OR kind='text'));
