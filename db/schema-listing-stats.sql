-- Daily eBay listing stats. views/impressions come from eBay's traffic report (NULL until fetched);
-- watchers is our own daily snapshot, since eBay keeps no history of it.
CREATE TABLE IF NOT EXISTS listing_info (
  listing_id TEXT PRIMARY KEY, sku TEXT, title TEXT, start_day TEXT NOT NULL, last_seen TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS listing_daily (
  listing_id TEXT NOT NULL, day TEXT NOT NULL,
  views INTEGER, impressions INTEGER, ctr REAL, watchers INTEGER,
  PRIMARY KEY (listing_id, day)
);
CREATE INDEX IF NOT EXISTS listing_daily_day ON listing_daily (day);
CREATE TABLE IF NOT EXISTS stats_days (day TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL);
