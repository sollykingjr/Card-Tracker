// Run: node tests/lots.test.mjs
import assert from 'node:assert/strict';
import { splitLotSale, isLotSku } from '../worker/lots.js';

const card = (item_id, c) => ({ item_id, purchase_price_cents: c });
const line = { sale_price_cents: 1200, sale_tax_cents: 0, sale_fees_cents: 0, sale_shipping_cents: 0 };

// $10 card + five $1 cards, $12 net
const a = splitLotSale(line, [card('a', 1000), ...'bcdef'.split('').map(i => card(i, 100))]);
assert.deepEqual(a.map(p => p.sale_price_cents), [800, 80, 80, 80, 80, 80]);

// Rounding never loses a cent; missing or zero cost gets an even share
for (const costs of [[333, 333, 333], [null, 500, 0], [null, null, null], [1, 99999, null]]) {
  const l = { sale_price_cents: 1001, sale_tax_cents: 89, sale_fees_cents: 163, sale_shipping_cents: 101 };
  const parts = splitLotSale(l, costs.map((c, i) => card(String(i), c)));
  for (const f of Object.keys(l)) assert.equal(parts.reduce((s, p) => s + p[f], 0), l[f]);
}
assert.deepEqual(splitLotSale(line, [card('a', null), card('b', 500), card('c', 500)]).map(p => p.sale_price_cents), [400, 400, 400]);
assert.ok(isLotSku('LOT-123') && !isLotSku('123456789012'));
console.log('lots tests passed');

// Lot sale info: only the lot whose cards all sold on the same order
const { DatabaseSync } = await import('node:sqlite');
const { readFileSync } = await import('node:fs');
const { lotSaleInfo } = await import('../worker/lots.js');
const db = new DatabaseSync(':memory:');
for (const f of ['schema-staging', 'schema-lots']) db.exec(readFileSync(new URL(`../db/${f}.sql`, import.meta.url), 'utf8'));
const env = { DB: { prepare: q => ({ bind: (...b) => ({ all: async () => ({ results: db.prepare(q).all(...b) }) }) }) } };
db.exec(`INSERT INTO cards (item_id, source, status, sale_order_id, sale_price_cents, sale_fees_cents) VALUES
  ('1','ebay','sold','o1',800,100), ('2','ebay','sold','o1',80,10), ('3','ebay','owned',NULL,NULL,NULL), ('4','ebay','sold','o2',500,0);
  INSERT INTO lot_cards (lot_id, item_id) VALUES ('LOT-old','1'), ('LOT-old','3'), ('LOT-new','1'), ('LOT-new','2')`);
assert.deepEqual(await lotSaleInfo(env, '1'), { lotId: 'LOT-new', netCents: 770, cards: [{ itemId: '1', netCents: 700 }, { itemId: '2', netCents: 70 }] });
assert.equal(await lotSaleInfo(env, '3'), null);
assert.equal(await lotSaleInfo(env, '4'), null);
console.log('lot info tests passed');
