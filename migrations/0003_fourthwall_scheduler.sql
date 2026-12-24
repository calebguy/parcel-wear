ALTER TABLE designs ADD COLUMN workflow_id TEXT;
ALTER TABLE designs ADD COLUMN queue_deadline INTEGER;
ALTER TABLE designs ADD COLUMN queue_reason TEXT;

CREATE TABLE fourthwall_limits (
  bucket TEXT PRIMARY KEY,
  next_at INTEGER NOT NULL DEFAULT 0,
  blocked_until INTEGER NOT NULL DEFAULT 0,
  grant_id TEXT
);
INSERT INTO fourthwall_limits(bucket) VALUES ('render'), ('upload'), ('default');

CREATE TABLE fourthwall_queue (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  bucket TEXT NOT NULL,
  priority INTEGER NOT NULL,
  queued_at INTEGER NOT NULL,
  deadline INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting',
  grant_id TEXT
);
CREATE INDEX fourthwall_queue_order ON fourthwall_queue(bucket,state,priority DESC,queued_at,id);
CREATE INDEX fourthwall_queue_run ON fourthwall_queue(run_id,state);
