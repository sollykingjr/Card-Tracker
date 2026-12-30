import assert from 'node:assert/strict';
import { handlePlayerDigestJson } from '../worker/search-alerts.js';
import { WATCH_BIN_KEY } from '../worker/prospect-watch.js';

const item = JSON.stringify([{ title: 'a' }]);
const kv = new Map([['player_search_alerts', JSON.stringify({ groups: [{ digestKey: 'g1' }], searches: [{ digestKey: 's1' }] })],
  ['g1', item], ['s1_archive', item], [WATCH_BIN_KEY + '_archive', item], ['ebay_refresh_token', 'v^1.1#secret'], ['private', item]]);
const env = { CACHE: { get: async k => kv.get(k) ?? null } };
const read = async k => { const r = await handlePlayerDigestJson(new Request('https://x/player-digest-json?key=' + encodeURIComponent(k)), env, {}); return [r.status, await r.text()]; };

for (const k of ['g1', 's1_archive', WATCH_BIN_KEY + '_archive']) assert.equal(JSON.parse((await read(k))[1]).count, 1, k);
for (const k of ['ebay_refresh_token', 'private', 'player_search_alerts']) assert.deepEqual(await read(k), [200, '{"items":[],"count":0}'], k);
console.log('digest-keys: all passed');
