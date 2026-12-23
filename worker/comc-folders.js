// ── comc-folders.js — which Drive folders hold COMC images ──────────────────
// Every folder named "COMC Scans" plus the folders directly inside it (batch and
// dated folders). Looked up by name, so a moved or re-synced copy needs no ID edit.

const KEY = 'comc-folder-ids';
const FALLBACK = ['19S73azDgJwYkqfkMsx6c1nlp2XN5pjT0'];
const FOLDER = "mimeType='application/vnd.google-apps.folder' and trashed=false";

async function listIds(token, q) {
  const ids = [];
  let pageToken = '';
  do {
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('nextPageToken,files(id)')}&pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (!res.ok) throw new Error(`Drive folder lookup failed (${res.status})`);
    ids.push(...(data.files || []).map(f => f.id));
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return ids;
}

// fresh = skip the 10-minute cache (used when the user refreshes photos).
export async function getComcFolderIds(env, token, fresh = false) {
  if (!fresh) {
    const cached = await env.CACHE.get(KEY, { type: 'json' });
    if (cached) return new Set(cached);
  }
  const roots = await listIds(token, `name='COMC Scans' and ${FOLDER}`);
  const ids = [...new Set([...FALLBACK, ...roots])];
  // Query children a few parents at a time to keep the request URL short.
  for (let i = 0; i < roots.length; i += 20) {
    const parents = roots.slice(i, i + 20).map(id => `'${id}' in parents`).join(' or ');
    ids.push(...await listIds(token, `(${parents}) and ${FOLDER}`));
  }
  await env.CACHE.put(KEY, JSON.stringify(ids), { expirationTtl: 600 });
  return new Set(ids);
}
