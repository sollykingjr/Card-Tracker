// ── watch-players.js — the saved list of players to spot in search results (D1 table watch_players)

export async function handleWatchPlayers(env, cors) {
  const headers = { ...cors, 'Content-Type': 'application/json' };
  try {
    const { results } = await env.DB.prepare('SELECT name, tier FROM watch_players').all();
    return new Response(JSON.stringify({ players: results || [] }), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers });
  }
}

// ── Player filter on a saved search (search.playerFilter: 'stars' = the whole list, 'hof') ──
// Matching mirrors the Stars button in js/ebay-search-results.js.
const ALIASES = { 'ichiro suzuki': ['ichiro'], 'pete crow armstrong': ['pca'] };
const FOLD = { 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ø': 'o', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ı': 'i', 'þ': 'th' };

function plain(v) {
  const t = String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đðłøßæœıþ]/g, ch => FOLD[ch]);
  return ' ' + t.replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}

// The list, ready to match; null when it can't be read.
async function readPlayerKeys(env) {
  try {
    const { results } = await env.DB.prepare('SELECT name, tier, sport FROM watch_players').all();
    return (results || []).flatMap(p => {
      const name = plain(p.name).trim().replace(/ (jr|sr|ii|iii)$/, '');
      return [name, ...(ALIASES[name] || [])].map(n => ({ key: ` ${n} `, name: p.name, hof: p.tier === 'hof', sport: p.sport }));
    });
  } catch (e) {
    console.error('player list:', e.message);
    return null;
  }
}

export async function loadPlayerKeys(env, searches) {
  return (searches || []).some(s => s.playerFilter) ? readPlayerKeys(env) : null;
}

// The list follows the search's Sport: that sport's names, or every list when Sport is All.
// Keeps everything if there is no list to use (other sport, Gaming/Non-Sport, read failure), so nothing is dropped by mistake.
export function filterByPlayers(items, search, keys) {
  if (!search.playerFilter || !keys || ['gaming', 'nonsport'].includes(search.categoryType)) return items;
  const forSport = search.sport ? keys.filter(k => k.sport === search.sport) : keys;
  if (!forSport.length) return items;
  const list = search.playerFilter === 'hof' ? forSport.filter(k => k.hof) : forSport;
  return items.filter(item => {
    const t = plain(item.title);
    return list.some(k => t.includes(k.key));
  });
}

// ── Pushover text (owner.pushPlayers on a standalone search or group: 'stars' or 'hof') ──
// "Chipper Jones $22 (auction), Chone Figgins $4 (BIN) +3 more stars". Hall of Famers first.
// items are the listings being announced; in a group each one carries the searchId it came from.
const PUSH_NAMES = 5;
export const PUSH_DEFAULT = 'Tap to view new listings.';

export async function playerPushMessage(env, owner, items, searches) {
  try {
    const mode = owner.pushPlayers;
    if (!mode) return PUSH_DEFAULT;
    const keys = await readPlayerKeys(env);
    if (!keys) return PUSH_DEFAULT;

    const found = new Map(); // player name -> { hof, listings: Map(url -> item) }
    for (const item of items) {
      const search = (item.searchId && (searches || []).find(s => s.id === item.searchId)) || owner;
      if (['gaming', 'nonsport'].includes(search.categoryType)) continue;
      const title = plain(item.title);
      for (const k of keys) {
        if ((search.sport && k.sport !== search.sport) || (mode === 'hof' && !k.hof) || !title.includes(k.key)) continue;
        if (!found.has(k.name)) found.set(k.name, { hof: k.hof, listings: new Map() });
        found.get(k.name).listings.set(item.url, item);
      }
    }
    if (!found.size) return PUSH_DEFAULT;

    const price = i => { const n = parseFloat(i.price); return Number.isFinite(n) ? n : Infinity; };
    const ranked = [...found].sort((a, b) => b[1].hof - a[1].hof);
    const shown = ranked.slice(0, PUSH_NAMES).map(([name, p]) => {
      const list = [...p.listings.values()].sort((a, b) => price(a) - price(b));
      const cheapest = list[0];
      const amount = price(cheapest) === Infinity ? '' : ` $${price(cheapest).toFixed(2).replace(/\.00$/, '')}`;
      return `${name}${amount} (${cheapest.type === 'Auction' ? 'auction' : 'BIN'})${list.length > 1 ? ` ×${list.length}` : ''}`;
    });
    const more = ranked.length - shown.length;
    return shown.join(', ') + (more ? ` +${more} more ${mode === 'hof' ? 'HOFers' : 'stars'}` : '');
  } catch (e) {
    console.error('player push:', e.message);
    return PUSH_DEFAULT;
  }
}
