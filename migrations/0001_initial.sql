CREATE TABLE nonces (nonce TEXT PRIMARY KEY, address TEXT NOT NULL, message TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE sessions (id TEXT PRIMARY KEY, address TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE designs (
  id TEXT PRIMARY KEY,
  address TEXT NOT NULL,
  token_id INTEGER NOT NULL,
  artwork_key TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  captured_at TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'saved',
  color TEXT,
  size TEXT,
  product_id TEXT,
  checkout_url TEXT,
  mockup_url TEXT,
  error TEXT
);
CREATE INDEX designs_owner ON designs(address, created_at);
