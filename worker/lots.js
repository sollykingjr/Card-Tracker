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
