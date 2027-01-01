// ── push-keywords.js — a search's own keywords (priorityKeywords) narrow which listings are pushed ──
// Only Pushover uses these; digests and search results keep every listing.

const LINES = 5;
const TITLE_MAX = 60;

// Whole words only, ignoring case: "PSA" also matches "PSA10", "refractor" matches "refractors",
// "auto" matches autos / autograph(ed), but "SP" does not match "SSP".
function keywordPattern(kw) {
  const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const before = /^[a-z]/.test(kw) ? '(?<![a-z])' : /^[0-9]/.test(kw) ? '(?<![0-9])' : '';
  const plural = /[a-z]$/.test(kw) ? 's?' : '';
  const after = /[a-z]$/.test(kw) ? '(?![a-z])' : /[0-9]$/.test(kw) ? '(?![0-9])' : '';
  const body = /^autos?$/.test(kw) ? 'auto(?:s|graphs?|graphed)?' : esc + plural;
  return new RegExp(before + body + after, 'i');
}

const patterns = search => (search?.priorityKeywords || []).map(k => String(k).trim().toLowerCase()).filter(Boolean).map(keywordPattern);

// In a group each item carries the searchId it came from; otherwise the search itself is the owner.
const ownerOf = (item, owner, searches) => (item.searchId && (searches || []).find(s => s.id === item.searchId)) || owner;

// The listings worth pushing: all of them for a search with no keywords, else only title matches.
export function keywordPushItems(items, owner, searches) {
  return items.filter(item => {
    const list = patterns(ownerOf(item, owner, searches));
    return !list.length || list.some(re => re.test(item.title || ''));
  });
}

// Lines naming the listings that matched keywords, or null when none of these items used keywords.
export function keywordPushMessage(items, owner, searches) {
  const matched = items.filter(item => patterns(ownerOf(item, owner, searches)).length);
  if (!matched.length) return null;
  const lines = matched.slice(0, LINES).map(item => {
    const title = String(item.title || '');
    const short = title.length > TITLE_MAX ? title.slice(0, TITLE_MAX - 1).trimEnd() + '…' : title;
    const n = parseFloat(item.price);
    const amount = Number.isFinite(n) ? `$${n.toFixed(2).replace(/\.00$/, '')} ` : '';
    return `${amount}(${item.type === 'Auction' ? 'auction' : 'BIN'}) ${short}`;
  });
  const more = items.length - lines.length;
  return lines.join('\n') + (more ? `\n+${more} more` : '');
}
