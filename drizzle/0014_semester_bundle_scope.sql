ALTER TABLE section_shares ADD COLUMN semester_details INTEGER NOT NULL DEFAULT 0 CHECK (semester_details IN (0,1));
