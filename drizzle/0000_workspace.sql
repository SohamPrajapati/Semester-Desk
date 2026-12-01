CREATE TABLE records (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  parent TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  date TEXT,
  time TEXT,
  repeat TEXT NOT NULL,
  format TEXT,
  location TEXT,
  PRIMARY KEY(owner,id),
  FOREIGN KEY(owner,parent) REFERENCES records(owner,id)
);
--> statement-breakpoint
CREATE TABLE completions (
  owner TEXT NOT NULL,
  record_id TEXT NOT NULL,
  occurrence TEXT NOT NULL,
  PRIMARY KEY(owner,record_id,occurrence),
  FOREIGN KEY(owner,record_id) REFERENCES records(owner,id) ON DELETE CASCADE
);
