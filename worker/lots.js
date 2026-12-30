// ── lots.js — eBay lots: several cards sold under one Custom Label (LOT-…) ────
export const isLotSku = sku => String(sku || '').startsWith('LOT-');

// Splits whole cents in proportion to weights; the parts always add back to the total.
function splitCents(total, weights) {
  const sum = weights.reduce((s, w) => s + w, 0);
  const exact = weights.map(w => total * w / sum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((s, p) => s + p, 0);
  exact.map((x, i) => [x - parts[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .forEach(([, i]) => { if (left > 0) { parts[i]++; left--; } });
  return parts;
}

// Weight by purchase cost. A card with no recorded cost gets the average weight,
// which is an even 1/N share of the lot.
export function lotWeights(cards) {
  const known = cards.map(c => c.purchase_price_cents).filter(c => c > 0);
  const avg = known.length ? known.reduce((s, c) => s + c, 0) / known.length : 1;
  return cards.map(c => c.purchase_price_cents > 0 ? c.purchase_price_cents : avg);
}

const FIELDS = ['sale_price_cents', 'sale_tax_cents', 'sale_fees_cents', 'sale_shipping_cents'];

export function splitLotSale(line, cards) {
  const w = lotWeights(cards);
  const split = Object.fromEntries(FIELDS.map(f => [f, splitCents(line[f] || 0, w)]));
  return cards.map((c, i) => ({ item_id: c.item_id, ...Object.fromEntries(FIELDS.map(f => [f, split[f][i]])) }));
}

export async function lotMembers(env, lotId) {
  return (await env.DB.prepare(`SELECT l.item_id, c.status, c.purchase_price_cents FROM lot_cards l
    LEFT JOIN cards c ON c.item_id = l.item_id WHERE l.lot_id = ? ORDER BY l.position, l.item_id`).bind(lotId).all()).results;
}

// GET /lot-info?itemId= → the lot this card sold in, with each card's share of the net (null if none)
export async function lotSaleInfo(env, itemId) {
  const { results } = await env.DB.prepare(`SELECT o.lot_id, c.item_id, c.sale_order_id,
      c.sale_price_cents - COALESCE(c.sale_tax_cents,0) - COALESCE(c.sale_fees_cents,0) - COALESCE(c.sale_shipping_cents,0) AS net_cents
    FROM lot_cards me JOIN lot_cards o ON o.lot_id = me.lot_id JOIN cards c ON c.item_id = o.item_id
    JOIN cards mine ON mine.item_id = me.item_id
    WHERE me.item_id = ? AND mine.status = 'sold' AND mine.sale_order_id IS NOT NULL ORDER BY o.lot_id, o.position`).bind(itemId).all();
  const order = results.find(r => r.item_id === itemId)?.sale_order_id;
  for (const lotId of new Set(results.map(r => r.lot_id))) {
    const rows = results.filter(r => r.lot_id === lotId);
    // An earlier lot that never sold doesn't share one order across all its cards
    if (rows.every(r => r.sale_order_id === order)) {
      return { lotId, netCents: rows.reduce((s, r) => s + r.net_cents, 0), cards: rows.map(r => ({ itemId: r.item_id, netCents: r.net_cents })) };
    }
  }
  return null;
}
