// ── Card search for the iPhone Shortcut: COMC item page text in, a cleaned card name out ──
import { parseComcPage } from './comc-price.js';

// "2023 Set - Insert - [Base] #CPA-XX /150" + "Player [PSA 10 GEM MT]" → "2023 Set Insert #CPA-XX /150 Player PSA 10"
export function cardLadderQuery({ line, name }) {
  // An all-versions page has the player in the title line; the line after it is page filler
  if (/#\S+\s+-\s+\S/.test(line)) name = '';
  const grade = name.match(/\[(PSA|BGS|BVG|CGC|SGC)\s+(\d+(?:\.5)?|Authentic)\b/i);
  return [line, name, grade ? `${grade[1].toUpperCase()} ${grade[2]}` : '']
    .join(' ')
    .replace(name, name.replace(/\[[^\]]*\]/g, ' '))   // condition / grade wording
    .replace(/\[Base\]/gi, ' ')
    .replace(/[\[\]()]/g, ' ')
    .replace(/(#[A-Z0-9-]*\d)\.\d\b/gi, '$1')            // COMC variation suffix #12.1 → #12
    .replace(/#\d*\/(?=\d)/g, '/')                     // serial #4/50 or #/50 → /50; card numbers keep their #
    .replace(/\b\d+\/(?=\d)/g, '/')                    // 12/150 → /150
    .replace(/\bautograph(s|ed)?\b|\bautos\b/gi, 'Auto')
    .replace(/(^|\s)-(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(Auto)(\s+Auto)+\b/gi, 'Auto')
    .trim();
}

// The print run comes from the card's own title. Only when that has none, use the page's
// "Qty Made: 50" or "Serial #: 4/50" line, and never the copy's own number.
export function withPrintRun(q, text) {
  if (!q || /(^|\s)\/\d/.test(q)) return q;
  const run = text.match(/Qty Made:\s*([\d,]+)/i)?.[1] || text.match(/Serial #:\s*[\d,]+\s*\/\s*([\d,]+)/i)?.[1];
  return run ? `${q} /${run.replace(/,/g, '')}` : q;
}

// POST {text} or plain page text. Empty reply when no card is found, so the Shortcut's text box starts blank.
export async function handleComcCardLadder(request, cors) {
  const raw = (await request.text()).slice(0, 200000);
  let text = raw;
  try { text = JSON.parse(raw).text ?? raw; } catch { /* plain text body */ }
  const card = parseComcPage(text);
  return new Response(card ? withPrintRun(cardLadderQuery(card), text) : '', { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
}
