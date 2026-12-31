import assert from 'node:assert/strict';
import { markListed } from '../worker/ebay-publish.js';
import { handleCardMetaAll } from '../worker/cardmeta.js';

const kv = new Map(), meta = new Map();
const CACHE = {
  get: async (k, o) => kv.has(k) ? (o?.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null,
  put: async (k, v, o) => { kv.set(k, v); meta.set(k, o?.metadata); },
  list: async ({ prefix }) => ({ keys: [...kv.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) })), list_complete: true })
};
kv.set('card-meta:111', JSON.stringify({ tags: ['PC'], inHand: true }));
await markListed({ CACHE }, '111');
await markListed({ CACHE }, '222');
const all = await (await handleCardMetaAll({ CACHE }, {})).json();
assert.deepEqual(all['111'], ['PC', 'Listed']);
assert.deepEqual(all['222'], ['Listed']);
assert.equal(JSON.parse(kv.get('card-meta:111')).inHand, true);
assert.equal(kv.get('listing-state:111'), 'active');
await markListed({ CACHE }, '111');                       // again: the snapshot still holds no Listed
assert.deepEqual(JSON.parse(kv.get('tag-snapshot:111')), ['PC']);
console.log('mark listed tests passed');
