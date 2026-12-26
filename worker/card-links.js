// ── Reads the card name from a shared eBay or CollX link, for the iPhone Price Check shortcut ──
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

// Listing title, kept for a day so an edit doesn't look it up again
export async function ebayTitle(env, id) {
  const key = `ebaytitle:${id}`;
  const kept = await env.CACHE.get(key);
  if (kept) return kept;
  const get = async path => (await fetch(`https://api.ebay.com/buy/browse/v1/item/${path}`, {
    headers: { 'Authorization': `Bearer ${await ebayToken(env)}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' },
  })).json();
  let data = await get(`get_item_by_legacy_id?legacy_item_id=${id}`);
  // Listings with variations can only be read as a group
  if (!data.title) data = (await get(`get_items_by_item_group?item_group_id=${id}`)).items?.[0] || data;
  if (!data.title) throw new Error(`no title for ${id}: ${data.errors?.[0]?.message || 'unknown'}`);
  await env.CACHE.put(key, data.title, { expirationTtl: 86400 });
  return data.title;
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
  return t.replace(/(^|\s)[-–—,.]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/\b(Auto)(\s+Auto)+\b/gi, 'Auto').trim();
}

// CollX's Details block, from the page text the phone read (with or without line breaks)
export function collxName(text) {
  const t = String(text || '').replace(/[•◦▪▫‣⁃●○·]/g, ' ').replace(/\s+/g, ' ');   // iPhone text puts a bullet before each detail
  const block = t.match(/View in Database (.{0,120}?)Type (?:Single|Graded|.{0,40}?Cards?)\b.*?Category (.+?) Name (.+?) (?:Year (\d{4}) )?Set (.+?) Number (# ?\S+)/);
  if (!block) return '';
  const [, before, category, name, year, set, number] = block;
  const grade = before.match(/Condition (PSA|BGS|BVG|CGC|SGC) (\d+(?:\.5)?|Authentic)\b/i);
  const game = category.match(/Pok[eé]mon|One Piece|Yu-?Gi-?Oh!?|Lorcana|Digimon|Magic/i)?.[0] || '';
  return [
    year && !/\b(19|20)\d\d\b/.test(set) ? year : '',
    game && !new RegExp(game, 'i').test(set) ? game : '',
    set, number.replace(' ', ''), name,
    grade ? `${grade[1].toUpperCase()} ${grade[2]}` : '',
  ].join(' ').replace(/(^|\s)-(?=\s|$)/g, ' ').replace(/\bautograph(s|ed)?\b|\bautos\b/gi, 'Auto').replace(/\s+/g, ' ').trim();
}

const ebaySearch = name => `ebay://launch?nav=item.query&keywords=${encodeURIComponent(name)}`;
const cardLadderSearch = name => `https://app.cardladder.com/sales-history?direction=desc&q=${encodeURIComponent(name)}`;
// COMC finds nothing when the search has a print run or a grade, and # ? / % & , break its address
const comcSearch = name => `https://www.comc.com/Cards,sr,=${name.replace(/(^|\s)\/\d+(?=\s|$)/g, ' ')
  .replace(/\b(PSA|BGS|BVG|CGC|SGC)\s+(\d+(\.5)?|Authentic)\b/gi, ' ')
  .replace(/[#?/%&,]/g, ' ').trim().split(/\s+/).map(encodeURIComponent).join('+')},i100`;

// What the Shortcut shows for this card: options is the list of buttons, and each search button's label
// is also a key holding the address to open. button and url serve copies made before the list existed.
export function searchMenu(source, name, hasTcgPrice) {
  const searches = { 'Card Ladder': cardLadderSearch(name) };
  if (source !== 'ebay') searches.eBay = ebaySearch(name);
  if (source !== 'comc') searches.COMC = comcSearch(name);
  const button = source === 'ebay' ? 'COMC' : 'eBay';
  return { ...searches, options: [...Object.keys(searches), ...(hasTcgPrice ? ['TCG Price'] : []), 'Edit Name'], button, url: searches[button] };
}
