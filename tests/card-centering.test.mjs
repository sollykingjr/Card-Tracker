// node --test tests/card-centering.test.mjs — the card modal's centering routes against a real SQLite database
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleCardDb } from '../worker/card-db.js';

const db = new DatabaseSync(':memory:');
db.exec("CREATE TABLE cards (item_id TEXT PRIMARY KEY); INSERT INTO cards VALUES ('123')");
const DB = { prepare: sql => { let args = []; const s = {
  bind: (...a) => (args = a, s),
  run: async () => db.prepare(sql).run(...args),
  first: async () => db.prepare(sql).get(...args) ?? null,
}; return s; } };
const env = { DB, APP_KEY: 'k' };

const call = async (method, query = '', body, key = 'k') => {
  const res = await handleCardDb(new Request(`https://x/card-centering${query}`, { method, headers: { 'X-App-Key': key }, body: body && JSON.stringify(body) }), env, {});
  return [res.status, await res.json()];
};
const line = { outer: { off: 4, slope: 0 }, inner: { off: 20, slope: 0 }, mid: 100 };
const side = { lr: [52, 48], tb: [45, 55], lines: { L: line, R: line, T: line, B: line }, angle: 0, w: 800, h: 1100, scan: 'abc' };

test('nothing saved yet, then saved and read back, then replaced', async () => {
  assert.deepEqual(await call('GET', '?item_id=123'), [200, { data: null }]);
  assert.deepEqual((await call('POST', '', { itemId: '123', data: { front: side, back: side } }))[1].data.front, side);
  await call('POST', '', { itemId: '123', data: { front: { ...side, lr: [60, 40] } } });
  const [, got] = await call('GET', '?item_id=123');
  assert.deepEqual(got.data.front.lr, [60, 40]);
  assert.equal(got.data.back, undefined);
});

test('refuses bad input, unknown cards and a wrong key', async () => {
  for (const data of [{}, null, { front: { ...side, lr: [60, 60] } }, { front: { ...side, lines: {} } }, { front: { ...side, lr: ['<b>', 1] } }])
    assert.equal((await call('POST', '', { itemId: '123', data }))[1].error, 'bad request');
  assert.equal((await call('POST', '', { itemId: '999', data: { front: side } }))[1].error, 'card not found');
  assert.equal((await call('GET', '?item_id=123', null, 'no'))[0], 401);
});
