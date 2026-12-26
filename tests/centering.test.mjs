import test from 'node:test';
import assert from 'node:assert/strict';
import { handleCenteringUpload, handleCenteringImage } from '../worker/centering.js';

const kv = new Map();
const env = { CACHE: { put: async (k, v) => kv.set(k, v), get: async k => kv.get(k)?.slice().buffer ?? null } };
const jpg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' });
const upload = parts => {
  const form = new FormData();
  for (const [k, v] of Object.entries(parts)) form.append(k, v, `${k}.jpg`);
  return handleCenteringUpload(new Request('https://x/centering', { method: 'POST', body: form }), env, {});
};

test('front and back are stored and can be read back', async () => {
  const link = new URL(await (await upload({ front: jpg(), back: jpg() })).text());
  assert.equal(link.searchParams.get('sides'), 'front,back');
  const res = await handleCenteringImage(new URL(`https://x/centering-img?id=${link.searchParams.get('id')}&side=back`), env, {});
  assert.equal(res.headers.get('Content-Type'), 'image/jpeg');
  assert.equal((await res.arrayBuffer()).byteLength, 6);
});

test('rejects non-images and bad ids', async () => {
  assert.equal((await upload({ front: new Blob(['<html>']) })).status, 400);
  assert.equal((await handleCenteringImage(new URL('https://x/centering-img?id=../x&side=front'), env, {})).status, 404);
});
