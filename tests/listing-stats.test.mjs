// Run: node --no-warnings tests/listing-stats.test.mjs — simulated eBay + in-memory D1
import assert from 'node:assert';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { collectListingStats, handleListingStats, ebayDay, addDays } from '../worker/listing-stats.js';

const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync(new URL('../db/schema-listing-stats.sql', import.meta.url), 'utf8'));
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  run: async () => db.prepare(sql).run(...args),
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  first: async () => db.prepare(sql).get(...args) || null
});
const kv = new Map([['ebay_access_token', 't']]);
const env = {
  DB: { prepare: sql => stmt(sql), batch: async list => { for (const s of list) await s.run(); } },
  CACHE: { get: async k => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v), delete: async k => kv.delete(k) }
};
const today = ebayDay(), start = addDays(today, -100);
let reportCalls = 0, deny = false;
globalThis.fetch = async (url) => {
  if (String(url).includes('api.dll')) return new Response(`<R><Ack>Success</Ack><ActiveList><ItemArray>
    <Item><ItemID>111</ItemID><WatchCount>3</WatchCount><ListingDetails><StartTime>${start}T18:00:00Z</StartTime></ListingDetails></Item>
    <Item><ItemID>222</ItemID><ListingDetails><StartTime>${addDays(today, -5)}T18:00:00Z</StartTime></ListingDetails></Item>
    </ItemArray></ActiveList></R>`);
  reportCalls++;
  if (deny) return Response.json({ errors: [{ message: 'Insufficient permissions' }] }, { status: 403 });
  return Response.json({ header: { metrics: [{ key: 'LISTING_VIEWS_TOTAL' }, { key: 'LISTING_IMPRESSION_TOTAL' }, { key: 'CLICK_THROUGH_RATE' }] },
    records: [{ dimensionValues: [{ value: '111' }], metricValues: [{ value: 2 }, { value: 40 }, { value: 0.05 }] }] });
};
const get = async q => (await handleListingStats(new Request(`https://x/listing-stats${q}`), env, {})).json();

deny = true;
await collectListingStats(env);
assert.equal(reportCalls, 1, 'stops at once without permission');
assert.equal((await get('')).needsReconnect, true);

deny = false; reportCalls = 0;
await collectListingStats(env);
assert.equal(reportCalls, 10, 'ten calls per run');
for (let i = 0; i < 20; i++) await collectListingStats(env);
assert.equal(reportCalls, 79, 'stays inside the daily budget');
kv.delete(`stats-calls:${today}`);
for (let i = 0; i < 5; i++) await collectListingStats(env);
assert.equal(reportCalls, 100, 'backfills to the oldest start day, then stops');

const tiles = await get('');
assert.equal(tiles.needsReconnect, false);
assert.equal(tiles.stats['111'].views30, 60);
assert.equal(tiles.stats['222'].views30, 0, 'no traffic is zero');
const hist = await get('?listingId=111');
assert.equal(hist.days.length, 101);
assert.equal(hist.days.at(-1).watchers, 3);
assert.equal(hist.days.at(-1).views, null, 'today is watchers only');
console.log('listing stats tests passed');
