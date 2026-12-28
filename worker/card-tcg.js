// ── Links owned trading card game cards to their TCGplayer product ──
// Only the link is stored (table card_tcg, written when it is first made or changed).
// Prices are read from the stored indexes each time, so price updates cost no database writes.
import { numberKey, numberHits, CATS, NEED_KEY } from './tcg.js';
import { OTHER_GAMES } from './tcg-games.js';

const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/pokemon/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const desc = c => [c.set_name, c.variation, c.version].filter(Boolean).join(' ');

export function gameOf(c) {
  const sport = fold(c.sport).replace(/ /g, '') || 'x';
  const text = desc(c);
  // [SV1] alone is English Scarlet & Violet; the Japanese codes are SV1S, SV1V, SV1a, SV2a...
  const japanese = /japanese|[\[(](sv(?!1[\])])\d+[a-z]?|m\d+[a-z]?)[\])]/i.test(text);
  const other = /chinese|korean|german|french|italian|spanish/i.test(text);
  if (String(c.sport).match(/pok[eé]mon/i)) return other ? null : japanese ? 'pokemonjp' : 'pokemon';
  if (/onepiece/.test(sport)) return other || japanese ? null : 'onepiece';
  if (/yugioh/.test(sport)) return other || japanese ? null : 'yugioh';
  const where = [c.sport, c.set_name].map(fold);
  const game = OTHER_GAMES.find(([, , pattern]) => where.some(w => pattern.test(w)))?.[0];
  return game && !other && !japanese ? game : null;
}

// Cards with the same description are the same card, so one confirmation covers them
export const signature = c => [c.sport, c.set_name, c.variation, c.version, c.card_no, c.player_name].map(fold).join('|');

// Keep a narrower list only when it leaves something
const narrow = (list, keep) => { const out = list.filter(keep); return out.length ? out : list; };

function byName(hits, player) {
  const want = ` ${fold(player)} `;
  if (!want.trim()) return [];
  return hits.filter(h => {
    const have = ` ${fold(h[1].replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/ - [\w/-]*\d[\w/-]*/g, ''))} `;
    return have.trim() && (have.includes(want) || want.includes(have));
  });
}

// The set written on the card: a code like [PFL] or (sv2a) wins, else the set whose words all appear
function bySet(hits, index, text) {
  const codes = [...text.matchAll(/[\[(]([A-Za-z0-9:-]{2,7})[\])]/g)].map(m => m[1].toLowerCase());
  const coded = hits.filter(h => codes.includes(index.sets[h[2]][1].toLowerCase()));
  if (coded.length) return coded;
  const words = new Set(fold(text).split(' '));
  const size = h => {
    const set = fold(index.sets[h[2]][0].replace(/^[^:]{1,8}:\s*/, '')).split(' ').filter(Boolean);
    return set.length && set.every(w => words.has(w)) ? set.join(' ').length : 0;
  };
  const best = Math.max(0, ...hits.map(size));
  return best ? hits.filter(h => size(h) === best) : [];
}

// {versions, sure}: sure means there is only one thing this card can be
export function match(index, c, game) {
  const [num, total] = String(c.card_no || '').trim().split(/\s+/)[0].replace(/\.\d+$/, '').split('/'); // "TG29 Full" is TG29
  if (!num) return { versions: [], sure: false };
  let hits = numberHits(index, CATS[game], numberKey(CATS[game], num));
  if (total) hits = narrow(hits, h => h[3] === numberKey(CATS[game], total));
  const text = desc(c);
  const named = byName(hits, c.player_name);
  const inSet = bySet(named.length ? named : hits, index, text);
  const selfSet = game === 'yugioh' || game === 'onepiece'; // the number already names the set
  if (!named.length && !inSet.length && !selfSet) return { versions: [], sure: false };
  // Everything "Change" can offer, without the narrowing below
  const every = (named.length ? named : inSet.length ? inSet : hits).flatMap(([id, , , , prices]) =>
    (prices.length ? prices : [['']]).map(([type]) => `${id}|${type}`));
  hits = inSet.length ? inSet : named.length ? named : hits;

  const d = fold(text);
  // Poke Ball / Master Ball foil patterns are separate products
  const pattern = s => {
    const m = s.match(/\b(pok[eé]|master) ?ball (pattern|mirror|foil|reverse)|\((pok[eé]|master) ?ball/i)?.[0];
    return !m ? '' : /master/i.test(m) ? 'master' : 'poke';
  };
  const ball = pattern(text);
  hits = narrow(hits, h => pattern(h[1]) === ball);
  hits = narrow(hits, h => /shadowless/i.test(index.sets[h[2]][0]) === /shadowless/.test(d));

  let versions = [];
  for (const [productId, name, set, , prices] of hits) {
    for (const [type] of prices.length ? prices : [['']]) versions.push({ id: `${productId}|${type}`, type });
  }
  if (/\bfoil\b/.test(d) && !/reverse/.test(d)) versions = narrow(versions, v => /foil/i.test(v.type));
  if (/reverse/.test(d)) versions = narrow(versions, v => /reverse/i.test(v.type));
  if (/1st ed/.test(d)) versions = narrow(versions, v => /1st/i.test(v.type));
  else if (/unlimited/.test(d)) versions = narrow(versions, v => /unlimited/i.test(v.type));
  else if (/limited ed/.test(d)) versions = narrow(versions, v => /^limited/i.test(v.type));

  const sure = versions.length === 1 && named.length > 0 && (selfSet || inSet.length > 0);
  const ids = versions.map(v => v.id);
  return { versions: ids.slice(0, 40), sure, every: [...new Set([...ids, ...every])].slice(0, 60) };
}

// What the app shows for a version id
function describer(index, history) {
  const byId = new Map();
  for (const list of Object.values(index.cards)) for (const h of list) byId.set(String(h[0]), h);
  return id => {
    const [productId, type = ''] = id.split('|');
    const h = byId.get(productId);
    if (!h) return null;
    return {
      id, name: h[1], type: h[4].length > 1 ? type : '', set: index.sets[h[2]][0],
      market: h[4].find(p => p[0] === type)?.[1] ?? null,
      was: history?.prices[id] || [null, null],
      url: `https://www.tcgplayer.com/product/${productId}`,
      img: `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg`,
    };
  };
}

const TABLE = 'CREATE TABLE IF NOT EXISTS card_tcg (item_id TEXT PRIMARY KEY, sig TEXT NOT NULL, version_id TEXT NOT NULL, how TEXT NOT NULL, updated_at TEXT NOT NULL)';
const COLS = 'item_id, sport, set_name, variation, version, card_no, player_name';

async function load(env) {
  await env.DB.prepare(TABLE).run();
  const cards = (await env.DB.prepare(`SELECT ${COLS} FROM cards WHERE status = 'owned' AND date_sold IS NULL`).all()).results
    .map(c => ({ ...c, game: gameOf(c), sig: signature(c) })).filter(c => c.game);
  const links = new Map((await env.DB.prepare('SELECT * FROM card_tcg').all()).results.map(l => [l.item_id, l]));
  return { cards, links };
}

async function sources(env, games) {
  const out = {};
  for (const game of games) {
    const index = await env.CACHE.get(`tcg:idx:${CATS[game]}`, 'json');
    if (!index) continue;
    out[game] = { index, show: describer(index, await env.CACHE.get(`tcg:hist:${CATS[game]}`, 'json')) };
  }
  return out;
}

const save = (env, id, sig, versionId, how) => env.DB.prepare(
  `INSERT INTO card_tcg (item_id, sig, version_id, how, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
   ON CONFLICT(item_id) DO UPDATE SET sig = excluded.sig, version_id = excluded.version_id, how = excluded.how, updated_at = excluded.updated_at`)
  .bind(id, sig, versionId, how);

// Every owned card: its link and price, or the choices still waiting for you.
// New clear matches are linked here; a card whose description was edited is matched again.
export async function cardTcgAll(env) {
  const { cards, links } = await load(env);
  const games = new Set(cards.map(c => c.game));
  // Tell the price refresh which games you own; written only when that changes
  const need = JSON.stringify([...games].map(g => CATS[g]).filter(cat => ![68, 3, 85].includes(cat)).sort((a, b) => a - b));
  if (need !== await env.CACHE.get(NEED_KEY)) await env.CACHE.put(NEED_KEY, need);
  const src = await sources(env, games);
  const current = c => { const l = links.get(c.item_id); return l && l.sig === c.sig ? l : null; };
  const chosen = new Map(cards.filter(c => current(c)?.how === 'you').map(c => [c.sig, current(c).version_id]));
  const linked = {}, todo = new Map(), writes = [], waiting = [];
  for (const c of cards) {
    const s = src[c.game];
    let link = current(c);
    if (!link) {
      if (chosen.has(c.sig)) link = { version_id: chosen.get(c.sig), how: 'you' }; // another copy of one you confirmed
      else if (s) {
        const m = match(s.index, c, c.game);
        if (m.sure) link = { version_id: m.versions[0], how: 'auto' };
        else if (m.versions.length) {
          if (!todo.has(c.sig)) todo.set(c.sig, { itemIds: [], title: [c.set_name, c.variation, c.card_no && `#${c.card_no}`, c.version, '-', c.player_name].filter(Boolean).join(' '), versions: m.versions.map(s.show).filter(Boolean) });
          todo.get(c.sig).itemIds.push(c.item_id);
        }
      } else waiting.push(c.item_id);
      if (link) writes.push(save(env, c.item_id, c.sig, link.version_id, link.how));
    }
    if (link && link.version_id !== 'none') {
      const v = s?.show(link.version_id);
      if (v) linked[c.item_id] = { ...v, how: link.how };
    }
  }
  for (let i = 0; i < writes.length; i += 50) await env.DB.batch(writes.slice(i, i + 50));
  return { linked, todo: [...todo.values()], loading: waiting.length, ids: cards.map(c => c.item_id) };
}

// Your own search: every word must appear in the card's name, number or set
export function search(index, query) {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const [number, list] of Object.entries(index.cards)) {
    const num = fold(number);
    for (const h of list) {
      const text = `${fold(h[1])} ${num} ${fold(index.sets[h[2]][0])} ${fold(index.sets[h[2]][1])}`;
      if (words.every(w => text.includes(w))) hits.push(h);
    }
  }
  // Shortest names first, so the plain card is ahead of its longer variants
  hits.sort((a, b) => a[1].length - b[1].length);
  return hits.flatMap(([id, , , , prices]) => (prices.length ? prices : [['']]).map(([type]) => `${id}|${type}`)).slice(0, 60);
}

// All choices for one card, for "Change" and for searching
export async function cardTcgOptions(env, itemId, query) {
  const { cards, links } = await load(env);
  const c = cards.find(x => x.item_id === itemId);
  if (!c) return { versions: [] };
  const s = (await sources(env, [c.game]))[c.game];
  if (!s) return { versions: [], loading: true };
  const ids = query ? search(s.index, query.slice(0, 100)) : match(s.index, c, c.game).every || [];
  return { versions: ids.map(s.show).filter(Boolean), current: links.get(itemId)?.version_id || null };
}

// Saves your pick for this card and every identical copy that matched it until now
export async function cardTcgPick(env, itemId, versionId) {
  if (!/^(none|\d+\|[\w .'-]{0,40})$/.test(versionId || '')) return { error: 'bad request' };
  const { cards, links } = await load(env);
  const c = cards.find(x => x.item_id === itemId);
  if (!c) return { error: 'card not found' };
  const before = x => { const l = links.get(x.item_id); return l && l.sig === x.sig ? l.version_id : null; };
  const was = before(c);
  const same = cards.filter(x => x.sig === c.sig && (x.item_id === itemId || before(x) === was || before(x) === null));
  await env.DB.batch(same.map(x => save(env, x.item_id, x.sig, versionId, 'you')));
  return { updated: same.map(x => x.item_id) };
}
