ALTER TABLE completions ADD COLUMN minutes INTEGER CHECK (minutes IS NULL OR (typeof(minutes) = 'integer' AND minutes BETWEEN 1 AND 1440));
