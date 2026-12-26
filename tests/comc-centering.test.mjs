// node --test tests/comc-centering.test.mjs — saving centering by COMC photo ID, through the upload
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleCenteringUpload, handleCenteringSaved } from '../worker/centering.js';

const db = new DatabaseSync(':memory:');
const DB = { prepare: sql => { let args = []; const s = {
  bind: (...a) => (args = a, s),
  run: async () => db.prepare(sql).run(...args),
  first: async () => db.prepare(sql).get(...args) ?? null,
}; return s; } };
const kv = new Map();
const env = { DB, CACHE: { put: async (k, v) => kv.set(k, v), get: async k => kv.get(k) ?? null } };

const PHOTO = 'img.comc.com/i/Baseball/2026/X.jpg?id=12E2F83E-529c-4bd9-8057-2e18dec07a95&size=zoom';
const upload = async url => {
  const form = new FormData();
  form.set('front', new File([new Uint8Array([0xff, 0xd8, 1])], 'f.jpg'));
  if (url) form.set('url', url);
  const res = await handleCenteringUpload(new Request('https://x/centering', { method: 'POST', body: form }), env, {});
  return new URL(await res.text()).searchParams.get('id');
};
const call = async (method, id, data) => {
  const url = new URL(`https://x/centering-saved${method === 'GET' ? `?id=${id}` : ''}`);
  const res = await handleCenteringSaved(new Request(url, { method, body: data && JSON.stringify({ id, data }) }), url, env, {});
  return [res.status, await res.json()];
};
const line = { outer: { off: 4, slope: 0 }, inner: { off: 20, slope: 0 }, mid: 100 };
const side = { lr: [52, 48], tb: [45, 55], lines: { L: line, R: line, T: line, B: line }, angle: 0, w: 540, h: 760 };

test('saved under the photo ID and found again on a later upload', async () => {
  const first = await upload(PHOTO);
  assert.deepEqual(await call('GET', first), [200, { canSave: true, data: null, savedAt: null }]);
  assert.deepEqual(await call('POST', first, { front: side }), [200, { ok: true, data: { front: { ...side, scan: '' } } }]);
  kv.clear();
  const [, got] = await call('GET', await upload(PHOTO));
  assert.deepEqual(got.data.front.lr, [52, 48]);
  assert.ok(got.savedAt);
});

test('no photo address means nothing to save; bad input and expired uploads are refused', async () => {
  const none = await upload();
  assert.deepEqual(await call('GET', none), [200, { canSave: false }]);
  assert.equal((await call('POST', none, { front: side }))[0], 404);
  assert.equal((await call('POST', await upload(PHOTO), { front: { ...side, lr: [90, 90] } }))[0], 400);
});

test('the extension reads and adds a side by photo ID', async () => {
  const comc = '12e2f83e-529c-4bd9-8057-2e18dec07a95';
  const url = new URL(`https://x/centering-saved?comc=${comc}`);
  const read = async () => (await handleCenteringSaved(new Request(url), url, env, {})).json();
  assert.deepEqual((await read()).data.front.lr, [52, 48]);
  await handleCenteringSaved(new Request(url, { method: 'POST', body: JSON.stringify({ comc, data: { back: side } }) }), url, env, {});
  assert.deepEqual(Object.keys((await read()).data).sort(), ['back', 'front']);
});
