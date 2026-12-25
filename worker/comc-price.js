// ── Price check for the iPhone Shortcut: COMC item page text in, a short readout out ──
// The phone reads the COMC page itself; this only parses the text and looks up stored TCGplayer prices.
import { findVersions, normalizeNumber } from './tcg.js';

const CATS = { onepiece: 68, pokemon: 3, pokemonjp: 85 };
const money = n => n == null ? 'n/a' : `$${Number(n).toFixed(2)}`;
const clean = s => ` ${String(s).toLowerCase().replace(/pok[eé]mon/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

export function parseComcPage(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const at = lines.findIndex(l => /^\d{4}\b.*#\S+/.test(l));
  if (at < 0) return null;
  const line = lines[at], name = lines[at + 1] || '';
  const game = /One Piece/i.test(line) ? 'onepiece' : /Pok[eé]mon/i.test(line) ? 'pokemon' : null;
  const japanese = /- Japanese/i.test(line);
  const m = game && line.match(game === 'onepiece' ? /#((?:OP|ST|EB|PRB)\d{2}-\d{3}|P-\d{3})/i : /#([A-Z]{0,4}\d+)/i);
  const price = lines.slice(at + 1, at + 8).map(l => l.match(/\$([\d,]+\.\d{2})/)?.[1]).find(Boolean);
  return {
    line, name, japanese,
    game: game === 'pokemon' && japanese ? 'pokemonjp' : game,
    number: m ? normalizeNumber(m[1]) : '',
    shown: m ? m[1].toUpperCase() : '',
    price: price ? Number(price.replace(/,/g, '')) : null,
    graded: /\[(PSA|BGS|BVG|CGC|SGC)\b/i.test(name),
    auction: /current bid|place bid/i.test(text),
  };
}

// The set written in COMC's line: a code like (DRI) or [sv2a] wins, else the longest set name
function narrowSets(versions, index, line) {
  const codes = [...line.matchAll(/[\[(]([A-Za-z0-9:-]{2,7})[\])]/g)].map(m => m[1].toLowerCase());
  const code = new Map(index.sets.map(([name, abbr]) => [name, abbr.toLowerCase()]));
  const byCode = versions.filter(v => codes.includes(code.get(v.set)));
  if (byCode.length) return byCode;
  const text = clean(line.replace(/^\d{4}\s+/, ''));
  const size = v => { const n = clean(v.set.replace(/^[^:]{1,6}:\s*/, '')); return text.includes(n) ? n.length : 0; };
  const best = Math.max(0, ...versions.map(size));
  return versions.filter(v => size(v) === best);
}

export function describe(card, versions) {
  const out = [`${card.name.replace(/\[[^\]]*\]/g, '').trim()}  ·  COMC ${money(card.price)}`, card.line.replace(/ - \[Base\]/i, '')];
  if (card.graded) out.push('Graded card: TCGplayer prices are for raw copies.');
  if (card.japanese && card.game === 'onepiece') out.push('No Japanese prices. These are ENGLISH.');
  if (versions.length > 1) out.push(`${versions.length} versions. Find yours:`);
  const compare = card.price && !card.auction && !card.graded && !(card.japanese && card.game === 'onepiece');
  for (const v of versions.slice(0, 12)) {
    let head = `TCG ${money(v.market)}`;
    if (compare && v.market > 0) {
      const pct = Math.round((card.price - v.market) / v.market * 100);
      head = `${pct <= -10 ? '🟢' : pct >= 10 ? '🔴' : '🟡'} ${head}  (COMC ${Math.abs(pct)}% ${pct <= 0 ? 'under' : 'over'})`;
    }
    const [m1, m3] = v.was.map(old => {
      if (!old || v.market == null) return '—';
      const pct = Math.round((v.market - old) / old * 100);
      return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;
    });
    out.push('', head, `${v.name}${v.type ? ' · ' + v.type : ''}`);
    if (card.game === 'onepiece') out.push(v.set);
    out.push(`1M ${m1} · 3M ${m3}`);
  }
  return out.join('\n');
}

// POST {text} -> plain text. No key: it only reads public price data.
export async function handleComcPrice(request, env, cors) {
  const reply = text => new Response(text, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  const raw = (await request.text()).slice(0, 200000);
  let text = raw;
  try { text = JSON.parse(raw).text ?? raw; } catch { /* plain text body */ }
  const card = parseComcPage(text);
  if (!card) return reply("Couldn't find a card on that page. Share it from the card's own screen.");
  if (!card.game || !card.number) return reply('Prices are only available for Pokemon and One Piece cards with a number.');

  const index = await env.CACHE.get(`tcg:idx:${CATS[card.game]}`, 'json');
  if (!index) return reply('TCG prices are still loading. Try again later.');
  // One Japanese One Piece listing shows English prices, clearly labeled
  let versions = findVersions(index, { game: card.game, number: card.number, total: '' }, card.line);
  if (card.game !== 'onepiece') versions = narrowSets(versions, index, card.line);
  if (!versions.length) return reply(`No TCGplayer match for #${card.shown}.\n${card.line}`);
  const history = await env.CACHE.get(`tcg:hist:${CATS[card.game]}`, 'json');
  for (const v of versions) v.was = history?.prices[v.id] || [null, null];
  return reply(describe(card, versions));
}
