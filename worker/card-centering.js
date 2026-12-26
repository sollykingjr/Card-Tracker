// ── Confirmed centering for owned cards (table card_centering) ──
// One row per card. It only ever holds what was confirmed on the measure screen.
const TABLE = 'CREATE TABLE IF NOT EXISTS card_centering (item_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)';

const pair = p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && n >= 0 && n <= 100) && p[0] + p[1] === 100;
const num = n => typeof n === 'number' && Number.isFinite(n);
const line = l => l && num(l.off) && num(l.slope);

// Keeps only the known fields; null when a side is not usable
function cleanSide(s) {
  if (!s || !pair(s.lr) || !pair(s.tb) || !num(s.w) || !num(s.h) || !num(s.angle)) return null;
  const lines = {};
  for (const k of ['L', 'R', 'T', 'B']) {
    const l = s.lines?.[k];
    if (!l || !line(l.outer) || !line(l.inner) || !num(l.mid)) return null;
    lines[k] = { outer: { off: l.outer.off, slope: l.outer.slope }, inner: { off: l.inner.off, slope: l.inner.slope }, mid: l.mid };
  }
  return { lr: s.lr, tb: s.tb, lines, angle: s.angle, w: s.w, h: s.h, scan: String(s.scan || '').slice(0, 100) };
}

export async function getCentering(env, itemId) {
  await env.DB.prepare(TABLE).run();
  const row = await env.DB.prepare('SELECT data FROM card_centering WHERE item_id = ?').bind(itemId).first();
  return { data: row ? JSON.parse(row.data) : null };
}

// The sides that were sent, cleaned; null if there are none or one is not usable
export function cleanSides(input) {
  const data = {};
  for (const side of ['front', 'back']) {
    if (!input?.[side]) continue;
    data[side] = cleanSide(input[side]);
    if (!data[side]) return null;
  }
  return Object.keys(data).length ? data : null;
}

export async function saveCentering(env, itemId, input) {
  const data = cleanSides(input);
  if (!data) return { error: 'bad request' };
  if (!await env.DB.prepare('SELECT 1 FROM cards WHERE item_id = ?').bind(itemId).first()) return { error: 'card not found' };
  await env.DB.prepare(TABLE).run();
  await env.DB.prepare(`INSERT INTO card_centering (item_id, data, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(item_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).bind(itemId, JSON.stringify(data)).run();
  return { data };
}
