-- Unpublished eBay listings saved in the app (never sent to eBay)
CREATE TABLE IF NOT EXISTS listing_drafts (
  draft_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('single','lot')),
  item_ids TEXT NOT NULL,
  title TEXT,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
