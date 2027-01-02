import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { sendWebPush, handleWebPush, notify, pushPayload } from '../worker/web-push.js';

const kv = new Map();
const env = { PUSHOVER_TOKEN: 't', PUSHOVER_USER: 'u', CACHE: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } } };
const post = (path, body) => handleWebPush(new Request('https://w.test' + path, { method: 'POST', body: JSON.stringify(body) }), env, {});

// A stand-in phone: its own keys, and it decrypts what arrives (RFC 8291 / 8188)
const phone = crypto.createECDH('prime256v1'); phone.generateKeys();
const auth = crypto.randomBytes(16);
const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } };
function open(body) {
  const buf = Buffer.from(body), salt = buf.subarray(0, 16), len = buf[20], server = buf.subarray(21, 21 + len), data = buf.subarray(21 + len);
  const hk = (s, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hk(auth, phone.computeSecret(server), Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), server]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', hk(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hk(salt, ikm, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  assert.equal(plain.at(-1), 2);
  return JSON.parse(plain.subarray(0, -1).toString());
}

assert.equal((await post('/push-subscribe', { ...sub, endpoint: 'https://evil.example/x' })).status, 400);
assert.equal((await post('/push-subscribe', sub)).status, 200);

const calls = [];
const doFetch = async (url, init) => { calls.push({ url, init }); return new Response('', { status: url.includes('apple') ? 201 : 200 }); };
await notify(env, { title: 'Brosius: 2 new', message: 'line one\nline two', url: 'https://sollykingjr.github.io/Card-Tracker?digest=d1', url_title: 'View in App' }, doFetch);
assert.equal(calls.length, 2);
assert.equal(JSON.parse(calls.find(c => c.url.includes('pushover')).init.body).url_title, 'View in App');
const push = calls.find(c => c.url.includes('apple'));
const got = open(push.init.body);
assert.equal(got.web_push, 8030);
assert.equal(got.notification.navigate, 'https://sollykingjr.github.io/Card-Tracker/?digest=d1');
assert.equal(got.notification.body, 'line one\nline two');

// Signature checks out against the published key
const [, jwt, k] = push.init.headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
const raw = Buffer.from(k, 'base64url');
const pub = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
const [h, p, s] = jwt.split('.');
assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://web.push.apple.com');

// Outside links fall back to the app
assert.equal(JSON.parse(pushPayload({ url: 'https://card-app.maxcsolomon.workers.dev/daily-stats' })).notification.navigate, 'https://sollykingjr.github.io/Card-Tracker/');

// A broken push never stops Pushover, and a dead device is dropped
const dead = await sendWebPush(env, { title: 'x' }, async () => new Response('', { status: 410 }));
assert.deepEqual(dead, { sent: 0, failed: 1 });
assert.equal(JSON.parse(kv.get('webpush_subs')).length, 0);
await post('/push-subscribe', sub);
const res = await notify(env, { title: 'x' }, async url => { if (url.includes('apple')) throw new Error('down'); return new Response('ok'); });
assert.equal(res.status, 200);
console.log('web push tests passed');
