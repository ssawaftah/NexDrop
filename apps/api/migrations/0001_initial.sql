CREATE TABLE owners (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  created_at INTEGER NOT NULL
);
CREATE TABLE devices (
  id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL DEFAULT 1 REFERENCES owners(id),
  label TEXT NOT NULL, platform TEXT NOT NULL CHECK (platform IN ('web','chrome')),
  role TEXT NOT NULL CHECK (role IN ('owner','member')),
  token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX devices_active ON devices(owner_id, revoked_at, expires_at);
CREATE TABLE pairings (
  id TEXT PRIMARY KEY, creator TEXT NOT NULL REFERENCES devices(id),
  invite_hash TEXT NOT NULL UNIQUE, claim_hash TEXT UNIQUE,
  label TEXT, platform TEXT, code TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','claimed','approved','consumed')),
  expires_at INTEGER NOT NULL
);
CREATE INDEX pairings_expiry ON pairings(expires_at);
CREATE TABLE transfers (
  id TEXT PRIMARY KEY, source TEXT NOT NULL REFERENCES devices(id),
  destination TEXT NOT NULL REFERENCES devices(id),
  idem TEXT NOT NULL, batch_id TEXT, digest TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('file','text')),
  name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK (bytes > 0),
  auto_delete INTEGER NOT NULL CHECK (auto_delete IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('reserved','uploading','ready','acknowledged','expired','canceled','deleted')),
  object_key TEXT UNIQUE, lease INTEGER, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  ready_at INTEGER, receipt_at INTEGER, deleted_at INTEGER, cleanup_at INTEGER NOT NULL DEFAULT 0,
  cleanup_attempt INTEGER NOT NULL DEFAULT 0,
  UNIQUE(source,idem), CHECK(source <> destination)
);
CREATE INDEX transfer_inbox ON transfers(destination,created_at DESC,id DESC);
CREATE INDEX transfer_outbox ON transfers(source,created_at DESC,id DESC);
CREATE INDEX transfer_cleanup ON transfers(status,cleanup_at,expires_at);
CREATE INDEX transfer_batch ON transfers(source,batch_id);
CREATE INDEX transfer_quota ON transfers(status,bytes);
CREATE TABLE tickets (
  hash TEXT PRIMARY KEY, transfer_id TEXT NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
  receiver TEXT NOT NULL REFERENCES devices(id), expires_at INTEGER NOT NULL
);
CREATE INDEX ticket_expiry ON tickets(expires_at);
CREATE TABLE rate (
  bucket TEXT NOT NULL, window INTEGER NOT NULL, hits INTEGER NOT NULL,
  PRIMARY KEY(bucket,window)
);
CREATE INDEX rate_expiry ON rate(window);
CREATE TABLE maintenance (key TEXT PRIMARY KEY, value TEXT NOT NULL);
