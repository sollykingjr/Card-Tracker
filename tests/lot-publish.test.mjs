// Run: node --no-warnings tests/lot-publish.test.mjs   (eBay is simulated; nothing is listed)
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleLotPublish, handleLotFeePreview, lotPackage } from '../worker/lot-publish.js';

const db = new DatabaseSync(':memory:');
for (const f of ['schema-staging', 'schema-lots']) db.exec(readFileSync(new URL(`../db/${f}.sql`, import.meta.url), 'utf8'));
const stmt = (q, b = []) => ({ bind: (...x) => stmt(q, x), first: async () => db.prepare(q).get(...b) ?? null,
  all: async () => ({ results: db.prepare(q).all(...b) }), _x: () => db.prepare(q).run(...b) });
const kv = new Map([['ebay_access_token', 't']]);
const env = { DB: { prepare: q => stmt(q), batch: async s => s.forEach(x => x._x()) },
  CACHE: { get: async (k, o) => kv.has(k) ? (o?.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, put: async (k, v) => kv.set(k, v) } };
for (const id of ['1', '2', '3']) db.prepare(`INSERT INTO cards (item_id, source, status) VALUES (?, 'ebay', 'owned')`).run(id);

const calls = [], offers = {};
globalThis.fetch = async (url, o) => {
  const u = new URL(url), method = o.method, body = o.body && JSON.parse(o.body);
  assert.ok(!u.pathname.includes('api.dll'), 'no Trading API calls');
  calls.push({ method, path: u.pathname, body });
  const res = d => new Response(JSON.stringify(d));
  if (u.pathname.endsWith('/offer') && method === 'GET') return res({ offers: offers[u.searchParams.get('sku')] || [] });
  if (u.pathname.endsWith('/offer')) { offers[body.sku] = [{ offerId: 'o1', status: 'UNPUBLISHED' }]; return res({ offerId: 'o1' }); }
  if (u.pathname.endsWith('/publish')) { offers['LOT-000000000001'] = [{ offerId: 'o1', status: 'PUBLISHED', listing: { listingStatus: 'ACTIVE' } }]; return res({ listingId: 'L1' }); }
  if (u.pathname.endsWith('get_listing_fees')) return res({ feeSummaries: [] });
  return res({});
};
const call = async (fn, extra = {}) => {
  const body = { lotId: 'LOT-000000000001', itemIds: ['1', '2'], shippingPolicyId: '254806132017', mode: 'live',
    listing: { title: 'Lot', price: '8', sport: 'Basketball' }, photos: [{ group: 0 }, { itemId: '1', side: 'front' }], ...extra };
  const r = await fn(new Request('https://x', { method: 'POST', body: JSON.stringify(body) }), env, {});
  return { status: r.status, ...(await r.json()) };
};

// only In Hand cards can go in a lot
assert.match((await call(handleLotPublish)).error, /In Hand/);
for (const id of ['1', '2', '3']) kv.set(`card-meta:${id}`, JSON.stringify({ tags: [], inHand: true }));
assert.match((await call(handleLotPublish, { listing: { title: 'Lot', price: '25' } })).error, /PWE/);
assert.match((await call(handleLotPublish, { photos: [{ itemId: '3', side: 'front' }] })).error, /bad photo/);
assert.equal((await call(handleLotFeePreview)).status, 200);
assert.ok(!calls.some(c => c.path.endsWith('/publish')), 'preview never publishes');
assert.equal((await call(handleLotPublish)).listingId, 'L1');
const offer = calls.findLast(c => c.method === 'POST' && c.path.endsWith('/offer')).body;
assert.deepEqual([offer.sku, offer.categoryId], ['LOT-000000000001', '261329']);
assert.deepEqual(JSON.parse(kv.get('card-meta:1')).tags, ['Listed']);
assert.equal((await call(handleLotPublish)).status, 409);                                        // already listed
assert.match((await call(handleLotPublish, { lotId: 'LOT-000000000002', itemIds: ['1', '3'] })).error, /Listed/);
assert.equal(lotPackage('239080494017', 24).weight.value, 8);
console.log('lot publish tests passed');
