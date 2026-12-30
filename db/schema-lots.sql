-- eBay lots: one listing (Custom Label = lot_id) covering several cards
CREATE TABLE IF NOT EXISTS lots (
  lot_id TEXT PRIMARY KEY,
  title TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lot_cards (
  lot_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lot_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_lot_cards_item ON lot_cards(item_id);
