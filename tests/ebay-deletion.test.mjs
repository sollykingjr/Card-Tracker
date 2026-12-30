import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { handleEbayDeletion, DELETION_ENDPOINT, REMOVED } from '../worker/ebay-deletion.js';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pem = publicKey.export({ type: 'spki', format: 'pem' }).replace(/\n/g, '');
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE pending_metadata (seller TEXT); CREATE TABLE cards (item_id TEXT, purchased_from TEXT, updated_at TEXT);
  INSERT INTO pending_metadata VALUES ('GoneUser'),('keeper'); INSERT INTO cards VALUES ('1','GoneUser',''),('2','keeper',''),('3','COMC','')`);
const kv = new Map([['ebay-notify-key:k1', pem],
  ['player_search_alerts', JSON.stringify({ searches: [{ digestKey: 'd1' }] })],
  ['d1', JSON.stringify([{ seller: 'goneuser' }, { seller: 'keeper' }])],
  ['sb_fav_sellers', JSON.stringify(['goneuser', 'keeper'])]]);
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args) }), run: () => db.prepare(sql).run(...args) });
const env = { EBAY_DELETION_TOKEN: 'x'.repeat(40),
  CACHE: { get: async (k, o) => kv.has(k) ? (o?.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, put: async (k, v) => kv.set(k, v) },
  DB: { prepare: (s) => stmt(s), batch: async (list) => list.map(s => s.run()) } };

const post = (body, header) => handleEbayDeletion(new Request(DELETION_ENDPOINT, { method: 'POST', body, headers: header ? { 'x-ebay-signature': header } : {} }), env);
const sign = (body) => Buffer.from(JSON.stringify({ alg: 'ecdsa', kid: 'k1', digest: 'SHA1', signature: createSign('sha1').update(body).sign(privateKey, 'base64') })).toString('base64');
const names = () => db.prepare('SELECT purchased_from p FROM cards ORDER BY item_id').all().map(r => r.p);
const notice = (username) => JSON.stringify({ metadata: { topic: 'MARKETPLACE_ACCOUNT_DELETION' }, notification: { data: { username, userId: 'u9' } } });

const chk = await handleEbayDeletion(new Request(DELETION_ENDPOINT + '?challenge_code=abc'), env);
assert.equal((await chk.json()).challengeResponse, createHash('sha256').update('abc' + env.EBAY_DELETION_TOKEN + DELETION_ENDPOINT).digest('hex'));

const body = notice('GoneUser');
assert.equal((await post(body)).status, 412);                          // unsigned
assert.equal((await post(body, 'garbage')).status, 412);               // junk header
assert.equal((await post(notice('keeper'), sign(body))).status, 412);  // tampered body
assert.deepEqual(names(), ['GoneUser', 'keeper', 'COMC']);
for (let i = 0; i < 30; i++) assert.equal((await post(notice('stranger'), sign(notice('stranger')))).status, 204);
assert.deepEqual(names(), ['GoneUser', 'keeper', 'COMC']);
assert.equal((await post(body, sign(body))).status, 204);
assert.deepEqual(names(), [REMOVED, 'keeper', 'COMC']);
assert.deepEqual(JSON.parse(kv.get('d1')), [{ seller: null }, { seller: 'keeper' }]);
assert.deepEqual(JSON.parse(kv.get('sb_fav_sellers')), ['keeper']);
console.log('ebay-deletion: all passed');
