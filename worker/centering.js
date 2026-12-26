// ── Centering check from the iPhone Shortcut ──
// The phone downloads the card photos and uploads them here. They are held for an hour, and the
// page on GitHub Pages (centering.html) reads them back and does the measuring on the phone.
const PAGE = 'https://sollykingjr.github.io/Card-Tracker/centering.html';
const KEEP_SECONDS = 3600;
const MAX_BYTES = 1500000;

const imageType = b => b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg'
  : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : null;

// POST multipart form with `front` and optionally `back`. Replies with the page address as text.
export async function handleCenteringUpload(request, env, cors) {
  const reply = (text, status = 200) => new Response(text, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES * 2 + 10000) return reply('Photos are too large.', 413);
  let form;
  try { form = await request.formData(); } catch { return reply('No photos received.', 400); }
  const images = {};
  for (const side of ['front', 'back']) {
    const file = form.get(side);
    if (!file || typeof file === 'string') continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length <= MAX_BYTES && imageType(bytes)) images[side] = bytes;
  }
  if (!images.front) return reply('No front photo received.', 400);
  const id = crypto.randomUUID();
  await Promise.all(Object.entries(images).map(([side, bytes]) =>
    env.CACHE.put(`centering:${id}:${side}`, bytes, { expirationTtl: KEEP_SECONDS })));
  return reply(`${PAGE}?id=${id}&sides=${Object.keys(images).join(',')}`);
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
