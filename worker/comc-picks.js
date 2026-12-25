// ── Confirmed COMC cards, shared by the Chrome extension and the iPhone price check ──
// Keyed by COMC's set line + card name (grade and condition ignored). No key required:
// the extension and the popup page have no secret, and a pick only preselects a version.
const MAX_ROWS = 5000;
let ready = false;
async function table(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS comc_picks (key TEXT PRIMARY KEY, version_id TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
  ready = true;
}

const tidy = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
// Keep identical to cardKey() in the extension's content.js
export const cardKey = (line, name) => `${tidy(line)}|${tidy(String(name || '').replace(/\[[^\]]*\]/g, ''))}`;

const validKey = k => typeof k === 'string' && k.length <= 300 && /#\S+.*\|/.test(k);
const validId = v => typeof v === 'string' && /^\d{1,10}\|[\w .'-]{0,40}$/.test(v);

export async function getPicks(env, keys) {
  await table(env);
  const out = {};
  const list = [...new Set(keys.filter(validKey))].slice(0, 500);
  for (let i = 0; i < list.length; i += 90) {
    const part = list.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT key, version_id FROM comc_picks WHERE key IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const r of results) out[r.key] = r.version_id;
  }
  return out;
}

// picks: {key: versionId | null}. onlyNew keeps what is already saved (first-time upload of old picks).
export async function savePicks(env, picks, onlyNew) {
  await table(env);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM comc_picks').first();
  const now = new Date().toISOString();
  const statements = [];
  for (const [key, id] of Object.entries(picks).slice(0, 500)) {
    if (!validKey(key)) continue;
    if (id === null) statements.push(env.DB.prepare('DELETE FROM comc_picks WHERE key = ?').bind(key));
    else if (validId(id) && n < MAX_ROWS) {
      statements.push(env.DB.prepare(`INSERT INTO comc_picks (key, version_id, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO ${onlyNew ? 'NOTHING' : 'UPDATE SET version_id = excluded.version_id, updated_at = excluded.updated_at'}`).bind(key, id, now));
    }
  }
  if (statements.length) await env.DB.batch(statements);
  return statements.length;
}

const json = (data, cors, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// POST /comc-picks/get {keys} -> {picks} · POST /comc-picks {picks, onlyNew} -> {ok}
export async function handleComcPicks(path, request, env, cors) {
  const body = await request.json().catch(() => null);
  if (path === '/comc-picks/get') {
    return Array.isArray(body?.keys) ? json({ picks: await getPicks(env, body.keys) }, cors) : json({ error: 'keys required' }, cors, 400);
  }
  if (!body?.picks || typeof body.picks !== 'object') return json({ error: 'picks required' }, cors, 400);
  await savePicks(env, body.picks, !!body.onlyNew);
  return json({ ok: true }, cors);
}
