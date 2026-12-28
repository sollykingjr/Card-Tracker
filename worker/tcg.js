// ── TCGplayer market prices (via TCGCSV) for Pokemon and One Piece watchlist items ──
// A daily index per category lives in KV. Picks are stored per eBay item ID, never per title.
import { OTHER_GAMES } from './tcg-games.js';
const BASE = 'https://tcgcsv.com/tcgplayer';
export const CATS = { onepiece: 68, pokemon: 3, pokemonjp: 85, yugioh: 2, ...Object.fromEntries(OTHER_GAMES) };
const ALWAYS = [68, 3, 85, 2, 71, 63, 1]; // used by the watchlist and price checks (Magic last: it is the biggest); the rest only when you own a card
export const NEED_KEY = 'tcg:need';
// Games only owned cards use refresh weekly
const RETRY = 6 * 3600000; // a failed build is not retried right away
const DAY = 86400000;
const HEADERS = { 'User-Agent': 'CardTracker/1.0' };
const PICK_TTL = 180 * 86400;

// TCGCSV publishes around 20:00 UTC
const lastUpdate = now => Math.floor((now - 20.5 * 3600000) / DAY) * DAY + 20.5 * 3600000;
const idxKey = cat => `tcg:idx:${cat}`;

export const normalizeNumber = n =>
  String(n).split('/')[0].trim().toUpperCase().replace(/(^|[A-Z])0+(?=\d)/, '$1');

// Yu-Gi-Oh numbers are written with or without the language code (LOB-EN001 / LOB-001)
export const numberKey = (cat, n) => (cat === 2 ? normalizeNumber(n).replace(/-(EN|E)(?=\d)/, '-') : normalizeNumber(n));

// Index entries for a number. Yu-Gi-Oh: "LOB-001" and "LOB-EN001" are stored as LOB-001 and LOB-1, so look under both.
export function numberHits(index, cat, key) {
  const m = cat === 2 && key.match(/^(.*-[A-Z]*?)0*(\d+)$/);
  const keys = m ? new Set([key, m[1] + Number(m[2]), m[1] + m[2].padStart(3, '0')]) : [key];
  return [...keys].flatMap(k => index.cards[k] || []);
}

async function getResults(path) {
  await new Promise(r => setTimeout(r, 110)); // TCGCSV asks for ~100ms between requests
  const res = await fetch(BASE + path, { headers: HEADERS });
  if (!res.ok) throw new Error(`TCGCSV ${res.status} on ${path}`);
  return (await res.json()).results;
}

async function buildIndex(cat) {
  const groups = await getResults(`/${cat}/groups`);
  const sets = [];
  const cards = {};
  let failed = 0;
  for (const g of groups) {
    try {
      const products = await getResults(`/${cat}/${g.groupId}/products`);
      const prices = await getResults(`/${cat}/${g.groupId}/prices`);
      const byId = {};
      for (const p of prices) (byId[p.productId] ||= []).push([p.subTypeName, p.marketPrice]);
      const set = sets.push([g.name, g.abbreviation || '']) - 1;
      for (const p of products) {
        const number = (p.extendedData || []).find(e => e.name === 'Number')?.value;
        if (!number) continue;
        const total = String(number).split('/')[1] || '';
        (cards[numberKey(cat, number.split('/')[0])] ||= []).push(
          [p.productId, p.name, set, total ? normalizeNumber(total) : '', byId[p.productId] || []]);
      }
    } catch (e) {
      console.warn('tcg: skipped set', g.name, e.message);
      failed++;
    }
  }
  // Keep the previous index rather than replace it with a badly partial one
  if (!sets.length || failed > groups.length * 0.05) throw new Error(`TCG index ${cat}: ${failed}/${groups.length} sets failed`);
  return { at: Date.now(), sets, cards };
}

// Cron: rebuilds at most one out-of-date category per run.
export async function refreshTcgIndex(env) {
  const need = (await env.CACHE.get(NEED_KEY, 'json')) || [];
  for (const cat of [...ALWAYS, ...need]) {
    const meta = Number(await env.CACHE.get(`tcg:at:${cat}`)) || 0;
    if (!ALWAYS.includes(cat) ? Date.now() - meta < 7 * DAY : meta >= lastUpdate(Date.now())) continue;
    if (Date.now() - (Number(await env.CACHE.get(`tcg:try:${cat}`)) || 0) < RETRY) continue;
    await env.CACHE.put(`tcg:try:${cat}`, String(Date.now()));
    const index = await buildIndex(cat);
    await env.CACHE.put(idxKey(cat), JSON.stringify(index));
    await env.CACHE.put(`tcg:at:${cat}`, String(index.at));
    return cat;
  }
  return null;
}

// What an eBay title says about the card, or null when it isn't a raw card game card (from the games below) with a number.
export function parseTitle(title) {
  const t = String(title || '');
  if (/\b(psa|bgs|sgc|cgc|csg|hga|tag)\s*(\d|gem|pristine|black)/i.test(t)) return null;
  const japanese = /\b(japanese|japan|jpn|jp)\b/i.test(t);
  const op = t.match(/\b((?:OP|ST|EB|PRB)\d{2}-\d{3}|P-\d{3})\b/i);
  if (op && (/one\s*piece/i.test(t) || !/^P-/i.test(op[1]))) {
    // No Japanese One Piece prices exist in the data, so don't show English ones as if they were
    return japanese ? null : { game: 'onepiece', number: normalizeNumber(op[1]), total: '' };
  }
  if (/yu[\s-]*gi[\s-]*oh/i.test(t)) {
    // Set code and number: SDY-006, LOB-EN001. Only English prices exist in the data.
    const code = t.match(/\b((?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,5}-(?:EN|E)?[A-Z]?\d{2,3})\b/i);
    return code && !japanese ? { game: 'yugioh', number: numberKey(CATS.yugioh, code[1]), total: '' } : null;
  }
  if (/digimon/i.test(t)) {
    const code = t.match(/\b((?:BT|EX|ST|RB|LM)\d{1,2}-\d{2,3}|P-\d{3})\b/i);
    return code && !japanese ? { game: 'digimon', number: normalizeNumber(code[1]), total: '' } : null;
  }
  // Lorcana and Magic numbers repeat in every set, so the card's name has to be in the title too (findVersions)
  const other = /lorcana/i.test(t) ? 'lorcana' : /\bmtg\b|magic:?\s*the\s*gathering/i.test(t) ? 'magic' : null;
  if (other) {
    const n = t.match(/\b(\d{1,3}[a-z]?)\s*\/\s*(\d{2,3})\b/i) || t.match(/#\s*(\d{1,4}[a-z]?)\b/i);
    // Magic is listed by number alone, without the set's total
    return n && !japanese ? { game: other, number: normalizeNumber(n[1]), total: other === 'lorcana' && n[2] ? normalizeNumber(n[2]) : '' } : null;
  }
  if (!/pok[eé]mon/i.test(t)) return null;
  const game = japanese ? 'pokemonjp' : 'pokemon';
  const full = t.match(/\b([A-Z]{0,3}\d{1,3})\s*\/\s*([A-Z]{0,3}-?\d{1,3})\b/i);
  if (full) return { game, number: normalizeNumber(full[1]), total: normalizeNumber(full[2]) };
  const short = t.match(/#\s*([A-Z]{0,4}\d{1,3})\b/i);
  return short ? { game, number: normalizeNumber(short[1]), total: '' } : null;
}

const clean = s => ` ${String(s).toLowerCase().replace(/pok[eé]mon/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

const plainName = s => clean(String(s).replace(/['’]/g, ''));

export function findVersions(index, card, title) {
  let hits = numberHits(index, CATS[card.game], card.number);
  if (card.total) hits = hits.filter(h => h[3] === card.total);
  const byName = card.game === 'magic' || card.game === 'lorcana';
  if (byName) { // the name without "(Showcase)" or a "- subtitle" must be in the title
    const text = plainName(title);
    hits = hits.filter(h => {
      const name = plainName(h[1].replace(/\([^)]*\)|\[[^\]]*\]/g, '').split(' - ')[0]);
      return name.trim() && text.includes(name);
    });
  }
  if (byName || card.game.startsWith('pokemon')) { // other games' numbers already name the set
    const text = clean(title);
    const inTitle = hits.filter(h => {
      const name = clean(index.sets[h[2]][0].replace(/^[^:]{1,6}:\s*/, ''));
      const code = index.sets[h[2]][1];
      return (name.trim() && text.includes(name)) || (code.length > 2 && text.includes(clean(code)));
    });
    if (inTitle.length) hits = inTitle;
    else if (!card.total && !byName) return []; // a bare "#12" without a set name could be anything
  }
  const out = [];
  for (const [productId, name, set, , prices] of hits) {
    for (const [type, market] of prices.length ? prices : [['', null]]) {
      out.push({
        id: `${productId}|${type}`,
        name, type: prices.length > 1 ? type : '',
        set: index.sets[set][0],
        market,
        url: `https://www.tcgplayer.com/product/${productId}`,
        img: `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg`,
      });
    }
  }
  return out.sort((a, b) => (a.market ?? 1e9) - (b.market ?? 1e9)).slice(0, 40);
}

const json = (data, cors, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// POST {items:[{itemId,title}]} -> {results:{itemId:{versions,picked}|{building:true}}}
export async function handleTcgMatch(request, env, cors) {
  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.items)) return json({ error: 'items required' }, cors, 400);
  const parsed = body.items.slice(0, 500)
    .map(i => ({ itemId: String(i.itemId || ''), title: String(i.title || ''), card: parseTitle(i.title) }))
    .filter(i => /^\d+$/.test(i.itemId) && i.card);
  const indexes = {};
  const history = {};
  for (const game of new Set(parsed.map(i => i.card.game))) {
    indexes[game] = await env.CACHE.get(idxKey(CATS[game]), 'json');
    history[game] = await env.CACHE.get(`tcg:hist:${CATS[game]}`, 'json');
  }
  const results = {};
  await Promise.all(parsed.map(async ({ itemId, title, card }) => {
    const index = indexes[card.game];
    if (!index) { results[itemId] = { building: true }; return; }
    const versions = findVersions(index, card, title);
    if (!versions.length) return;
    for (const v of versions) v.was = history[card.game]?.prices[v.id] || [null, null]; // [30, 90] days ago
    results[itemId] = { versions, picked: await env.CACHE.get(`tcgpick:${itemId}`) };
  }));
  return json({ results }, cors);
}

// GET ?cat=3|68|85 -> public price history, used by the COMC extension
export async function handleTcgHistory(url, env, cors) {
  const cat = Number(url.searchParams.get('cat'));
  const data = Object.values(CATS).includes(cat) ? await env.CACHE.get(`tcg:hist:${cat}`) : null;
  if (!data) return json({ error: 'no history' }, cors, 404);
  return new Response(data, { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
}

// GET ?cat=3|68|85 -> public price list, so the COMC extension downloads one file instead of every set
export async function handleTcgIndex(url, env, cors) {
  const cat = Number(url.searchParams.get('cat'));
  const data = ALWAYS.includes(cat) ? await env.CACHE.get(idxKey(cat)) : null;
  if (!data) return json({ error: 'no index' }, cors, 404);
  return new Response(data, { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
}

// POST {itemId, versionId} saves a pick; an empty versionId clears it
export async function handleTcgPick(request, env, cors) {
  const body = await request.json().catch(() => null);
  const itemId = String(body?.itemId || '');
  const versionId = String(body?.versionId || '');
  if (!/^\d+$/.test(itemId) || (versionId && !/^\d+\|[\w .'-]{0,40}$/.test(versionId))) {
    return json({ error: 'bad request' }, cors, 400);
  }
  if (versionId) await env.CACHE.put(`tcgpick:${itemId}`, versionId, { expirationTtl: PICK_TTL });
  else await env.CACHE.delete(`tcgpick:${itemId}`);
  return json({ ok: true }, cors);
}
