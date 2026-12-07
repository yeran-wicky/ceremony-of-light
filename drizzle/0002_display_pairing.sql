CREATE TABLE display_pairing (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  code_hash TEXT,
  code_owner TEXT,
  code_expires INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  display_hash TEXT,
  display_owner TEXT,
  display_expires INTEGER NOT NULL DEFAULT 0
);
