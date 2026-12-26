// ── Card search for the iPhone Shortcut: COMC item page text in, a cleaned card name out ──
import { parseComcPage } from './comc-price.js';

// "2023 Set - Insert - [Base] #CPA-XX /150" + "Player [PSA 10 GEM MT]" → "2023 Set Insert #CPA-XX /150 Player PSA 10"
export function cardLadderQuery({ line, name }) {
  // An all-versions page has the player in the title line; the line after it is page filler
  if (/#\S+\s+-\s+\S/.test(line)) name = '';
  const grade = name.match(/\[(PSA|BGS|BVG|CGC|SGC)\s+(\d+(?:\.5)?|Authentic)\b/i);
  return [line, name, grade ? `${grade[1].toUpperCase()} ${grade[2]}` : '']
    .join(' ')
    .replace(name, name.replace(/\[[^\]]*\]/g, ' '))   // condition / grade wording
    .replace(/\[Base\]/gi, ' ')
    .replace(/[\[\]()]/g, ' ')
    .replace(/(#[A-Z0-9-]*\d)\.\d\b/gi, '$1')            // COMC variation suffix #12.1 → #12
    .replace(/#\d*\/(?=\d)/g, '/')                     // serial #4/50 or #/50 → /50; card numbers keep their #
    .replace(/\b\d+\/(?=\d)/g, '/')                    // 12/150 → /150
    .replace(/\bautograph(s|ed)?\b|\bautos\b/gi, 'Auto')
    .replace(/(^|\s)-(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(Auto)(\s+Auto)+\b/gi, 'Auto')
    .trim();
}

// The print run comes from the card's own title. Only when that has none, use the page's
// "Qty Made: 50" or "Serial #: 4/50" line, and never the copy's own number.
export function withPrintRun(q, text) {
  if (!q || /(^|\s)\/\d/.test(q)) return q;
  const run = text.match(/Qty Made:\s*([\d,]+)/i)?.[1] || text.match(/Serial #:\s*[\d,]+\s*\/\s*([\d,]+)/i)?.[1];
  return run ? `${q} /${run.replace(/,/g, '')}` : q;
}

// Names Max edited, kept by the automatic name so every copy of a card (and both kinds of COMC page) shares one.
// Changing the cleanup rules above changes these keys, so saved names would need moving to the new ones.
const MAX_ROWS = 5000;
const TABLE = 'CREATE TABLE IF NOT EXISTS comc_search_names (auto_name TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT NOT NULL)';
const nameKey = auto => auto.toLowerCase().slice(0, 300);

async function savedName(env, auto) {
  try {
    return (await env.DB.prepare('SELECT name FROM comc_search_names WHERE auto_name = ?').bind(nameKey(auto)).first())?.name || auto;
  } catch { return auto; }   // no table yet, or the database is down: the automatic name still works
}

// Writes only when the name changed. Going back to the automatic name forgets the saved one.
async function saveName(env, auto, typed) {
  const name = typed.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!name || name === await savedName(env, auto)) return;
  await env.DB.prepare(TABLE).run();
  if (name === auto) {
    await env.DB.prepare('DELETE FROM comc_search_names WHERE auto_name = ?').bind(nameKey(auto)).run();
    return;
  }
  await env.DB.prepare(`INSERT INTO comc_search_names (auto_name, name, updated_at)
    SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM comc_search_names) < ${MAX_ROWS} OR EXISTS (SELECT 1 FROM comc_search_names WHERE auto_name = ?1)
    ON CONFLICT(auto_name) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`)
    .bind(nameKey(auto), name, new Date().toISOString()).run();
}

// POST {text} → the name to search (a saved one wins). POST {text, save} → remembers the edited name for that card.
// Empty reply when no card is found, so the Shortcut's text box starts blank.
export async function handleComcCardLadder(request, env, cors) {
  const reply = text => new Response(text, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  const raw = (await request.text()).slice(0, 200000);
  let text = raw, save;
  try { const body = JSON.parse(raw); text = body.text ?? raw; save = body.save; } catch { /* plain text body */ }
  const card = parseComcPage(text);
  if (!card) return reply('');
  const auto = withPrintRun(cardLadderQuery(card), text);
  if (typeof save !== 'string') return reply(await savedName(env, auto));
  try { await saveName(env, auto, save); } catch (e) { console.error('search name:', e.message); return reply('Not saved'); }
  return reply('Saved');
}
