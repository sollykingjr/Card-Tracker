// ── lot-publish.js — publish a lot of cards as one eBay listing (Inventory API only)
// Custom Label = LOT-… ; the lots / lot_cards tables say which cards are in it.
// Deliberately makes no Trading API call (retired June 30, 2027).
import {
  MARKETPLACE, LOCATION_KEY, PAYMENT_POLICY_ID, AUCTION_PAYMENT_POLICY_ID, RETURN_POLICY_ID,
  json, getAccessToken, ebay, stepError, ensureLocation, offerState, promoteListing
} from './ebay-publish.js';

const LOT_CATEGORY = '261329';            // Sports Trading Card Lots
const BUBBLE_POLICY = '239080494017';
const PWE_POLICIES = ['254806132017', '251924633017'];
const MAX_PHOTOS = 24;
const ESE_MAX_CARDS = 15, ESE_MAX_PRICE = 20;   // eBay Standard Envelope limits
const LOT_ID = /^LOT-\d{12}$/;
const BASE = 'https://card-app.maxcsolomon.workers.dev';

export function lotPackage(policyId, count) {
  if (PWE_POLICIES.includes(policyId)) {
    return { weight: { value: count <= 8 ? 2 : 3, unit: 'OUNCE' }, dimensions: { length: 6, width: 4, height: 0.2, unit: 'INCH' } };
  }
  return { weight: { value: Math.max(3, Math.ceil(count / 4) + 2), unit: 'OUNCE' }, dimensions: { length: 7, width: 5, height: 1, unit: 'INCH' } };
}

// photos: [{ group: n } | { itemId, side: 'front'|'back' }] in display order
export function photoUrls(lotId, itemIds, photos) {
  if (!Array.isArray(photos) || !photos.length) throw new Error('no photos chosen');
  if (photos.length > MAX_PHOTOS) throw new Error(`eBay allows ${MAX_PHOTOS} photos, got ${photos.length}`);
  return photos.map(p => {
    if (Number.isInteger(p.group) && p.group >= 0 && p.group < MAX_PHOTOS) return `${BASE}/lot-image/${lotId}-${p.group}.jpg`;
    if (itemIds.includes(p.itemId) && (p.side === 'front' || p.side === 'back')) return `${BASE}/card-image/${p.itemId}-${p.side}.jpg`;
    throw new Error('bad photo entry');
  });
}

async function offerFor(token, sku) {
  const r = await ebay(token, 'GET', `/offer?sku=${encodeURIComponent(sku)}&marketplace_id=${MARKETPLACE}`);
  if (r.ok) return { offer: (r.data.offers || [])[0] || null };
  if (r.status === 404) return { offer: null };
  return { error: stepError('offer_check', r).message };
}
const isUp = o => ['active', 'scheduled'].includes(offerState(o));

async function tagsOf(env, itemId) {
  const meta = await env.CACHE.get(`card-meta:${itemId}`, { type: 'json' });
  return { tags: (meta && meta.tags) || [], inHand: !!(meta && meta.inHand) };
}

// Same bookkeeping as the listing-tag sync, so an unsold lot gets its old tags back.
async function markListed(env, itemId) {
  const { tags, inHand } = await tagsOf(env, itemId);
  const next = [...new Set([...tags, 'Listed'])];
  await env.CACHE.put(`tag-snapshot:${itemId}`, JSON.stringify(tags));
  await env.CACHE.put(`card-meta:${itemId}`, JSON.stringify({ tags: next, inHand }), { metadata: { tags: next, inHand } });
  await env.CACHE.put(`listing-state:${itemId}`, 'active');
}

async function prepareLot(env, body) {
  const { lotId, itemIds, listing: l, shippingPolicyId, mode, startDate, photos } = body || {};
  const fail = (status, error) => ({ fail: { status, body: { error, step: 'precheck' } } });
  if (!LOT_ID.test(lotId || '')) return fail(400, 'bad lot ID');
  if (!Array.isArray(itemIds) || itemIds.length < 2 || new Set(itemIds).size !== itemIds.length) return fail(400, 'a lot needs at least 2 different cards');
  if (!l || !String(l.title || '').trim()) return fail(400, 'title is required');
  const priceNum = parseFloat(l.price);
  if (!(priceNum > 0)) return fail(400, 'price is required');
  if (![...PWE_POLICIES, BUBBLE_POLICY].includes(shippingPolicyId)) return fail(400, 'choose PWE or bubble mailer shipping');
  if (PWE_POLICIES.includes(shippingPolicyId)) {
    if (itemIds.length > ESE_MAX_CARDS) return fail(400, `PWE takes up to ${ESE_MAX_CARDS} cards; use a bubble mailer`);
    if (priceNum > ESE_MAX_PRICE) return fail(400, `PWE is for $${ESE_MAX_PRICE} or less; use a bubble mailer`);
  }
  if (mode !== 'live' && mode !== 'scheduled') return fail(400, 'mode must be live or scheduled');
  let listingStartDate;
  if (mode === 'scheduled') {
    const diff = new Date(startDate || '').getTime() - Date.now();
    if (!(diff > 0) || diff > 21 * 86400000) return fail(400, 'scheduled start must be in the next 3 weeks');
    listingStartDate = new Date(startDate).toISOString();
  }
  let imageUrls;
  try { imageUrls = photoUrls(lotId, itemIds, photos); } catch (e) { return fail(400, e.message); }

  const existing = (await env.DB.prepare(`SELECT item_id FROM lot_cards WHERE lot_id = ?`).bind(lotId).all()).results.map(r => r.item_id);
  if (existing.length && (existing.length !== itemIds.length || !existing.every(i => itemIds.includes(i)))) return fail(409, 'that lot ID is already used');

  const token = await getAccessToken(env);
  if (!token) return fail(401, 'not_authenticated');
  const own = await offerFor(token, lotId);
  if (own.error) return fail(502, `couldn't check eBay (${own.error})`);
  if (isUp(own.offer)) return fail(409, 'this lot is already listed');

  for (const id of itemIds) {
    const card = await env.DB.prepare(`SELECT status FROM cards WHERE item_id = ?`).bind(id).first();
    if (!card || card.status !== 'owned') return fail(409, `card ${id} is ${card ? card.status : 'not in your collection'}`);
    const { tags, inHand } = await tagsOf(env, id);
    if (!inHand) return fail(409, `card ${id} isn't marked In Hand`);
    const bad = tags.find(t => t === 'Sold' || t === 'Listed');
    if (bad) return fail(409, `card ${id} is tagged ${bad}`);
    const single = await offerFor(token, id);
    if (single.error) return fail(502, `couldn't check eBay (${single.error})`);
    if (isUp(single.offer)) return fail(409, `card ${id} is already listed on its own`);
    const others = (await env.DB.prepare(`SELECT lot_id FROM lot_cards WHERE item_id = ? AND lot_id <> ?`).bind(id, lotId).all()).results;
    for (const o of others) {
      const r = await offerFor(token, o.lot_id);
      if (r.error) return fail(502, `couldn't check eBay (${r.error})`);
      if (isUp(r.offer)) return fail(409, `card ${id} is already in a listed lot`);
    }
  }

  const locErr = await ensureLocation(token);
  if (locErr) return { fail: { status: 502, body: { error: locErr } } };

  await env.DB.batch([
    env.DB.prepare(`INSERT INTO lots (lot_id, title) VALUES (?, ?) ON CONFLICT(lot_id) DO UPDATE SET title = excluded.title`).bind(lotId, l.title.slice(0, 80)),
    ...itemIds.map((id, i) => env.DB.prepare(`INSERT OR REPLACE INTO lot_cards (lot_id, item_id, position) VALUES (?, ?, ?)`).bind(lotId, id, i))
  ]);

  const aspects = {};
  for (const [name, v] of [['Sport', l.sport], ['Player/Athlete', l.player], ['Team', l.team]]) if (v) aspects[name] = [String(v)];
  const put = await ebay(token, 'PUT', `/inventory_item/${lotId}`, {
    availability: { shipToLocationAvailability: { quantity: 1 } },
    condition: 'USED_EXCELLENT',
    product: { title: l.title.slice(0, 80), description: l.description || l.title, aspects, imageUrls },
    packageWeightAndSize: lotPackage(shippingPolicyId, itemIds.length)
  });
  if (!put.ok) return { fail: { status: 502, body: { error: stepError('inventory_item', put) } } };

  const isAuction = l.format === 'Auction';
  const price = { value: priceNum.toFixed(2), currency: 'USD' };
  const offer = {
    sku: lotId, marketplaceId: MARKETPLACE, format: isAuction ? 'AUCTION' : 'FIXED_PRICE', categoryId: LOT_CATEGORY,
    listingDescription: l.description || l.title, listingDuration: isAuction ? 'DAYS_7' : 'GTC', merchantLocationKey: LOCATION_KEY,
    pricingSummary: isAuction ? { auctionStartPrice: price } : { price },
    listingPolicies: {
      fulfillmentPolicyId: shippingPolicyId,
      paymentPolicyId: isAuction ? AUCTION_PAYMENT_POLICY_ID : PAYMENT_POLICY_ID,
      returnPolicyId: RETURN_POLICY_ID
    }
  };
  if (!isAuction) {
    offer.availableQuantity = 1;
    if (l.allowOffers) offer.listingPolicies.bestOfferTerms = { bestOfferEnabled: true };
  }
  if (listingStartDate) offer.listingStartDate = listingStartDate;
  if (own.offer) {
    const del = await ebay(token, 'DELETE', `/offer/${own.offer.offerId}`);
    if (!del.ok && del.status !== 404) return { fail: { status: 502, body: { error: stepError('offer_replace', del) } } };
  }
  const created = await ebay(token, 'POST', '/offer', offer);
  if (!created.ok) return { fail: { status: 502, body: { error: stepError('offer_create', created) } } };
  return { token, offerId: created.data.offerId, listingStartDate };
}

// POST /ebay-lot-publish
export async function handleLotPublish(request, env, cors) {
  try {
    const body = await request.json();
    const prep = await prepareLot(env, body);
    if (prep.fail) return json(prep.fail.body, prep.fail.status, cors);
    const pub = await ebay(prep.token, 'POST', `/offer/${prep.offerId}/publish`);
    if (!pub.ok) return json({ error: stepError('publish', pub), offerId: prep.offerId }, 502, cors);
    const listingId = pub.data && pub.data.listingId;
    for (const id of body.itemIds) await markListed(env, id);
    let promo = null;
    const rate = parseFloat(body.listing.adRate);
    if (listingId && rate > 0) promo = await promoteListing(prep.token, env, listingId, rate.toFixed(1));
    return json({ ok: true, lotId: body.lotId, listingId, mode: body.mode, listingStartDate: prep.listingStartDate || null, promo, warnings: (pub.data && pub.data.warnings) || [] }, 200, cors);
  } catch (e) {
    return json({ error: e.message }, 500, cors);
  }
}

// POST /ebay-lot-fee-preview — prepares the unpublished offer only. (Discard via /ebay-discard with the lot ID.)
export async function handleLotFeePreview(request, env, cors) {
  try {
    const body = await request.json();
    const prep = await prepareLot(env, body);
    if (prep.fail) return json(prep.fail.body, prep.fail.status, cors);
    if (body.listing.format === 'Auction') return json({ ok: true, prepared: true, na: true, total: 0, fees: [] }, 200, cors);
    const r = await ebay(prep.token, 'POST', '/offer/get_listing_fees', { offers: [{ offerId: prep.offerId }] });
    if (!r.ok) return json({ error: stepError('fees', r), prepared: true }, 502, cors);
    const fees = ((r.data.feeSummaries || [])[0]?.fees || []).map(f => ({
      type: f.feeType, amount: parseFloat(f.amount?.value) || 0, discount: parseFloat(f.promotionalDiscount?.value) || 0 }));
    const total = fees.reduce((s, f) => s + Math.max(0, f.amount - f.discount), 0);
    return json({ ok: true, prepared: true, total: Math.round(total * 100) / 100, fees: fees.filter(f => f.amount > 0 || f.discount > 0) }, 200, cors);
  } catch (e) {
    return json({ error: e.message }, 500, cors);
  }
}

// POST /lot-image?lotId=LOT-…&n=0  (JPEG body) — stores a group photo the app built
export async function handleLotImageUpload(request, env, cors) {
  const q = new URL(request.url).searchParams;
  const lotId = q.get('lotId') || '', n = Number(q.get('n'));
  if (!LOT_ID.test(lotId) || !Number.isInteger(n) || n < 0 || n >= MAX_PHOTOS) return json({ error: 'bad lotId or n' }, 400, cors);
  const bytes = await request.arrayBuffer();
  const head = new Uint8Array(bytes.slice(0, 2));
  if (head[0] !== 0xFF || head[1] !== 0xD8 || bytes.byteLength > 8 * 1024 * 1024) return json({ error: 'need a JPEG under 8 MB' }, 400, cors);
  await env.CACHE.put(`lot-image:${lotId}:${n}`, bytes, { expirationTtl: 90 * 86400 });
  return json({ ok: true }, 200, cors);
}

// GET /lot-image/LOT-…-0.jpg — public, for eBay's image importer
export async function handleLotImage(request, env, cors) {
  const m = new URL(request.url).pathname.match(/^\/lot-image\/(LOT-\d{12})-(\d+)\.jpg$/);
  const bytes = m && await env.CACHE.get(`lot-image:${m[1]}:${m[2]}`, { type: 'arrayBuffer' });
  if (!bytes) return new Response('Not found', { status: 404, headers: cors });
  return new Response(bytes, { headers: { ...cors, 'Content-Type': 'image/jpeg' } });
}
