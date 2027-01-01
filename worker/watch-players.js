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
