import assert from 'node:assert/strict';
import { handleAuthUrl, handleCallback } from '../worker/ebay-watchlist.js';

const kv = new Map([['ebay_refresh_token', 'mine']]);
const env = { EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 's', CACHE: { get: async k => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v), delete: async k => kv.delete(k) } };
globalThis.fetch = async () => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'new', expires_in: 7200 }));
const back = q => handleCallback(new Request('https://x/callback?' + q), env).then(r => r.status);

assert.equal(await back('code=1'), 403);
assert.equal(await back('code=1&state=00000000-0000-0000-0000-000000000000'), 403);
assert.equal(kv.get('ebay_refresh_token'), 'mine');
const state = new URL((await (await handleAuthUrl(env, {})).json()).url).searchParams.get('state');
assert.equal(await back('code=1&state=' + state), 200);
assert.equal(kv.get('ebay_refresh_token'), 'new');
assert.equal(await back('code=1&state=' + state), 403); // single use
console.log('ebay-signin: all passed');
