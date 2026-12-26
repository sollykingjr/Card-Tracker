// ── Reads the card name from a shared eBay or CollX link, for the iPhone Price Check shortcut ──
import '../js/team-names.js';   // sets globalThis.stripTeamNames

let token = null; // { value, until }

const firstUrl = s => String(s || '').match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '';
const host = u => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
const isEbay = h => /(^|\.)(ebay\.(com|io|us|to)|ebay\.co\.uk|ebay\.ca)$/.test(h);
const itemId = u => u.match(/\/itm\/(?:[^/?#]+\/)?(\d{9,15})(?:[/?#]|$)/)?.[1] || '';

export function linkSource(link) {
  const h = host(firstUrl(link));
  return isEbay(h) ? 'ebay' : /(^|\.)collx\.app$/.test(h) ? 'collx' : 'comc';
}

// The app shares a short link (ebay.io/m/…). Follow it only while it stays on eBay.
export async function ebayItemId(link) {
  let url = firstUrl(link);
  for (let i = 0; i < 5 && isEbay(host(url)); i++) {
    if (itemId(url)) return itemId(url);
    const next = (await fetch(url, { redirect: 'manual' })).headers.get('Location');
    if (!next) break;
    url = new URL(next, url).href;
  }
  return '';
}

async function ebayToken(env) {
  if (token && token.until > Date.now()) return token.value;
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Authorization': `Basic ${btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`eBay token ${res.status}`);
  token = { value: data.access_token, until: Date.now() + (data.expires_in - 300) * 1000 };
  return token.value;
}

// The listing from eBay's API: { title, price, auction }
export async function ebayItem(env, id) {
  const get = async path => (await fetch(`https://api.ebay.com/buy/browse/v1/item/${path}`, {
    headers: { 'Authorization': `Bearer ${await ebayToken(env)}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' },
  })).json();
  let data = await get(`get_item_by_legacy_id?legacy_item_id=${id}`), group = false;
  // Listings with variations can only be read as a group, where there is no single price
  if (!data.title) { data = (await get(`get_items_by_item_group?item_group_id=${id}`)).items?.[0] || data; group = true; }
  if (!data.title) throw new Error(`no title for ${id}: ${data.errors?.[0]?.message || 'unknown'}`);
  const auction = !!data.buyingOptions?.includes('AUCTION') && !data.buyingOptions.includes('FIXED_PRICE');
  const price = group ? null : Number((auction ? data.currentBidPrice : null)?.value ?? data.price?.value) || null;
  return { title: data.title, price, auction };
}

// Just the title, kept for a day so an edit doesn't look it up again
export async function ebayTitle(env, id) {
  const key = `ebaytitle:${id}`;
  const kept = await env.CACHE.get(key);
  if (kept) return kept;
  const { title } = await ebayItem(env, id);
  await env.CACHE.put(key, title, { expirationTtl: 86400 });
  return title;
}

// Same words as "Suggested" in js/search-editor.js
const DROP = ['Field Level', 'Suite Level', 'Club Level', 'Premier Level', 'Concourse', 'Gem Mint', 'Case Hit', 'Pack Fresh',
  'Free Shipping', 'Must See', 'Look', 'L@@K', 'Hot', 'Invest', 'Investment', 'Rare', 'SSP', 'Mint', 'NM-MT', 'NM', 'Sharp', 'Nice',
  'Centered', 'Beautiful', 'Stunning', 'Wow', 'Read'];
const KEEP = { Hot: '(?!\\s+(?:Wheels|Pack))', Mint: '(?!\\s+Green)' }; // real card names, not hype
const TCG = /pok[eé]mon|one ?piece|yu-?gi-?oh|lorcana|digimon|magic the gathering|\bmtg\b|\btcg\b/i;

export function cleanTitle(title) {
  let t = ` ${title} `.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{FE0F}]/gu, ' ').replace(/[!*~|"“”]+/g, ' ')
    .replace(/\bautograph(s|ed)?\b|\bautos\b/gi, 'Auto');
  for (const p of DROP) t = t.replace(new RegExp(`(^|\\s)${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${KEEP[p] || ''}(?=[\\s,]|$)`, 'gi'), ' ');
  // Only the print run, never the copy's own number. Pokemon-style 025/165 is a card number and years (2022/23, 22/23 at the start) stay.
  if (!TCG.test(t)) t = t.replace(/(^|\s)#?(\d{0,5})\s?\/\s?(\d{1,5})(?=[\s,]|$)/g, (m, sp, own, run, at) =>
    (/^(19|20)\d\d$/.test(own) || (!t.slice(0, at).trim() && own.length === 2)) ? m : `${sp}/${run}`);
  return globalThis.stripTeamNames(t.replace(/(^|\s)[-–—,.]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/\b(Auto)(\s+Auto)+\b/gi, 'Auto').trim());
}

// CollX's Details block, from the page text the phone read (with or without line breaks)
export function collxDetails(text) {
  const t = String(text || '').replace(/[•◦▪▫‣⁃●○·]/g, ' ').replace(/\s+/g, ' ');   // iPhone text puts a bullet before each detail
  const m = t.match(/View in Database (.{0,120}?)Type (?:Single|Graded|.{0,40}?Cards?)\b.*?Category (.+?) Name (.+?) (?:Year (\d{4}) )?Set (.+?) Number (# ?\S+)(.{0,120})/);
  if (!m) return null;
  const grade = m[1].match(/Condition (PSA|BGS|BVG|CGC|SGC) (\d+(?:\.5)?|Authentic)\b/i);
  // Asking price: the last amount above the details (a price drop lists the old one first). A MEDIAN is not a price.
  const asked = [...t.slice(0, m.index).matchAll(/\$([\d,]+(?:\.\d{2})?)( MEDIAN)?/g)].pop();
  return {
    category: m[2], name: m[3], year: m[4] || '', set: m[5], number: m[6].replace(' ', ''),
    grade: grade ? `${grade[1].toUpperCase()} ${grade[2]}` : '',
    japanese: /Language Japanese/i.test(m[7]) || /japanese/i.test(m[5]),
    price: asked && !asked[2] ? Number(asked[1].replace(/,/g, '')) : null,
  };
}

export function collxName(text) {
  const d = collxDetails(text);
  if (!d) return '';
  const game = d.category.match(/Pok[eé]mon|One Piece|Yu-?Gi-?Oh!?|Lorcana|Digimon|Magic/i)?.[0] || '';
  return [
    d.year && !/\b(19|20)\d\d\b/.test(d.set) ? d.year : '',
    game && !new RegExp(game, 'i').test(d.set) ? game : '',
    d.set, d.number, d.name, d.grade,
  ].join(' ').replace(/(^|\s)-(?=\s|$)/g, ' ').replace(/\bautograph(s|ed)?\b|\bautos\b/gi, 'Auto').replace(/\s+/g, ' ').trim();
}

const ebaySearch = name => `ebay://launch?nav=item.query&keywords=${encodeURIComponent(name)}`;
// Print run, grade and symbols left out: COMC finds nothing with a print run or a grade, and # ? / % & , break its address
const plainWords = name => name.replace(/(^|\s)\/\d+(?=\s|$)/g, ' ')
  .replace(/\b(PSA|BGS|BVG|CGC|SGC)\s+(\d+(\.5)?|Authentic)\b/gi, ' ')
  .replace(/[#?/%&,]/g, ' ').trim().split(/\s+/).map(encodeURIComponent);
const comcSearch = name => `https://www.comc.com/Cards,sr,=${plainWords(name).join('+')},i100`;
const collxSearch = name => `collx://search?q=${plainWords(name).join('%20')}`;   // opens the search in the CollX app

// The Shortcut's second and third buttons: the two sites the card did not come from. Card Ladder is always the first.
export function searchMenu(source, name) {
  const [a, b] = [
    { site: 'ebay', button: 'eBay', url: ebaySearch(name) },
    { site: 'comc', button: 'COMC', url: comcSearch(name) },
    { site: 'collx', button: 'CollX', url: collxSearch(name) },
  ].filter(s => s.site !== source);
  return { button: a.button, url: a.url, button3: b.button, url3: b.url };
}
