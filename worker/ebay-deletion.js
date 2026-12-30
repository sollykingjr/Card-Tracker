// ── ebay-deletion.js — eBay Marketplace Account Deletion notices
// GET  answers eBay's one-time endpoint check.
// POST verifies eBay's signature, then erases that user's username from our data.
// Needs the Worker secret EBAY_DELETION_TOKEN (same value as the eBay portal).
// eBay sends these for every closed account, so names are checked against a cached list first.

import { builtInWatchSearches } from './prospect-watch.js';

export const DELETION_ENDPOINT = 'https://card-app.maxcsolomon.workers.dev/ebay-account-deletion';
const KNOWN_KEY = 'ebay-known-names';
export const REMOVED = 'eBay user (deleted)';

const res = (body, status, type) => new Response(body, { status, headers: type ? { 'Content-Type': type } : {} });
const b64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// eBay signs in DER; WebCrypto wants the two numbers side by side, 32 bytes each (P-256).
export function derToRaw(der) {
  let i = 0;
  const next = (tag) => {
    if (der[i++] !== tag) throw new Error('bad signature');
    let len = der[i++];
    if (len & 0x80) { let n = len & 0x7f; len = 0; while (n--) len = (len << 8) | der[i++]; }
    return len;
  };
  next(0x30);
  const out = new Uint8Array(64);
  for (let part = 0; part < 2; part++) {
    const len = next(0x02);
    let v = der.slice(i, i + len);
    i += len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Error('bad signature');
    out.set(v, part * 32 + 32 - v.length);
  }
  return out;
}

async function fetchPublicKey(env, kid) {
  const cacheKey = `ebay-notify-key:${kid}`;
  const cached = await env.CACHE.get(cacheKey);
  if (cached) return cached;
  const tok = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Authorization': `Basic ${btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope'
  }).then(r => r.json());
  if (!tok.access_token) throw new Error('no eBay app token');
  const r = await fetch(`https://api.ebay.com/commerce/notification/v1/public_key/${kid}`, { headers: { 'Authorization': `Bearer ${tok.access_token}` } });
  if (r.status === 404 || r.status === 400) return null; // no such key: not from eBay
  if (!r.ok) throw new Error(`public key ${r.status}`);
  const { key } = await r.json();
  await env.CACHE.put(cacheKey, key, { expirationTtl: 3600 });
  return key;
}

async function verify(env, header, raw) {
  let sig, kid;
  try {
    const h = JSON.parse(atob(header));
    kid = String(h.kid);
    if (!/^[A-Za-z0-9-]{1,80}$/.test(kid)) return false;
    sig = derToRaw(b64(h.signature));
  } catch (e) { return false; }
  const pem = await fetchPublicKey(env, kid);
  if (!pem) return false;
  const spki = b64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const key = await crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const check = (text) => crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-1' }, key, sig, new TextEncoder().encode(text));
  if (await check(raw)) return true;
  try { return await check(JSON.stringify(JSON.parse(raw))); } catch (e) { return false; } // eBay's own SDK checks this form
}

// Every KV list of search results that can hold a seller name.
async function digestKeys(env) {
  const saved = JSON.parse(await env.CACHE.get('player_search_alerts') || '{}');
  const keys = [...(saved.groups || []), ...(saved.searches || []), ...(await builtInWatchSearches(env))].map(s => s.digestKey).filter(Boolean);
  return [...new Set(keys)].flatMap(k => [k, k + '_archive']);
}

// Lower-cased usernames we hold, rebuilt at most once an hour.
async function knownNames(env) {
  const cached = await env.CACHE.get(KNOWN_KEY, { type: 'json' });
  if (cached) return new Set(cached);
  const { results } = await env.DB.prepare(`SELECT DISTINCT lower(seller) n FROM pending_metadata WHERE seller IS NOT NULL
    UNION SELECT DISTINCT lower(purchased_from) FROM cards WHERE purchased_from IS NOT NULL`).all();
  const names = new Set(results.map(r => r.n).filter(Boolean));
  for (const key of await digestKeys(env)) {
    for (const it of JSON.parse(await env.CACHE.get(key) || '[]')) if (it.seller) names.add(String(it.seller).toLowerCase());
  }
  for (const n of JSON.parse(await env.CACHE.get('sb_fav_sellers') || '[]')) names.add(String(n).toLowerCase());
  await env.CACHE.put(KNOWN_KEY, JSON.stringify([...names]), { expirationTtl: 3600 });
  return names;
}

export async function eraseUser(env, ids) {
  const known = await knownNames(env);
  for (const id of ids.filter(n => known.has(n))) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE pending_metadata SET seller = ? WHERE lower(seller) = ?`).bind(REMOVED, id),
      env.DB.prepare(`UPDATE cards SET purchased_from = ?, updated_at = datetime('now') WHERE lower(purchased_from) = ?`).bind(REMOVED, id),
    ]);
    for (const key of await digestKeys(env)) {
      const items = JSON.parse(await env.CACHE.get(key) || '[]');
      const hit = items.filter(it => String(it.seller || '').toLowerCase() === id);
      if (!hit.length) continue;
      hit.forEach(it => { it.seller = null; });
      await env.CACHE.put(key, JSON.stringify(items));
    }
    const favs = JSON.parse(await env.CACHE.get('sb_fav_sellers') || 'null');
    if (favs) await env.CACHE.put('sb_fav_sellers', JSON.stringify(favs.filter(n => String(n).toLowerCase() !== id)));
    console.log('eBay deletion notice: erased a stored username');
  }
}

export async function handleEbayDeletion(request, env) {
  if (request.method === 'GET') {
    const code = new URL(request.url).searchParams.get('challenge_code');
    if (!code) return res('missing challenge_code', 400);
    if (!env.EBAY_DELETION_TOKEN) return res('not configured', 503);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code + env.EBAY_DELETION_TOKEN + DELETION_ENDPOINT));
    const hex = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
    return res(JSON.stringify({ challengeResponse: hex }), 200, 'application/json');
  }
  if (request.method !== 'POST') return res('method not allowed', 405);
  try {
    const raw = await request.text();
    if (raw.length > 20000) return res('too large', 413);
    if (!(await verify(env, request.headers.get('x-ebay-signature') || '', raw))) return res('bad signature', 412);
    const msg = JSON.parse(raw);
    if (msg.metadata?.topic === 'MARKETPLACE_ACCOUNT_DELETION') {
      const d = msg.notification?.data || {};
      await eraseUser(env, [d.username, d.userId].filter(Boolean).map(s => String(s).toLowerCase()));
    }
    return res(null, 204);
  } catch (e) {
    console.error('eBay deletion notice:', e.message);
    return res('error', 500); // eBay resends
  }
}
