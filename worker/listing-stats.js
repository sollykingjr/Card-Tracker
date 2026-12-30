// ── listing-stats.js — daily views / impressions / watchers per listing, kept in D1 ──
// Views and impressions: Sell Analytics traffic report (needs the sell.analytics.readonly scope).
// eBay allows only 100 of those calls a day, so history is filled in gradually, newest day first.
import { getAccessToken, json } from './ebay-publish.js';
import { fetchSellingList } from './ebay-listings.js';

const REPORT = 'https://api.ebay.com/sell/analytics/v1/traffic_report';
const DAILY_BUDGET = 80, PER_RUN = 10, MAX_HISTORY_DAYS = 729, RECENT_DAYS = 4, RECENT_REFRESH_MS = 12 * 3600000;
const METRICS = ['LISTING_VIEWS_TOTAL', 'LISTING_IMPRESSION_TOTAL', 'CLICK_THROUGH_RATE'];

// eBay reports days in Pacific time
export const ebayDay = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date(t));
export const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

export function parseReport(data) {
  const keys = ((data.header && data.header.metrics) || []).map(m => m.key);
  const out = new Map();
  for (const rec of data.records || []) {
    const id = String(rec.dimensionValues?.[0]?.value || '');
    const get = key => Number(rec.metricValues?.[keys.indexOf(key)]?.value) || 0;
    if (id) out.set(id, { views: get('LISTING_VIEWS_TOTAL'), impressions: get('LISTING_IMPRESSION_TOTAL'), ctr: get('CLICK_THROUGH_RATE') });
  }
  return out;
}

async function fetchDay(token, day, ids) {
  const d = day.replace(/-/g, '');
  const filter = `marketplace_ids:{EBAY_US},date_range:[${d}..${d}],listing_ids:{${ids.join('|')}}`;
  const res = await fetch(`${REPORT}?dimension=LISTING&metric=${METRICS.join(',')}&filter=${encodeURIComponent(filter)}`,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: { status: res.status, message: data.errors?.[0]?.message || `HTTP ${res.status}` } };
  return { rows: parseReport(data) };
}

// Today's listings and watcher counts
async function snapshot(env, token) {
  const active = await fetchSellingList(token, 'ActiveList');
  if (active.error) throw new Error('could not read listings from eBay');
  const today = ebayDay();
  const items = active.items.filter(i => i.listingId);
  const stmts = [];
  for (const it of items) {
    const start = it.startTime && !isNaN(Date.parse(it.startTime)) ? ebayDay(Date.parse(it.startTime)) : today;
    stmts.push(env.DB.prepare(`INSERT INTO listing_info (listing_id, sku, title, start_day, last_seen) VALUES (?,?,?,?,?)
      ON CONFLICT(listing_id) DO UPDATE SET sku = excluded.sku, title = excluded.title, last_seen = excluded.last_seen`)
      .bind(it.listingId, it.sku || '', it.title || '', start, today));
    stmts.push(env.DB.prepare(`INSERT INTO listing_daily (listing_id, day, watchers) VALUES (?,?,?)
      ON CONFLICT(listing_id, day) DO UPDATE SET watchers = excluded.watchers`)
      .bind(it.listingId, today, it.watchCount || 0));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return today;
}

export async function collectListingStats(env) {
  const token = await getAccessToken(env);
  if (!token) return;
  const today = await snapshot(env, token);
  const info = (await env.DB.prepare(`SELECT listing_id, start_day FROM listing_info WHERE last_seen = ?`).bind(today).all()).results;
  if (!info.length) return;

  const budgetKey = `stats-calls:${today}`;
  let used = Number(await env.CACHE.get(budgetKey)) || 0, run = 0;
  const done = new Map((await env.DB.prepare(`SELECT day, fetched_at FROM stats_days`).all()).results.map(r => [r.day, r.fetched_at]));
  const earliest = info.reduce((a, r) => r.start_day < a ? r.start_day : a, today);
  const floor = addDays(today, -MAX_HISTORY_DAYS);

  for (let n = 1, day = addDays(today, -1); day >= earliest && day >= floor; n++, day = addDays(today, -n)) {
    const stale = n <= RECENT_DAYS && Date.now() - (done.get(day) || 0) > RECENT_REFRESH_MS;   // eBay revises recent days
    if (done.has(day) && !stale) continue;
    const ids = info.filter(r => r.start_day <= day).map(r => r.listing_id);
    const calls = Math.ceil(ids.length / 200);
    if (run + calls > PER_RUN || used + calls > DAILY_BUDGET) break;
    const rows = new Map();
    let error = null;
    for (let i = 0; i < ids.length && !error; i += 200) {
      const r = await fetchDay(token, day, ids.slice(i, i + 200));
      run++; used++;
      if (r.error) error = r.error; else r.rows.forEach((v, k) => rows.set(k, v));
    }
    await env.CACHE.put(budgetKey, String(used), { expirationTtl: 2 * 86400 });
    if (error) {
      console.error(`listing stats ${day}: ${error.status} ${error.message}`);
      await env.CACHE.put('stats-error', JSON.stringify(error), { expirationTtl: 86400 });
      // Permission or rate limit: stop. Otherwise it may just be a day eBay hasn't processed yet.
      if (error.status === 401 || error.status === 403 || error.status === 429 || n > RECENT_DAYS) break;
      continue;
    }
    await env.CACHE.delete('stats-error');
    // A listing missing from the report had no traffic that day
    await env.DB.batch([
      ...ids.map(id => {
        const v = rows.get(id) || { views: 0, impressions: 0, ctr: 0 };
        return env.DB.prepare(`INSERT INTO listing_daily (listing_id, day, views, impressions, ctr) VALUES (?,?,?,?,?)
          ON CONFLICT(listing_id, day) DO UPDATE SET views = excluded.views, impressions = excluded.impressions, ctr = excluded.ctr`)
          .bind(id, day, v.views, v.impressions, v.ctr);
      }),
      env.DB.prepare(`INSERT OR REPLACE INTO stats_days (day, fetched_at) VALUES (?, ?)`).bind(day, Date.now())
    ]);
  }
}

// GET /listing-stats → 30-day totals for the tiles
// GET /listing-stats?listingId=… → that listing's full daily history
export async function handleListingStats(request, env, cors) {
  try {
    const id = new URL(request.url).searchParams.get('listingId');
    const err = JSON.parse(await env.CACHE.get('stats-error') || 'null');
    const needsReconnect = !!err && (err.status === 401 || err.status === 403);
    if (id) {
      const info = await env.DB.prepare(`SELECT start_day FROM listing_info WHERE listing_id = ?`).bind(id).first();
      const days = (await env.DB.prepare(`SELECT day, views, impressions, ctr, watchers FROM listing_daily WHERE listing_id = ? ORDER BY day`).bind(id).all()).results;
      return json({ ok: true, startDay: info ? info.start_day : null, today: ebayDay(), days, needsReconnect }, 200, cors);
    }
    const { results } = await env.DB.prepare(`SELECT listing_id, SUM(views) AS views, COUNT(views) AS n FROM listing_daily WHERE day >= ? GROUP BY listing_id`)
      .bind(addDays(ebayDay(), -30)).all();
    const stats = {};
    for (const r of results) if (r.n) stats[r.listing_id] = { views30: r.views };
    return json({ ok: true, stats, needsReconnect }, 200, cors);
  } catch (e) {
    return json({ error: e.message }, 500, cors);
  }
}
