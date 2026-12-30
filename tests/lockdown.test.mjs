import assert from 'node:assert/strict';
import worker from '../worker.js';

const kv = new Map([['pick-token:11111111-1111-1111-1111-111111111111', '1']]);
const env = { APP_KEY: 'right', CACHE: { get: async k => kv.get(k) ?? null, put: async () => {}, delete: async () => {} } };
const status = async (method, path, headers = {}, e = env) => {
  try { const r = await worker.fetch(new Request('https://x' + path, { method, headers }), e, {}); // a route's own 401 (eBay not connected) is not the lock
    return r.status === 401 && (await r.clone().text()) !== '{"error":"unauthorized"}' ? 'ran' : r.status; }
  catch (err) { return 'ran'; } // got past the lock and hit a missing fake binding
};
const locked = [['GET', '/watchlist'], ['GET', '/cards'], ['GET', '/sb-data'], ['GET', '/search-alerts'], ['GET', '/centering-saved'], ['GET', '/tcg-index'],
  ['POST', '/comc-price'], ['POST', '/comc-picks'], ['POST', '/centering'], ['POST', '/prospect-email'], ['POST', '/lot-image'], ['GET', '/auth-url'],
  ['GET', '/rate-limit-check'], ['GET', '/mi-test'], ['POST', '/card-image/a-front.jpg'], ['POST', '/callback'], ['GET', '/anything-new']];
for (const [m, p] of locked) {
  assert.equal(await status(m, p), 401, `${m} ${p} no key`);
  assert.equal(await status(m, p, { 'X-App-Key': 'wrong' }), 401, `${m} ${p} wrong key`);
  assert.notEqual(await status(m, p, { 'X-App-Key': 'right' }), 401, `${m} ${p} right key`);
}
for (const [m, p] of [['GET', '/ebay-account-deletion'], ['GET', '/callback'], ['GET', '/comc-check'], ['GET', '/card-image/a-front.jpg'], ['GET', '/lot-image/L-0.jpg']])
  assert.notEqual(await status(m, p), 401, `${p} public`);
const pass = { 'X-Pick-Token': '11111111-1111-1111-1111-111111111111' };
assert.notEqual(await status('POST', '/comc-picks', pass), 401);
assert.equal(await status('POST', '/sb-data', pass), 401);
assert.equal(await status('POST', '/comc-picks', { 'X-Pick-Token': '22222222-2222-2222-2222-222222222222' }), 401);
assert.equal(await status('GET', '/cards', {}, { CACHE: env.CACHE }), 401); // no secret set: stays locked
console.log('lockdown: all passed');
process.exit(0);
