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
