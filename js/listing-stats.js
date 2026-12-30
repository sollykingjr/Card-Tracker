// ── listing-stats.js — views and watcher history on the eBay Listings page ──
let lstTiles = {};            // listingId → { views30 }
let lstNeedsReconnect = false;

async function lstFetch(query) {
  const res = await fetch(`${WORKER_URL}/listing-stats${query}`, { headers: { 'X-App-Key': APP_KEY } });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function lstLoadTiles() {
  try {
    const data = await lstFetch('');
    lstTiles = data.stats || {};
    lstNeedsReconnect = data.needsReconnect;
    if (typeof section !== 'undefined' && section === 'ebaylistings') {
      // Redraw the page so the Stale count fills in, but not out from under someone typing a search
      const list = document.getElementById('eml-list');
      if (document.activeElement?.id !== 'eml-search') renderEbayListings();
      else if (list && emlFilter !== 'drafts') list.innerHTML = emlListings.filter(emlMatches).map(emlRowHtml).join('') || list.innerHTML;
    }
  } catch (e) { /* tiles just show without views */ }
}

const lstAdd = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const lstDate = day => new Date(day + 'T12:00:00Z').toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });

// Totals for a 30-day window ending `back` days ago; null unless every day of it has been fetched
function lstWindow(data, back) {
  const from = lstAdd(data.today, -back - 30), to = lstAdd(data.today, -back - 1);
  const rows = data.days.filter(d => d.day >= from && d.day <= to && d.views !== null);
  const expected = data.startDay && data.startDay > from ? null : 28;   // eBay can lag a day or two
  if (!rows.length || (back && (expected === null || rows.length < expected))) return null;
  const sum = k => rows.reduce((s, d) => s + d[k], 0);
  const impressions = sum('impressions');
  return { views: sum('views'), impressions, ctr: impressions ? rows.reduce((s, d) => s + d.ctr * d.impressions, 0) / impressions : 0 };
}

// Bars; `points` are [label, value]
function lstBars(points) {
  const max = Math.max(1, ...points.map(p => p[1]));
  return `
    <div style="display:flex;align-items:flex-end;gap:2px;height:70px">${points.map(p => `
      <div title="${p[0]}: ${p[1]}" style="flex:1;min-width:1px;height:${Math.max(2, p[1] / max * 100)}%;background:${p[1] ? 'var(--acc)' : 'var(--bdr2)'};border-radius:2px 2px 0 0"></div>`).join('')}
    </div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--tx3);margin-top:3px"><span>${points[0][0]}</span><span>peak ${max}</span><span>${points[points.length - 1][0]}</span></div>`;
}

function lstHtml(data) {
  const head = t => `<div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 6px">${t}</div>`;
  const note = t => `<div style="font-size:13px;color:var(--tx3)">${t}</div>`;
  const viewDays = data.days.filter(d => d.views !== null);
  const watchDays = data.days.filter(d => d.watchers !== null);
  let html = head('Traffic');
  if (data.needsReconnect) html += note('Reconnect eBay in Settings to collect views.');
  if (!viewDays.length) html += note('No view history collected yet.');
  else {
    const now = lstWindow(data, 0), prev = lstWindow(data, 30);
    const change = (k) => {
      if (!now || !prev || !prev[k]) return '';
      const pct = Math.round((now[k] - prev[k]) / prev[k] * 100);
      return `<div style="font-size:11px;color:${pct < 0 ? 'var(--dn)' : 'var(--up)'}">${pct >= 0 ? '+' : ''}${pct}% vs prior 30d</div>`;
    };
    const box = (label, value, extra) => `<div style="background:var(--surf2);border-radius:10px;padding:8px 10px"><div style="font-size:11px;color:var(--tx3)">${label}</div><div style="font-size:18px;font-weight:800;color:var(--tx)">${value}</div>${extra || ''}</div>`;
    const total = viewDays.reduce((s, d) => s + d.views, 0);
    const complete = data.startDay && viewDays[0].day <= data.startDay;
    html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
      ${box('Views, 30 days', now ? now.views : '—', change('views'))}
      ${box(complete ? 'Views, all time' : `Views since ${lstDate(viewDays[0].day)}`, total)}
      ${box('Impressions, 30 days', now ? now.impressions.toLocaleString() : '—', change('impressions'))}
      ${box('Click-through, 30 days', now ? `${(now.ctr * 100).toFixed(1)}%` : '—')}
    </div>`;
    // Weekly totals, up to a year
    const weeks = [];
    for (let end = viewDays[viewDays.length - 1].day; end >= viewDays[0].day && weeks.length < 52; end = lstAdd(end, -7)) {
      const from = lstAdd(end, -6);
      weeks.unshift([lstDate(from), viewDays.filter(d => d.day >= from && d.day <= end).reduce((s, d) => s + d.views, 0)]);
    }
    html += head('Views per week') + lstBars(weeks);
  }
  html += head('Watchers');
  if (!watchDays.length) html += note('No watcher history yet.');
  else {
    html += lstBars(watchDays.slice(-90).map(d => [lstDate(d.day), d.watchers]));
    html += note(`Tracked since ${lstDate(watchDays[0].day)}`);
  }
  return html;
}

async function lstShow(listingId) {
  let html;
  try { html = lstHtml(await lstFetch(`?listingId=${encodeURIComponent(listingId)}`)); }
  catch (e) { html = `<div style="font-size:12px;color:var(--dn);margin-top:10px">Couldn't load stats</div>`; }
  const box = document.getElementById('lst-box');
  if (box && box.dataset.id === String(listingId)) box.innerHTML = html;
}
