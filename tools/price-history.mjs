// Daily (GitHub Actions): saves TCGplayer prices from 30 and 90 days ago to the app's KV, from TCGCSV's price archives.
// Each archive date is downloaded once; its prices are kept in KV until it is used again as the 90-day date.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.TCG_ARCHIVE_BASE || 'https://tcgcsv.com/archive/tcgplayer';
const NAMESPACE = '23e104faac8545dcb39b9283bf368a9b';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prices-'));
const wrangler = (...args) => execFileSync(process.env.WRANGLER || 'npx',
  [...(process.env.WRANGLER ? [] : ['--yes', 'wrangler@4']), 'kv', 'key', ...args, '--namespace-id', NAMESPACE, '--remote'],
  { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });

// Pokemon and One Piece always; other games once you own a card from one (the app records which)
let need = [];
try { need = JSON.parse(wrangler('get', 'tcg:need', '--text')) || []; } catch { /* none recorded yet */ }
const CATS = [...new Set([68, 3, 85, 2, 71, 63, 1, ...need])];

function put(key, data, ttlDays) {
  const file = path.join(dir, 'value.json');
  fs.writeFileSync(file, JSON.stringify(data));
  wrangler('put', key, '--path', file, ...(ttlDays ? ['--ttl', String(ttlDays * 86400)] : []));
}

// {categoryId: {"productId|subType": marketPrice}} for one date, or null if there is no archive
async function loadDay(date) {
  try {
    const saved = JSON.parse(wrangler('get', `tcg:day:${date}`, '--text'));
    if (CATS.every(cat => saved?.[cat])) return saved;
  } catch { /* not saved yet */ }

  const res = await fetch(`${BASE}/prices-${date}.ppmd.7z`, { headers: { 'User-Agent': 'CardTracker/1.0' } });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`Archive ${date}: ${res.status}`);
  const file = path.join(dir, `${date}.7z`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  const out = path.join(dir, date);
  execFileSync('7z', ['x', file, `-o${out}`, '-y'], { stdio: 'ignore' });

  const day = {};
  for (const cat of CATS) {
    day[cat] = {};
    const catDir = path.join(out, date, String(cat));
    for (const group of fs.existsSync(catDir) ? fs.readdirSync(catDir) : []) {
      const json = JSON.parse(fs.readFileSync(path.join(catDir, group, 'prices'), 'utf8'));
      for (const p of json.results || json) {
        if (p.marketPrice > 0) day[cat][`${p.productId}|${p.subTypeName}`] = p.marketPrice;
      }
    }
    const count = Object.keys(day[cat]).length;
    console.log(`${date} category ${cat}: ${count} prices`);
    if (!count) throw new Error(`No prices read for category ${cat} on ${date}; the archive layout may differ`);
  }
  put(`tcg:day:${date}`, day, 75);
  return day;
}

// Falls back a few days if a date is missing from the archive
async function daysAgo(n) {
  for (let back = n; back < n + 5; back++) {
    const date = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
    const day = await loadDay(date);
    if (day) return { date, day };
  }
  throw new Error(`No archive found around ${n} days ago`);
}

const month = await daysAgo(30);
const quarter = await daysAgo(90);
for (const cat of CATS) {
  const a = month.day[cat], b = quarter.day[cat];
  const prices = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) prices[id] = [a[id] ?? null, b[id] ?? null];
  put(`tcg:hist:${cat}`, { m1: month.date, m3: quarter.date, prices });
  console.log(`saved category ${cat}: ${Object.keys(prices).length} cards (${month.date}, ${quarter.date})`);
}
