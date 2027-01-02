// ── web-push.js — the app's own notifications, sent alongside Pushover ───────
// notify() is the one place alerts leave from. Keys and subscribed devices live in KV.
const VAPID_KEY = 'webpush_vapid';
const SUBS_KEY = 'webpush_subs';
const APP_URL = 'https://sollykingjr.github.io/Card-Tracker/';
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

const text = new TextEncoder();
const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};

const readJson = async (env, key, fallback) => JSON.parse((await env.CACHE.get(key)) || 'null') || fallback;

// Made once, the first time a device asks for the public key
async function vapidKeys(env) {
  const saved = await readJson(env, VAPID_KEY, null);
  if (saved) return saved;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = {
    publicKey: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  };
  await env.CACHE.put(VAPID_KEY, JSON.stringify(keys));
  return keys;
}

async function authorization(keys, endpoint) {
  const part = obj => b64u(text.encode(JSON.stringify(obj)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP_URL })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(unsigned));
  return `vapid t=${unsigned}.${b64u(signature)}, k=${keys.publicKey}`;
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// Message encryption for Web Push (RFC 8291, aes128gcm)
export async function encryptPayload(subscription, payload) {
  const theirs = unb64u(subscription.keys.p256dh);
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const ikm = await hkdf(unb64u(subscription.keys.auth), shared, join(text.encode('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, text.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, text.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(text.encode(payload), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

// The "declarative" shape lets iPhone show the alert and open the link itself
export function pushPayload({ title, message, url }) {
  // Only app addresses open inside the app; the slash keeps them within its scope
  const link = String(url || '').startsWith(APP_URL.slice(0, -1)) ? url.replace(/Card-Tracker(?=\?|#|$)/, 'Card-Tracker/') : APP_URL;
  return JSON.stringify({ web_push: 8030, notification: { title: String(title || 'Card Tracker').slice(0, 200), body: String(message || '').slice(0, 900), navigate: link } });
}

// Never throws: a problem here must not stop Pushover or the search run
export async function sendWebPush(env, msg, doFetch = fetch) {
  try {
    const subs = await readJson(env, SUBS_KEY, []);
    if (!subs.length) return { sent: 0, failed: 0 };
    const keys = await vapidKeys(env);
    const payload = pushPayload(msg);
    const gone = [];
    let sent = 0, failed = 0;
    await Promise.all(subs.map(async sub => {
      try {
        const res = await doFetch(sub.endpoint, {
          method: 'POST',
          signal: AbortSignal.timeout(5000),
          headers: {
            Authorization: await authorization(keys, sub.endpoint),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/notification+json',
            TTL: '86400',
            Urgency: 'high',
          },
          body: await encryptPayload(sub, payload),
        });
        if (res.ok) sent++;
        else {
          failed++;
          if (res.status === 404 || res.status === 410) gone.push(sub.endpoint);
          console.error('web push:', res.status, await res.text().catch(() => ''));
        }
      } catch (e) { failed++; console.error('web push:', e.message); }
    }));
    if (gone.length) await env.CACHE.put(SUBS_KEY, JSON.stringify(subs.filter(s => !gone.includes(s.endpoint))));
    return { sent, failed };
  } catch (e) {
    console.error('web push:', e.message);
    return { sent: 0, failed: 0 };
  }
}

// One alert, both routes. Returns Pushover's response.
export async function notify(env, msg, doFetch = fetch, options = {}) {
  const [pushover] = await Promise.all([
    doFetch('https://api.pushover.net/1/messages.json', {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: env.PUSHOVER_TOKEN, user: env.PUSHOVER_USER, ...msg }),
    }),
    sendWebPush(env, msg, doFetch),
  ]);
  return pushover;
}

export async function handleWebPush(request, env, cors) {
  const path = new URL(request.url).pathname;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (path === '/push-key' && request.method === 'GET') return reply({ key: (await vapidKeys(env)).publicKey });
  if (request.method !== 'POST') return reply({ error: 'not found' }, 404);
  if (path === '/push-test') {
    return reply(await sendWebPush(env, { title: 'Card Tracker', message: 'Notifications are working.', url: APP_URL }));
  }

  const body = await request.json().catch(() => null);
  let host = '';
  try { const u = new URL(body.endpoint); if (u.protocol === 'https:') host = u.hostname; } catch (e) {}
  if (!PUSH_HOSTS.test(host)) return reply({ error: 'bad subscription' }, 400);
  const others = (await readJson(env, SUBS_KEY, [])).filter(s => s.endpoint !== body.endpoint);

  if (path === '/push-unsubscribe') {
    await env.CACHE.put(SUBS_KEY, JSON.stringify(others));
    return reply({ ok: true });
  }
  if (path === '/push-subscribe') {
    if (!body.keys?.p256dh || !body.keys?.auth) return reply({ error: 'bad subscription' }, 400);
    await env.CACHE.put(SUBS_KEY, JSON.stringify([...others, { endpoint: body.endpoint, keys: { p256dh: body.keys.p256dh, auth: body.keys.auth } }].slice(-10)));
    return reply({ ok: true });
  }
  return reply({ error: 'not found' }, 404);
}
