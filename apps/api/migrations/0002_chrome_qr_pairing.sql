CREATE TABLE chrome_pairings (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  scan_hash TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX chrome_pairings_expiry ON chrome_pairings(expires_at);
