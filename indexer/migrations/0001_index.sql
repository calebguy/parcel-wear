CREATE TABLE index_runs (
  id TEXT PRIMARY KEY,
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  next_index INTEGER NOT NULL,
  end_index INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE TABLE index_jobs (
  token_id INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  error TEXT,
  PRIMARY KEY(token_id, block_number)
);
CREATE INDEX index_jobs_state ON index_jobs(state, updated_at);
CREATE TABLE parcels (
  token_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  level INTEGER,
  zone TEXT,
  version TEXT NOT NULL,
  traits_json TEXT NOT NULL,
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  manifest_key TEXT NOT NULL,
  image_key TEXT NOT NULL,
  large_image_key TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX parcels_level ON parcels(level, token_id);
CREATE INDEX parcels_zone ON parcels(zone, token_id);
CREATE INDEX parcels_updated ON parcels(updated_at);
