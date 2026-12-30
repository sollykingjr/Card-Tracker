// ── purchase-email.js — eBay "order is confirmed" emails, COMPARE ONLY ─────────
// Parses what tools/gmail-purchases.gs sends and checks it against the current
// eBay import. It never writes cards or Intake rows; it only keeps a short report in KV.
const KEY = 'purchase-email-checks';
const KEEP = 10;   // one database query per email on each Intake load

const cents = s => /free/i.test(s) ? 0 : Math.round(Number(String(s).replace(/[$,\s]/g, '')) * 100);
const money = c => `$${(c / 100).toFixed(2)}`;
const MONEY = '(free|\\$[\\d,]+\\.\\d{2})';

// Email text (or HTML) → plain lines without links, image markers or bold stars
export function toLines(body) {
  return String(body || '')
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<https?:[^>]*>/g, ' ')
    .replace(/<\/(p|div|td|tr|h\d|li|a)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/\[image:[^\]]*\]/gi, ' ').replace(/https?:\/\/\S+/g, ' ')
    .split(/\r?\n/).map(l => l.replace(/[*\u200b-\u200d]/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function parsePurchaseEmail(body) {
  const lines = toLines(body), text = lines.join('\n');
  const cards = [];
  let from = 0;
  lines.forEach((line, i) => {
    if (!/^Price:/i.test(line)) return;
    const block = lines.slice(i, i + 14).join('\n');
    const price = block.match(/^Price:\s*(\$[\d,]+\.\d{2})/i), item = block.match(/Item ID:\s*(\d{9,14})/i);
    const order = block.match(/Order number:\s*([\d-]{8,30})/i), seller = block.match(/Seller:\s*(\S+)/i);
    if (!price || !item || !order) return;
    // The title is whatever sits between the previous card's guarantee line and "Price:"
    let j = i - 1;
    const title = [];
    while (j >= from && title.length < 3 && !/^\S{1,10}\.$|Money Back Guarantee|order details|shipping updates|different shipments|let you know|United States/i.test(lines[j])) title.unshift(lines[j--]);
    from = i + 1;
    // "$7.00 (4 x $1.75)" is four cards at $1.75
    const multi = block.match(/\(\s*(\d{1,3})\s*x\s*(\$[\d,]+\.\d{2})\s*\)/i);
    const card = { title: title.join(' ').slice(0, 200), itemId: item[1], priceC: cents(multi ? multi[2] : price[1]), order: order[1], seller: seller?.[1] || '' };
    for (let q = multi ? +multi[1] : 1; q > 0; q--) cards.push({ ...card });
  });
  const at = text.search(/Order total:/i);
  const totals = at < 0 ? '' : text.slice(at);
  const sub = totals.match(new RegExp(`Subtotal\\s*\\((\\d+) items?\\)\\s*${MONEY}`, 'i'));
  const ship = totals.match(new RegExp(`Shipping\\s*${MONEY}`, 'i'));
  const tax = totals.match(new RegExp(`(?:Sales tax|Tax)\\s*${MONEY}`, 'i'));
  const total = totals.match(/Total charged[^$]*(\$[\d,]+\.\d{2})/i);
  if (!cards.length || !sub) throw new Error(!cards.length ? 'no cards found' : 'no order total found');
  return { cards, itemCount: +sub[1], subtotalC: cents(sub[2]), shippingC: ship ? cents(ship[1]) : 0,
    taxC: tax ? cents(tax[1]) : 0, totalC: total ? cents(total[1]) : null };
}

// Coupons and discounts: whatever the total charged falls short of items + shipping + tax
export const discountC = o => o.totalC == null ? 0 : Math.max(0, o.subtotalC + o.shippingC + o.taxC - o.totalC);

// A discount comes off item prices in proportion (as eBay reports them), shipping is split evenly
// over every card in the order, and tax follows each card's price plus shipping.
export function splitCosts(o) {
  const each = Math.floor(o.shippingC / o.itemCount);
  const off = discountC(o);
  return o.cards.map(c => {
    const price = c.priceC - Math.round(off * c.priceC / (o.subtotalC || 1));
    const tax = Math.round(o.taxC * (price + o.shippingC / o.itemCount) / (o.subtotalC - off + o.shippingC || 1));
    return { ...c, priceC: price, shipC: each, taxC: tax };
  });
}

async function compare(env, o) {
  const orders = [...new Set(o.cards.map(c => c.order))];
  const marks = orders.map(() => '?').join(',');
  const notes = [];
  let found = 0, agree = 0;
  const rows = (await env.DB.prepare(`SELECT ebay_item_id, order_id, item_cents, shipping_cents, tax_cents FROM pending_metadata
    WHERE order_id IN (${marks})`).bind(...orders).all()).results;
  const spare = o.shippingC % o.itemCount;   // the import puts leftover cents on one card
  for (const c of splitCosts(o)) {
    const row = rows.find(r => r.ebay_item_id === c.itemId);
    if (!row) continue;
    found++;
    const off = [];
    if (row.item_cents !== c.priceC) off.push(`price ${money(c.priceC)} vs ${money(row.item_cents)}`);
    if ((row.shipping_cents < c.shipC || row.shipping_cents > c.shipC + spare)) off.push(`shipping ${money(c.shipC)} vs ${money(row.shipping_cents)}`);
    if (off.length) notes.push(`${c.title || c.itemId}: ${off.join(', ')} (email vs import)`); else agree++;
  }
  const imported = rows.length;
  // eBay's per-card tax isn't in the email, so tax is only checked as an order total
  const importTax = rows.reduce((s, r) => s + r.tax_cents, 0);
  if (imported === o.itemCount && importTax !== o.taxC) notes.push(`Order tax: email ${money(o.taxC)}, import ${money(importTax)}`);
  if (imported && imported !== o.itemCount) notes.push(`Card count: email says ${o.itemCount}, import has ${imported}`);
  if (discountC(o)) notes.push(`${money(discountC(o))} discount taken off item prices`);
  const missing = o.itemCount - o.cards.length;
  if (missing > 0) notes.push(`Email lists ${o.cards.length} of ${o.itemCount}; ${missing} missing (${money(o.subtotalC - o.cards.reduce((s, c) => s + c.priceC, 0))})`);
  const status = !found ? 'Waiting for the current import' : `${agree} of ${o.cards.length} listed cards match`;
  return { order: orders.join(', '), date: o.date, seller: o.cards[0].seller, status, notes };
}

// The full order as read from the eBay order page by tools/ebay-order-bookmarklet.js
export function orderFromPage(d) {
  const int = n => Number.isInteger(n) && n >= 0;
  if (!/^[\d-]{8,30}$/.test(d?.order) || !Array.isArray(d.cards) || !d.cards.length || d.cards.length > 500
    || ![d.itemCount, d.subtotalC, d.shippingC, d.taxC].every(int) || !d.itemCount
    || !d.cards.every(c => /^\d{9,14}$/.test(c?.itemId) && int(c.priceC) && int(c.qty) && c.qty > 0)) throw new Error('unreadable order page');
  // one row per card, so a quantity of 2 counts as two cards
  const cards = d.cards.flatMap(c => Array.from({ length: Math.min(c.qty, 500) }, () => ({ title: String(c.title || '').slice(0, 200), itemId: c.itemId, priceC: c.priceC, order: d.order, seller: '' })));
  return { cards, itemCount: d.itemCount, subtotalC: d.subtotalC, shippingC: d.shippingC, taxC: d.taxC, totalC: int(d.totalC) ? d.totalC : null, fromPage: true };
}

const json = (body, cors, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// POST {id, date, text} from Gmail, or {page} from the order page · GET → the comparison for each order
export async function handlePurchaseEmail(request, env, cors) {
  const saved = JSON.parse(await env.CACHE.get(KEY) || '[]');
  if (request.method === 'GET') {
    const checks = [];
    for (const o of saved) {
      checks.push(o.error ? { order: '', date: o.date, seller: '', status: `Couldn’t read this email: ${o.error}`, notes: [] } : await compare(env, o));
    }
    return json({ checks }, cors);
  }
  const body = await request.json().catch(() => null);
  const hasOrder = (entry, order) => entry.cards?.some(c => c.order === order);
  const save = list => env.CACHE.put(KEY, JSON.stringify(list.slice(0, KEEP)));
  if (body?.page) {
    let entry;
    try { entry = orderFromPage(body.page); } catch (e) { return json({ error: e.message }, cors, 400); }
    const order = body.page.order, email = saved.find(o => hasOrder(o, order));
    for (const c of entry.cards) c.seller = email?.cards[0].seller || '';
    entry = { ...entry, id: `page-${order}`, date: email?.date || new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) };
    await save([entry, ...saved.filter(o => !hasOrder(o, order))]);   // the full page replaces the short email
    return json({ ok: true, cards: entry.cards.length }, cors);
  }
  if (!body?.id) return json({ error: 'bad request' }, cors, 400);
  let entry, problem;
  try { entry = parsePurchaseEmail(body.text); } catch (e) { problem = e.message; }
  entry = { ...(entry || { error: problem, sample: toLines(body.text).join('\n').slice(0, 4000) }), id: String(body.id), date: String(body.date || '').slice(0, 10) };
  // don't bring back the short version of an order already filled in from its page
  if (entry.cards && saved.some(o => o.fromPage && hasOrder(o, entry.cards[0].order))) return json({ ok: true, parsed: true, cards: entry.cards.length }, cors);
  await save([entry, ...saved.filter(o => o.id !== entry.id)]);
  return json({ ok: true, parsed: !entry.error, cards: entry.cards?.length || 0 }, cors);
}
