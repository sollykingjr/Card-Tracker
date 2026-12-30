// ── drafts.js — unpublished listings saved in the app. Nothing here talks to eBay. ──
const json = (data, status, cors) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export async function handleDrafts(request, env, cors) {
  try {
    const path = new URL(request.url).pathname;
    if (path === '/drafts' && request.method === 'GET') {
      const { results } = await env.DB.prepare(`SELECT * FROM listing_drafts ORDER BY updated_at DESC`).all();
      return json({ drafts: results.map(r => ({ draftId: r.draft_id, kind: r.kind, itemIds: JSON.parse(r.item_ids), title: r.title, data: JSON.parse(r.data), updatedAt: r.updated_at })) }, 200, cors);
    }
    const b = await request.json();
    if (!b.draftId || typeof b.draftId !== 'string') return json({ error: 'missing draftId' }, 400, cors);
    if (path === '/draft-delete') {
      await env.DB.prepare(`DELETE FROM listing_drafts WHERE draft_id = ?`).bind(b.draftId).run();
      return json({ ok: true }, 200, cors);
    }
    if (!['single', 'lot'].includes(b.kind) || !Array.isArray(b.itemIds) || !b.itemIds.length || !b.data) return json({ error: 'incomplete draft' }, 400, cors);
    const data = JSON.stringify(b.data);
    if (data.length > 50000) return json({ error: 'draft is too large' }, 400, cors);
    await env.DB.prepare(`INSERT INTO listing_drafts (draft_id, kind, item_ids, title, data) VALUES (?,?,?,?,?)
      ON CONFLICT(draft_id) DO UPDATE SET item_ids = excluded.item_ids, title = excluded.title, data = excluded.data, updated_at = datetime('now')`)
      .bind(b.draftId, b.kind, JSON.stringify(b.itemIds), String(b.title || '').slice(0, 80), data).run();
    return json({ ok: true }, 200, cors);
  } catch (e) {
    return json({ error: e.message }, 500, cors);
  }
}
