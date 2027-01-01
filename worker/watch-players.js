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

// The list, ready to match; null when no search asks for it or it can't be read.
export async function loadPlayerKeys(env, searches) {
  if (!(searches || []).some(s => s.playerFilter)) return null;
  try {
    const { results } = await env.DB.prepare('SELECT name, tier, sport FROM watch_players').all();
    return (results || []).flatMap(p => {
      const name = plain(p.name).trim().replace(/ (jr|sr|ii|iii)$/, '');
      return [name, ...(ALIASES[name] || [])].map(n => ({ key: ` ${n} `, hof: p.tier === 'hof', sport: p.sport }));
    });
  } catch (e) {
    console.error('player list:', e.message);
    return null;
  }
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
