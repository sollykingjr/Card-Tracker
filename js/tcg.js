// ── TCGplayer market price on card game listings (watchlist and search results) ──
// You confirm the version once per eBay listing (saved by item ID, never by title).
// Buy It Now is colored like the prospect estimates; auctions show the price uncolored.
const tcgResults = {};        // itemId -> {versions, picked} | {building} | null (nothing to show)
const tcgAsked = new Map();   // itemId -> title last sent
const tcgOpen = new Set();

const tcgPost = (path, body) => fetch(`${API_BASE}${path}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
  body: JSON.stringify(body)
}).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

const tcgEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tcgMoney = n => n == null ? 'n/a' : `$${Number(n).toFixed(2)}`;

// Change from 30 and 90 days ago to today; a dash when there was no price then
function tcgTrend(v) {
  const [m1, m3] = (v.was || []).map(old => {
    if (!old || v.market == null) return '—';
    const pct = Math.round((v.market - old) / old * 100);
    return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;
  });
  return `<div class="tcg-trend">1M ${m1 || '—'} · 3M ${m3 || '—'}</div>`;
}

function tcgHtml(itemId, slot) {
  const r = tcgResults[itemId];
  if (!r) return '';
  if (r.building) return '<div class="tcg-line">TCG prices are still loading. Check back later.</div>';
  const price = parseFloat(slot?.dataset.price);
  const auction = slot?.dataset.auction === '1';
  const picked = r.versions.find(v => v.id === r.picked);
  if (picked) {
    let text = `TCG ${tcgMoney(picked.market)}`, color = 'var(--tx2)';
    if (!auction && price > 0 && picked.market > 0) {
      const pct = Math.round((price - picked.market) / picked.market * 100);
      color = pct <= -10 ? '#4ade80' : pct >= 10 ? '#f87171' : '#eab308';
      text += ` · ${Math.abs(pct)}% ${pct <= 0 ? 'under' : 'over'}`;
    }
    return `<div class="tcg-line" style="color:${color}">${text}
      <a class="tcg-link" href="${tcgEsc(picked.url)}" target="_blank" rel="noopener">View</a>
      <button class="tcg-toggle" data-pick="">Change</button></div>${tcgTrend(picked)}`;
  }
  const values = r.versions.map(v => v.market).filter(v => v != null);
  const range = !values.length ? 'n/a' : values.length === 1 ? tcgMoney(values[0])
    : `${tcgMoney(Math.min(...values))} – ${tcgMoney(Math.max(...values))}`;
  const open = tcgOpen.has(itemId);
  const rows = !open ? '' : `<div class="tcg-list">${r.versions.map(v => `
    <div class="tcg-row">
      <a href="${tcgEsc(v.url)}" target="_blank" rel="noopener"><img src="${tcgEsc(v.img)}" alt="" loading="lazy"></a>
      <span class="tcg-name">${tcgEsc(v.name)}${v.type ? ' · ' + tcgEsc(v.type) : ''}<small>${tcgEsc(v.set)}</small></span>
      <b>${tcgMoney(v.market)}</b>
      <button class="tcg-pick" data-pick="${tcgEsc(v.id)}">✓</button>
    </div>`).join('')}</div>`;
  return `<div class="tcg-line">TCG ${range}
    <button class="tcg-toggle" data-open>${open ? 'Hide' : 'Confirm card'}</button></div>${rows}`;
}

// The same listing can be on the watchlist and in search results
function tcgPaint(itemId) {
  document.querySelectorAll(`.wl-tcg[data-id="${itemId}"]`).forEach(slot => { slot.innerHTML = tcgHtml(itemId, slot); });
}

// Called after listing cards are drawn
async function tcgDecorate() {
  const slots = [...document.querySelectorAll('.wl-tcg')];
  slots.forEach(s => tcgPaint(s.dataset.id));
  const need = slots.filter(s => tcgAsked.get(s.dataset.id) !== s.dataset.title || tcgResults[s.dataset.id]?.building);
  if (!need.length) return;
  need.forEach(s => tcgAsked.set(s.dataset.id, s.dataset.title));
  const items = need.map(s => ({ itemId: s.dataset.id, title: s.dataset.title }));
  for (let i = 0; i < items.length; i += 500) { // the most one request takes
    const batch = items.slice(i, i + 500);
    try {
      const { results } = await tcgPost('/tcg-match', { items: batch });
      batch.forEach(({ itemId }) => { tcgResults[itemId] = results[itemId] || null; tcgPaint(itemId); });
    } catch (e) {
      batch.forEach(({ itemId }) => tcgAsked.delete(itemId)); // try again on the next draw
    }
  }
}

// Capture phase, so taps here never reach the card (which selects it in select mode)
document.addEventListener('click', async e => {
  const slot = e.target.closest('.wl-tcg');
  if (!slot) return;
  e.stopPropagation();
  const btn = e.target.closest('button');
  if (!btn) return;
  const id = slot.dataset.id;
  if (btn.hasAttribute('data-open')) {
    tcgOpen.has(id) ? tcgOpen.delete(id) : tcgOpen.add(id);
    return tcgPaint(id);
  }
  const before = tcgResults[id].picked;
  tcgResults[id].picked = btn.dataset.pick || null;
  tcgOpen.delete(id);
  tcgPaint(id);
  try {
    await tcgPost('/tcg-pick', { itemId: id, versionId: btn.dataset.pick });
  } catch (err) {
    tcgResults[id].picked = before;
    tcgPaint(id);
    alert('Could not save that pick. Try again.');
  }
}, true);
