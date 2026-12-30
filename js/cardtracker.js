// ── Card Tracker ──────────────────────────────────────────────────────────────
let ctQuery = '';
let ctSearchActive = true;
let ctSort = 'default';
let ctSortDir = 'desc';
let ctPage = 1;
const CT_PAGE_SIZE = 50;

let ctFilterSold = 'all';        // 'all' | 'exclude' | 'only'
let ctFilterTags = [];           // AND within category
let ctFilterSports = [];         // OR within category
let ctFilterYears = [];          // OR within category
let ctFilterSets = [];           // OR within category
let ctFilterSerial = false;      // checked = only serial-numbered
let ctFilterGraded = false;      // checked = only graded
let ctFilterInHand = false;      // checked = only in-hand
let ctFilterUntagged = false;    // checked = only cards with no tags
let ctFilterListed = 'all';      // 'all' | 'exclude' | 'only' (tagged Listed)
let ctFilterPhoto = 'all';       // 'all' | 'none' (no photo) | 'needscan' (in hand, no scan of yours)
let ctFilterTagsAny = [];        // OR within category (set by the Ready to List shortcut)

// ── Filter shortcuts ── one preset of filters per tile. To add one, add an entry here.
// Fields a shortcut doesn't list stay at their defaults ('all' / off / none).
const CT_SHORTCUTS = [
  { key: 'ready', label: 'Ready to List', sold: 'exclude', inHand: true, listed: 'exclude', tagsAny: ['To Sell', 'PC Bench'] },
  { key: 'pc',    label: 'PC',            inHand: true, tagsAny: ['PC'] },
];
let ctShortcutsOpen = false; // mobile dropdown

function ctShortcutState(sc) {
  return { sold: sc.sold || 'all', inHand: !!sc.inHand, listed: sc.listed || 'all', tagsAny: sc.tagsAny || [] };
}
function ctActiveShortcut() {
  return CT_SHORTCUTS.find(sc => {
    const st = ctShortcutState(sc);
    return ctFilterSold === st.sold && ctFilterInHand === st.inHand && ctFilterListed === st.listed
      && ctFilterTagsAny.length === st.tagsAny.length && st.tagsAny.every(t => ctFilterTagsAny.includes(t));
  }) || null;
}
function ctApplyShortcutFields(st) {
  ctFilterSold = st.sold; ctFilterInHand = st.inHand; ctFilterListed = st.listed; ctFilterTagsAny = st.tagsAny.slice();
}
// Tapping the active shortcut clears it; tapping another replaces it. Other filters are kept.
function ctToggleShortcut(key) {
  const sc = CT_SHORTCUTS.find(x => x.key === key);
  const active = ctActiveShortcut();
  if (!sc || (active && active.key === key)) ctApplyShortcutFields(ctShortcutState({}));
  else ctApplyShortcutFields(ctShortcutState(sc));
  ctShortcutsOpen = false;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}
function ctClearShortcut() {
  ctApplyShortcutFields(ctShortcutState({}));
  ctShortcutsOpen = false;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}
function ctToggleShortcutsMenu() {
  ctShortcutsOpen = !ctShortcutsOpen;
  ctRenderBody();
}
function ctClearTagsAny() {
  ctFilterTagsAny = [];
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}
function ctShortcutTilesHTML(includeClear) {
  const active = ctActiveShortcut();
  const tiles = CT_SHORTCUTS.map(sc =>
    `<button class="schip${active && active.key === sc.key ? ' on' : ''}" onclick="ctToggleShortcut('${sc.key}')" style="padding:10px 8px;font-size:12px">${sc.label}</button>`);
  if (includeClear && active) tiles.push(`<button class="schip" onclick="ctClearShortcut()" style="padding:10px 8px;font-size:12px;color:var(--tx3)">Clear</button>`);
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${tiles.join('')}</div>`;
}
// Mobile bubble: shows the active shortcut's name when one is on.
function ctShortcutsButtonHTML() {
  const active = ctActiveShortcut();
  return `<button class="schip ct-filter-mobile-btn${active || ctShortcutsOpen ? ' on' : ''}" onclick="ctToggleShortcutsMenu()">${active ? active.label : 'Shortcuts'} ${ctShortcutsOpen ? '▴' : '▾'}</button>`;
}
function ctShortcutsDropdownHTML() {
  if (!ctShortcutsOpen) return '';
  return `<div class="ct-filter-mobile-btn" style="margin-top:10px">${ctShortcutTilesHTML(true)}</div>`;
}

function ctOpenSearch(query) {
  ctQuery = query;
  ctSearchActive = true;
  ctPage = 1;
}

function ctSetSort(key) {
  if (ctSort !== key) {
    ctSort = key;
    ctSortDir = 'desc';
  } else if (ctSortDir === 'desc') {
    ctSortDir = 'asc';
  } else {
    ctSort = 'default';
    ctSortDir = 'desc';
  }
  ctPage = 1;
  ctRenderBody();
}

function ctSetPage(p) {
  ctPage = p;
  ctRenderBody();
  document.getElementById('ct-body')?.scrollIntoView({ block: 'start' });
}

let ctScanCache = {}; // itemId -> { front, back } built from the photo index (see ctLoadScanIndex)
let ctTagCache = {};
let ctTagsLoaded = false;
let ctInHandCache = {};
let ctInHandLoaded = false;

const CT_OVERRIDE_FIELD_MAP = {
  Sport: 'sport', Year: 'year', Set: 'set', Variation: 'variation', Version: 'version',
  'Card No': 'cardNo', 'Player Name': 'playerDisplay', 'Serial No': 'serialNo',
  'Qty Manufactured': 'qtyManufactured', 'Purchased From': 'purchasedFrom', Grade: 'grade'
};

let ctTagsLoading = null;
let ctInHandLoading = null;

function ctLoadTags() {
  return ctTagsLoading || (ctTagsLoading = ctFetchTags());
}

async function ctFetchTags() {
  ctTagsLoaded = true;
  try {
    const res = await fetch(`${WORKER_URL}/card-meta-all`);
    ctTagCache = await res.json() || {};
  } catch (e) {
    ctTagCache = {};
  }
  ctRenderBody();
  if (ctOpenCardIdx !== null) ctRenderTags(ctOpenCardIdx);
}

function ctLoadInHand() {
  return ctInHandLoading || (ctInHandLoading = ctFetchInHand());
}

async function ctFetchInHand() {
  ctInHandLoaded = true;
  try {
    const res = await fetch(`${WORKER_URL}/card-meta-inhand-all`);
    ctInHandCache = await res.json() || {};
  } catch (e) {
    ctInHandCache = {};
  }
  ctRenderBody();
  if (ctOpenCardIdx !== null) ctRenderTags(ctOpenCardIdx);
}


// Refresh button: pick up tags and In Hand changes made elsewhere. A failed fetch keeps what's on screen.
async function ctReloadMeta() {
  const get = path => fetch(`${WORKER_URL}${path}`, { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  const [tags, inHand] = await Promise.all([get('/card-meta-all'), get('/card-meta-inhand-all')]);
  if (tags) ctTagCache = tags;
  if (inHand) ctInHandCache = inHand;
  if (section === 'home') ctTagBanner();
  else if (section === 'cardtracker') ctRenderBody();
}

function ctIsInHand(c) {
  if (!c || !c.itemId) return false;
  if (c.salePrice) return false;
  return !!ctInHandCache[c.itemId];
}

function ctTargetPrice(cost, platform) {
  cost = safeNum(cost);
  if (!cost) return null;
  if (platform === 'comc') {
    return cost / (1 - 0.05);
  }
  if (platform === 'paypal') {
    return (cost + 0.49) / (1 - 0.0349);
  }
  if (platform === 'ebay') {
    const highFee = (cost + 0.40) / (1 - 0.1325);
    if (highFee <= 10) {
      return (cost + 0.30) / (1 - 0.1325);
    }
    return highFee;
  }
  return null;
}

// Grade tile in the card modal: the real grade, or a tap-to-pick estimate for ungraded cards.
const CT_EST_GRADES = [['10', '10'], ['9/10', '9/10'], ['9', '9'], ['8/9', '8/9'], ['8', '8'], ['7-', '7 or lower']];
let ctEstCache = {};
let ctEstLoad = null;

function ctLoadEst() {
  if (!ctEstLoad) ctEstLoad = fetch(`${WORKER_URL}/card-est-all`)
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => {
      ctEstCache = { ...d, ...ctEstCache }; // picks made while loading win
      if (ctOpenCardIdx !== null) ctRenderGrade(ctOpenCardIdx);
    })
    .catch(() => { ctEstLoad = null; }); // try again on the next open
}

function ctGradeHtml(idx) {
  const c = cards[idx];
  const tile = (label, body) => `<div class="scard" style="grid-column:1/-1;order:2"><div class="slbl">${label}</div>${body}</div>`;
  const est = ctEstCache[c.itemId] || '';
  if (c.grade) return tile('Grade', `<div class="sval">${c.grade}</div>`);
  if (!c.itemId || (c.salePrice && !est)) return '';
  if (c.salePrice) return tile('Estimated grade', `<div class="sval">${(CT_EST_GRADES.find(g => g[0] === est) || [est, est])[1]}</div>`);
  return tile('Estimated grade', `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${CT_EST_GRADES.map(([v, label]) =>
    `<button onclick="ctSetEst(${idx}, '${v}')" style="flex:1 0 auto;min-width:44px;height:36px;padding:0 10px;border:1px solid ${v === est ? 'var(--acc-bdr)' : 'var(--bdr2)'};border-radius:8px;background:${v === est ? 'var(--acc-bg)' : 'var(--surf2)'};color:${v === est ? 'var(--acc)' : 'var(--tx2)'};font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">${label}</button>`).join('')}</div>`);
}

// Fills the tile, including in the copy of the modal that "Back" restores
function ctRenderGrade(idx) {
  if (!cards[idx]) return;
  const html = ctGradeHtml(idx);
  const box = document.getElementById('ct-grade');
  if (box) box.innerHTML = html;
  _modalMainHtml = _modalMainHtml.replace(/<!--ct-grade-->[\s\S]*?<!--\/ct-grade-->/, () => `<!--ct-grade-->${html}<!--/ct-grade-->`);
}

// Tapping the selected grade again clears it.
async function ctSetEst(idx, value) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  const before = ctEstCache[c.itemId] || '';
  const est = before === value ? '' : value;
  const show = v => {
    ctEstCache[c.itemId] = v;
    if (ctOpenCardIdx !== null && cards[ctOpenCardIdx]?.itemId === c.itemId) ctRenderGrade(ctOpenCardIdx);
  };
  show(est);
  try {
    const r = await fetch(`${WORKER_URL}/card-est`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ itemId: c.itemId, est })
    });
    if (!r.ok) throw new Error(r.status);
  } catch (e) {
    show(before);
    alert("Couldn't save the estimated grade. Try again.");
  }
}

function ctRenderInHand(idx) {
  const box = document.getElementById('ct-inhand');
  const c = cards[idx];
  if (!box || !c || !c.itemId) { if (box) box.innerHTML = ''; return; }
  if (c.salePrice) {
    box.innerHTML = `<div style="font-size:11px;color:var(--tx3);text-align:center;padding:8px 0">Sold — In Hand not applicable</div>`;
    return;
  }
  const isIn = ctIsInHand(c);
  box.innerHTML = `
    <button onclick="ctToggleInHand(${idx})" style="width:100%;height:40px;border:1px solid ${isIn ? 'var(--acc-bdr)' : 'var(--bdr2)'};border-radius:10px;background:${isIn ? 'var(--acc-bg)' : 'var(--surf2)'};color:${isIn ? 'var(--acc)' : 'var(--tx2)'};font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">
      ${isIn ? '✓ In Hand' : 'Mark In Hand'}
    </button>
  `;
}

async function ctToggleInHand(idx) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  const newVal = !ctInHandCache[c.itemId];
  ctInHandCache[c.itemId] = newVal;
  ctRenderInHand(idx);
  try {
    await fetch(`${WORKER_URL}/card-meta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ itemId: c.itemId, inHand: newVal })
    });
  } catch (e) {}
}

function ctGetTags(c) {
  const stored = c.itemId ? (ctTagCache[c.itemId] || []) : [];
  return c.salePrice ? [...new Set([...stored, 'Sold'])] : stored;
}

let ctSoldTagsOpen = {};
function ctRenderTags(idx) {
  ctRenderListing(idx);
  const box = document.getElementById('ct-tags');
  const c = cards[idx];
  if (!box || !c) return;
  const tags = ctGetTags(c);
  if (c.salePrice && !ctSoldTagsOpen[c.itemId]) {
    const n = tags.filter(t => t !== 'Sold').length;
    box.innerHTML = `<button onclick="ctSoldTagsOpen['${(c.itemId||'').replace(/'/g,"\\'")}']=true;ctRenderTags(${idx})" style="background:none;border:none;padding:0;color:var(--acc);font-size:12px;font-weight:600;cursor:pointer;font-family:inherit">Show tags${n ? ` (${n})` : ''}</button>`;
    return;
  }
  box.innerHTML = `
    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">Tags</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:${c.itemId ? '8px' : '0'}">
      ${tags.length ? tags.map(t => t === 'Sold'
        ? `<div style="padding:5px 11px;border-radius:20px;background:var(--acc-bg);color:var(--acc);font-size:11px;font-weight:700">Sold</div>`
        : t === 'Listed'
        ? `<div style="padding:5px 11px;border-radius:20px;background:var(--b3-bg);color:var(--b3-tx);font-size:11px;font-weight:700">Listed</div>`
        : `<div style="display:inline-flex;align-items:center;gap:5px;padding:5px 11px;border-radius:20px;background:var(--surf2);border:1px solid var(--bdr2);color:var(--tx2);font-size:11px;font-weight:700">
             ${t}
             <button onclick="ctRemoveTag(${idx}, '${t.replace(/'/g,"\\'")}')" style="background:none;border:none;color:var(--tx3);font-size:13px;cursor:pointer;padding:0;line-height:1;font-family:inherit">×</button>
           </div>`
      ).join('') : '<div style="font-size:11px;color:var(--tx3)">No tags yet</div>'}
    </div>
    ${c.itemId && isPhone() ? `<button class="pick-open" onclick="ctOpenTagPicker(${idx})">+ Add a tag</button>` : c.itemId ? `
      <div style="display:flex;gap:6px">
        <div style="position:relative;flex:1">
          <input id="ct-tag-input" placeholder="Add a tag..." autocomplete="off" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:12px;font-family:inherit" oninput="ctFilterTagSuggestions(${idx})" onfocus="ctFilterTagSuggestions(${idx})" onkeydown="if(event.key==='Enter'){event.preventDefault();ctAddTag(${idx})}">
          <div id="ct-tag-dropdown" style="display:none;position:absolute;top:100%;left:0;right:0;margin-top:4px;background:var(--surf2);border:1px solid var(--bdr2);border-radius:8px;max-height:160px;overflow-y:auto;z-index:60;box-shadow:var(--shadow-lg)"></div>
        </div>
        <button onclick="ctAddTag(${idx})" style="padding:8px 14px;border:1px solid var(--acc-bdr);border-radius:8px;background:var(--acc-bg);color:var(--acc);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;flex-shrink:0">Add</button>
      </div>
    ` : ''}
  `;
}

function ctAllTags() {
  const set = new Set();
  Object.values(ctTagCache).forEach(tags => (tags || []).forEach(t => set.add(t)));
  return [...set].sort((a, b) => a.localeCompare(b));
}

function ctHideTagDropdown() {
  const dd = document.getElementById('ct-tag-dropdown');
  if (dd) { dd.style.display = 'none'; dd.innerHTML = ''; }
}

function ctFilterTagSuggestions(idx) {
  const input = document.getElementById('ct-tag-input');
  const dd = document.getElementById('ct-tag-dropdown');
  const c = cards[idx];
  if (!input || !dd || !c) return;
  const raw = input.value.trim();
  const val = raw.toLowerCase();

  const already = new Set((ctTagCache[c.itemId] || []).map(t => t.toLowerCase()));
  const available = ctAllTags().filter(t => !already.has(t.toLowerCase()));
  const matches = val ? available.filter(t => foldText(t).includes(foldText(val))) : available;
  const exactExists = available.some(t => t.toLowerCase() === val);

  let html = matches.map(t => `
    <div onclick="ctSelectTagSuggestion(${idx}, '${t.replace(/'/g,"\\'")}')" style="padding:8px 10px;cursor:pointer;font-size:12px;color:var(--tx)">${t}</div>
  `).join('');

  if (val && !exactExists) {
    html += `<div onclick="ctSelectTagSuggestion(${idx}, '${raw.replace(/'/g,"\\'")}')" style="padding:8px 10px;cursor:pointer;font-size:12px;color:var(--acc);border-top:${matches.length ? '1px solid var(--bdr)' : 'none'}">+ Create "${raw}"</div>`;
  }

  if (!html) { ctHideTagDropdown(); return; }
  dd.innerHTML = html;
  dd.style.display = 'block';
}

function ctSelectTagSuggestion(idx, tag) {
  const input = document.getElementById('ct-tag-input');
  if (input) input.value = tag;
  ctHideTagDropdown();
  ctAddTag(idx);
}

function ctOpenTagPicker(idx) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  openPicker({
    title: 'Tags',
    allowCreate: true,
    options: () => ctAllTags().filter(t => t !== 'Sold'),
    selected: () => (ctTagCache[c.itemId] || []).filter(t => t !== 'Sold'),
    toggle: t => (ctTagCache[c.itemId] || []).includes(t) ? ctRemoveTag(idx, t) : ctAddTag(idx, t)
  });
}

// Saves run one at a time, so quick taps in the picker can't land out of order.
let ctTagSaveChain = Promise.resolve();
function ctSaveTags(itemId, tags) {
  ctTagSaveChain = ctTagSaveChain.then(() => fetch(`${WORKER_URL}/card-meta`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
    body: JSON.stringify({ itemId, tags })
  })).catch(() => {});
  return ctTagSaveChain;
}

async function ctAddTag(idx, picked) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  const input = document.getElementById('ct-tag-input');
  const val = (picked ?? input?.value ?? '').trim();
  if (!val) return;
  const current = ctTagCache[c.itemId] || [];
  if (current.some(t => t.toLowerCase() === val.toLowerCase())) {
    if (input) input.value = '';
    ctHideTagDropdown();
    return;
  }
  const updated = [...current, val];
  ctTagCache[c.itemId] = updated;
  ctRenderTags(idx);
  await ctSaveTags(c.itemId, updated);
}

async function ctRemoveTag(idx, tag) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  const current = ctTagCache[c.itemId] || [];
  const updated = current.filter(t => t !== tag);
  ctTagCache[c.itemId] = updated;
  ctRenderTags(idx);
  await ctSaveTags(c.itemId, updated);
}

// ── Photo index ── one list of every card's front/back Drive photo, kept on this device.
// Thumbnails come straight from it (no per-page lookups). On app open we ask the worker for
// the index version and only re-download when it changed (Settings → Refresh all photos,
// or ⋮ → Refresh Scans on a card).
const CT_SCAN_INDEX_LS = 'ctScanIndex';
let ctScanIndex = null;          // { version, map: { itemId: [frontId, backId, fromComc] } }
let ctScanIndexChecked = false;  // version checked with the worker this session

function ctScanFromEntry(entry) {
  const side = id => id ? {
    id,
    link: `https://drive.google.com/file/d/${id}/view`,
    thumb: `https://drive.google.com/thumbnail?id=${id}&sz=w800`,
    thumbSm: `https://drive.google.com/thumbnail?id=${id}&sz=w200`
  } : null;
  return entry ? { front: side(entry[0]), back: side(entry[1]), comc: !!entry[2] } : null;
}

function ctApplyScanIndex(index) {
  ctScanIndex = index && index.map ? index : { version: null, map: {} };
  ctScanCache = {};
  for (const [id, entry] of Object.entries(ctScanIndex.map)) ctScanCache[id] = ctScanFromEntry(entry);
}

function ctSaveScanIndexLocal() {
  try { localStorage.setItem(CT_SCAN_INDEX_LS, JSON.stringify(ctScanIndex)); } catch (e) {}
}

function ctHydrateScanIndex() {
  if (ctScanIndex) return;
  let local = null;
  try { local = JSON.parse(localStorage.getItem(CT_SCAN_INDEX_LS) || 'null'); } catch (e) {}
  ctApplyScanIndex(local);
}

// Downloads the index only when the worker has a newer version than this device.
async function ctLoadScanIndex(force) {
  ctHydrateScanIndex();
  if (ctScanIndexChecked && !force) return;
  ctScanIndexChecked = true;
  try {
    const vRes = await fetch(`${WORKER_URL}/scan-index-version`);
    let { version } = await vRes.json();
    if (!version) {
      // No index on the worker yet (first run) — build it once automatically.
      const ids = (typeof cards !== 'undefined' ? cards : []).map(c => c.itemId).filter(Boolean);
      if (!ids.length) { ctScanIndexChecked = false; return; } // cards not loaded yet; retry on next render
      const rb = await fetch(`${WORKER_URL}/scan-index-rebuild`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify({ itemIds: ids })
      });
      const rbData = await rb.json();
      if (!rb.ok || !rbData.ok) throw new Error(rbData.error || `HTTP ${rb.status}`);
      version = rbData.version;
    }
    if (version === ctScanIndex.version && !force) return;
    const res = await fetch(`${WORKER_URL}/scan-index`);
    const index = await res.json();
    ctApplyScanIndex(index);
    ctSaveScanIndexLocal();
    if (typeof section !== 'undefined' && section === 'cardtracker') ctRenderBody();
  } catch (e) {
    ctScanIndexChecked = false; // try again next time
  }
}

const ctPrefetched = new Set(); // thumbnail URLs already requested this session
let ctPrefetchTimer = null;
function ctPrefetchThumbs(list) {
  clearTimeout(ctPrefetchTimer);
  // Short delay so the current page's own thumbnails get the network first.
  ctPrefetchTimer = setTimeout(() => {
    for (const c of list) {
      const scan = c && c.itemId ? ctScanCache[c.itemId] : null;
      const src = scan?.front?.thumbSm || scan?.front?.thumb;
      if (!src || ctPrefetched.has(src)) continue;
      ctPrefetched.add(src);
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    }
  }, 400);
}

// Kept for callers; thumbnails no longer need per-page lookups.
function ctFetchScansForPage() {
  ctLoadScanIndex(false);
}

function ctThumbHTML(itemId) {
  const scan = itemId ? ctScanCache[itemId] : null;
  const src = scan?.front?.thumbSm || scan?.front?.thumb;
  if (src) {
    return `<img src="${src}" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--bdr2);flex-shrink:0" loading="lazy">`;
  }
  return `<div style="width:64px;height:64px;border-radius:8px;background:var(--surf2);border:1px solid var(--bdr);flex-shrink:0"></div>`;
}
let ctViewMode = 'list';

function ctSetViewMode(mode) {
  ctViewMode = mode;
  ctRenderBody();
}

// ── Name list ── added from the card modal, shown above the collection, dragged into scan
// order, then copied as one file name per line for the Keyboard Maestro rename
// (tools/rename-scans.js). Kept in localStorage until cleared.
let ctNameList = []; // item IDs, in file order
try { ctNameList = JSON.parse(localStorage.getItem('ct-name-list')) || []; } catch (e) {}

function ctSaveNameList() {
  try { localStorage.setItem('ct-name-list', JSON.stringify(ctNameList)); } catch (e) {}
}
// Card name + Item ID (the app finds scans by the ID). "/" stays; the rename script makes Finder show it.
function ctScanFileName(c) {
  return `${(c.fullCard || c.playerDisplay || '').replace(/[\\:]/g, '')} ${c.itemId}`.replace(/\s+/g, ' ').trim();
}
function ctAddToNameList(idx, btn) {
  const c = cards[idx];
  if (!c || !c.itemId) return;
  if (!ctNameList.includes(c.itemId)) {
    ctNameList.push(c.itemId);
    ctSaveNameList();
    ctRenderNameBar();
  }
  btn.textContent = 'In Name List ✓';
  // Naming a scan means the card is here, so mark it In Hand too
  if (!c.salePrice && !ctInHandCache[c.itemId]) ctToggleInHand(idx);
}
function ctRemoveFromNameList(itemId) {
  ctNameList = ctNameList.filter(id => id !== itemId);
  ctSaveNameList();
  ctRenderNameBar();
}
function ctClearNameList() {
  ctNameList = [];
  ctSaveNameList();
  ctRenderNameBar();
}
function ctNameListCards() {
  return ctNameList.map(id => cards.find(c => c.itemId === id)).filter(Boolean);
}
function ctCopyNameList(btn) {
  const text = ctNameListCards().map(ctScanFileName).join('\n');
  if (!text) return;
  navigator.clipboard.writeText(text).then(() => { btn.textContent = 'Copied!'; })
    .catch(() => { btn.textContent = 'Copy failed'; });
}
function ctNameBarHTML() {
  const list = ctNameListCards();
  if (!list.length) return '';
  const btn = 'padding:8px 14px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit';
  return `
    <div style="background:var(--surf);border:1px solid var(--acc-bdr);border-radius:10px;padding:10px;margin-top:10px">
      <div style="display:flex;align-items:center;gap:6px">
        <div style="flex:1;font-size:12px;color:var(--tx2);font-weight:700">Name List (${list.length})</div>
        <button style="${btn};border-color:var(--acc-bdr);background:var(--acc-bg);color:var(--acc)" onclick="ctCopyNameList(this)">Copy names</button>
        <button style="${btn}" onclick="ctClearNameList()">Clear</button>
      </div>
      <ol id="ct-name-items" style="margin:8px 0 0;padding-left:22px;max-height:35vh;overflow-y:auto;font-size:12px;color:var(--tx)">${list.map(c => `
        <li data-id="${c.itemId}" style="border-top:1px solid var(--bdr)">
          <div style="display:flex;align-items:center;gap:6px">
            <span onpointerdown="ctNameDragStart(event)" title="Drag to reorder" style="touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab;padding:8px 10px;font-size:18px;color:var(--tx3)">≡</span>
            <span style="flex:1;min-width:0;padding:4px 0">${ctScanFileName(c)}</span>
            <button onclick="ctRemoveFromNameList('${c.itemId}')" aria-label="Remove" style="background:none;border:none;color:var(--tx3);font-size:18px;cursor:pointer;padding:6px 8px">×</button>
          </div>
        </li>`).join('')}
      </ol>
    </div>`;
}
function ctRenderNameBar() {
  const box = document.getElementById('ct-name-bar');
  if (box) box.innerHTML = ctNameBarHTML();
}
// Pointer events so dragging works with a mouse and with a finger
function ctNameDragStart(e) {
  e.preventDefault();
  const item = e.currentTarget.closest('li');
  const list = item.parentNode;
  item.style.background = 'var(--acc-bg)';
  const move = ev => {
    const box = list.getBoundingClientRect();
    if (ev.clientY < box.top + 24) list.scrollTop -= 8;
    else if (ev.clientY > box.bottom - 24) list.scrollTop += 8;
    const next = [...list.children].filter(x => x !== item).find(x => {
      const r = x.getBoundingClientRect();
      return ev.clientY < r.top + r.height / 2;
    }) || null;
    if (next !== item.nextElementSibling) list.insertBefore(item, next);
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    const shown = [...list.children].map(x => x.dataset.id);
    ctNameList = [...shown, ...ctNameList.filter(id => !shown.includes(id))];
    ctSaveNameList();
    ctRenderNameBar();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function ctViewToggleHTML() {
  return `
    <div style="display:flex;gap:6px">
      <button class="schip${ctViewMode==='list'?' on':''}" onclick="ctSetViewMode('list')">List</button>
      <button class="schip${ctViewMode==='card'?' on':''}" onclick="ctSetViewMode('card')">Card</button>
    </div>
  `;
}

function ctFiltersActiveCount() {
  let n = 0;
  if (ctFilterSold !== 'all') n++;
  if (ctFilterInHand) n++;
  if (ctFilterUntagged) n++;
  if (ctFilterListed !== 'all') n++;
  if (ctFilterSerial) n++;
  if (ctFilterGraded) n++;
  if (ctFilterTags.length) n++;
  if (ctFilterTagsAny.length) n++;
  if (ctFilterPhoto !== 'all') n++;
  if (ctFilterSports.length) n++;
  if (ctFilterYears.length) n++;
  if (ctFilterSets.length) n++;
  return n;
}

function ctFilterButtonHTML() {
  const n = ctFiltersActiveCount();
  return `<button class="schip ct-filter-mobile-btn${n ? ' on' : ''}" onclick="ctOpenFilters()">Filters${n ? ` (${n})` : ''}</button>`;
}

function ctFilterPanelHTML(scope) {
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <div class="mname" style="font-size:18px;margin-bottom:0">Filters</div>
      <button onclick="ctResetFilters()" style="padding:6px 12px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx2);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">Reset</button>
    </div>

    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">Shortcuts</div>
    <div style="margin-bottom:${ctFilterTagsAny.length ? '8px' : '20px'}">${ctShortcutTilesHTML(false)}</div>
    ${ctFilterTagsAny.length ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:var(--tx2);margin-bottom:20px"><span>Tagged any of: ${ctFilterTagsAny.join(', ')}</span><button onclick="ctClearTagsAny()" style="background:none;border:none;color:var(--tx3);font-size:16px;cursor:pointer;padding:0 4px">×</button></div>` : ''}

    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">Sold</div>
    <div style="display:flex;gap:6px;margin-bottom:20px">
      <button class="schip${ctFilterSold==='all'?' on':''}" onclick="ctSetFilterSold('all')" style="flex:1;padding:8px;font-size:11px">All</button>
      <button class="schip${ctFilterSold==='exclude'?' on':''}" onclick="ctSetFilterSold('exclude')" style="flex:1;padding:8px;font-size:11px">Exclude Sold</button>
      <button class="schip${ctFilterSold==='only'?' on':''}" onclick="ctSetFilterSold('only')" style="flex:1;padding:8px;font-size:11px">Sold Only</button>
    </div>

    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">In Hand / eBay</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:20px">
      <button class="schip${ctFilterListed==='all'?' on':''}" onclick="ctSetFilterListed('all')" style="padding:8px;font-size:11px">All</button>
      <button class="schip${ctFilterInHand?' on':''}" onclick="ctToggleFilterInHand()" style="padding:8px;font-size:11px">In Hand Only</button>
      <button class="schip${ctFilterListed==='exclude'?' on':''}" onclick="ctSetFilterListed('exclude')" style="padding:8px;font-size:11px">Exclude eBay Listings</button>
      <button class="schip${ctFilterListed==='only'?' on':''}" onclick="ctSetFilterListed('only')" style="padding:8px;font-size:11px">eBay Listings Only</button>
    </div>

    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">Photo</div>
    <div style="display:flex;gap:6px;margin-bottom:20px">
      <button class="schip${ctFilterPhoto==='all'?' on':''}" onclick="ctSetFilterPhoto('all')" style="flex:1;padding:8px;font-size:11px">All</button>
      <button class="schip${ctFilterPhoto==='none'?' on':''}" onclick="ctSetFilterPhoto('none')" style="flex:1;padding:8px;font-size:11px">No Photo</button>
      <button class="schip${ctFilterPhoto==='needscan'?' on':''}" onclick="ctSetFilterPhoto('needscan')" style="flex:1;padding:8px;font-size:11px">In Hand · Needs Scan</button>
    </div>

    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">Card Attributes</div>
    <label style="display:flex;align-items:center;gap:10px;padding:10px 0;cursor:pointer;border-bottom:1px solid var(--bdr)">
      <input type="checkbox" ${ctFilterSerial ? 'checked' : ''} onchange="ctToggleFilterSerial()" style="width:18px;height:18px;accent-color:var(--acc)">
      <span style="font-size:14px;color:var(--tx)">Serial Numbered</span>
    </label>
    <label style="display:flex;align-items:center;gap:10px;padding:10px 0;cursor:pointer">
      <input type="checkbox" ${ctFilterGraded ? 'checked' : ''} onchange="ctToggleFilterGraded()" style="width:18px;height:18px;accent-color:var(--acc)">
      <span style="font-size:14px;color:var(--tx)">Graded</span>
    </label>
    <label style="display:flex;align-items:center;gap:10px;padding:10px 0;cursor:pointer;border-top:1px solid var(--bdr)">
      <input type="checkbox" ${ctFilterUntagged ? 'checked' : ''} onchange="ctToggleFilterUntagged()" style="width:18px;height:18px;accent-color:var(--acc)">
      <span style="font-size:14px;color:var(--tx)">No Tags</span>
    </label>

    ${ctPickerHTML('tags', scope)}
    ${ctPickerHTML('sports', scope)}
    ${ctPickerHTML('years', scope)}
    ${ctPickerHTML('sets', scope)}
  `;
}

function ctRenderFilterContent() {
  const sheetBox = document.getElementById('ct-filter-content');
  if (sheetBox) sheetBox.innerHTML = ctFilterPanelHTML('sheet');
  const sidebarBox = document.getElementById('ct-filter-sidebar-content');
  if (sidebarBox) sidebarBox.innerHTML = ctFilterPanelHTML('sidebar');
}

function ctOpenFilters() {
  ctRenderFilterContent();
  document.getElementById('ct-filter-wrap').classList.add('on');
}

function ctCloseFilters() {
  document.getElementById('ct-filter-wrap').classList.remove('on');
}

function ctResetFilters() {
  ctFilterSold = 'all';
  ctFilterInHand = false;
  ctFilterUntagged = false;
  ctFilterListed = 'all';
  ctFilterSerial = false;
  ctFilterGraded = false;
  ctFilterTags = [];
  ctFilterTagsAny = [];
  ctFilterPhoto = 'all';
  ctFilterSports = [];
  ctFilterYears = [];
  ctFilterSets = [];
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctToggleFilterUntagged() {
  ctFilterUntagged = !ctFilterUntagged;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

// Home page alert: cards you have in hand that haven't been tagged yet
const ctNeedsTags = c => ctIsInHand(c) && !ctGetTags(c).length;

function ctTagBanner() {
  const box = document.getElementById('tags-banner');
  if (!box) return;
  // No tags at all means they haven't loaded, so show nothing rather than a wrong count
  const n = Object.keys(ctTagCache).length ? cards.filter(ctNeedsTags).length : 0;
  box.innerHTML = n ? `<button class="intake-banner" onclick="ctOpenUntagged()"><span>${n} card${n === 1 ? ' in hand has' : 's in hand have'} no tags</span><span class="intake-banner-go">Open ›</span></button>` : '';
}

function ctOpenUntagged() {
  ctResetFilters();
  ctFilterInHand = true;
  ctFilterUntagged = true;
  ctOpenSearch('');
  setSection('cardtracker');
}

function ctToggleFilterInHand() {
  ctFilterInHand = !ctFilterInHand;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctSetFilterListed(val) {
  ctFilterListed = val;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctSetFilterPhoto(val) {
  ctFilterPhoto = val;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctSetFilterSold(val) {
  ctFilterSold = val;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctToggleFilterSerial() {
  ctFilterSerial = !ctFilterSerial;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctToggleFilterGraded() {
  ctFilterGraded = !ctFilterGraded;
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctDistinctValues(field) {
  const set = new Set();
  cards.forEach(c => { if (c[field]) set.add(String(c[field])); });
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

const CT_FILTER_PICKERS = {
  sports: { label: 'Sport', getOptions: () => ctDistinctValues('sport'), getSelected: () => ctFilterSports, setSelected: arr => ctFilterSports = arr },
  tags:   { label: 'Tags',  getOptions: () => ctAllTags(),               getSelected: () => ctFilterTags,   setSelected: arr => ctFilterTags = arr },
  years:  { label: 'Year',  getOptions: () => ctDistinctValues('year'),  getSelected: () => ctFilterYears,  setSelected: arr => ctFilterYears = arr },
  sets:   { label: 'Set',   getOptions: () => ctDistinctValues('set'),  getSelected: () => ctFilterSets,   setSelected: arr => ctFilterSets = arr }
};

function ctPickerToggle(key, value) {
  const p = CT_FILTER_PICKERS[key];
  const current = p.getSelected();
  p.setSelected(current.includes(value) ? current.filter(v => v !== value) : [...current, value]);
  ctPage = 1;
  ctRenderFilterContent();
  ctRenderBody();
}

function ctPickerSelect(key, value) {
  ctPickerToggle(key, value);
}

function ctOpenFilterPicker(key) {
  const p = CT_FILTER_PICKERS[key];
  openPicker({
    title: p.label,
    options: p.getOptions,
    selected: p.getSelected,
    toggle: v => ctPickerToggle(key, v)
  });
}

function ctPickerFilterSuggestions(key, scope) {
  const input = document.getElementById(`ct-picker-input-${scope}-${key}`);
  const dd = document.getElementById(`ct-picker-dropdown-${scope}-${key}`);
  if (!input || !dd) return;
  const p = CT_FILTER_PICKERS[key];
  const val = input.value.trim().toLowerCase();
  const selected = p.getSelected();
  const available = p.getOptions().filter(v => !selected.includes(v));
  const matches = val ? available.filter(v => foldText(v).includes(foldText(val))) : available;

  if (!matches.length) {
    dd.style.display = 'none';
    dd.innerHTML = '';
    return;
  }
  dd.innerHTML = matches.map(v => `
    <div onclick="ctPickerToggle('${key}', '${v.replace(/'/g,"\\'")}')" style="padding:8px 10px;cursor:pointer;font-size:12px;color:var(--tx)">${v}</div>
  `).join('');
  dd.style.display = 'block';
}

function ctPickerHTML(key, scope) {
  const p = CT_FILTER_PICKERS[key];
  const selected = p.getSelected();
  return `
    <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin:20px 0 8px">${p.label}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:${selected.length ? '10px' : '0'}">
      ${selected.map(v => `
        <div style="display:inline-flex;align-items:center;gap:5px;padding:5px 11px;border-radius:20px;background:var(--acc-bg);border:1px solid var(--acc-bdr);color:var(--acc);font-size:11px;font-weight:700">
          ${v}
          <button onclick="ctPickerToggle('${key}', '${v.replace(/'/g,"\\'")}')" style="background:none;border:none;color:var(--acc);font-size:13px;cursor:pointer;padding:0;line-height:1;font-family:inherit">×</button>
        </div>
      `).join('')}
    </div>
    ${isPhone() ? `<button class="pick-open" onclick="ctOpenFilterPicker('${key}')">Choose ${p.label.toLowerCase()}…</button>` : `<div style="position:relative">
      <input id="ct-picker-input-${scope}-${key}" placeholder="Search ${p.label.toLowerCase()}..." autocomplete="off" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:12px;font-family:inherit" oninput="ctPickerFilterSuggestions('${key}','${scope}')" onfocus="ctPickerFilterSuggestions('${key}','${scope}')">
      <div id="ct-picker-dropdown-${scope}-${key}" style="display:none;position:absolute;top:100%;left:0;right:0;margin-top:4px;background:var(--surf2);border:1px solid var(--bdr2);border-radius:8px;max-height:160px;overflow-y:auto;z-index:60;box-shadow:var(--shadow-lg)"></div>
    </div>`}
  `;
}

// What you actually took back on a sold card: sale price minus tax, fees and shipping (= net profit + cost).
// One number everywhere: row tiles, card tiles, the "Sale Price" sort and the card modal's Sale price tile
// (and the breakdown's "Net proceeds" row). c.salePrice itself is the gross amount the buyer paid.
function ctSaleProceeds(c) {
  return safeNum(c.netProfit, true) + safeNum(c.purchasePrice);
}

function ctDateLine(c) {
  const pDate = fmtShortDate(c.datePurchased);
  const sDate = c.salePrice ? fmtShortDate(c.transactionDate) : null;
  return [
    c.itemId ? 'ID: ' + c.itemId : 'No item ID',
    pDate !== '—' ? 'Purchased ' + pDate : null,
    sDate && sDate !== '—' ? 'Sold ' + sDate : null
  ].filter(Boolean).join(' · ');
}

function ctListRowHTML(c) {
  const dateLine = ctDateLine(c);
  const inHand = ctIsInHand(c);
  const listed = ctGetTags(c).includes('Listed');
  // Sold cards: custom tags hidden (still saved, visible in the card modal via Show tags)
  const tags = c.salePrice ? [] : ctGetTags(c).filter(t => t !== 'Sold' && t !== 'Listed');
  return `
    <div class="cs-row" onclick="ctOpenCard(${cards.indexOf(c)})">
      <div class="cs-row-top">
        ${ctThumbHTML(c.itemId)}
        <div class="recent-info">
          <div style="font-size:16px;font-weight:700">${c.fullCard || '—'}</div>
          <div style="font-size:14px;color:var(--tx2);font-weight:500;margin-top:3px">${dateLine}</div>
        </div>
      </div>
      <div class="cs-row-prices">
        <div style="text-align:right">
          <div style="font-size:12px;color:var(--tx3);font-weight:600">Purchase Price</div>
          <div style="font-size:16px;color:var(--tx);font-weight:700">$${safeNum(c.purchasePrice).toFixed(2)}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:12px;color:var(--tx3);font-weight:600">Sale Price</div>
          <div style="font-size:16px;color:var(--tx);font-weight:700">${c.salePrice ? '$' + ctSaleProceeds(c).toFixed(2) : 'Not sold'}</div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
          <div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px">
            ${inHand ? '<span class="badge b5">In Hand</span>' : ''}
            ${listed ? '<span class="badge b3">Listed</span>' : ''}
            ${c.salePrice ? '<span class="badge" style="background:rgba(248,113,113,.15);color:var(--dn)">Sold</span>' : ''}
          </div>
          ${tags.length ? `<div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px">${tags.map(t => `<span style="padding:2px 8px;border-radius:20px;background:var(--surf2);border:1px solid var(--bdr2);color:var(--tx2);font-size:10px;font-weight:600">${t}</span>`).join('')}</div>` : ''}
        </div>
      </div>
    </div>`;
}

function ctCardBoxHTML(c) {
  const dateLine = ctDateLine(c);
  const scan = c.itemId ? ctScanCache[c.itemId] : null;
  const src = scan?.front?.thumbSm || scan?.front?.thumb;
  return `
    <div style="cursor:pointer;border:1px solid var(--bdr);border-radius:12px;overflow:hidden;background:var(--surf)" onclick="ctOpenCard(${cards.indexOf(c)})">
      ${src
        ? `<img src="${src}" style="width:100%;aspect-ratio:2.5/3.5;object-fit:cover;display:block;border-radius:6px" loading="lazy">`
        : `<div style="width:100%;aspect-ratio:2.5/3.5;background:var(--surf2);border-radius:6px"></div>`
      }
      <div style="padding:7px">
        <div style="font-size:11px;font-weight:700;line-height:1.25">${c.fullCard || '—'}</div>
        <div style="font-size:9px;color:var(--tx2);font-weight:500;margin-top:3px">${dateLine}</div>
        <div style="display:flex;justify-content:space-between;margin-top:6px;gap:6px">
          <div>
            <div style="font-size:8px;color:var(--tx3);font-weight:600">Purchase</div>
            <div style="font-size:11px;color:var(--tx);font-weight:700">$${safeNum(c.purchasePrice).toFixed(2)}</div>
          </div>
          <div style="text-align:right">
            <div style="font-size:8px;color:var(--tx3);font-weight:600">Sale</div>
            <div style="font-size:11px;color:var(--tx);font-weight:700">${c.salePrice ? '$' + ctSaleProceeds(c).toFixed(2) : 'Not sold'}</div>
          </div>
        </div>
      </div>
    </div>`;
}

function ctPaginationHTML(page, totalPages) {
  if (totalPages <= 1) return '';
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0;gap:8px">
      <button onclick="ctSetPage(${page - 1})" ${page <= 1 ? 'disabled' : ''} style="padding:8px 16px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;opacity:${page <= 1 ? '0.4' : '1'}">← Prev</button>
      <div style="font-size:12px;color:var(--tx3)">Page ${page} of ${totalPages}</div>
      <button onclick="ctSetPage(${page + 1})" ${page >= totalPages ? 'disabled' : ''} style="padding:8px 16px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;opacity:${page >= totalPages ? '0.4' : '1'}">Next →</button>
    </div>
  `;
}

const CT_SORT_OPTS = [
  { k: 'purchaseDate', l: 'Purchase Date' },
  { k: 'saleDate', l: 'Sale Date' },
  { k: 'purchasePrice', l: 'Purchase Price' },
  { k: 'salePrice', l: 'Sale Price' }
];

function ctSortMatches(matches) {
  if (ctSort === 'default') return matches;
  const arr = matches.slice();
  const dir = ctSortDir === 'asc' ? 1 : -1;
  if (ctSort === 'purchaseDate') arr.sort((a, b) => dir * (new Date(a.datePurchased || 0) - new Date(b.datePurchased || 0)));
  else if (ctSort === 'saleDate') arr.sort((a, b) => dir * (new Date(a.transactionDate || 0) - new Date(b.transactionDate || 0)));
  else if (ctSort === 'purchasePrice') arr.sort((a, b) => dir * (safeNum(a.purchasePrice) - safeNum(b.purchasePrice)));
  else if (ctSort === 'salePrice') {
    // Sort by the number the tiles show (what you took back); unsold cards count as 0
    const proceeds = c => c.salePrice ? ctSaleProceeds(c) : 0;
    arr.sort((a, b) => dir * (proceeds(a) - proceeds(b)));
  }
  return arr;
}

function ctParseQueryGroups(q) {
  const groups = [];
  const groupRe = /\(([^)]*)\)/g;
  let m;
  while ((m = groupRe.exec(q)) !== null) {
    const terms = m[1].split(',').map(s => foldText(s.trim())).filter(Boolean);
    if (terms.length) groups.push(terms);
  }
  const remaining = q.replace(groupRe, ' ');
  remaining.split(/\s+/).map(s => foldText(s.trim())).filter(Boolean).forEach(s => groups.push([s]));
  return groups;
}

function ctMatches(c, q) {
  const hay = foldText([c.playerDisplay, c.fullCard, c.itemId, c.serialNo, c.sport, c.year, c.set, c.variation, c.version, c.cardNo, c.grade]
    .filter(Boolean).join(' '));
  const groups = ctParseQueryGroups(q);
  if (!groups.length) return true;
  return groups.every(orGroup => orGroup.some(term => hay.includes(term)));
}

function ctFilterCategoryMatch(c) {
  if (ctFilterSold === 'exclude' && c.salePrice) return false;
  if (ctFilterSold === 'only' && !c.salePrice) return false;

  if (ctFilterSerial && !c.serialNo) return false;
  if (ctFilterGraded && !c.grade) return false;
  if (ctFilterInHand && !ctIsInHand(c)) return false;
  if (ctFilterUntagged && ctGetTags(c).length) return false;
  if (ctFilterListed === 'exclude' && ctGetTags(c).includes('Listed')) return false;
  if (ctFilterListed === 'only' && !ctGetTags(c).includes('Listed')) return false;

  if (ctFilterPhoto !== 'all') {
    const scan = c.itemId ? ctScanCache[c.itemId] : null;
    const hasPhoto = !!(scan && (scan.front || scan.back));
    const hasOwnScan = hasPhoto && !scan.comc;
    if (ctFilterPhoto === 'none' && hasPhoto) return false;
    // In hand but no scan of yours yet (COMC image or no photo at all).
    if (ctFilterPhoto === 'needscan' && (hasOwnScan || !ctIsInHand(c))) return false;
  }

  if (ctFilterSports.length && !ctFilterSports.includes(c.sport)) return false;
  if (ctFilterYears.length && !ctFilterYears.includes(String(c.year))) return false;
  if (ctFilterSets.length && !ctFilterSets.includes(c.set)) return false;

  if (ctFilterTags.length) {
    const cardTags = ctGetTags(c);
    if (!ctFilterTags.every(t => cardTags.includes(t))) return false;
  }
  if (ctFilterTagsAny.length) {
    const cardTags = ctGetTags(c);
    if (!ctFilterTagsAny.some(t => cardTags.includes(t))) return false;
  }

  return true;
}
function ctCopyId(id, btn) {
  if (!id) return;
  navigator.clipboard.writeText(id).then(() => {
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = orig; }, 1200);
    }
  }).catch(()=>{});
}

// Copies the card's full name (same text as the modal title), e.g. for a Card Ladder search.
function ctCopyName(idx, btn) {
  const c = cards[idx];
  if (!c) return;
  ctCopyId(c.fullCard || c.playerDisplay || '', btn);
}

// Opens a URL outside the app. On an iPhone/iPad Home Screen web app, links normally open
// in iOS's in-app viewer (separate login, can't hand off to apps), so use the x-safari-
// scheme to open real Safari instead. Everywhere else, a normal new tab.
function ctIsIOSHomeScreenApp() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const standalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  return isIOS && standalone;
}

// tabName: reuse one tab per site (e.g. 'cardladder') instead of opening a new one each time.
// Browsers only reuse a tab this app opened and that's still open; otherwise a new tab opens.
// (From the iPhone Home Screen app, Safari always opens a new tab — iOS doesn't allow targeting one.)
function ctOpenExternal(url, tabName, keepIfOpen) {
  if (ctIsIOSHomeScreenApp() && /^https:\/\//.test(url)) {
    window.location.href = 'x-safari-' + url;
  } else {
    if (tabName && keepIfOpen) {
      // Look up the named tab without navigating it. If it already exists (cross-origin, so reading its
      // location throws) just bring it forward; if it was just created (blank), load the URL into it.
      const w = window.open('', tabName);
      let fresh = false;
      try { fresh = !w || w.location.href === 'about:blank'; } catch (e) { fresh = false; }
      if (fresh && w) w.location.href = url;
      else if (!w) window.open(url, tabName);
      if (w) { try { w.focus(); } catch (e) {} }
      return;
    }
    const w = window.open(url, tabName || '_blank');
    if (w && tabName) { try { w.focus(); } catch (e) {} }
  }
}

// The card's search name: shown above the search buttons, changed with Edit Card Name.
function ctSearchInfo(idx) {
  const c = cards[idx];
  if (!c) return null;
  const full = c.fullCard || c.playerDisplay || '';
  const auto = seAutoName(full, { sport: c.sport, year: c.year, set: c.set, variation: c.variation, version: c.version, number: c.cardNo, name: c.playerDisplay, grade: c.grade });
  const key = 'card:' + (c.itemId || idx);
  return { full, auto, key, name: seName(key, auto), playerHint: c.playerDisplay || '' };
}

function ctSearchOn(idx, platform) {
  const info = ctSearchInfo(idx);
  if (info) seSearch(platform, info.name);
}

function ctEditSearchName(idx) {
  const info = ctSearchInfo(idx);
  if (!info) return;
  seEditName({ ...info, done: name => {
    const el = document.getElementById('ct-searchname');
    if (el) el.textContent = name;
    const html = `<!--ct-sn-->${ctEsc(name)}<!--/ct-sn-->`;
    _modalMainHtml = _modalMainHtml.replace(/<!--ct-sn-->[\s\S]*?<!--\/ct-sn-->/, () => html);
  } });
}

const ctEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function ctToggleMenu(e) {
  e.stopPropagation();
  const menu = document.getElementById('ct-menu');
  if (!menu) return;
  const opening = !menu.classList.contains('on');
  menu.classList.toggle('on', opening);
  if (opening) {
    setTimeout(() => {
      document.addEventListener('click', function closeMenu() {
        const m = document.getElementById('ct-menu');
        if (m) m.classList.remove('on');
        document.removeEventListener('click', closeMenu);
      }, { once: true });
    }, 0);
  }
}

let ctOpenCardIdx = null;

// From prospect screens: open the card's page in the collection (the eBay listing link lives inside it when listed).
function ctOpenOwned(itemId) {
  const i = cards.findIndex(c => c.itemId === itemId);
  if (i >= 0) ctOpenCard(i);
}

// Slot in the card modal: a way into the eBay listing when the card is listed.
function ctRenderListing(idx) {
  const box = document.getElementById('ct-listing');
  const c = cards[idx];
  if (!box || !c) return;
  const listed = c.itemId && !c.salePrice && ctGetTags(c).includes('Listed');
  box.innerHTML = listed ? `<button onclick="emlOpenForCard('${c.itemId.replace(/'/g,"\\'")}')" style="width:100%;height:44px;border:1px solid var(--acc-bdr);border-radius:10px;background:var(--acc-bg);color:var(--acc);font-size:14px;font-weight:700;cursor:pointer;font-family:inherit">View eBay listing →</button>` : '';
}

function ctOpenCard(idx) {
  const c = cards[idx];
  if (!c) return;
  ctOpenCardIdx = idx;
  const ctModalHtml = `
    <button class="ct-menu-btn" onclick="ctToggleMenu(event)">⋮</button>
    <div class="ct-menu" id="ct-menu">
      <div class="ct-menu-item" onclick="ctRefreshScans()">Refresh Scans</div>
      <div class="ct-menu-item" onclick="ctShowEditMetadata(${idx})">Edit Metadata</div>
      <div id="cc-menu"><!--cc-menu--><!--/cc-menu--></div>
      ${!c.salePrice ? `<div class="ct-menu-item" onclick="lotAdd(${idx}, this)">Add to lot</div>` : ''}
      ${CARD_DB_URL && safeNum(c.salePrice) > 0 ? `<div class="ct-menu-item" onclick="ctShowRefund(${idx})">Refund / cancel sale</div>` : ''}
      ${CARD_DB_URL && !c.salePrice ? `<div class="ct-menu-item" onclick="ctMarkGift(${idx})">Mark as gift</div>` : ''}
      <div class="ct-menu-item" onclick="ebayOpenListingForm('${(c.itemId||'').replace(/'/g,"\\'")}')">List on eBay</div>
      ${ctGetTags(c).includes('Listed') ? `<div class="ct-menu-item" onclick="emlOpenForCard('${(c.itemId||'').replace(/'/g,"\\'")}')">Edit eBay listing</div>` : ''}
    </div>
    <div class="mname">${c.fullCard || c.playerDisplay || '—'}</div>
    <div class="mitemid">${c.itemId || '—'}</div>
    <div id="ct-drafts"><!--ct-dr--><!--/ct-dr--></div>
    <div id="ct-scans" style="margin-bottom:12px"></div>
        <div class="sgrid">
      <div class="scard"><div class="slbl">Serial No</div><div class="sval">${c.serialNo || '—'}</div></div>
      <div class="scard"><div class="slbl">Purchase price</div><div class="sval">$${safeNum(c.purchasePrice).toFixed(2)}</div></div>
      ${(() => {
        if (c.salePrice) {
          // Shown as net proceeds (sale minus tax, fees and shipping), same as the row tiles and the breakdown's "Net proceeds" row
          return `<div class="scard"><div class="slbl">Sale price</div><div class="sval">$${ctSaleProceeds(c).toFixed(2)}</div></div>`;
        }
        if (ctIsInHand(c)) {
          const ep =ctTargetPrice(c.purchasePrice, 'ebay');
          return `<div class="scard sc-target"><div class="slbl">eBay Target Price</div><div class="sval">${ep ? '$'+ep.toFixed(2) : '—'}</div></div>`;
        }
        const cp = ctTargetPrice(c.purchasePrice, 'comc');
        return `<div class="scard"><div class="slbl">COMC Target Price</div><div class="sval">${cp ? '$'+cp.toFixed(2) : '—'}</div></div>`;
      })()}
      <div class="scard"><div class="slbl">Net profit</div><div class="sval"><span class="${safeNum(c.netProfit,true)>=0?'up':'dn'}">${safeNum(c.netProfit,true)>=0?'+':''}$${safeNum(c.netProfit,true).toFixed(2)}</span></div></div>
      <div class="scard"><div class="slbl">Purchase Date</div><div class="sval">${fmtShortDate(c.datePurchased)}</div></div>
      ${(() => {
        if (c.salePrice) {
          return `<div class="scard"><div class="slbl">Sale Date</div><div class="sval">${fmtShortDate(c.transactionDate)}</div></div>`;
        }
        if (ctIsInHand(c)) {
          const pp = ctTargetPrice(c.purchasePrice, 'paypal');
          return `<div class="scard sc-target"><div class="slbl">PayPal Target Price</div><div class="sval">${pp ? '$'+pp.toFixed(2) : '—'}</div></div>`;
        }
        return `<div class="scard"><div class="slbl">Sale Date</div><div class="sval">—</div></div>`;
      })()}
      <div id="ct-grade" style="display:contents"><!--ct-grade--><!--/ct-grade--></div>
      <div id="cc-slot" style="display:contents"><!--cc-slot--><!--/cc-slot--></div>
    </div>
    <div id="ct-tcg"></div>
     <div style="display:flex;gap:8px;margin-top:4px">
       <button onclick="ctCopyId('${(c.itemId||'').replace(/'/g,"\\'")}', this)" style="flex:1;height:40px;border:1px solid var(--acc-bdr);border-radius:10px;background:var(--acc-bg);color:var(--acc);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">Copy Item ID</button>
       <button onclick="ctCopyName(${idx}, this)" style="flex:1;height:40px;border:1px solid var(--acc-bdr);border-radius:10px;background:var(--acc-bg);color:var(--acc);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">Copy Item Name</button>
       <button onclick="ctAddToNameList(${idx}, this)" style="flex:1;height:40px;border:1px solid var(--acc-bdr);border-radius:10px;background:var(--acc-bg);color:var(--acc);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">${ctNameList.includes(c.itemId) ? 'In Name List ✓' : 'Copy to Name List'}</button>
     </div>
     <button onclick="ctEditSearchName(${idx})" style="width:100%;height:40px;margin-top:8px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">Edit Card Name</button>
     <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 6px">Search Options</div>
     <div id="ct-searchname" style="font-size:13px;color:var(--tx2);line-height:1.4;margin-bottom:8px;overflow-wrap:anywhere"><!--ct-sn-->${ctEsc(ctSearchInfo(idx).name)}<!--/ct-sn--></div>
     <div style="display:flex;gap:8px">
       <button onclick="ctSearchOn(${idx}, 'cardladder')" style="flex:1;height:40px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">Card Ladder</button>
       <button onclick="ctSearchOn(${idx}, 'comc')" style="flex:1;height:40px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">COMC</button>
       <button onclick="ctSearchOn(${idx}, 'ebay')" style="flex:1;height:40px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">eBay</button>
       <button id="ct-tcgbtn" style="display:none;flex:1;height:40px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">TCGplayer</button>
     </div>
    <div id="ct-inhand" style="margin-top:12px"></div>
    <div id="ct-listing" style="margin-top:12px"></div>
    <div id="ct-tags" style="margin-top:14px"></div>
    <div id="ct-lot-info"><!--ct-lot--><!--/ct-lot--></div>
    <div id="ct-sale" style="margin-top:14px"></div>
  `;
  _modalMainHtml = ctModalHtml;
  document.getElementById('mcontent').innerHTML = ctModalHtml;
  document.getElementById('mwrap').classList.add('on');
  ctRenderTags(idx);
  if (typeof lotShowSaleInfo === 'function') lotShowSaleInfo(idx);
  if (typeof draftShowOnCard === 'function') { draftShowOnCard(idx); draftsLoad(); }
  ctRenderInHand(idx);
  ctRenderGrade(idx);
  ctLoadEst();
  ctRenderListing(idx);
  if (typeof cardTcgModal === 'function') cardTcgModal(idx);
  if (typeof ccModal === 'function') ccModal(idx);
  ctLoadTags(); ctLoadInHand();
  if (c.itemId) ctLoadScans(c.itemId);
  if (CARD_DB_URL && c.itemId && c.salePrice) ctLoadSaleBreakdown(c.itemId);
}

// Sale breakdown (card database only) — bottom of the card modal for sold cards
async function ctLoadSaleBreakdown(itemId) {
  try {
    const r = await fetch(`${CARD_DB_URL}/card-detail?item_id=${encodeURIComponent(itemId)}`, { headers: { 'X-App-Key': APP_KEY } });
    const d = await r.json();
    const box = document.getElementById('ct-sale');
    if (!box || d.error || ctOpenCardIdx == null || cards[ctOpenCardIdx]?.itemId !== itemId) return;
    const m = v => v == null ? '—' : (v < 0 ? '−$' : '$') + (Math.abs(v) / 100).toFixed(2);
    const row = (label, val, strong, neg) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bdr);font-size:13px${strong ? ';font-weight:700' : ''}">
      <span style="color:${strong ? 'var(--tx)' : 'var(--tx2)'}">${label}</span><span style="font-family:'DM Mono',monospace;color:${neg ? 'var(--tx2)' : 'var(--tx)'}">${val}</span></div>`;
    const lines = d.status === 'refunded'
      ? row('Refunded', d.refundDate || '—') + row('Cost', m(d.cost)) + row('Profit', m(d.profit), true)
      : row('Sale price', m(d.salePrice)) +
        (d.hasBreakdown ? row('Tax', '−' + m(d.tax), false, true) + row('Fees', '−' + m(d.fees), false, true) + row('Shipping', '−' + m(d.shipping), false, true)
          : row('Fees', '−' + m(d.fees), false, true)) +
        row('Net proceeds', m(d.netProceeds), true) + row('Cost', '−' + m(d.cost), false, true) + row('Profit', m(d.profit), true);
    box.innerHTML = `<div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px">Sale breakdown</div>${lines}
      ${d.hasBreakdown || d.status === 'refunded' ? '' : '<div style="font-size:11px;color:var(--tx3);margin-top:6px">Older sale — tax and shipping detail not available.</div>'}`;
    _modalMainHtml = _modalMainHtml.replace('<div id="ct-sale" style="margin-top:14px"></div>', `<div id="ct-sale" style="margin-top:14px">${box.innerHTML}</div>`);
  } catch (e) { /* breakdown is optional */ }
}
function ctShowEditMetadata(idx) {
  const menu = document.getElementById('ct-menu');
  if (menu) menu.classList.remove('on');
  const c = cards[idx];
  if (!c) return;

  const fieldInput = (label, key) => {
    const prop = CT_OVERRIDE_FIELD_MAP[key];
    const val = (c[prop] ?? '').toString();
    const inputId = `ct-edit-${prop}`;
    return `
      <div style="margin-bottom:12px">
        <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">${label}</div>
        <input id="${inputId}" value="${val.replace(/"/g,'&quot;')}" autocomplete="off" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-family:inherit">
      </div>
    `;
  };

  document.getElementById('mcontent').innerHTML = `
    <div style="position:sticky;top:0;background:var(--bg);padding:10px 0 8px;z-index:10;margin-bottom:6px">
      <button onclick="document.getElementById('mcontent').innerHTML=_modalMainHtml"
        style="display:flex;align-items:center;gap:6px;background:none;border:none;color:var(--acc);font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;padding:0">
        ← Back
      </button>
    </div>
    <div class="section-hdr">Edit Metadata</div>
    <div style="margin-top:12px">
      ${fieldInput('Sport', 'Sport')}
      ${fieldInput('Year', 'Year')}
      ${fieldInput('Set', 'Set')}
      ${fieldInput('Variation', 'Variation')}
      ${fieldInput('Version', 'Version')}
      ${fieldInput('Card No', 'Card No')}
      ${fieldInput('Player Name', 'Player Name')}
      ${fieldInput('Serial No', 'Serial No')}
      ${fieldInput('Qty Manufactured', 'Qty Manufactured')}
      ${fieldInput('Purchased From', 'Purchased From')}
      ${fieldInput('Grade', 'Grade')}
    </div>
    <div id="ct-edit-status" style="font-size:12px;color:var(--tx3);margin:4px 0 10px"></div>
    <button id="ct-edit-save-btn" onclick="ctSaveMetadata(${idx})" style="width:100%;height:42px;border:1px solid var(--acc-bdr);border-radius:10px;background:var(--acc-bg);color:var(--acc);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">Save Changes</button>
  `;
}

async function ctReloadAndReopen(itemId) {
  await loadCardData();
  const i = cards.findIndex(x => x.itemId === itemId);
  if (i >= 0) ctOpenCard(i);
}

function ctShowRefund(idx) {
  const menu = document.getElementById('ct-menu');
  if (menu) menu.classList.remove('on');
  const c = cards[idx];
  if (!c) return;
  const btn = 'width:100%;height:44px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;margin-top:10px';
  document.getElementById('mcontent').innerHTML = `
    <div style="position:sticky;top:0;background:var(--bg);padding:10px 0 8px;z-index:10;margin-bottom:6px">
      <button onclick="document.getElementById('mcontent').innerHTML=_modalMainHtml"
        style="display:flex;align-items:center;gap:6px;background:none;border:none;color:var(--acc);font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;padding:0">← Back</button>
    </div>
    <div class="section-hdr">Refund / cancel sale</div>
    <div style="font-size:12px;color:var(--tx2);margin:10px 0 4px">Sold ${fmtShortDate(c.transactionDate)} for $${safeNum(c.salePrice).toFixed(2)}</div>
    <button style="${btn}" onclick="ctDoRefund(${idx},'cancelled')">Cancelled — I still have the card</button>
    <div style="font-size:11px;color:var(--tx3);margin-top:4px">Clears the sale and puts the card back to owned. It isn't relisted.</div>
    <button style="${btn}" onclick="ctDoRefund(${idx},'gone')">Refunded — the card is gone</button>
    <div style="font-size:11px;color:var(--tx3);margin-top:4px">No sale money; the purchase cost counts as a loss.</div>
    <div id="ct-refund-status" style="font-size:12px;color:#f87171;margin-top:10px"></div>
  `;
}

async function ctDoRefund(idx, type) {
  const c = cards[idx];
  if (!c) return;
  const msg = type === 'cancelled' ? 'Clear this sale and put the card back to owned?' : 'Mark this sale refunded and the card gone?';
  if (!confirm(msg)) return;
  const status = document.getElementById('ct-refund-status');
  try {
    const res = await fetch(`${CARD_DB_URL}/card-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ item_id: c.itemId, type })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    await ctReloadAndReopen(c.itemId);
  } catch (e) {
    if (status) status.textContent = e.message || "Couldn't update. Try again.";
  }
}

async function ctMarkGift(idx) {
  const menu = document.getElementById('ct-menu');
  if (menu) menu.classList.remove('on');
  const c = cards[idx];
  if (!c) return;
  if (ctGetTags(c).includes('Listed')) { alert('This card is listed on eBay. End the listing first.'); return; }
  if (!confirm('Mark as gift? It leaves your collection and totals. You can undo this from Intake.')) return;
  try {
    const res = await fetch(`${CARD_DB_URL}/card-gift`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ item_id: c.itemId })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    document.getElementById('mwrap').classList.remove('on');
    await loadCardData();
  } catch (e) {
    alert(e.message || "Couldn't update. Try again.");
  }
}

function ctRefreshScans() {
  const menu = document.getElementById('ct-menu');
  if (menu) menu.classList.remove('on');
  const c = cards[ctOpenCardIdx];
  if (!c || !c.itemId) return;
  ctLoadScans(c.itemId, true);
}

async function ctSaveMetadata(idx) {
  const c = cards[idx];
  if (!c || !c.itemId) return;

  const status = document.getElementById('ct-edit-status');
  const saveBtn = document.getElementById('ct-edit-save-btn');
  const fields = {};

  Object.keys(CT_OVERRIDE_FIELD_MAP).forEach(label => {
    const prop = CT_OVERRIDE_FIELD_MAP[label];
    const input = document.getElementById(`ct-edit-${prop}`);
    if (!input) return;
    const newVal = input.value.trim();
    const currentVal = (c[prop] ?? '').toString().trim();
    if (newVal !== currentVal) fields[label] = newVal;
  });

  if (!Object.keys(fields).length) {
    if (status) status.textContent = 'No changes to save.';
    return;
  }

  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }
  if (status) status.textContent = '';

  // Save directly to the card database, then reload and reopen the card with the new values
  try {
    const res = await fetch(`${CARD_DB_URL}/card-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ itemId: c.itemId, fields })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'save failed');
    await ctReloadAndReopen(c.itemId);
  } catch (e) {
    if (status) status.textContent = "Couldn't save changes. Try again.";
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; }
  }
}

async function ctLoadScans(itemId, force) {
  const box = document.getElementById('ct-scans');
  if (!box) return;
  const render = scan => {
    if (!document.getElementById('ct-scans')) return;
    const shots = scan ? [scan.front, scan.back].filter(Boolean) : [];
    if (!shots.length) {
      box.innerHTML = `<div style="font-size:12px;color:var(--tx3);padding:8px 0">No scans found — ⋮ → Refresh Scans, or Settings → Refresh all photos</div>`;
      return;
    }
    box.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(${shots.length},1fr);gap:8px">
        ${shots.map(s => `
          <a href="${s.link}" target="_blank" rel="noopener" style="display:block">
            <img src="${s.thumb}" style="width:100%;border-radius:10px;border:1px solid var(--bdr2);display:block" loading="lazy">
          </a>
        `).join('')}
      </div>
    `;
  };

  ctHydrateScanIndex();
  if (!force) { render(ctScanCache[itemId]); return; }

  // Live Drive check for this one card, saved into the shared index.
  box.innerHTML = `<div style="font-size:12px;color:var(--tx3);padding:8px 0">Refreshing scans...</div>`;
  try {
    const res = await fetch(`${WORKER_URL}/scan-index-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ itemId })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.entry) { ctScanIndex.map[itemId] = data.entry; ctScanCache[itemId] = ctScanFromEntry(data.entry); }
    else { delete ctScanIndex.map[itemId]; delete ctScanCache[itemId]; }
    ctScanIndex.version = data.version;
    ctSaveScanIndexLocal();
    render(ctScanCache[itemId]);
  } catch (e) {
    box.innerHTML = `<div style="font-size:12px;color:var(--tx3);padding:8px 0">Couldn't refresh scans</div>`;
  }
}

function renderCardTracker() {
  const root = document.getElementById('cardtracker-root');
  ctLoadTags();
  ctLoadInHand();

  root.innerHTML = `
    <div class="ct-wrap">
      <div class="ct-toolbar" style="padding:16px 16px 0">
        ${searchBarHTML('ct', 'Search name, set, year, item ID...')}
      </div>
      <div id="ct-body"></div>
    </div>
  `;

  wireSearchBar('ct', () => ctQuery, v => ctQuery = v, () => {
    const q = ctQuery.trim().toLowerCase();
    if (ctSearchActive) {
      ctPage = 1;
      ctRenderBody();
    } else {
      renderSearchDropdown('ct', q ? cards.filter(c => ctMatches(c, q)) : []);
    }
  }, () => {
    ctSearchActive = true;
    ctPage = 1;
    renderSearchDropdown('ct', []);
    ctRenderBody();
  });

  ctRenderBody();
}

function ctRenderBody() {
  const body = document.getElementById('ct-body');
  if (!body) return;

  const q = ctQuery.trim().toLowerCase();

  if (ctSearchActive) {
    const allMatches = ctSortMatches(
      (q ? cards.filter(c => ctMatches(c, q)) : cards.slice()).filter(ctFilterCategoryMatch)
    );
    const totalPages = Math.max(1, Math.ceil(allMatches.length / CT_PAGE_SIZE));
    if (ctPage > totalPages) ctPage = totalPages;
    const startIdx = (ctPage - 1) * CT_PAGE_SIZE;
    const matches = allMatches.slice(startIdx, startIdx + CT_PAGE_SIZE);
    ctFetchScansForPage(matches.map(c => c.itemId));
    // Warm the browser cache with the next (and previous) page's thumbnails so page turns are instant.
    ctPrefetchThumbs([
      ...allMatches.slice(startIdx + CT_PAGE_SIZE, startIdx + 2 * CT_PAGE_SIZE),
      ...allMatches.slice(Math.max(0, startIdx - CT_PAGE_SIZE), startIdx)
    ]);
    body.innerHTML = `
      <div class="ct-body-row">
        <div class="ct-filter-sidebar" style="flex-shrink:0;width:240px">
          <div class="srow" style="margin:16px 0 16px 16px">
            <div id="ct-filter-sidebar-content"></div>
          </div>
        </div>
        <div class="ct-main-col">
          <div style="display:flex;align-items:center;gap:8px;margin:16px 16px 0;flex-shrink:0">
            <div class="sort-chips" style="flex:1;min-width:0">
              ${CT_SORT_OPTS.map(o => `<button class="schip${ctSort===o.k?' on':''}" onclick="ctSetSort('${o.k}')">${o.l}${ctSort===o.k ? (ctSortDir==='asc' ? ' ↑' : ' ↓') : ''}</button>`).join('')}
            </div>
            ${typeof intakeButtonHTML === 'function' ? intakeButtonHTML() : ''}
          </div>
          <div class="ct-panel">
            <div class="ct-toolbar-row">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <div class="srow-t" style="margin-bottom:0">${allMatches.length} result${allMatches.length===1?'':'s'}${totalPages > 1 ? ` · Page ${ctPage} of ${totalPages}` : ''}</div>
                <div style="display:flex;gap:6px">
                  ${ctShortcutsButtonHTML()}
                  ${ctFilterButtonHTML()}
                  ${ctViewToggleHTML()}
                </div>
              </div>
              ${ctShortcutsDropdownHTML()}
              <div id="ct-name-bar">${ctNameBarHTML()}</div>
              <div id="ct-draft-bar">${typeof draftBarHTML === 'function' ? draftBarHTML() : ''}</div>
              <div id="ct-lot-bar">${typeof lotBarHTML === 'function' ? lotBarHTML() : ''}</div>
              ${ctPaginationHTML(ctPage, totalPages)}
            </div>
            <div class="ct-list-scroll">
              ${matches.length
                ? (ctViewMode === 'card'
                  ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${matches.map(c => ctCardBoxHTML(c)).join('')}</div>`
                  : matches.map(c => ctListRowHTML(c)).join(''))
                : '<div style="font-size:12px;color:var(--tx3);padding:8px 0">No matching cards</div>'}
            </div>
          </div>
        </div>
      </div>
    `;
    ctRenderFilterContent();
    return;
  }
}
