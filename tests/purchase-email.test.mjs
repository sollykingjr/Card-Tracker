import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { splitCosts, parsePurchaseEmail, handlePurchaseEmail } from '../worker/purchase-email.js';

// Made-up order: 3 cards, 2 listed
const card = (title, price, item) => `${title}\n \nPrice:\n${price}\n\nItem ID:\n${item}\n\nOrder number:\n11-11111-11111\n\nSeller:\nshop1\nShop One LLC\n1 Road\nUnited States\n\neBay Money Back Guarantee eBay Money Back Guarantee\n`;
const text = `Your order details\nWe'll let you know when it ships. If your items are sent in different shipments, you'll receive updates.\n\n${card('Card A #1', '$10.00', '111111111111')}${card("Card B's #/50", '$20.00', '222222222222')}View order details\nOrder total:\nSubtotal (3 items)\t$40.00\nShipping\t$3.00\nSales tax\t$4.30\nTotal charged to  paypal icon\t$47.30`;
const o = parsePurchaseEmail(text);
assert.deepEqual(o.cards.map(c => [c.title, c.priceC, c.itemId]), [['Card A #1', 1000, '111111111111'], ["Card B's #/50", 2000, '222222222222']]);
assert.deepEqual([o.itemCount, o.subtotalC, o.shippingC, o.taxC, o.totalC], [3, 4000, 300, 430, 4730]);
const html = text.split('\n').map(l => `<div><a href="https://x">${l}</a></div>`).join('');
assert.equal(parsePurchaseEmail(html).cards.length, 2);

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE pending_metadata (ebay_item_id TEXT, order_id TEXT, item_cents INT, shipping_cents INT, tax_cents INT);
  INSERT INTO pending_metadata VALUES ('111111111111','11-11111-11111',1000,100,110),('222222222222','11-11111-11111',2000,100,999)`);
const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), all: async () => ({ results: db.prepare(sql).all(...a) }) });
const kv = new Map();
const env = { DB: { prepare: s => stmt(s) }, CACHE: { get: async k => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) } };
const call = async (method, body) => (await handlePurchaseEmail(new Request('https://x/purchase-email', { method, body: body && JSON.stringify(body) }), env, {})).json();
await call('POST', { id: 'm1', date: '2026-12-30', text });
await call('POST', { id: 'm1', date: '2026-12-30', text });
const { checks } = await call('GET');
assert.equal(checks.length, 1);
assert.equal(checks[0].status, '2 of 2 listed cards match');   // per-card tax differences are not flagged
assert.ok(!checks[0].notes.some(n => /tax/i.test(n)));
assert.ok(checks[0].notes.some(n => n.includes('1 missing ($10.00)')) && checks[0].notes.some(n => n.includes('import has 2')));
db.exec(`INSERT INTO pending_metadata VALUES ('333333333333','11-11111-11111',1000,100,1)`);
assert.ok((await call('GET')).checks[0].notes.some(n => n.startsWith('Order tax: email $4.30')));
assert.equal(parsePurchaseEmail(text.replace("receive updates.\n\n", "receive updates from\nus.\n")).cards[0].title, 'Card A #1');
db.exec(`DELETE FROM pending_metadata WHERE ebay_item_id = '333333333333'`);
assert.equal(db.prepare('SELECT COUNT(*) n FROM pending_metadata').get().n, 2); // nothing added
// the order page fills in the missing card and replaces the email version
const page = { order: '11-11111-11111', itemCount: 3, subtotalC: 4000, shippingC: 300, taxC: 430, totalC: 4730,
  cards: [['111111111111', 1000], ['222222222222', 2000], ['333333333333', 1000]].map(([itemId, priceC]) => ({ itemId, priceC, qty: 1, title: 't' })) };
db.exec(`INSERT INTO pending_metadata VALUES ('333333333333','11-11111-11111',1000,100,1)`);
assert.equal((await call('POST', { page })).cards, 3);
await call('POST', { id: 'm2', date: '2026-12-30', text });
const after = (await call('GET')).checks;
assert.equal(after.length, 1);
assert.equal(after[0].status, '3 of 3 listed cards match');
assert.ok(!after[0].notes.some(n => /missing|count/i.test(n)));
assert.equal((await call('POST', { page: { order: 'x' } })).error, 'unreadable order page');
// quantity on one line, free shipping and a coupon (laid out like a real email)
const q = parsePurchaseEmail(`Your order details\nWe'll let you know when your order has shipped.\nSome Card QTY\nPrice:\n$7.00 (4 x $1.75)\nItem ID:\n444444444444\nOrder number:\n22-22222-22222\nSeller:\nshop2\neBay Money Back Guarantee\nOrder total:\nSubtotal (4 items)\t$7.00\nShipping\tFree\nSales tax\t$0.53\nCoupons, discounts, gift cards\t− $1.08\nTotal charged to paypal icon\t$6.45`);
assert.deepEqual([q.cards.length, q.itemCount, q.shippingC, q.cards[0].title], [4, 4, 0, 'Some Card QTY']);
assert.deepEqual(splitCosts(q).map(c => [c.priceC, c.taxC]), Array(4).fill([148, 13]));
console.log('purchase-email: all passed');
