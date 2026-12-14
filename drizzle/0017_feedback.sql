CREATE TABLE IF NOT EXISTS feedback_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent INTEGER REFERENCES feedback_posts(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  author TEXT NOT NULL,
  message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 1200),
  posted INTEGER NOT NULL DEFAULT (unixepoch()),
  closed INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS feedback_threads ON feedback_posts(parent,id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS feedback_rate ON feedback_posts(owner,posted);
