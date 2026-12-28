// ── TCG Price from an eBay or CollX link: builds the same card the price popup reads from a COMC page ──
import { ebayItemId, ebayItem, collxDetails } from './card-links.js';
import { parseTitle, normalizeNumber, numberKey, CATS } from './tcg.js';

const blank = { line: '', name: '', japanese: false, game: null, number: '', total: '', shown: '', web: null, price: null, graded: false, auction: false };

// Picks are saved per listing, never per title: the same title can be a different card
export async function ebayCard(env, link) {
  const id = await ebayItemId(link);
  if (!id) return null;
  const { title, price, auction } = await ebayItem(env, id);
  const graded = /\b(psa|bgs|bvg|sgc|cgc|csg|hga|tag)\s*(\d|gem|pristine|black)/i.test(title);
  const japanese = /\b(japanese|japan|jpn|jp)\b/i.test(title);
  let plain = title.replace(/\b(psa|bgs|bvg|sgc|cgc|csg|hga|tag)\b/gi, ' ');   // parseTitle skips graded cards; here they only get a note
  let found = parseTitle(plain);
  if (!found && japanese) found = parseTitle(plain.replace(/\b(japanese|japan|jpn|jp)\b/gi, ' '));   // Japanese One Piece: English prices, with a note
  return { ...blank, site: 'eBay', key: `ebay #${id}|`, line: title, japanese, graded, auction, web: price, price,
    ...(found && { game: found.game, number: found.number, total: found.total,
      shown: title.match(/\b(?:(?:OP|ST|EB|PRB)\d{2}|P)-\d{3}\b/i)?.[0].toUpperCase() || found.number }) };
}

export function collxCard(text) {
  const d = collxDetails(text);
  if (!d) return null;
  const pokemon = /pok[eé]mon/i.test(d.category), onepiece = /one ?piece/i.test(d.category);
  const yugioh = /yu-?gi-?oh/i.test(d.category) && !d.japanese;
  const [number, total = ''] = d.number.slice(1).split('/');
  const other = !d.japanese && (/lorcana/i.test(d.category) ? 'lorcana' : /digimon/i.test(d.category) ? 'digimon' : /magic|mtg/i.test(d.category) ? 'magic' : null);
  return { ...blank, site: 'CollX', line: `${d.set} ${d.number}`, name: d.name, japanese: d.japanese, graded: !!d.grade, web: d.price, price: d.price,
    ...((pokemon || onepiece) && { game: onepiece ? 'onepiece' : d.japanese ? 'pokemonjp' : 'pokemon',
      number: normalizeNumber(number), total: pokemon && total ? normalizeNumber(total) : '', shown: d.number.slice(1) }),
    ...(yugioh && { game: 'yugioh', number: numberKey(CATS.yugioh, number), shown: d.number.slice(1) }),
    ...(other && { game: other, number: normalizeNumber(number), total: other === 'lorcana' && total ? normalizeNumber(total) : '', shown: d.number.slice(1) }) };
}
