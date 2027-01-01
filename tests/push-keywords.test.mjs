// Runs the real hourly and nightly alert code with stubbed eBay, KV, D1 and Pushover.
import assert from 'node:assert';
import { keywordPushItems } from '../worker/push-keywords.js';
import { checkPlayerSearches, sendPlayerDigestNotification } from '../worker/search-alerts.js';

const hit = (kw, title) => keywordPushItems([{ title }], { priorityKeywords: [kw] }, []).length === 1;
for (const [kw, title, want] of [
  ['psa', '1996 Brosius PSA10', true], ['sgc', 'Brosius SGC 9', true], ['bgs', 'Brosius Topps', false],
  ['auto', 'Brosius Autograph', true], ['auto', 'Brosius AUTOS /50', true], ['auto', 'Brosius Automatic', false],
  ['sp', 'Brosius SSP', false], ['refractor', 'Gold Refractors', true], ['/99', 'Gold 12/99', true],
  ['/99', 'Gold /999', false], ['gold refractor', 'Chrome Gold Refractor', true], ['1/1', 'Superfractor 1/1', true],
]) assert.equal(hit(kw, title), want, `${kw} / ${title}`);

const RealDate = Date;
const NOON = RealDate.parse('2027-01-04T17:00:00Z'); // noon Eastern
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [NOON])); }
  static now() { return NOON; }
};
const titles = ['Brosius PSA 10', 'Brosius base', 'Brosius Auto', 'Brosius insert'];
let pushes = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('oauth2/token')) return Response.json({ access_token: 't' });
  if (String(url).includes('pushover')) { pushes.push(JSON.parse(opts.body)); return Response.json({}); }
  return Response.json({ itemSummaries: titles.map((title, i) => ({
    itemId: `i${i}`, title, price: { value: '4.00' }, itemWebUrl: `u${i}`, buyingOptions: ['FIXED_PRICE'], itemCreationDate: new RealDate(NOON - 60000).toISOString(),
  })) });
};

async function run(fn, data) {
  pushes = [];
  const kv = new Map([['player_search_alerts', JSON.stringify(data)]]);
  const env = { EBAY_CLIENT_ID: 'a', EBAY_CLIENT_SECRET: 'b',
    CACHE: { get: async k => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async k => void kv.delete(k) },
    DB: { prepare: () => ({ all: async () => ({ results: [] }), bind() { return this; }, first: async () => null, run: async () => ({}) }) } };
  await fn(env);
  return { kv, pushes: pushes.filter(p => p.title.includes('🔍')) };
}
const s = (extra) => ({ id: 's1', label: 'Brosius', query: 'brosius', digestKey: 'd1', schedule: 'hourly', notify: true, priorityKeywords: ['psa', 'auto'], ...extra });

let r = await run(checkPlayerSearches, { groups: [], searches: [s()] });
assert.equal(r.pushes.length, 1);
assert.match(r.pushes[0].title, /: 2 new listings/);
assert.match(r.pushes[0].message, /\$4 \(BIN\) Brosius PSA 10\n\$4 \(BIN\) Brosius Auto$/);
assert.equal(JSON.parse(r.kv.get('d1')).length, 4, 'results stay unfiltered');

r = await run(checkPlayerSearches, { groups: [], searches: [s({ priorityKeywords: ['bgs'] })] });
assert.equal(r.pushes.length, 0);

r = await run(checkPlayerSearches, { groups: [], searches: [s({ priorityKeywords: [] })] });
assert.match(r.pushes[0].title, /: 4 new/);
assert.equal(r.pushes[0].message, 'Tap to view new listings.');

const group = { id: 'g1', label: 'Group', digestKey: 'gd', schedule: 'hourly', notify: true };
r = await run(checkPlayerSearches, { groups: [group], searches: [s({ groupId: 'g1' })] });
assert.match(r.pushes[0].title, /: 2 new/);
assert.equal(JSON.parse(r.kv.get('gd')).length, 4);

const items = titles.map((title, i) => ({ title, url: `u${i}`, price: '4', type: 'BIN', seen: false }));
pushes = [];
const kv = { player_search_alerts: JSON.stringify({ groups: [], searches: [s({ dailyDigest: true })] }), d1: JSON.stringify(items) };
await sendPlayerDigestNotification({ CACHE: { get: async k => kv[k] ?? null } });
assert.match(pushes[0].title, /: 2 new listings overnight/);

console.log('push keyword tests passed');
