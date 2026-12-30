// ── lot.js — build an eBay lot: pick cards → details → group photos → review → publish ──
const LOT_PWE = '254806132017', LOT_BUBBLE = '239080494017';
const LOT_MAX_PHOTOS = 24, LOT_PER_PAGE = 8;

let lotIds = [];
try { lotIds = JSON.parse(localStorage.getItem('ct-lot-list')) || []; } catch (e) {}
let lotDraft = null;          // { lotId, form, picks:Set, blobs:[], photos:[] }
let lotPreparedId = null;     // unpublished eBay records from a review, removed if not published
let lotDiscardPromise = null;
let lotScreenOpen = false;    // the lot form or review is showing
let lotPublishing = false;

const lotCards = () => lotIds.map(id => cards.find(c => c.itemId === id)).filter(Boolean);
const lotEsc = s => ebayEsc(s);
const lotName = c => c.fullCard || c.playerDisplay || c.itemId;
const LOT_BTN = 'padding:8px 14px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit';
const LOT_MAIN = 'width:100%;height:46px;border:none;border-radius:10px;background:var(--acc);color:#fff;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:12px';

// ── The pick list (shown above the collection) ──
function lotSave() {
  try { localStorage.setItem('ct-lot-list', JSON.stringify(lotIds)); } catch (e) {}
  const box = document.getElementById('ct-lot-bar');
  if (box) box.innerHTML = lotBarHTML();
}
function lotAdd(idx, btn) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  const tags = ctGetTags(c);
  if (tags.includes('Sold') || tags.includes('Listed')) { btn.textContent = `Can't add — ${tags.includes('Sold') ? 'sold' : 'listed'}`; return; }
  if (!ctIsInHand(c)) { btn.textContent = "Can't add — not In Hand"; return; }
  if (!lotIds.includes(c.itemId)) { lotIds.push(c.itemId); lotSave(); }
  btn.textContent = `In lot ✓ (${lotIds.length})`;
}
function lotRemove(id) { lotIds = lotIds.filter(x => x !== id); lotSave(); }
function lotClear() { lotIds = []; lotDraft = null; lotSave(); }
function lotBarHTML() {
  const list = lotCards();
  if (!list.length) return '';
  const cost = list.reduce((s, c) => s + safeNum(c.purchasePrice), 0);
  return `
    <div style="background:var(--surf);border:1px solid var(--acc-bdr);border-radius:10px;padding:10px;margin-top:10px">
      <div style="display:flex;align-items:center;gap:6px">
        <div style="flex:1;font-size:12px;color:var(--tx2);font-weight:700">Lot (${list.length}) · cost $${cost.toFixed(2)}</div>
        <button style="${LOT_BTN};border-color:var(--acc-bdr);background:var(--acc-bg);color:var(--acc)" onclick="lotOpen()">Create lot</button>
        <button style="${LOT_BTN}" onclick="lotClear()">Clear</button>
      </div>
      <div style="margin-top:6px;max-height:25vh;overflow-y:auto;font-size:12px;color:var(--tx)">${list.map(c => `
        <div style="display:flex;align-items:center;gap:6px;border-top:1px solid var(--bdr)">
          <span style="flex:1;min-width:0;padding:4px 0">${lotEsc(lotName(c))}</span>
          <button onclick="lotRemove('${c.itemId}')" aria-label="Remove" style="background:none;border:none;color:var(--tx3);font-size:18px;cursor:pointer;padding:6px 8px">×</button>
        </div>`).join('')}
      </div>
    </div>`;
}

// ── Photo plan ──
const lotPageCount = n => 2 * Math.ceil(n / LOT_PER_PAGE);
const lotCapacity = n => Math.min(n, Math.max(0, Math.floor((LOT_MAX_PHOTOS - lotPageCount(n)) / 2)));
function lotDefaultPicks(list) {
  return new Set([...list].sort((a, b) => safeNum(b.purchasePrice) - safeNum(a.purchasePrice))
    .slice(0, lotCapacity(list.length)).map(c => c.itemId));
}

// ── 1) Details form ──
function lotDefaultForm(list) {
  const players = [...new Set(list.map(c => c.playerDisplay).filter(Boolean))];
  const sports = [...new Set(list.map(c => c.sport).filter(Boolean))];
  const sport = sports.length === 1 ? sports[0] : '';
  return {
    title: `${players.length === 1 ? players[0] : sport || 'Sports'} Card Lot (${list.length})`,
    price: '', format: 'FixedPrice', allowOffers: true, adRate: '',
    shippingPolicyId: list.length > 15 ? LOT_BUBBLE : LOT_PWE,
    mode: 'scheduled', schedule: ebayLocalInputValue(new Date(Date.now() + 3600000)),
    sport: sport || sports[0] || '', player: players.length === 1 ? players[0] : '',
    description: `Lot of ${list.length} cards. Please see scans for condition.\nCards may appear to differ in size in the group photos due to scanning. Please see the individual scans for actual appearance and condition.\n${list.map(lotName).join('\n')}`
  };
}

// Brings the draft in line with the pick list. Typed details survive adding, removing or reordering
// cards; a title or description that was never edited is rewritten to match.
function lotSync(list) {
  const key = list.map(c => c.itemId).join();
  if (lotDraft && lotDraft.key === key) return;
  const old = lotDraft, oldIds = old && old.key ? old.key.split(',') : [];
  const keep = oldIds.some(id => lotIds.includes(id));
  const rand = crypto.getRandomValues(new Uint32Array(2));
  // Any change gets a new lot ID, so rebuilt group photos never share an address with the old ones
  const lotId = 'LOT-' + `${rand[0]}${rand[1]}`.padEnd(12, '0').slice(0, 12);
  if (!keep) { lotDraft = { key, lotId, form: lotDefaultForm(list), picks: lotDefaultPicks(list) }; return; }
  const before = lotDefaultForm(oldIds.map(id => cards.find(c => c.itemId === id)).filter(Boolean)), after = lotDefaultForm(list);
  const form = { ...old.form };
  for (const k of ['title', 'description']) if (form[k] === before[k]) form[k] = after[k];
  const picks = new Set([...old.picks].filter(id => lotIds.includes(id)));
  for (const c of list) if (picks.size < lotCapacity(list.length) && (!oldIds.includes(c.itemId) || list.length <= lotCapacity(list.length))) picks.add(c.itemId);
  lotDraft = { key, lotId, draftId: old.draftId, form, picks: new Set([...picks].slice(0, lotCapacity(list.length))) };
}

// ── Editing the card list from the form ──
function lotChangeCards(ids) {
  lotCollect();
  lotIds = ids;
  lotSave();
  lotOpen();
}
function lotSearch(text) {
  const words = foldText(text).split(/\s+/).filter(Boolean);
  const found = !words.length ? [] : cards.filter(c => {
    if (!c.itemId || lotIds.includes(c.itemId) || c.salePrice || !ctIsInHand(c)) return false;
    const tags = ctGetTags(c);
    if (tags.includes('Sold') || tags.includes('Listed')) return false;
    const hay = foldText(`${lotName(c)} ${c.itemId}`);
    return words.every(w => hay.includes(w));
  }).slice(0, 8);
  document.getElementById('lot-found').innerHTML = found.map(c => `
    <button type="button" onclick="lotChangeCards([...lotIds, '${c.itemId}'])" style="display:block;width:100%;text-align:left;background:none;border:none;border-bottom:1px solid var(--bdr);color:var(--tx);font-size:12px;font-family:inherit;padding:9px 0;cursor:pointer">
      <span style="color:var(--acc);font-weight:700">+ Add</span> · ${lotEsc(lotName(c))}</button>`).join('')
    || (words.length ? '<div style="font-size:12px;color:var(--tx3);padding:6px 0">No In Hand cards match</div>' : '');
}

// Drag a row by its handle (mouse or finger)
function lotDrag(e, handle) {
  e.preventDefault();
  const row = handle.closest('[data-lot-row]'), list = row.parentElement;
  let scroller = list.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
  row.style.background = 'var(--surf2)';
  const move = ev => {
    const next = [...list.children].find(r => r !== row && ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
    if (next !== row.nextElementSibling) list.insertBefore(row, next || null);
    if (scroller) {
      const box = scroller.getBoundingClientRect();
      if (ev.clientY < box.top + 50) scroller.scrollTop -= 12;
      else if (ev.clientY > box.bottom - 50) scroller.scrollTop += 12;
    }
  };
  // Listen on the window: moving the row drops the handle's own pointer capture
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    row.style.background = '';
    const ids = [...list.children].map(r => r.dataset.lotRow);
    if (ids.join() !== lotIds.join()) lotChangeCards(ids);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function lotOpen() {
  const list = lotCards();
  lotScreenOpen = true;
  document.getElementById('mwrap').classList.add('on');
  if (!list.length) { ebayShowScreen('<div class="section-hdr">Create Lot</div><p style="color:var(--tx2)">Add at least 2 cards to the lot first.</p>'); return; }
  lotDiscard();
  lotSync(list);
  const f = lotDraft.form, max = lotCapacity(list.length), pages = lotPageCount(list.length);
  const label = t => `<div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin:12px 0 4px">${t}</div>`;
  const inp = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:14px;font-family:inherit';
  const opt = (v, t, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`;
  ebayShowScreen(`
    <div class="section-hdr">Create Lot (${list.length} cards)</div>
    ${label('Title')}<input id="lot-title" maxlength="80" style="${inp}" value="${lotEsc(f.title)}">
    ${label('Price')}<input id="lot-price" type="number" step="0.01" min="0" style="${inp}" value="${lotEsc(f.price)}">
    ${label('Shipping')}<select id="lot-shipping" style="${inp}">${opt(LOT_PWE, 'PWE (up to 15 cards, $20 or less)', f.shippingPolicyId)}${opt(LOT_BUBBLE, 'Bubble mailer', f.shippingPolicyId)}</select>
    ${label('Format')}<select id="lot-format" style="${inp}">${opt('FixedPrice', 'Fixed price', f.format)}${opt('Auction', 'Auction (7 days)', f.format)}</select>
    <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:13px;color:var(--tx)"><input id="lot-offers" type="checkbox" ${f.allowOffers ? 'checked' : ''}> Allow offers (fixed price only)</label>
    ${label('Posting')}<select id="lot-mode" style="${inp}" onchange="document.getElementById('lot-schedule-wrap').style.display = this.value === 'scheduled' ? 'block' : 'none'">${opt('scheduled', 'Scheduled', f.mode)}${opt('live', 'Live now', f.mode)}</select>
    <div id="lot-schedule-wrap" style="margin-top:6px;display:${f.mode === 'scheduled' ? 'block' : 'none'}">
      ${ebayPresetButtons('lot-schedule')}
      <input id="lot-schedule" type="datetime-local" style="${inp}" value="${f.schedule}">
      ${ebayNudgeButtons('lot-schedule')}
    </div>
    ${label('Promote % (blank = none)')}<input id="lot-adrate" type="number" step="0.1" min="2" style="${inp}" value="${lotEsc(f.adRate)}">
    ${label('Sport')}<input id="lot-sport" style="${inp}" value="${lotEsc(f.sport)}">
    ${label('Description')}<textarea id="lot-desc" rows="6" style="${inp}">${lotEsc(f.description)}</textarea>
    ${label(`Cards, in photo order · individual photos (<span id="lot-count">${lotDraft.picks.size}</span> of ${max})`)}
    <div style="font-size:12px;color:var(--tx3);margin-bottom:6px">Drag ≡ to reorder. ${pages} group photos show every card front and back.${max < list.length ? ' Tick the cards that also get their own front and back.' : ' Every card also gets its own front and back.'}</div>
    <div>${list.map(c => `
      <div data-lot-row="${c.itemId}" style="display:flex;gap:4px;align-items:center;border-bottom:1px solid var(--bdr);font-size:12px;color:var(--tx)">
        <span onpointerdown="lotDrag(event, this)" aria-label="Drag to reorder" style="touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab;font-size:18px;color:var(--tx3);padding:6px 10px 6px 2px">≡</span>
        <label style="flex:1;min-width:0;display:flex;gap:8px;align-items:center;padding:6px 0">
          <input type="checkbox" ${lotDraft.picks.has(c.itemId) ? 'checked' : ''} ${max >= list.length ? 'disabled' : ''} onchange="lotPick('${c.itemId}', this)">
          <span style="flex:1">${lotEsc(lotName(c))}</span><span style="color:var(--tx3)">$${safeNum(c.purchasePrice).toFixed(2)}</span>
        </label>
        <button type="button" onclick="lotChangeCards(lotIds.filter(x => x !== '${c.itemId}'))" aria-label="Remove card" style="background:none;border:none;color:var(--tx3);font-size:18px;cursor:pointer;padding:4px 6px">×</button>
      </div>`).join('')}</div>
    <input type="search" placeholder="Add cards: search your collection" autocomplete="off" oninput="lotSearch(this.value)" style="${inp};margin-top:8px">
    <div style="font-size:12px;color:var(--tx3);margin-top:4px">Only cards marked In Hand can be added.</div>
    <div id="lot-found"></div>
    <div id="lot-error" style="color:var(--dn);font-size:13px;margin-top:8px"></div>
    <button style="${LOT_MAIN}" onclick="lotBuild(this)">Build photos &amp; review</button>`);
}

function lotPick(id, box) {
  const max = lotCapacity(lotCards().length);
  if (box.checked && lotDraft.picks.size >= max) box.checked = false;
  if (box.checked) lotDraft.picks.add(id); else lotDraft.picks.delete(id);
  delete lotDraft.photos;   // built with the old picks
  document.getElementById('lot-count').textContent = lotDraft.picks.size;
}

function lotCollect() {
  const v = id => document.getElementById(id).value.trim();
  Object.assign(lotDraft.form, {
    title: v('lot-title'), price: v('lot-price'), shippingPolicyId: v('lot-shipping'), format: v('lot-format'),
    allowOffers: document.getElementById('lot-offers').checked, mode: v('lot-mode'), schedule: v('lot-schedule'),
    adRate: v('lot-adrate'), sport: v('lot-sport'), description: v('lot-desc')
  });
}

// ── 2) Group photos ──
// A scan can fail to load once (slow Drive, stale browser copy), so retry with a fresh address
async function lotLoadImage(itemId, side) {
  const url = `${WORKER_URL}/card-image/${encodeURIComponent(itemId)}-${side}.jpg?view=1`;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, attempt * 1000));
    const img = await new Promise(resolve => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = attempt ? `${url}&retry=${Date.now()}` : url;
    });
    if (img) return img;
  }
  return null;
}

// Up to 8 cards. Each card keeps the same spot on the front and back pages.
async function lotGroupPhoto(list, side) {
  // 2 side by side, 3 as 2+1, 4 as 2+2, 5 as 3+2, 6 as 3+3, 7–8 four across
  const n = list.length, cols = n <= 4 ? Math.min(2, n) : n <= 6 ? 3 : 4, rows = Math.ceil(list.length / cols);
  const W = 500, H = 700, GAP = 24;
  const canvas = document.createElement('canvas');
  canvas.width = cols * W + (cols + 1) * GAP;
  canvas.height = rows * H + (rows + 1) * GAP;
  const g = canvas.getContext('2d');
  g.fillStyle = '#111';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const imgs = await Promise.all(list.map(c => lotLoadImage(c.itemId, side)));
  imgs.forEach((img, i) => {
    if (!img) throw new Error(`Couldn't load the ${side} scan for ${lotName(list[i])}. Tap Build again.`);
    const scale = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, list.length - row * cols);
    const indent = (cols - inRow) * (W + GAP) / 2;   // a short last row sits in the middle
    g.drawImage(img, indent + GAP + (i % cols) * (W + GAP) + (W - w) / 2, GAP + row * (H + GAP) + (H - h) / 2, w, h);
  });
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('could not make the group photo')), 'image/jpeg', 0.9));
}

async function lotBuild(btn) {
  lotCollect();
  const list = lotCards(), f = lotDraft.form, err = document.getElementById('lot-error');
  const price = parseFloat(f.price);
  const problem = list.length < 2 ? 'Add at least 2 cards.' : !f.title ? 'Add a title.' : !(price > 0) ? 'Add a price.'
    : f.shippingPolicyId === LOT_PWE && (list.length > 15 || price > 20) ? 'PWE takes up to 15 cards at $20 or less. Choose bubble mailer.'
    : f.mode === 'scheduled' && !(new Date(f.schedule).getTime() > Date.now()) ? 'Pick a start time in the future.' : '';
  if (problem) { err.textContent = problem; return; }
  btn.disabled = true;
  try {
    const blobs = [], urls = [];
    for (const side of ['front', 'back']) {
      for (let i = 0; i < list.length; i += LOT_PER_PAGE) {
        btn.textContent = `Building group photo ${blobs.length + 1} of ${lotPageCount(list.length)}…`;
        const blob = await lotGroupPhoto(list.slice(i, i + LOT_PER_PAGE), side);
        const res = await fetch(`${WORKER_URL}/lot-image?lotId=${lotDraft.lotId}&n=${blobs.length}`, {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-App-Key': APP_KEY }, body: blob });
        if (!res.ok) throw new Error('could not upload a group photo');
        blobs.push(blob);
        urls.push(URL.createObjectURL(blob));
      }
    }
    const photos = blobs.map((b, n) => ({ group: n }));
    list.filter(c => lotDraft.picks.has(c.itemId)).forEach(c => photos.push({ itemId: c.itemId, side: 'front' }, { itemId: c.itemId, side: 'back' }));
    lotDraft.photos = photos;
    lotDraft.urls = urls;
    lotReview();
  } catch (e) {
    err.textContent = e.message;
    btn.disabled = false;
    btn.textContent = 'Build photos & review';
  }
}

// ── 3) Review + publish ──
function lotBody() {
  const f = lotDraft.form;
  return {
    lotId: lotDraft.lotId, itemIds: lotCards().map(c => c.itemId), photos: lotDraft.photos,
    shippingPolicyId: f.shippingPolicyId, mode: f.mode,
    startDate: f.mode === 'scheduled' ? new Date(f.schedule).toISOString() : undefined,
    listing: { ...f, description: lotEsc(f.description).replace(/\n/g, '<br>').slice(0, 4000) }
  };
}
async function lotPost(path) {
  const res = await fetch(`${WORKER_URL}${path}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY }, body: JSON.stringify(lotBody()) });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    const e = data.error;
    throw new Error(typeof e === 'string' ? e : e ? `${e.step}: ${e.message}` : `HTTP ${res.status}`);
  }
  return data;
}

function lotDiscard(useBeacon) {
  if (!lotPreparedId) return;
  const itemId = lotPreparedId;
  lotPreparedId = null;
  lotDiscardPromise = fetch(`${WORKER_URL}/ebay-discard`, { method: 'POST', keepalive: !!useBeacon,
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY }, body: JSON.stringify({ itemId }) })
    .catch(() => {}).finally(() => { lotDiscardPromise = null; });
}

async function lotReview() {
  lotScreenOpen = true;
  const f = lotDraft.form, list = lotCards(), draft = lotDraft;
  const src = p => 'group' in p ? lotDraft.urls[p.group] : `${WORKER_URL}/card-image/${encodeURIComponent(p.itemId)}-${p.side}.jpg?view=1`;
  ebayShowScreen(`
    <button style="${LOT_BTN}" onclick="lotOpen()">← Edit listing</button>
    <div class="section-hdr" style="margin-top:10px">Review Lot</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">${lotDraft.photos.map((p, i) => `
      <a href="${src(p)}" target="_blank" style="${i === 0 ? 'grid-column:1/-1;' : ''}border:1px solid var(--bdr2);border-radius:6px;overflow:hidden;background:#111">
        <img src="${src(p)}" alt="photo ${i + 1}" loading="lazy" style="width:100%;height:100%;object-fit:contain;display:block"></a>`).join('')}
    </div>
    <div style="font-size:12px;color:var(--tx3);margin-top:6px">${lotDraft.photos.length} of ${LOT_MAX_PHOTOS} photos, in this order</div>
    <div style="font-size:18px;font-weight:700;color:var(--tx);margin-top:12px">${lotEsc(f.title)}</div>
    <div style="font-size:14px;color:var(--tx2);margin-top:6px;line-height:1.7">
      ${list.length} cards · $${parseFloat(f.price).toFixed(2)} ${f.format === 'Auction' ? 'auction' : 'fixed price'}<br>
      ${f.shippingPolicyId === LOT_PWE ? 'PWE' : 'Bubble mailer'} · ${f.mode === 'live' ? 'Live now' : new Date(f.schedule).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
    </div>
    <div id="lot-status" style="font-size:13px;color:var(--tx2);margin-top:8px">Checking with eBay…</div>
    <button id="lot-publish" style="${LOT_MAIN}" disabled onclick="lotPublish()">Publish</button>
    <button style="${LOT_BTN};width:100%;height:42px;margin-top:8px" onclick="draftSaveLot(this)">Save as draft</button>
    <button style="${LOT_BTN};width:100%;height:42px;margin-top:8px" onclick="lotOpen()">Edit listing</button>`);
  let text, ok = false;
  try {
    if (lotDiscardPromise) await lotDiscardPromise;
    lotPreparedId = draft.lotId;
    const data = await lotPost('/ebay-lot-fee-preview');
    text = data.na ? 'Ready. eBay gives no fee estimate for auctions.' : `Ready. Listing fees: $${(data.total || 0).toFixed(2)}`;
    ok = true;
  } catch (e) { text = `Can't publish: ${e.message}`; }
  const status = document.getElementById('lot-status');
  if (!status || lotDraft !== draft) return;
  status.textContent = text;
  document.getElementById('lot-publish').disabled = !ok;
}

async function lotPublish() {
  const btn = document.getElementById('lot-publish'), status = document.getElementById('lot-status');
  btn.disabled = true;
  btn.textContent = 'Publishing…';
  lotPublishing = true;
  try {
    const data = await lotPost('/ebay-lot-publish');
    lotPreparedId = null;
    if (lotDraft.draftId) draftRemove(lotDraft.draftId);
    for (const c of lotCards()) {
      const cur = ctTagCache[c.itemId] || [];
      if (!cur.includes('Listed')) ctTagCache[c.itemId] = [...cur, 'Listed'];
    }
    lotClear();
    ebayShowScreen(`
      <div class="section-hdr">${data.mode === 'live' ? 'Lot listed' : 'Lot scheduled'}</div>
      ${data.promo && data.promo.error ? '<p style="color:var(--dn)">Listed, but not promoted.</p>' : ''}
      <a href="https://www.ebay.com/itm/${encodeURIComponent(data.listingId)}" target="_blank" rel="noopener" style="color:var(--acc);font-weight:700">View on eBay (#${lotEsc(data.listingId)})</a>`);
  } catch (e) {
    status.textContent = `Not published: ${e.message}`;
    btn.disabled = false;
    btn.textContent = 'Publish';
  } finally {
    lotPublishing = false;
  }
}

// Closing the lot screen without publishing keeps the lot as a draft and empties the list on Card Collection
async function lotClose() {
  lotDiscard();
  if (!lotScreenOpen) return;
  lotScreenOpen = false;
  if (lotPublishing || !lotDraft || !lotCards().length) return;
  if (document.getElementById('lot-title')) lotCollect();
  const draft = lotDraft;
  // If the save fails the list stays where it was
  const saved = await draftSave(lotDraftRecord(), document.createElement('button'));
  if (saved && lotDraft === draft && !lotScreenOpen) lotClear();
}
document.getElementById('closebtn')?.addEventListener('click', () => lotClose());
document.getElementById('mwrap')?.addEventListener('click', e => { if (e.target === document.getElementById('mwrap')) lotClose(); });
window.addEventListener('pagehide', () => lotDiscard(true));

// ── "Sold in a lot" note on a sold card's modal ──
async function lotShowSaleInfo(idx) {
  const c = cards[idx];
  if (!c || !c.salePrice) return;
  let lot;
  try {
    const res = await fetch(`${WORKER_URL}/lot-info?itemId=${encodeURIComponent(c.itemId)}`, { headers: { 'X-App-Key': APP_KEY } });
    lot = (await res.json()).lot;
  } catch (e) { return; }
  if (!lot || ctOpenCardIdx !== idx) return;
  const money = n => `$${(n / 100).toFixed(2)}`;
  const rows = lot.cards.filter(x => x.itemId !== c.itemId).map(x => {
    const other = cards.find(k => k.itemId === x.itemId);
    return `<div style="display:flex;gap:8px;padding:6px 0;border-top:1px solid var(--bdr)">
      <span style="flex:1;min-width:0">${lotEsc(other ? lotName(other) : x.itemId)}</span><span>${money(x.netCents)}</span></div>`;
  }).join('');
  const html = `<details style="margin-top:10px;font-size:13px;color:var(--tx2)">
    <summary style="cursor:pointer;font-weight:700;color:var(--acc)">Sold in a lot of ${lot.cards.length} for ${money(lot.netCents)} net</summary>${rows}</details>`;
  const slot = /<!--ct-lot-->[\s\S]*?<!--\/ct-lot-->/;
  _modalMainHtml = _modalMainHtml.replace(slot, () => `<!--ct-lot-->${html}<!--/ct-lot-->`);
  const box = document.getElementById('ct-lot-info');
  if (box) box.innerHTML = `<!--ct-lot-->${html}<!--/ct-lot-->`;
}
