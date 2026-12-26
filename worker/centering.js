// ── Centering check from the iPhone Shortcut ──
// The phone downloads the card photos and uploads them here. They are held for an hour, and the
// page on GitHub Pages (centering.html) reads them back and does the measuring on the phone.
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

// POST multipart form with `front` and optionally `back`. Replies with the page address as text.
export async function handleCenteringUpload(request, env, cors) {
  const reply = (text, status = 200) => new Response(text, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES * 2 + 10000) return reply('Photos are too large.', 413);
  let form;
  try { form = await request.formData(); } catch { return reply('No photos received.', 400); }
  const images = {}, got = [];
  for (const [key, file] of form) {
    // The name is typed by hand in the Shortcut, so allow capitals and stray spaces
    const side = key.trim().toLowerCase();
    if (typeof file === 'string') { got.push(`"${key}" as text (${file.slice(0, 40) || 'empty'})`); continue; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = imageType(bytes);
    got.push(`"${key}" file, ${file.type || 'no type'}, ${bytes.length} bytes`);
    if (['front', 'back'].includes(side) && bytes.length <= MAX_BYTES && type) images[side] = bytes;
  }
  if (!images.front) return reply(`No front photo received. Got: ${got.join('; ') || 'no fields'}`, 400);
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
