// ── Price check for the iPhone Shortcut: COMC item page text in, a popup page out ──
// The phone reads the COMC page itself; this only parses the text and looks up stored TCGplayer prices.
import { findVersions, normalizeNumber } from './tcg.js';
import { cardKey, getPicks } from './comc-picks.js';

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

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));

// POST {text}, from the Shortcut. A confirmed card or a single version comes back as text for a popup.
// Only a card that still needs confirming comes back as a URL (the card travels in it).
export async function handleComcPrice(request, env, cors) {
  const reply = text => new Response(text, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  const raw = (await request.text()).slice(0, 200000);
  let text = raw;
  try { text = JSON.parse(raw).text ?? raw; } catch { /* plain text body */ }
  const card = parseComcPage(text);
  if (!card) return reply("Couldn't find a card on that page. Share it from the card's own screen.");
  const found = await lookup(env, card);
  if (found.error) return reply(`${title(card)}\n${setLine(card)}\n\n${found.error}`);
  const only = found.picked || (found.versions.length === 1 ? found.versions[0] : null);
  if (only) return reply(summary(card, only));
  const data = b64(JSON.stringify({ l: card.line, n: card.name, p: card.price, a: card.auction }));
  return reply(`${new URL(request.url).origin}/comc-check?d=${data}`);
}

// Rebuild the few lines of page text the parser needs from what the URL carries
function fromUrl(url) {
  try {
    const d = JSON.parse(unb64(url.searchParams.get('d') || ''));
    return parseComcPage(`${d.l}\n${d.n}\n${d.p == null ? '' : `$${Number(d.p).toFixed(2)}`}${d.a ? '\ncurrent bid' : ''}`);
  } catch {
    return null;
  }
}

export function row(card, v, picked) {
  const { color, note, trend } = compareTo(card, v);
  return `<div class="row"><img src="${esc(v.img)}" alt="">
    <div class="info"><b>${esc(v.name)}${v.type ? ' · ' + esc(v.type) : ''}</b><small>${esc(v.set)}</small>
      <span class="price ${color}">TCG ${money(v.market)}${note ? ` · ${note}` : ''}</span><small>${trend}</small></div>
    <button data-id="${picked ? '' : esc(v.id)}">${picked ? 'Change' : '✓'}</button></div>`;
}

const page = (body, key) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Price check</title><style>
:root { color-scheme: light dark; }
body { font: 15px -apple-system, sans-serif; margin: 0; padding: 16px; }
h1 { font-size: 17px; margin: 0 0 2px; } p { margin: 2px 0 10px; opacity: .7; }
.row { display: flex; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid #8884; }
img { width: 72px; height: 100px; object-fit: cover; border-radius: 6px; }
.info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
small { opacity: .65; } .price { font-weight: 700; }
.good { color: #16a34a; } .bad { color: #dc2626; } .even { color: #ca8a04; }
button { font: 700 16px -apple-system, sans-serif; min-width: 48px; padding: 12px; border-radius: 10px; border: 1px solid #8886; background: #8882; color: inherit; }
</style></head><body>${body}<script>
const key = ${JSON.stringify(key || '').replace(/</g, '\\u003c')};
document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  b.disabled = true;
  try {
    const r = await fetch('/comc-picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ picks: { [key]: b.dataset.id || null } }) });
    if (!r.ok) throw new Error(r.status);
    location.reload();
  } catch {
    b.disabled = false;
    alert('Could not save. Try again.');
  }
});
</script></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

// Versions for a card, plus the one already confirmed. {error} when there is nothing to show.
async function lookup(env, card) {
  if (!card.game || !card.number) return { error: 'Prices are only available for Pokemon and One Piece cards with a number.' };
  const index = await env.CACHE.get(`tcg:idx:${CATS[card.game]}`, 'json');
  if (!index) return { error: 'TCG prices are still loading. Try again later.' };
  let versions = findVersions(index, { game: card.game, number: card.number, total: '' }, card.line);
  if (card.game !== 'onepiece') versions = narrowSets(versions, index, card.line);
  if (!versions.length) return { error: `No TCGplayer match for #${card.shown}.` };
  const history = await env.CACHE.get(`tcg:hist:${CATS[card.game]}`, 'json');
  for (const v of versions) v.was = history?.prices[v.id] || [null, null];
  const key = cardKey(card.line, card.name);
  const saved = (await getPicks(env, [key]))[key];
  return { versions, key, picked: versions.find(v => v.id === saved) };
}

// How COMC's price compares, and the 1 and 3 month change
function compareTo(card, v) {
  let color = '', note = '';
  const compare = card.price && !card.auction && !card.graded && !(card.japanese && card.game === 'onepiece');
  if (compare && v.market > 0) {
    const pct = Math.round((card.price - v.market) / v.market * 100);
    color = pct <= -10 ? 'good' : pct >= 10 ? 'bad' : 'even';
    note = `COMC ${Math.abs(pct)}% ${pct <= 0 ? 'under' : 'over'}`;
  }
  const [m1, m3] = v.was.map(old => {
    if (!old || v.market == null) return '—';
    const pct = Math.round((v.market - old) / old * 100);
    return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;
  });
  return { color, note, trend: `1M ${m1} · 3M ${m3}` };
}

const title = card => `${card.name.replace(/\[[^\]]*\]/g, '').trim()} · COMC ${money(card.price)}`;
const setLine = card => card.line.replace(/ - \[Base\]/i, '');

// Popup text: just prices and changes, plus a warning when the comparison can't be trusted
export function summary(card, v) {
  const { color, note, trend } = compareTo(card, v);
  const dot = { good: '🟢 ', even: '🟡 ', bad: '🔴 ' }[color] || '';
  const out = [`${dot}COMC ${money(card.price)}${note ? ` · ${note.replace('COMC ', '')}` : ''}`, `TCG ${money(v.market)}`, trend];
  if (card.graded) out.push('Graded: TCG price is for raw.');
  if (card.japanese && card.game === 'onepiece') out.push('TCG price is for ENGLISH.');
  return out.join('\n');
}

// POST {text}, from the Shortcut. A confirmed card or a single version comes back as text for a popup.
// Only a card that still needs confirming comes back as a URL (the card travels in it).
export async function handleComcPrice(request, env, cors) {
  const reply = text => new Response(text, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  const raw = (await request.text()).slice(0, 200000);
  let text = raw;
  try { text = JSON.parse(raw).text ?? raw; } catch { /* plain text body */ }
  const card = parseComcPage(text);
  if (!card) return reply("Couldn't find a card on that page. Share it from the card's own screen.");
  const found = await lookup(env, card);
  if (found.error) return reply(`${title(card)}\n${setLine(card)}\n\n${found.error}`);
  const only = found.picked || (found.versions.length === 1 ? found.versions[0] : null);
  if (only) return reply(summary(card, only));
  const data = b64(JSON.stringify({ l: card.line, n: card.name, p: card.price, a: card.auction }));
  return reply(`${new URL(request.url).origin}/comc-check?d=${data}`);
}

// Rebuild the few lines of page text the parser needs from what the URL carries
function fromUrl(url) {
  try {
    const d = JSON.parse(unb64(url.searchParams.get('d') || ''));
    return parseComcPage(`${d.l}\n${d.n}\n${d.p == null ? '' : `$${Number(d.p).toFixed(2)}`}${d.a ? '\ncurrent bid' : ''}`);
  } catch {
    return null;
  }
}

export function row(card, v, picked) {
  const { color, note, trend } = compareTo(card, v);
  return `<div class="row"><img src="${esc(v.img)}" alt="">
    <div class="info"><b>${esc(v.name)}${v.type ? ' · ' + esc(v.type) : ''}</b><small>${esc(v.set)}</small>
      <span class="price ${color}">TCG ${money(v.market)}${note ? ` · ${note}` : ''}</span><small>${trend}</small></div>
    <button data-id="${picked ? '' : esc(v.id)}">${picked ? 'Change' : '✓'}</button></div>`;
}

const page = (body, key) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Price check</title><style>
:root { color-scheme: light dark; }
body { font: 15px -apple-system, sans-serif; margin: 0; padding: 16px; }
h1 { font-size: 17px; margin: 0 0 2px; } p { margin: 2px 0 10px; opacity: .7; }
.row { display: flex; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid #8884; }
img { width: 72px; height: 100px; object-fit: cover; border-radius: 6px; }
.info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
small { opacity: .65; } .price { font-weight: 700; }
.good { color: #16a34a; } .bad { color: #dc2626; } .even { color: #ca8a04; }
button { font: 700 16px -apple-system, sans-serif; min-width: 48px; padding: 12px; border-radius: 10px; border: 1px solid #8886; background: #8882; color: inherit; }
</style></head><body>${body}<script>
const key = ${JSON.stringify(key || '').replace(/</g, '\\u003c')};
document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  b.disabled = true;
  try {
    const r = await fetch('/comc-picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ picks: { [key]: b.dataset.id || null } }) });
    if (!r.ok) throw new Error(r.status);
    location.reload();
  } catch {
    b.disabled = false;
    alert('Could not save. Try again.');
  }
});
</script></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

// Versions for a card, plus the one already confirmed. {error} when there is nothing to show.
async function lookup(env, card) {
  if (!card.game || !card.number) return { error: 'Prices are only available for Pokemon and One Piece cards with a number.' };
  const index = await env.CACHE.get(`tcg:idx:${CATS[card.game]}`, 'json');
  if (!index) return { error: 'TCG prices are still loading. Try again later.' };
  let versions = findVersions(index, { game: card.game, number: card.number, total: '' }, card.line);
  if (card.game !== 'onepiece') versions = narrowSets(versions, index, card.line);
  if (!versions.length) return { error: `No TCGplayer match for #${card.shown}.` };
  const history = await env.CACHE.get(`tcg:hist:${CATS[card.game]}`, 'json');
  for (const v of versions) v.was = history?.prices[v.id] || [null, null];
  const key = cardKey(card.line, card.name);
  const saved = (await getPicks(env, [key]))[key];
  return { versions, key, picked: versions.find(v => v.id === saved) };
}

// How COMC's price compares, and the 1 and 3 month change
function compareTo(card, v) {
  let color = '', note = '';
  const compare = card.price && !card.auction && !card.graded && !(card.japanese && card.game === 'onepiece');
  if (compare && v.market > 0) {
    const pct = Math.round((card.price - v.market) / v.market * 100);
    color = pct <= -10 ? 'good' : pct >= 10 ? 'bad' : 'even';
    note = `COMC ${Math.abs(pct)}% ${pct <= 0 ? 'under' : 'over'}`;
  }
  const [m1, m3] = v.was.map(old => {
    if (!old || v.market == null) return '—';
    const pct = Math.round((v.market - old) / old * 100);
    return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;
  });
  return { color, note, trend: `1M ${m1} · 3M ${m3}` };
}

const title = card => `${card.name.replace(/\[[^\]]*\]/g, '').trim()} · COMC ${money(card.price)}`;
const setLine = card => card.line.replace(/ - \[Base\]/i, '');

export function summary(card, v) {
  const { color, note, trend } = compareTo(card, v);
  const dot = { good: '🟢 ', even: '🟡 ', bad: '🔴 ' }[color] || '';
  const out = [title(card), setLine(card), '', `${dot}TCG ${money(v.market)}${note ? ` (${note})` : ''}`,
    `${v.name}${v.type ? ' · ' + v.type : ''}`, v.set, trend];
  if (card.graded) out.push('Graded card: TCGplayer prices are for raw copies.');
  if (card.japanese && card.game === 'onepiece') out.push('No Japanese prices. This is ENGLISH.');
  return out.join('\n');
}

// GET /comc-check?d=…
export async function handleComcCheck(url, env) {
  const card = fromUrl(url);
  if (!card) return page("<p>Couldn't find a card on that page. Share it from the card's own screen.</p>");
  const head = `<h1>${esc(title(card))}</h1><p>${esc(setLine(card))}</p>`;
  const found = await lookup(env, card);
  if (found.error) return page(`${head}<p>${esc(found.error)}</p>`);
  const { versions, picked, key } = found;
  let notes = card.graded ? '<p>Graded card: TCGplayer prices are for raw copies.</p>' : '';
  if (card.japanese && card.game === 'onepiece') notes += '<p>No Japanese prices. These are ENGLISH.</p>';
  if (!picked) notes += '<p>Confirm your card with ✓ and it will be remembered.</p>';
  return page(head + notes + (picked ? [picked] : versions).map(v => row(card, v, !!picked)).join(''), key);
}
