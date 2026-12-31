CREATE TABLE printed_orders (
  order_id TEXT PRIMARY KEY,
  feed_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX printed_orders_timeline ON printed_orders(created_at DESC, feed_id DESC);
CREATE INDEX designs_product ON designs(product_id);
CREATE TABLE printed_sync (
  id INTEGER PRIMARY KEY CHECK(id=1),
  watermark TEXT NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO printed_sync(id) VALUES(1);
CREATE TABLE printed_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0
);
