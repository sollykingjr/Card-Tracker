// ── Centering check from the iPhone Shortcut ──
// The phone downloads the card photos and uploads them here. They are held for an hour, and the
// page on GitHub Pages (centering.html) reads them back and does the measuring on the phone.
import { cleanSides } from './card-centering.js';

// Confirmed results for COMC photos, kept by the photo's ID and apart from the card collection
const TABLE = 'CREATE TABLE IF NOT EXISTS comc_centering (comc_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)';
const comcId = text => text.match(/[?&;]id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1].toLowerCase();

const PAGE = 'https://sollykingjr.github.io/Card-Tracker/centering.html';
const KEEP_SECONDS = 3600;
const MAX_BYTES = 1500000;

const imageType = b => {
  const at = (i, text) => [...text].every((c, k) => b[i + k] === c.charCodeAt(0));
  return b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg'
    : b[0] === 0x89 && at(1, 'PNG') ? 'image/png'
    : at(0, 'GIF8') ? 'image/gif'
    : at(0, 'RIFF') && at(8, 'WEBP') ? 'image/webp' : null;
};

// POST multipart form with `front`, optionally `back`, and optionally `url` (the COMC photo address). Replies with the page address as text.
export async function handleCenteringUpload(request, env, cors) {
  const reply = (text, status = 200) => new Response(text, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES * 2 + 10000) return reply('Photos are too large.', 413);
  let form;
  try { form = await request.formData(); } catch { return reply('No photos received.', 400); }
  const images = {}, got = [];
  let comc;
  for (const [key, file] of form) {
    // The name is typed by hand in the Shortcut, so allow capitals and stray spaces
    const side = key.trim().toLowerCase();
    if (typeof file === 'string') { comc ||= comcId(file); got.push(`"${key}" as text (${file.slice(0, 40) || 'empty'})`); continue; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = imageType(bytes);
    got.push(`"${key}" file, ${file.type || 'no type'}, ${bytes.length} bytes`);
    if (['front', 'back'].includes(side) && bytes.length <= MAX_BYTES && type) images[side] = bytes;
  }
  if (!images.front) return reply(`No front photo received. Got: ${got.join('; ') || 'no fields'}`, 400);
  const id = crypto.randomUUID();
  await Promise.all(Object.entries(images).map(([side, bytes]) =>
    env.CACHE.put(`centering:${id}:${side}`, bytes, { expirationTtl: KEEP_SECONDS })));
  if (comc) await env.CACHE.put(`centering:${id}:comc`, comc, { expirationTtl: KEEP_SECONDS });
  const pass = crypto.randomUUID(); // lets the page read and save this upload without the app key
  await env.CACHE.put(`centering:${id}:pass`, pass, { expirationTtl: KEEP_SECONDS });
  return reply(`${PAGE}?id=${id}&sides=${Object.keys(images).join(',')}&pass=${pass}`);
}

// GET /centering-img?id=…&side=front|back
export async function handleCenteringImage(url, env, cors) {
  const id = url.searchParams.get('id') || '', side = url.searchParams.get('side');
  const missing = () => new Response('Not found', { status: 404, headers: cors });
  if (!/^[0-9a-f-]{36}$/.test(id) || !['front', 'back'].includes(side)) return missing();
  const data = await env.CACHE.get(`centering:${id}:${side}`, 'arrayBuffer');
  if (!data) return missing();
  return new Response(data, { headers: { ...cors, 'Content-Type': imageType(new Uint8Array(data)), 'Cache-Control': 'private, max-age=3600' } });
}

// GET /centering-saved?id=… (a phone upload) or ?comc=… (the photo ID, from the browser extension)
// POST /centering-saved {id or comc, data} → saves it. A side that isn't sent keeps what it had.
export async function handleCenteringSaved(request, url, env, cors) {
  const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  let body = {};
  if (request.method === 'POST') {
    if (Number(request.headers.get('Content-Length')) > 10000) return reply({ error: 'too large' }, 413);
    try { body = await request.json(); } catch { return reply({ error: 'bad request' }, 400); }
  }
  const param = name => String((request.method === 'POST' ? body?.[name] : url.searchParams.get(name)) || '');
  const id = param('id'), direct = param('comc');
  const comc = /^[0-9a-f-]{36}$/.test(direct) ? direct
    : /^[0-9a-f-]{36}$/.test(id) ? await env.CACHE.get(`centering:${id}:comc`) : null;
  if (!comc) return request.method === 'POST' ? reply({ error: 'expired' }, 404) : reply({ canSave: false });
  await env.DB.prepare(TABLE).run();
  if (request.method === 'POST') {
    const data = cleanSides(body.data);
    if (!data) return reply({ error: 'bad request' }, 400);
    const before = await env.DB.prepare('SELECT data FROM comc_centering WHERE comc_id = ?').bind(comc).first();
    const merged = { ...(before ? JSON.parse(before.data) : {}), ...data };
    await env.DB.prepare(`INSERT INTO comc_centering (comc_id, data, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(comc_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).bind(comc, JSON.stringify(merged)).run();
    return reply({ ok: true, data: merged });
  }
  const row = await env.DB.prepare('SELECT data, updated_at FROM comc_centering WHERE comc_id = ?').bind(comc).first();
  return reply({ canSave: true, data: row ? JSON.parse(row.data) : null, savedAt: row?.updated_at || null });
}
