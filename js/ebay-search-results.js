// ── Search Results ────────────────────────────────────────────────────────────
const WORKER = API_BASE;

async function addToWatch(itemId, btn) {
  btn.style.minWidth = btn.getBoundingClientRect().width + 'px';  // ☆ and ✓ differ by a pixel or two; lock the size
  btn.disabled = true;  // greyed out while the request runs; label unchanged so the button keeps its size
  try {
    const res = await fetch(`${WORKER}/watch-add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ itemId })
    });
    const data = await res.json();
    if (data.ok) {
      // Same label length as before so the button doesn't resize; it stays disabled, which greys it out.
      btn.textContent = '✓ Watch';
    } else {
      btn.textContent = '☆ Watch';
      btn.disabled = false;
      alert(`Failed: ${data.ack || data.error || 'unknown error'}`);
    }
  } catch (e) {
    btn.textContent = '☆ Watch';
    btn.disabled = false;
    alert(`Error: ${e.message}`);
  }
}

let srData = { groups: [], searches: [], sections: [] };
let srUIState = { scrollY: 0, openGroups: new Set() };

// ── Resume: reopen the listing view where you left it after the app reloads ───
const SR_RESUME_KEY = 'srResume';
const SR_RESUME_MAX_AGE = 6 * 60 * 60 * 1000;
let srResumeCleanup = null;

function srClearResume() {
  try { localStorage.removeItem(SR_RESUME_KEY); } catch (e) {}
}

function srLoadResume() {
  try {
    const s = JSON.parse(localStorage.getItem(SR_RESUME_KEY) || 'null');
    if (s && s.digestKey && Date.now() - s.t < SR_RESUME_MAX_AGE) return s;
  } catch (e) {}
  return null;
}

// Saves the open listing view (and scroll position) while it's on screen; stops once it's gone.
function srTrackResume(base, getState) {
  if (srResumeCleanup) srResumeCleanup();
  let timer = null;
  const stop = () => {
    clearTimeout(timer);
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', save);
    srResumeCleanup = null;
  };
  const save = () => {
    if (!document.getElementById('sr-digest-list')) { stop(); srClearResume(); return; }
    try {
      localStorage.setItem(SR_RESUME_KEY, JSON.stringify({ ...base, ...getState(), scrollY: window.scrollY, t: Date.now() }));
    } catch (e) {}
  };
  const onScroll = () => { clearTimeout(timer); timer = setTimeout(save, 150); };
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);
  srResumeCleanup = stop;
}

// Listing images load after render, so the page grows; keep nudging until we reach the spot (or the user scrolls).
function srRestoreScroll(y) {
  let tries = 0, cancelled = false;
  const cancel = () => { cancelled = true; };
  window.addEventListener('touchstart', cancel, { once: true, passive: true });
  window.addEventListener('wheel', cancel, { once: true, passive: true });
  const attempt = () => {
    if (cancelled) return;
    window.scrollTo(0, y);
    tries++;
    if (tries < 12 && Math.abs(window.scrollY - y) > 4) setTimeout(attempt, 150);
  };
  requestAnimationFrame(attempt);
}

async function initSearchResults() {
  // Back on the main list: stop tracking the listing view
  if (srResumeCleanup) srResumeCleanup();
  srClearResume();
  const root = document.getElementById('sr-root');
  root.innerHTML = `
    <div class="sr-wrap">
      <div class="sr-header">
        <h2 class="sr-title">Search Results</h2>
        <div class="sr-header-btns">
          <button class="sr-add-btn" id="sr-new-btn">+ New</button>
          <button id="sr-add-btn" hidden></button>
          <button id="sr-add-group-btn" hidden></button>
          <button id="sr-add-section-btn" hidden></button>
        </div>
      </div>
      <div id="sr-list"></div>
      <div id="sr-form-wrap" style="display:none" onclick="if(event.target===this) closeSearchForm()">
        <div class="sr-form" style="max-width:480px;width:100%;max-height:90vh;overflow-y:auto;">
          <div class="sr-form-title" id="sr-form-title">New Search Alert</div>
          <input class="sr-input" id="sr-label" placeholder="Label (e.g. Scott Brosius)">
          <div class="sr-form-row">
            <div class="sr-form-label">Section</div>
            <select class="sr-select" id="sr-section-select">
              <option value="">No Section</option>
            </select>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Group</div>
            <select class="sr-select" id="sr-group-select">
              <option value="">Standalone</option>
            </select>
          </div>
          <input class="sr-input" id="sr-query" placeholder="eBay search query (e.g. scott brosius)">
          <div class="sr-form-section">Prospect Buy Score list</div>
          <div class="sr-form-row">
            <div class="sr-form-label">List</div>
            <div class="sr-chip-row" id="sr-pl-tier">
              <button class="sr-chip-btn on" data-val="">Off</button>
              <button class="sr-chip-btn" data-val="5">BS 5.0</button>
              <button class="sr-chip-btn" data-val="4">BS 4.0–4.99</button>
            </div>
          </div>
          <div id="sr-pl-detail" style="display:none">
            <div class="sr-form-row">
              <div class="sr-form-label">Side</div>
              <div class="sr-chip-row" id="sr-pl-side">
                <button class="sr-chip-btn on" data-val="hitter">Hitters</button>
                <button class="sr-chip-btn" data-val="pitcher">Pitchers</button>
              </div>
            </div>
            <input class="sr-input" id="sr-pl-base" placeholder="Words every listing must match" value="Bowman Chrome Auto">
            <div class="sr-pl-note" id="sr-pl-count" style="font-size:12px;color:var(--tx3);margin:4px 0 8px"></div>
          </div>
          <div class="sr-form-section">Seller</div>
          <div class="sr-seller-row">
            <div class="sr-chip-row" id="sr-seller-mode-chips">
              <button class="sr-chip-btn on" data-val="exclude">Exclude</button>
              <button class="sr-chip-btn" data-val="include">Include</button>
            </div>
            <input class="sr-input sr-input-inline" id="sr-seller" placeholder="Seller username (optional)">
          <div class="sr-chip-row" id="sr-fav-sellers-chips"></div>
          </div>
                    <div class="sr-form-section">Filters</div>
          <div class="sr-form-row">
            <div class="sr-form-label">Category</div>
            <div class="sr-chip-row" id="sr-category-chips">
              <button class="sr-chip-btn" data-val="all">All</button>
              <button class="sr-chip-btn on" data-val="sports">Sports</button>
              <button class="sr-chip-btn" data-val="gaming">Gaming</button>
              <button class="sr-chip-btn" data-val="nonsport">Non-Sport</button>
            </div>
          </div>
          <div class="sr-form-row" id="sr-sport-row">
            <div class="sr-form-label">Sport</div>
            <div class="sr-chip-row" id="sr-sport-chips">
              <button class="sr-chip-btn on" data-val="">All</button>
              <button class="sr-chip-btn" data-val="Baseball">Baseball</button>
              <button class="sr-chip-btn" data-val="Basketball">Basketball</button>
              <button class="sr-chip-btn" data-val="Football">Football</button>
              <button class="sr-chip-btn" data-val="Hockey">Hockey</button>
              <button class="sr-chip-btn" data-val="Soccer">Soccer</button>
            </div>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Condition</div>
            <div class="sr-chip-row" id="sr-condition-chips">
              <button class="sr-chip-btn on" data-val="">Any</button>
              <button class="sr-chip-btn" data-val="Graded">Graded</button>
              <button class="sr-chip-btn" data-val="Ungraded">Ungraded</button>
            </div>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Serial Numbered</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-serial">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">US Only</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-us-only">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-section">Price</div>
          <div class="sr-form-row">
            <div class="sr-form-label">Min Price</div>
            <input class="sr-input sr-input-inline" id="sr-min-price" placeholder="e.g. 10" type="number" min="0">
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Max Price</div>
            <input class="sr-input sr-input-inline" id="sr-max-price" placeholder="e.g. 500" type="number" min="0">
          </div>
          <div class="sr-form-section">Listing</div>
          <div class="sr-form-row">
            <div class="sr-form-label">Type</div>
            <div class="sr-chip-row" id="sr-type-chips">
              <button class="sr-chip-btn on" data-val="BOTH">Both</button>
              <button class="sr-chip-btn" data-val="AUCTION">Auction</button>
              <button class="sr-chip-btn" data-val="FIXED_PRICE">Buy It Now</button>
            </div>
          </div>
          <div class="sr-form-row" id="sr-schedule-row">
            <div class="sr-form-label">Schedule</div>
            <div class="sr-chip-row" id="sr-schedule-chips">
              <button class="sr-chip-btn on" data-val="hourly">Hourly</button>
              <button class="sr-chip-btn" data-val="nightly">Nightly</button>
            </div>
          </div>
          <div class="sr-form-row" id="sr-notify-row">
            <div class="sr-form-label">Notify</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-notify">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-row" id="sr-daily-digest-row">
            <div class="sr-form-label">Daily Digest</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-daily-digest">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-row" style="display:none">
            <div class="sr-form-label">Show on Home Page</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-show-on-home">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-row" id="sr-push-row">
            <div class="sr-form-label">Name Players in Push</div>
            <div class="sr-chip-row" id="sr-push-chips">
              <button class="sr-chip-btn on" data-val="">Off</button>
              <button class="sr-chip-btn" data-val="stars">Stars</button>
              <button class="sr-chip-btn" data-val="hof">HOF</button>
            </div>
          </div>
          <div id="sr-keywords-wrap" style="display:none">
            <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--tx3);padding:12px 2px 8px">Keywords, comma separated</div>
            <input class="sr-input" id="sr-keywords" placeholder="e.g. PSA, SGC, BGS, Auto">
            <div style="font-size:12px;color:var(--tx3);padding:8px 2px 0">Only listings matching one of these are pushed. Search results are not filtered.</div>
          </div>
          <div id="sr-player-wrap">
            <div class="sr-form-section">Players</div>
            <div class="sr-chip-row" id="sr-player-chips">
              <button class="sr-chip-btn on" data-val="">Everyone</button>
              <button class="sr-chip-btn" data-val="stars">Stars</button>
              <button class="sr-chip-btn" data-val="hof">HOF</button>
            </div>
          </div>
          <div id="sr-kw-filter-wrap" style="display:none">
          <div class="sr-form-section">Include Keywords</div>
          <div class="sr-and-or" id="sr-include-logic">
            <button class="sr-chip-btn on" data-val="OR">OR</button>
            <button class="sr-chip-btn" data-val="AND">AND</button>
          </div>
          <input class="sr-input" id="sr-include-keywords" placeholder="e.g. topps,bowman">
          <div class="sr-form-section">Exclude Keywords</div>
          <input class="sr-input" id="sr-exclude-keywords" placeholder="e.g. relic,auto,rookie">
          </div>
          <div class="sr-form-btns">
            <button class="sr-cancel-btn" id="sr-cancel-btn">Cancel</button>
            <button class="sr-save-btn" id="sr-save-btn">Save</button>
          </div>
        </div>
      </div>
      <div id="sr-group-form-wrap" style="display:none" onclick="if(event.target===this) closeGroupForm()">
        <div class="sr-form" style="max-width:480px;width:100%;max-height:90vh;overflow-y:auto;">
          <div class="sr-form-title" id="sr-group-form-title">New Group</div>
          <input class="sr-input" id="sr-group-label" placeholder="Group name (e.g. DC Sports Baseball)">
          <div class="sr-form-row">
            <div class="sr-form-label">Section</div>
            <select class="sr-select" id="sr-group-section-select">
              <option value="">No Section</option>
            </select>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Schedule</div>
            <div class="sr-chip-row" id="sr-group-schedule-chips">
              <button class="sr-chip-btn on" data-val="hourly">Hourly</button>
              <button class="sr-chip-btn" data-val="nightly">Nightly</button>
              <button class="sr-chip-btn" data-val="per_search">Per search</button>
            </div>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Notify</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-group-notify">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-row">
            <div class="sr-form-label">Daily Digest</div>
            <label class="sr-toggle">
              <input type="checkbox" id="sr-group-daily-digest">
              <span class="sr-toggle-slider"></span>
            </label>
          </div>
          <div class="sr-form-row" id="sr-group-push-row">
            <div class="sr-form-label">Name Players in Push</div>
            <div class="sr-chip-row" id="sr-group-push-chips">
              <button class="sr-chip-btn on" data-val="">Off</button>
              <button class="sr-chip-btn" data-val="stars">Stars</button>
              <button class="sr-chip-btn" data-val="hof">HOF</button>
            </div>
          </div>
          <div class="sr-form-btns">
            <button class="sr-cancel-btn" id="sr-group-cancel-btn">Cancel</button>
            <button class="sr-save-btn" id="sr-group-save-btn">Save</button>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('sr-new-btn').onclick = () => srActionSheet('New',
    [['Search', 'sr-add-btn'], ['Group', 'sr-add-group-btn'], ['Section', 'sr-add-section-btn']]
      .map(([text, id]) => { const b = document.getElementById(id); b.textContent = text; return b; }));
  document.getElementById('sr-add-btn').onclick = () => openSearchForm();
  document.getElementById('sr-add-group-btn').onclick = () => openGroupForm();
  document.getElementById('sr-add-section-btn').onclick = async () => {
    const label = await srAskName('Section name');
    if (!label) return;
    const maxOrder = Math.max(0, ...getContainerItems(null).map(it => it.obj.order ?? 0));
    srData.sections.push({
      id: 'sec_' + Date.now(),
      label: label.trim(),
      order: maxOrder + 1,
      expanded: true
    });
    await saveData();
    renderList();
  };
  document.getElementById('sr-cancel-btn').onclick = () => closeSearchForm();
  document.getElementById('sr-group-cancel-btn').onclick = () => closeGroupForm();
  document.getElementById('sr-save-btn').onclick = saveSearch;
  document.getElementById('sr-group-save-btn').onclick = saveGroup;
  srBuildFormRows();

  await loadData();

  if (window._pendingDigest) {
    const key = window._pendingDigest;
    const label = window._pendingDigestLabel || key.replace('_digest', '').replace(/_/g, ' ').trim();
    window._pendingDigest = null;
    window._pendingDigestLabel = null;
    const resume = window._pendingResume || null;
    window._pendingResume = null;
    const searchId = resume && resume.searchId ? resume.searchId : undefined;
    const owner = searchId
      ? srData.searches.find(s => s.id === searchId)
      : (srData.searches.find(s => s.digestKey === key) || srData.groups.find(g => g.digestKey === key));
    // A restored view whose search/group was deleted meanwhile just falls back to the list
    if (!(resume && !owner)) showDigest(key, label, searchId, owner, resume);
  }
}

// ── Data ──────────────────────────────────────────────────────────────────────
async function loadData() {
  try {
    const res = await fetch(`${WORKER}/search-alerts`);
    srData = await res.json();
    if (!srData.groups) srData.groups = [];
    if (!srData.searches) srData.searches = [];
    if (!srData.sections) srData.sections = [];
    renderList();
  } catch(e) {
    document.getElementById('sr-list').innerHTML = '<div class="sr-empty">Failed to load.</div>';
  }
}

async function saveData() {
  const res = await fetch(`${WORKER}/search-alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
    body: JSON.stringify({ groups: srData.groups, searches: srData.searches, sections: srData.sections, pw: srData.pw })
  });
  const result = await res.json();
}

// ── Render ────────────────────────────────────────────────────────────────────
function getContainerItems(sectionId) {
  if (sectionId === null) {
    return [
      // Prospect Watch: only its place in the list is saved. -1 = top until it's first moved.
      { type: 'pw', obj: srData.pw || (srData.pw = { id: 'pw', order: -1 }) },
      ...srData.sections.map(sec => ({ type: 'section', obj: sec })),
      ...srData.groups.filter(g => !g.sectionId).map(g => ({ type: 'group', obj: g })),
      ...srData.searches.filter(s => !s.groupId && !s.sectionId).map(s => ({ type: 'search', obj: s }))
    ].sort((a, b) => (a.obj.order ?? 0) - (b.obj.order ?? 0));
  }
  return [
    ...srData.groups.filter(g => g.sectionId === sectionId).map(g => ({ type: 'group', obj: g })),
    ...srData.searches.filter(s => !s.groupId && s.sectionId === sectionId).map(s => ({ type: 'search', obj: s }))
  ].sort((a, b) => (a.obj.order ?? 0) - (b.obj.order ?? 0));
}

function renderGroupTile(group, idx, len, containerId) {
  const groupSearches = srData.searches.filter(s => s.groupId === group.id);
  const moveHtml = `
    <button class="sr-menu-item sr-menu-move-up" data-toptype="group" data-id="${group.id}" data-container="${containerId}" ${idx === 0 ? 'disabled' : ''}>Move Up</button>
    <button class="sr-menu-item sr-menu-move-down" data-toptype="group" data-id="${group.id}" data-container="${containerId}" ${idx === len - 1 ? 'disabled' : ''}>Move Down</button>
  `;
  return `
    <div class="sr-tile-card" id="srg-${group.id}">
      <div class="sr-tile-row">
        <button class="sr-chevron-btn${srUIState.openGroups.has(group.id) ? ' open' : ''}" data-id="${group.id}">${srUIState.openGroups.has(group.id) ? '▾' : '▸'}</button>
        <div class="sr-tile-main" data-digestkey="${group.digestKey}" data-label="${group.label}" data-type="group" data-id="${group.id}">
          <div class="sr-tile-name">${group.label}</div>
        </div>
        <span id="sr-badge-group-${group.id}" class="sr-count-badge"></span>
        <div class="sr-menu-wrap">
          <button class="sr-menu-btn" data-id="${group.id}" data-type="group">···</button>
          <div class="sr-menu-dropdown" id="srm-${group.id}" style="display:none">
            <button class="sr-menu-item sr-menu-run" data-digestkey="${group.digestKey}" data-label="${group.label}">Run</button>
            <button class="sr-menu-item sr-menu-edit-group" data-id="${group.id}">Edit</button>
            <button class="sr-menu-item sr-menu-add-search-to-group" data-id="${group.id}">Add Search</button>
            ${moveHtml}
            <button class="sr-menu-item sr-menu-delete sr-menu-delete-group" data-id="${group.id}">Delete Group</button>
          </div>
        </div>
      </div>
      <div class="sr-group-searches" id="sr-group-searches-${group.id}" style="display:${srUIState.openGroups.has(group.id) ? 'block' : 'none'}">
        ${groupSearches.length === 0 ? '<div class="sr-empty-group">No searches yet</div>' : groupSearches.map(s => `
          <div class="sr-tile-row sr-tile-row-nested">
            <div class="sr-tile-main" data-groupdigestkey="${group.digestKey}" data-label="${s.label}" data-searchid="${s.id}">
              <div class="sr-tile-name">${s.label}</div>
            </div>
            <span id="sr-badge-search-${s.id}" class="sr-count-badge"></span>
            <div class="sr-menu-wrap">
              <button class="sr-menu-btn sr-menu-btn-sm" data-id="${s.id}" data-type="search">···</button>
              <div class="sr-menu-dropdown" id="srm-${s.id}" style="display:none">
                <button class="sr-menu-item sr-menu-run-search" data-id="${s.id}" data-group-digestkey="${group.digestKey}" data-label="${s.label}">Run</button>
                <button class="sr-menu-item sr-menu-edit-search" data-id="${s.id}">Edit</button>
                <button class="sr-menu-item sr-menu-duplicate-search" data-id="${s.id}">Duplicate</button>
                <button class="sr-menu-item sr-menu-delete sr-menu-delete-search" data-id="${s.id}">Delete</button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderSearchTile(s, idx, len, containerId) {
  const moveHtml = `
    <button class="sr-menu-item sr-menu-move-up" data-toptype="search" data-id="${s.id}" data-container="${containerId}" ${idx === 0 ? 'disabled' : ''}>Move Up</button>
    <button class="sr-menu-item sr-menu-move-down" data-toptype="search" data-id="${s.id}" data-container="${containerId}" ${idx === len - 1 ? 'disabled' : ''}>Move Down</button>
  `;
  return `
    <div class="sr-tile-card">
      <div class="sr-tile-row">
        <div class="sr-tile-main" data-digestkey="${s.digestKey}" data-label="${s.label}" data-type="search" data-id="${s.id}">
          <div class="sr-tile-name">${s.label}</div>
        </div>
        <span id="sr-badge-search-${s.id}" class="sr-count-badge"></span>
        <div class="sr-menu-wrap">
          <button class="sr-menu-btn" data-id="${s.id}" data-type="search">···</button>
          <div class="sr-menu-dropdown" id="srm-${s.id}" style="display:none">
            <button class="sr-menu-item sr-menu-run" data-digestkey="${s.digestKey}" data-label="${s.label}">Run</button>
            <button class="sr-menu-item sr-menu-edit-search" data-id="${s.id}">Edit</button>
            <button class="sr-menu-item sr-menu-duplicate-search" data-id="${s.id}">Duplicate</button>
            ${moveHtml}
            <button class="sr-menu-item sr-menu-delete sr-menu-delete-search" data-id="${s.id}">Delete</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderSectionTile(section, idx, len) {
  const moveHtml = `
    <button class="sr-menu-item sr-menu-move-up" data-toptype="section" data-id="${section.id}" data-container="top" ${idx === 0 ? 'disabled' : ''}>Move Up</button>
    <button class="sr-menu-item sr-menu-move-down" data-toptype="section" data-id="${section.id}" data-container="top" ${idx === len - 1 ? 'disabled' : ''}>Move Down</button>
  `;
  const items = getContainerItems(section.id);
  const inner = items.length === 0
    ? '<div class="sr-empty-group">No searches or groups in this section yet</div>'
    : items.map((entry, i) => entry.type === 'group'
        ? renderGroupTile(entry.obj, i, items.length, section.id)
        : renderSearchTile(entry.obj, i, items.length, section.id)
      ).join('');
  return `
    <div class="sr-tile-card sr-section-card" id="srsec-${section.id}">
      <div class="sr-tile-row">
        <button class="sr-section-chevron ${section.expanded ? 'open' : ''}" data-section-id="${section.id}">${section.expanded ? '▾' : '▸'}</button>
        <div class="sr-tile-name sr-section-name">${section.label}</div>
        <span class="sr-section-dot" id="sr-dot-${section.id}" title="Unread listings" hidden></span>
        <div class="sr-menu-wrap">
          <button class="sr-menu-btn" data-id="${section.id}" data-type="section">···</button>
          <div class="sr-menu-dropdown" id="srm-${section.id}" style="display:none">
            <button class="sr-menu-item sr-menu-rename-section" data-id="${section.id}">Rename</button>
            ${moveHtml}
            <button class="sr-menu-item sr-menu-delete sr-menu-delete-section" data-id="${section.id}">Delete Section</button>
          </div>
        </div>
      </div>
      <div class="sr-group-searches" id="sr-section-items-${section.id}" style="display:${section.expanded ? 'block' : 'none'}">
        ${inner}
      </div>
    </div>
  `;
}

async function renderList() {
  const list = document.getElementById('sr-list');
  if (!list) return;

  const topItems = getContainerItems(null);
  let html = topItems.map((entry, idx) => {
    if (entry.type === 'pw') return pwEntryTileHtml(idx, topItems.length);
    if (entry.type === 'section') return renderSectionTile(entry.obj, idx, topItems.length);
    if (entry.type === 'group') return renderGroupTile(entry.obj, idx, topItems.length, 'top');
    return renderSearchTile(entry.obj, idx, topItems.length, 'top');
  }).join('');

  if (topItems.length === 1) {
    html += '<div class="sr-empty">No searches yet. Add a group or standalone search above.</div>';
  }

  list.innerHTML = html;
  wireListEvents();
  if (typeof pwWireEntry === 'function') pwWireEntry();

  // Fetch unseen counts (from the 7-day archive) in parallel and update badges
  const allKeys = [
    ...srData.groups.map(g => ({ id: g.id, key: g.digestKey, type: 'group' })),
    ...srData.searches.filter(s => !s.groupId).map(s => ({ id: s.id, key: s.digestKey, type: 'search' }))
  ];

  const setBadge = (badge, count) => {
    if (!badge) return;
    if (count > 0) {
      badge.textContent = count > 999 ? '1K+' : String(count);
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }
  };

  await Promise.all(allKeys.map(async ({ id, key, type }) => {
    try {
      const res = await fetch(`${WORKER}/player-digest-json?key=${key}_archive`);
      const data = await res.json();
      const items = data.items || [];
      const unseen = items.filter(i => !i.seen).length;
      setBadge(document.getElementById(`sr-badge-${type}-${id}`), unseen);

      // Mark the section holding it, so a closed section still shows there's something unread
      const owner = (type === 'group' ? srData.groups : srData.searches).find(o => o.id === id);
      const dot = owner?.sectionId && document.getElementById(`sr-dot-${owner.sectionId}`);
      if (dot && unseen) dot.hidden = false;

      if (type === 'group') {
        const bySearch = {};
        items.forEach(i => {
          if (i.searchId && !i.seen) bySearch[i.searchId] = (bySearch[i.searchId] || 0) + 1;
        });
        srData.searches.filter(s => s.groupId === id).forEach(s => {
          setBadge(document.getElementById(`sr-badge-search-${s.id}`), bySearch[s.id] || 0);
        });
      }
    } catch(e) {}
  }));
}

function moveWithinContainer(type, id, direction, containerId) {
  const sectionId = containerId === 'top' ? null : containerId;
  const items = getContainerItems(sectionId);
  items.forEach((it, i) => { it.obj.order = i; });
  const idx = items.findIndex(it => it.type === type && it.obj.id === id);
  if (idx === -1) return;
  const swapIdx = idx + direction;
  if (swapIdx < 0 || swapIdx >= items.length) return;
  const tmp = items[idx].obj.order;
  items[idx].obj.order = items[swapIdx].obj.order;
  items[swapIdx].obj.order = tmp;
}

function wireListEvents() {
  // Close menus on outside click
  document.addEventListener('click', e => {
    if (!e.target.closest('.sr-menu-wrap')) {
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
    }
  });

  // Menu buttons
  document.querySelectorAll('.sr-menu-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      const name = btn.closest('.sr-tile-row').querySelector('.sr-tile-name').textContent;
      srActionSheet(name, [...document.getElementById(`srm-${id}`).querySelectorAll('.sr-menu-item')]);
    };
  });

  // Chevron: expand/collapse a group's individual searches
  document.querySelectorAll('.sr-chevron-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const panel = document.getElementById(`sr-group-searches-${btn.dataset.id}`);
      if (!panel) return;
      const isOpen = panel.style.display !== 'none';
      panel.style.display = isOpen ? 'none' : 'block';
      btn.textContent = isOpen ? '▸' : '▾';
      btn.classList.toggle('open', !isOpen);
      if (isOpen) {
        srUIState.openGroups.delete(btn.dataset.id);
      } else {
        srUIState.openGroups.add(btn.dataset.id);
      }
    };
  });


  // Tile click: open Results (group aggregate, standalone search, or an individual search within a group)
  document.querySelectorAll('.sr-tile-main').forEach(el => {
    el.onclick = () => {
      srUIState.scrollY = window.scrollY;
      if (el.dataset.searchid) {
        const search = srData.searches.find(s => s.id === el.dataset.searchid);
        showDigest(el.dataset.groupdigestkey, el.dataset.label, el.dataset.searchid, search);
      } else if (el.dataset.type === 'group') {
        const group = srData.groups.find(g => g.id === el.dataset.id);
        showDigest(el.dataset.digestkey, el.dataset.label, undefined, group);
      } else {
        const search = srData.searches.find(s => s.id === el.dataset.id);
        showDigest(el.dataset.digestkey, el.dataset.label, undefined, search);
      }
    };
  });

  // Edit group
  document.querySelectorAll('.sr-menu-edit-group').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const group = srData.groups.find(g => g.id === btn.dataset.id);
      if (!group) return;
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      openGroupForm(group);
    };
  });

  // Add search to group
  document.querySelectorAll('.sr-menu-add-search-to-group').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      openSearchForm(null, btn.dataset.id);
    };
  });

  // Delete group
  document.querySelectorAll('.sr-menu-delete-group').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const group = srData.groups.find(g => g.id === btn.dataset.id);
      if (!await srConfirm(`Delete group "${group.label}" and all its searches?`)) return;
      const deleteKeys = [group.digestKey, group.digestKey + '_archive', group.digestKey + '_hourly'];
      srData.groups = srData.groups.filter(g => g.id !== group.id);
      srData.searches = srData.searches.filter(s => s.groupId !== group.id);
      await fetch(`${WORKER}/search-alerts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify({ groups: srData.groups, searches: srData.searches, deleteKeys })
      });
      renderList();
    };
  });

// Edit search
  document.querySelectorAll('.sr-menu-edit-search').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const search = srData.searches.find(s => s.id === btn.dataset.id);
      if (!search) return;
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      openSearchForm(search);
    };
  });

  // Duplicate search
  document.querySelectorAll('.sr-menu-duplicate-search').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      duplicateSearch(btn.dataset.id);
    };
  });

// Section chevron: expand/collapse, persisted per section
  document.querySelectorAll('.sr-section-chevron').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const section = srData.sections.find(sec => sec.id === btn.dataset.sectionId);
      if (!section) return;
      section.expanded = !section.expanded;
      const panel = document.getElementById(`sr-section-items-${section.id}`);
      if (panel) panel.style.display = section.expanded ? 'block' : 'none';
      btn.textContent = section.expanded ? '▾' : '▸';
      btn.classList.toggle('open', section.expanded);
      await saveData();
    };
  });

  // Rename section
  document.querySelectorAll('.sr-menu-rename-section').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      const section = srData.sections.find(sec => sec.id === btn.dataset.id);
      if (!section) return;
      const newLabel = await srAskName('Section name', section.label);
      if (!newLabel || !newLabel.trim()) return;
      section.label = newLabel.trim();
      await saveData();
      renderList();
    };
  });

  // Delete section (unassigns its groups/searches back to the top level, doesn't delete them)
  document.querySelectorAll('.sr-menu-delete-section').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const section = srData.sections.find(sec => sec.id === btn.dataset.id);
      if (!section) return;
      if (!await srConfirm(`Delete section "${section.label}"? Its groups and searches move back to the main list.`)) return;
      srData.groups.forEach(g => { if (g.sectionId === section.id) g.sectionId = null; });
      srData.searches.forEach(s => { if (s.sectionId === section.id) s.sectionId = null; });
      srData.sections = srData.sections.filter(sec => sec.id !== section.id);
      await saveData();
      renderList();
    };
  });

  // Move up/down (groups, standalone searches, and sections — scoped to whichever container they're in)
  document.querySelectorAll('.sr-menu-move-up').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (btn.disabled) return;
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      moveWithinContainer(btn.dataset.toptype, btn.dataset.id, -1, btn.dataset.container);
      await saveData();
      renderList();
    };
  });
  document.querySelectorAll('.sr-menu-move-down').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (btn.disabled) return;
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      moveWithinContainer(btn.dataset.toptype, btn.dataset.id, 1, btn.dataset.container);
      await saveData();
      renderList();
    };
  });

  // Delete search
  document.querySelectorAll('.sr-menu-delete-search').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const search = srData.searches.find(s => s.id === btn.dataset.id);
      if (!await srConfirm(`Delete "${search.label}"?`)) return;
      const deleteKeys = [search.digestKey, search.digestKey + '_archive', search.digestKey + '_hourly'];
      srData.searches = srData.searches.filter(s => s.id !== search.id);
      await fetch(`${WORKER}/search-alerts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify({ groups: srData.groups, searches: srData.searches, deleteKeys })
      });
      renderList();
    };
  });

  // Run: group (aggregate, all searches) or standalone search
  document.querySelectorAll('.sr-menu-run').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      const digestKey = btn.dataset.digestkey;
      const label = btn.dataset.label;
      const owner = srData.groups.find(g => g.digestKey === digestKey) || srData.searches.find(s => s.digestKey === digestKey);
      const original = btn.textContent;
      btn.textContent = '⏳ Running...';
      btn.disabled = true;
      try {
        await fetch(`${WORKER}/run-search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
          body: JSON.stringify({ digestKey })
        });
        btn.textContent = original;
        btn.disabled = false;
        showDigest(digestKey, label, undefined, owner);
      } catch(err) {
        btn.textContent = original;
        btn.disabled = false;
      }
    };
  });

  // Run: a single search within a group (writes into the group's digest, tagged by searchId)
  document.querySelectorAll('.sr-menu-run-search').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      document.querySelectorAll('.sr-menu-dropdown').forEach(d => d.style.display = 'none');
      const digestKey = btn.dataset.groupDigestkey;
      const searchId = btn.dataset.id;
      const label = btn.dataset.label;
      const search = srData.searches.find(x => x.id === searchId);
      const original = btn.textContent;
      btn.textContent = '⏳ Running...';
      btn.disabled = true;
      try {
        await fetch(`${WORKER}/run-search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
          body: JSON.stringify({ digestKey, searchId })
        });
        btn.textContent = original;
        btn.disabled = false;
        showDigest(digestKey, label, searchId, search);
      } catch(err) {
        btn.textContent = original;
        btn.disabled = false;
      }
    };
  });
}

// ── Group Form ────────────────────────────────────────────────────────────────
function populateSectionSelect(selectId, currentValue) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  sel.innerHTML = '<option value="">No Section</option>' +
    srData.sections.map(sec => `<option value="${sec.id}">${sec.label}</option>`).join('');
  sel.value = currentValue || '';
}

function openGroupForm(group) {
  const wrap = document.getElementById('sr-group-form-wrap');
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:1000;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow-y:auto;';
  document.getElementById('sr-form-wrap').style.display = 'none';
  document.getElementById('sr-group-form-title').textContent = group ? 'Edit Group' : 'New Group';
  wireChips('sr-group-schedule-chips');
  wireChips('sr-group-push-chips');
  populateSectionSelect('sr-group-section-select', group ? group.sectionId : '');

  if (group) {
    document.getElementById('sr-group-label').value = group.label || '';
    setChip('sr-group-schedule-chips', group.schedule || 'hourly');
    setChip('sr-group-push-chips', group.pushPlayers || '');
    document.getElementById('sr-group-notify').checked = group.notify !== false;
    document.getElementById('sr-group-daily-digest').checked = group.dailyDigest || false;
    document.getElementById('sr-group-save-btn').onclick = async () => {
      group.label = document.getElementById('sr-group-label').value.trim();
      group.sectionId = document.getElementById('sr-group-section-select').value || null;
      group.schedule = getChipVal('sr-group-schedule-chips') || 'hourly';
      group.notify = document.getElementById('sr-group-notify').checked;
      group.pushPlayers = getChipVal('sr-group-push-chips');
      group.dailyDigest = document.getElementById('sr-group-daily-digest').checked;
      await saveData();
      closeGroupForm();
      renderList();
    };
  } else {
    document.getElementById('sr-group-label').value = '';
    setChip('sr-group-schedule-chips', 'hourly');
    setChip('sr-group-push-chips', '');
    document.getElementById('sr-group-notify').checked = false;
    document.getElementById('sr-group-daily-digest').checked = false;
    document.getElementById('sr-group-save-btn').onclick = saveGroup;
  }
  srCloseSheet();
  srRefreshRows();
}

// Pop-up list of actions. Each option presses an existing (hidden) button.
function srActionSheet(title, items) {
  const { sheet, close } = fpSheet(title);
  const box = document.createElement('div');
  box.className = 'sr-opts';
  for (const item of items) {
    const isRun = item.matches('.sr-menu-run, .sr-menu-run-search');
    const b = fpButton(item.textContent, false, 'sr-opt' + (item.matches('.sr-menu-delete') ? ' excl' : ''), async () => {
      // Run stays open to show progress until the results load
      if (isRun) {
        b.disabled = true;
        b.textContent = '⏳ Running...';
        await item.onclick({ stopPropagation() {} });
        close();
      } else {
        close();
        item.click();
      }
    });
    b.disabled = item.disabled;
    box.appendChild(b);
  }
  sheet.appendChild(box);
}

// Yes/no box in the same style; resolves false if closed
function srConfirm(message) {
  return new Promise(resolve => {
    let ok = false;
    const { sheet, close } = fpSheet(message, () => resolve(ok));
    const box = document.createElement('div');
    box.className = 'sr-opts';
    box.append(
      fpButton('Delete', false, 'sr-opt excl', () => { ok = true; close(); }),
      fpButton('Cancel', false, 'sr-opt', () => close())
    );
    sheet.appendChild(box);
  });
}

// Small name box in the same style as the pickers; resolves to the text, or null if closed
function srAskName(title, value = '') {
  return new Promise(resolve => {
    let result = null;
    const { sheet, close } = fpSheet(title, () => resolve(result));
    const input = document.createElement('input');
    input.className = 'sr-input';
    input.value = value;
    input.placeholder = title;
    const save = () => { if (input.value.trim()) { result = input.value.trim(); close(); } };
    input.onkeydown = e => { if (e.key === 'Enter') save(); };
    sheet.append(input, fpButton('Save', false, 'sr-save-btn sr-sheet-done', save));
    input.focus();
  });
}

function closeGroupForm() {
  document.getElementById('sr-group-form-wrap').style.cssText = 'display:none';
  document.getElementById('sr-group-label').value = '';
  document.getElementById('sr-group-save-btn').onclick = saveGroup;
}

async function saveGroup() {
  const label = document.getElementById('sr-group-label').value.trim();
  if (!label) return;
  const id = 'grp_' + Date.now();
  const digestKey = label.toLowerCase().replace(/\s+/g, '_') + '_digest';
  srData.groups.push({
    id, label, digestKey,
    sectionId: document.getElementById('sr-group-section-select').value || null,
    schedule: getChipVal('sr-group-schedule-chips') || 'hourly',
    notify: document.getElementById('sr-group-notify').checked,
    pushPlayers: getChipVal('sr-group-push-chips'),
    dailyDigest: document.getElementById('sr-group-daily-digest').checked
  });
  await saveData();
  closeGroupForm();
  renderList();
}

// ── Search Form ───────────────────────────────────────────────────────────────
function duplicateSearch(id) {
  const search = srData.searches.find(s => s.id === id);
  if (!search) return;
  openSearchForm(search);
  document.getElementById('sr-form-title').textContent = 'Duplicate Search';
  document.getElementById('sr-label').value = `${search.label} (copy)`;
  document.getElementById('sr-save-btn').onclick = saveSearch;
}

function openSearchForm(search, presetGroupId) {
  const wrap = document.getElementById('sr-form-wrap');
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:1000;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow-y:auto;';
  document.getElementById('sr-group-form-wrap').style.display = 'none';
  document.getElementById('sr-form-title').textContent = search ? 'Edit Search' : 'New Search Alert';
  wireForm();

  // Load and render fav sellers
  fetch(`${WORKER}/sb-data`).then(r => r.json()).then(data => {
    const favs = data.favSellers || [];
    const container = document.getElementById('sr-fav-sellers-chips');
    if (!container) return;
    container.innerHTML = favs.map(s => `
      <button class="sr-chip-btn sr-fav-seller-chip" data-seller="${s}">${s}</button>
    `).join('');
    container.querySelectorAll('.sr-fav-seller-chip').forEach(btn => {
      btn.onclick = () => {
        const field = document.getElementById('sr-seller');
        const current = field.value.trim();
        field.value = current ? `${current},${btn.dataset.seller}` : btn.dataset.seller;
      };
    });
  });

  // Section first; the group list only offers groups in that section
  const sel = document.getElementById('sr-group-select');
  const sectionSel = document.getElementById('sr-section-select');
  const currentGroup = srData.groups.find(g => g.id === (search ? search.groupId : presetGroupId));
  // A grouped search always sits in its group's section
  const startSection = currentGroup ? currentGroup.sectionId : (search ? search.sectionId : '');
  populateSectionSelect('sr-section-select', startSection);
  populateGroupSelect(sectionSel.value);

  if (search) {
    document.getElementById('sr-label').value = search.label || '';
    document.getElementById('sr-query').value = search.query || '';
    plWrite(search.prospectList || null);
    document.getElementById('sr-seller').value = search.seller || '';
    document.getElementById('sr-keywords').value = (search.priorityKeywords || []).join(', ');
    document.getElementById('sr-serial').checked = search.serial || false;
    document.getElementById('sr-us-only').checked = search.usOnly || false;
    // In a Per search group an unset search follows the group's Notify
    document.getElementById('sr-notify').checked = srPerSearchGroup(currentGroup?.id) ? (search.notify ?? currentGroup.notify !== false) : search.notify !== false;
    document.getElementById('sr-min-price').value = search.minPrice || '';
    document.getElementById('sr-max-price').value = search.maxPrice || '';
    document.getElementById('sr-include-keywords').value = search.includeKeywords || '';
    document.getElementById('sr-exclude-keywords').value = search.excludeKeywords || '';
    srShowKeywordFilters();
    document.getElementById('sr-daily-digest').checked = search.dailyDigest || false;
    document.getElementById('sr-show-on-home').checked = search.showOnHome || false;
    sel.value = currentGroup ? currentGroup.id : '';
    setChip('sr-seller-mode-chips', search.sellerMode || 'exclude');
    setChip('sr-category-chips', search.categoryType || 'sports');
    setChip('sr-sport-chips', search.sport || '');
    document.getElementById('sr-sport-row').style.display = (search.categoryType || 'sports') === 'sports' ? '' : 'none';
    setChip('sr-condition-chips', search.condition || '');
    setChip('sr-type-chips', search.listingType || 'BOTH');
    setChip('sr-schedule-chips', search.schedule || 'hourly');
    setChip('sr-include-logic', search.includeLogic || 'OR');
    setChip('sr-player-chips', search.playerFilter || '');
    setChip('sr-push-chips', search.pushPlayers || '');
    srShowPlayerRow();

    // Show/hide schedule+notify based on group
    updateScheduleNotifyVisibility(sel.value);

    document.getElementById('sr-save-btn').onclick = async () => {
      search.label = document.getElementById('sr-label').value.trim();
      search.prospectList = plRead() || undefined;
      search.query = search.prospectList ? '' : document.getElementById('sr-query').value.trim();
      search.seller = document.getElementById('sr-seller').value.trim();
      search.groupId = document.getElementById('sr-group-select').value || null;
      search.sectionId = document.getElementById('sr-section-select').value || null;
      search.sellerMode = getChipVal('sr-seller-mode-chips') || 'exclude';
      search.categoryType = getChipVal('sr-category-chips') || 'sports';
      search.sport = getChipVal('sr-sport-chips');

      search.condition = getChipVal('sr-condition-chips');
      search.serial = document.getElementById('sr-serial').checked;
      search.usOnly = document.getElementById('sr-us-only').checked;
      search.listingType = getChipVal('sr-type-chips') || 'BOTH';
      search.schedule = usesOwnSchedule(search.groupId) ? (getChipVal('sr-schedule-chips') || 'hourly') : null;
      search.notify = srNotifyValue(search.groupId);
      search.priorityKeywords = document.getElementById('sr-keywords').value.trim().split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
      search.minPrice = document.getElementById('sr-min-price').value || '';
      search.maxPrice = document.getElementById('sr-max-price').value || '';
      search.includeKeywords = document.getElementById('sr-include-keywords').value || '';
      search.includeLogic = getChipVal('sr-include-logic') || 'OR';
      search.excludeKeywords = document.getElementById('sr-exclude-keywords').value || '';
      search.playerFilter = srPlayerValue();
      search.pushPlayers = srPushValue(search.groupId);
      search.dailyDigest = document.getElementById('sr-daily-digest').checked;
      search.showOnHome = document.getElementById('sr-show-on-home').checked;
      await saveData();
      closeSearchForm();
      renderList();
    };
  } else {
    clearSearchForm();
    if (currentGroup) {
      sectionSel.value = startSection || '';
      populateGroupSelect(sectionSel.value);
      sel.value = presetGroupId;
      updateScheduleNotifyVisibility(presetGroupId);
      srDefaultNotify(presetGroupId);
    }
    document.getElementById('sr-save-btn').onclick = saveSearch;
  }

  srCloseSheet();
  srRefreshRows();

  // Update visibility when group changes
  sel.onchange = () => { updateScheduleNotifyVisibility(sel.value); srDefaultNotify(sel.value); };
  sectionSel.onchange = () => {
    populateGroupSelect(sectionSel.value);
    updateScheduleNotifyVisibility(sel.value);
  };
}

// ── Search form rows: one row per setting, tap for a small picker ─────────────
// The original controls are moved into the pickers, so save/load logic reads them unchanged.
let srRows = [];

function srBuildFormRows() {
  const form = document.querySelector('#sr-form-wrap .sr-form');
  const $ = id => document.getElementById(id);
  const rowOf = id => $(id).closest('.sr-form-row');
  const chipText = id => document.querySelector(`#${id} .sr-chip-btn.on`)?.textContent.trim() || '';
  const selText = id => $(id).selectedOptions[0]?.textContent || '';
  const onOff = id => $(id).checked ? 'On' : 'Off';
  const shown = el => el.style.display !== 'none';

  const chips = (label, chipsId, quiet, els, extra = {}) =>
    ({ label, els: els || [rowOf(chipsId)], value: () => chipText(chipsId), quiet, pick: true, ...extra });
  const select = (label, id, quiet) =>
    ({ label, els: [rowOf(id)], value: () => selText(id), quiet, select: id, pick: true });
  const toggle = (label, id, els, extra = {}) =>
    ({ label, els, value: () => onOff(id), quiet: 'Off', toggle: id, pick: true, ...extra });

  const priceRows = [rowOf('sr-min-price'), rowOf('sr-max-price')];
  const moreEls = [rowOf('sr-serial'), rowOf('sr-us-only'), rowOf('sr-pl-tier'), $('sr-pl-detail'), $('sr-kw-filter-wrap')];
  const sellerRow = document.querySelector('#sr-form-wrap .sr-seller-row');

  const groups = [
    ['What to find', [
      chips('Category', 'sr-category-chips', 'All'),
      chips('Sport', 'sr-sport-chips', 'All'),
      chips('Players', 'sr-player-chips', 'Everyone', [$('sr-player-wrap')]),
      chips('Condition', 'sr-condition-chips', 'Any'),
      chips('Listing type', 'sr-type-chips', 'Both'),
      { label: 'Price', els: priceRows, quiet: 'Any price', value: () => {
        const a = $('sr-min-price').value, b = $('sr-max-price').value;
        return a && b ? `$${a}–$${b}` : a ? `$${a} and up` : b ? `Up to $${b}` : 'Any price';
      } },
      { label: 'Seller', els: [sellerRow], quiet: 'Any seller', value: () => {
        const v = $('sr-seller').value.trim();
        return !v ? 'Any seller' : `${getChipVal('sr-seller-mode-chips') === 'include' ? 'Only' : 'Not'} ${v}`;
      } },
      { label: 'More filters', els: moreEls, quiet: 'None', value: () => [
        $('sr-serial').checked && 'Serial numbered',
        $('sr-us-only').checked && 'US only',
        getChipVal('sr-pl-tier') && chipText('sr-pl-tier'),
        ($('sr-include-keywords').value.trim() || $('sr-exclude-keywords').value.trim()) && 'Keywords'
      ].filter(Boolean).join(', ') || 'None' }
    ]],
    ['Alerts', [
      chips('Schedule', 'sr-schedule-chips', '', [$('sr-schedule-row')]),
      toggle('Notify', 'sr-notify', [$('sr-notify-row')]),
      // One pop-up for both: Stars/HOF naming (standalone searches) and this search's push keywords
      { label: 'Push players & keywords', els: [$('sr-push-row'), $('sr-keywords-wrap')], quiet: 'Off', pick: true, stay: true,
        visible: () => !shown($('sr-notify-row')) || $('sr-notify').checked,
        value: () => [shown($('sr-push-row')) && getChipVal('sr-push-chips') && chipText('sr-push-chips'), $('sr-keywords').value.trim()].filter(Boolean).join(' · ') || 'Off' },
      // Daily digest only applies to standalone searches
      toggle('Daily digest', 'sr-daily-digest', [$('sr-daily-digest-row')], { visible: () => !$('sr-group-select').value })
    ]],
    ['Filed under', [select('Section', 'sr-section-select', 'No Section'), select('Group', 'sr-group-select', 'Standalone')]]
  ];

  srRows = [];
  srAssembleRows(form, groups, ['sr-cancel-btn', 'sr-form-title', 'sr-save-btn']);
  srBuildGroupRows();
}

// Same rows for New / Edit Group
function srBuildGroupRows() {
  const $ = id => document.getElementById(id);
  const form = document.querySelector('#sr-group-form-wrap .sr-form');
  const rowOf = id => $(id).closest('.sr-form-row');
  const chipText = id => document.querySelector(`#${id} .sr-chip-btn.on`)?.textContent.trim() || '';
  const chips = (label, id, quiet, extra = {}) => ({ label, els: [rowOf(id)], value: () => chipText(id), quiet, pick: true, ...extra });
  const toggle = (label, id) => ({ label, els: [rowOf(id)], value: () => $(id).checked ? 'On' : 'Off', quiet: 'Off', toggle: id, pick: true });
  srAssembleRows(form, [
    ['Alerts', [
      chips('Schedule', 'sr-group-schedule-chips', ''),
      toggle('Notify', 'sr-group-notify'),
      // In a Per search group each search picks its own Notify, so push naming still applies
      chips('Name players in push', 'sr-group-push-chips', 'Off', { visible: () => $('sr-group-notify').checked || getChipVal('sr-group-schedule-chips') === 'per_search' }),
      toggle('Daily digest', 'sr-group-daily-digest')
    ]],
    ['Filed under', [{ label: 'Section', els: [rowOf('sr-group-section-select')], select: 'sr-group-section-select', pick: true,
      value: () => $('sr-group-section-select').selectedOptions[0]?.textContent || '', quiet: 'No Section' }]]
  ], ['sr-group-cancel-btn', 'sr-group-form-title', 'sr-group-save-btn']);
}

// Lays a form out as Cancel / title / Save over grouped rows, each opening its own picker
function srAssembleRows(form, groups, headIds) {
  const $ = id => document.getElementById(id);
  const shown = el => el.style.display !== 'none';
  const head = document.createElement('div');
  head.className = 'sr-fhead';
  head.append(...headIds.map($));
  const oldBtns = form.querySelector('.sr-form-btns');
  oldBtns.remove();
  form.querySelectorAll(':scope > .sr-form-section').forEach(el => el.remove());
  form.prepend(head);
  form.classList.add('sr-form-rows');

  const backdrop = document.createElement('div');
  backdrop.className = 'sr-sheet-back';
  backdrop.onclick = e => { if (e.target === backdrop) srCloseSheet(); };

  for (const [title, defs] of groups) {
    const h = document.createElement('div');
    h.className = 'sr-rows-title';
    h.textContent = title;
    const box = document.createElement('div');
    box.className = 'sr-rows';
    form.append(h, box);
    for (const def of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sr-row';
      btn.innerHTML = '<span></span><span class="sr-row-val"></span>';
      btn.firstChild.textContent = def.label;
      box.appendChild(btn);

      const sheet = document.createElement('div');
      sheet.className = 'sr-sheet';
      const st = document.createElement('div');
      st.className = 'sr-sheet-title';
      st.textContent = def.label;
      sheet.appendChild(st);
      const opts = document.createElement('div');
      opts.className = 'sr-opts';
      if (def.select || def.toggle) sheet.appendChild(opts);
      const body = document.createElement('div');
      body.className = def.select || def.toggle ? 'sr-sheet-src' : def.pick ? 'sr-sheet-pick' : 'sr-sheet-body';
      body.append(...def.els);
      sheet.appendChild(body);
      if (!def.pick || def.stay) {
        const done = document.createElement('button');
        done.type = 'button';
        done.className = 'sr-save-btn sr-sheet-done';
        done.textContent = 'Done';
        done.onclick = srCloseSheet;
        sheet.appendChild(done);
      }
      backdrop.appendChild(sheet);

      const row = { ...def, btn, sheet, opts };
      btn.onclick = () => {
        if (row.select) {
          const sel = $(row.select);
          srFillOptions(opts, [...sel.options].map(o => [o.value, o.textContent]), sel.value, v => {
            sel.value = v;
            sel.dispatchEvent(new Event('change'));
          });
        } else if (row.toggle) {
          const box = $(row.toggle);
          srFillOptions(opts, [['1', 'On'], ['', 'Off']], box.checked ? '1' : '', v => {
            box.checked = !!v;
            if (row.toggle === 'sr-notify') updateScheduleNotifyVisibility($('sr-group-select').value);
          });
        }
        backdrop.classList.add('open');
        sheet.classList.add('open');
      };
      // Single-choice chip pickers close as soon as one is tapped
      if (def.pick && !def.stay && !def.select && !def.toggle) {
        sheet.addEventListener('click', e => { if (e.target.closest('.sr-chip-btn')) srCloseSheet(); });
      }
      srRows.push(row);
    }
  }
  form.appendChild(backdrop);
  ['click', 'input', 'change'].forEach(ev => form.addEventListener(ev, srRefreshRows));
}

function srFillOptions(box, options, current, onPick) {
  box.innerHTML = '';
  for (const [value, text] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sr-opt' + (value === current ? ' on' : '');
    b.textContent = text;
    b.onclick = () => { onPick(value); srCloseSheet(); srRefreshRows(); };
    box.appendChild(b);
  }
}

function srCloseSheet() {
  document.querySelectorAll('.sr-sheet-back, .sr-sheet').forEach(el => el.classList.remove('open'));
}

function srRefreshRows() {
  for (const r of srRows) {
    const visible = r.els.some(el => el.style.display !== 'none') && (!r.visible || r.visible());
    r.btn.style.display = visible ? '' : 'none';
    const v = r.value();
    const out = r.btn.lastChild;
    out.textContent = `${v} ›`;
    out.classList.toggle('quiet', v === r.quiet);
  }
}

// Picking a Per search group starts Notify at that group's setting
function srDefaultNotify(groupId) {
  if (srPerSearchGroup(groupId)) document.getElementById('sr-notify').checked = srData.groups.find(g => g.id === groupId).notify !== false;
}

// Groups in the given section ('' = groups with no section), keeping the current pick if still valid
function populateGroupSelect(sectionId) {
  const sel = document.getElementById('sr-group-select');
  const previous = sel.value;
  sel.innerHTML = '<option value="">Standalone</option>';
  const known = new Set(srData.sections.map(sec => sec.id));
  srData.groups
    .filter(g => (known.has(g.sectionId) ? g.sectionId : '') === sectionId)
    .forEach(g => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.label;
      sel.appendChild(opt);
    });
  sel.value = [...sel.options].some(o => o.value === previous) ? previous : '';
}

// Standalone searches and searches in a "Per search" group pick their own schedule
function usesOwnSchedule(groupId) {
  const group = srData.groups.find(g => g.id === groupId);
  return !group || group.schedule === 'per_search';
}

// Per search groups let each search choose its own Notify
function srPerSearchGroup(groupId) {
  return srData.groups.find(g => g.id === groupId)?.schedule === 'per_search';
}
function srNotifyValue(groupId) {
  return groupId && !srPerSearchGroup(groupId) ? null : document.getElementById('sr-notify').checked;
}

function updateScheduleNotifyVisibility(groupId) {
  srShowPlayerRow();
  const hasGroup = !!groupId;
  const nightly = getChipVal('sr-schedule-chips') === 'nightly';
  document.getElementById('sr-schedule-row').style.display = usesOwnSchedule(groupId) ? '' : 'none';
  document.getElementById('sr-notify-row').style.display = (hasGroup ? !srPerSearchGroup(groupId) : nightly) ? 'none' : '';
  document.getElementById('sr-keywords-wrap').style.display = 'block'; // the Push keywords row hides itself when Notify is off
}

function closeSearchForm() {
  document.getElementById('sr-form-wrap').style.cssText = 'display:none';
  clearSearchForm();
  document.getElementById('sr-save-btn').onclick = saveSearch;
}

function clearSearchForm() {
  plWrite(null);
  document.getElementById('sr-label').value = '';
  document.getElementById('sr-query').value = '';
  document.getElementById('sr-seller').value = '';
  document.getElementById('sr-keywords').value = '';
  document.getElementById('sr-serial').checked = false;
  document.getElementById('sr-us-only').checked = false;
  document.getElementById('sr-notify').checked = false;
  document.getElementById('sr-min-price').value = '';
  document.getElementById('sr-max-price').value = '';
  document.getElementById('sr-include-keywords').value = '';
  document.getElementById('sr-exclude-keywords').value = '';
  srShowKeywordFilters();
  document.getElementById('sr-daily-digest').checked = false;
  document.getElementById('sr-show-on-home').checked = false;
  document.getElementById('sr-group-select').value = '';
  document.getElementById('sr-section-select').value = '';
  document.querySelectorAll('#sr-seller-mode-chips .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  document.querySelectorAll('#sr-category-chips .sr-chip-btn').forEach(b => b.classList.toggle('on', b.dataset.val === 'sports'));
  document.querySelectorAll('#sr-sport-chips .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  document.getElementById('sr-sport-row').style.display = '';
	document.querySelectorAll('#sr-condition-chips .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  document.querySelectorAll('#sr-type-chips .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  document.querySelectorAll('#sr-schedule-chips .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  document.querySelectorAll('#sr-include-logic .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  document.querySelectorAll('#sr-player-chips .sr-chip-btn').forEach((b,i) => b.classList.toggle('on', i===0));
  setChip('sr-push-chips', '');
  srShowPlayerRow();
  document.getElementById('sr-schedule-row').style.display = '';
  document.getElementById('sr-notify-row').style.display = '';
  document.getElementById('sr-keywords-wrap').style.display = 'block';
}

async function saveSearch() {
  const label = document.getElementById('sr-label').value.trim();
  const pl = plRead();
  const query = pl ? '' : document.getElementById('sr-query').value.trim();
  const seller = document.getElementById('sr-seller').value.trim();
  if (!label || (!query && !seller && !pl)) return;

  const groupId = document.getElementById('sr-group-select').value || null;
  const sectionId = document.getElementById('sr-section-select').value || null;
  const id = 'src_' + Date.now();
  const digestKey = label.toLowerCase().replace(/\s+/g, '_') + '_digest';
  const keywords = document.getElementById('sr-keywords').value.trim();

  srData.searches.push({
    id, label, query, seller, groupId, sectionId, digestKey, prospectList: pl || undefined,
    sellerMode: getChipVal('sr-seller-mode-chips') || 'exclude',
    categoryType: getChipVal('sr-category-chips') || 'sports',
    sport: getChipVal('sr-sport-chips'),
    condition: getChipVal('sr-condition-chips'),
    serial: document.getElementById('sr-serial').checked,
    usOnly: document.getElementById('sr-us-only').checked,
    listingType: getChipVal('sr-type-chips') || 'BOTH',
    schedule: usesOwnSchedule(groupId) ? (getChipVal('sr-schedule-chips') || 'hourly') : null,
    notify: srNotifyValue(groupId),
   dailyDigest: groupId ? null : document.getElementById('sr-daily-digest').checked,
    showOnHome: document.getElementById('sr-show-on-home').checked,
    priorityKeywords: keywords ? keywords.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : [],
    minPrice: document.getElementById('sr-min-price').value || '',
    maxPrice: document.getElementById('sr-max-price').value || '',
    includeKeywords: document.getElementById('sr-include-keywords').value || '',
    includeLogic: getChipVal('sr-include-logic') || 'OR',
    excludeKeywords: document.getElementById('sr-exclude-keywords').value || '',
    playerFilter: srPlayerValue(),
    pushPlayers: srPushValue(groupId)
  });

  await saveData();
  closeSearchForm();
  renderList();
}

// ── Chip helpers ──────────────────────────────────────────────────────────────
function getChipVal(groupId) {
  return document.querySelector(`#${groupId} .sr-chip-btn.on`)?.dataset.val || '';
}

function wireChips(groupId) {
  document.querySelectorAll(`#${groupId} .sr-chip-btn`).forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(`#${groupId} .sr-chip-btn`).forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
    };
  });
}

function setChip(groupId, val) {
  document.querySelectorAll(`#${groupId} .sr-chip-btn`).forEach(b => {
    b.classList.toggle('on', b.dataset.val === val);
  });
}

// Prospect Buy Score list: the query is built on the server from the current list, so the query box is not used.
function plRead() {
  const tier = getChipVal('sr-pl-tier'); if (!tier) return null;
  const range = tier === '5' ? { min: 5, max: 5 } : { min: 4, max: 4.99 };
  return { ...range, side: getChipVal('sr-pl-side') || 'hitter', base: document.getElementById('sr-pl-base').value.trim() };
}
function plWrite(pl) {
  setChip('sr-pl-tier', pl ? (pl.min >= 5 ? '5' : '4') : '');
  setChip('sr-pl-side', pl ? pl.side : 'hitter');
  document.getElementById('sr-pl-base').value = pl ? (pl.base ?? 'Bowman Chrome Auto') : 'Bowman Chrome Auto';
  plRefresh();
}
async function plRefresh() {
  const pl = plRead(), on = !!pl;
  document.getElementById('sr-pl-detail').style.display = on ? '' : 'none';
  document.getElementById('sr-query').style.display = on ? 'none' : '';
  const note = document.getElementById('sr-pl-count');
  if (!on) { note.textContent = ''; return; }
  note.textContent = 'Checking the list…';
  try {
    const d = await (await fetch(`${WORKER}/prospect-buy-list?min=${pl.min}&max=${pl.max}&side=${pl.side}`, { headers: { 'X-App-Key': APP_KEY } })).json();
    const n = (d.players || []).length, q = Math.max(1, Math.ceil(n / 100));
    const now = plRead();
    if (now && JSON.stringify(now) === JSON.stringify(pl)) note.textContent = `${n} ${pl.side}${n === 1 ? '' : 's'} on the list now (about ${q} eBay quer${q > 1 ? 'ies' : 'y'}). It updates itself with each new rankings post.`;
  } catch (e) { note.textContent = ''; }
}

function wireForm() {
  wireChips('sr-pl-tier'); wireChips('sr-pl-side');
  document.querySelectorAll('#sr-pl-tier .sr-chip-btn, #sr-pl-side .sr-chip-btn').forEach(b => b.addEventListener('click', plRefresh));
  wireChips('sr-seller-mode-chips');
  wireChips('sr-category-chips');
  wireChips('sr-sport-chips');
  document.querySelectorAll('#sr-category-chips .sr-chip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('sr-sport-row').style.display = btn.dataset.val === 'sports' ? '' : 'none';
    });
  });
  wireChips('sr-condition-chips');
  wireChips('sr-type-chips');
  wireChips('sr-include-logic');
  wireChips('sr-player-chips');
  wireChips('sr-push-chips');
  document.querySelectorAll('#sr-category-chips .sr-chip-btn, #sr-sport-chips .sr-chip-btn').forEach(b => b.addEventListener('click', srShowPlayerRow));
  wireChips('sr-schedule-chips');
  document.querySelectorAll('#sr-schedule-chips .sr-chip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      updateScheduleNotifyVisibility(document.getElementById('sr-group-select').value);
    });
  });
}

// ── Digest View ───────────────────────────────────────────────────────────────
let srSeller = { sel: new Set(), text: '' };   // seller filter for the open results page

// ── Stars filter: All → Stars (everyone on the saved player list) → HOF ───────
let srStarMode = '';          // '', 'stars' or 'hof'
const SR_STAR_SPORTS = ['Baseball'];   // sports that have a player list so far
// Whether a saved search can use the list: a sports search set to a listed sport, or All
function srStarsApply(s) {
  return !['gaming', 'nonsport'].includes(s.categoryType) && (!s.sport || SR_STAR_SPORTS.includes(s.sport));
}
// The search form only offers Players when the list fits the chosen category and sport
function srFormStarsApply() {
  return srStarsApply({ categoryType: getChipVal('sr-category-chips'), sport: getChipVal('sr-sport-chips') });
}
function srPlayerValue() {
  return srFormStarsApply() ? getChipVal('sr-player-chips') : '';
}
function srShowKeywordFilters() {
  const used = ['sr-include-keywords', 'sr-exclude-keywords'].some(id => document.getElementById(id).value.trim());
  document.getElementById('sr-kw-filter-wrap').style.display = used ? '' : 'none';
}
function srShowPlayerRow() {
  document.getElementById('sr-player-wrap').style.display = srFormStarsApply() ? '' : 'none';
  // A search in a group uses the group's push setting
  document.getElementById('sr-push-row').style.display = srFormStarsApply() && !document.getElementById('sr-group-select').value ? '' : 'none';
}
function srPushValue(groupId) {
  return !groupId && srFormStarsApply() ? getChipVal('sr-push-chips') : '';
}
let srStarPlayers = null;     // [{ key, hof }] once loaded
const SR_STAR_ALIASES = { 'ichiro suzuki': ['ichiro'], 'pete crow armstrong': ['pca'] };

// " name " form for whole-word matching: accents, periods and apostrophes dropped, other punctuation spaced
function srStarText(v) {
  return ' ' + foldText(v).replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}
function srStarKeys(players) {
  return players.flatMap(p => {
    const name = srStarText(p.name).trim().replace(/ (jr|sr|ii|iii)$/, '');
    return [name, ...(SR_STAR_ALIASES[name] || [])].map(n => ({ key: ` ${n} `, hof: p.tier === 'hof' }));
  });
}
function srStarMatch(title, mode) {
  const t = srStarText(title);
  return (srStarPlayers || []).some(p => (mode !== 'hof' || p.hof) && t.includes(p.key));
}
async function showDigest(digestKey, label, searchIdFilter, sortOwner, resume) {
  srSeller = { sel: new Set(), text: '' };
  srRenderedItems = [];
  const root = document.getElementById('sr-root');
  const key = digestKey + '_archive';

  // Default sort: remember the last choice for this search/group, otherwise
  // auctions default to ending-soonest and everything else to newest-listed.
  let sortMode = (sortOwner && sortOwner.lastSortMode)
    || (sortOwner && sortOwner.listingType === 'AUCTION' ? 'ending' : 'newest');
  let filterText = (resume && resume.filterText) || '';
  let showAll = !!(resume && resume.showAll);
  srStarMode = (resume && resume.starMode) || '';

  root.innerHTML = `
    <div class="sr-wrap">
      <div class="sr-digest-header">
        <button class="sr-back-btn" id="sr-back-btn">← Back</button>
        <div class="sr-digest-title">${label}</div>
        <div class="sr-digest-actions">
          <button class="sr-mark-past-btn" id="sr-mark-past-btn" title="Mark everything you've scrolled past as seen">Mark Seen</button>
          <button class="sr-mark-seen-btn" id="sr-mark-seen-btn">Mark All Seen</button>
        </div>
      </div>
      <div class="sr-digest-controls">
        <input class="sr-search-input" id="sr-digest-search" placeholder="Search titles or players...">
        <div class="sr-bar">
          <button type="button" class="sr-row" id="sr-sort-btn"><span>Sort</span><span class="sr-row-val"></span></button>
          <button type="button" class="sr-row" id="sr-show-all-btn"><span>Show</span><span class="sr-row-val"></span></button>
          <button type="button" class="sr-row" id="sr-star-btn"><span>Players</span><span class="sr-row-val"></span></button>
          <button type="button" class="sr-row" id="sr-seller-btn"><span>Seller</span><span class="sr-row-val"></span></button>
        </div>
      </div>
      <div class="sr-digest-count" id="sr-digest-count">—</div>
      <div id="sr-digest-list"><div class="sr-loading">Loading...</div></div>
    </div>
  `;

  // The count sticks right under the header, whatever height the header is on this screen
  const headerEl = root.querySelector('.sr-digest-header');
  const pinCount = () => {
    const count = document.getElementById('sr-digest-count');
    if (count && headerEl.offsetHeight) count.style.top = `${(parseFloat(getComputedStyle(headerEl).top) || 0) + headerEl.offsetHeight}px`;
  };
  if (window.ResizeObserver) new ResizeObserver(pinCount).observe(headerEl);
  window.addEventListener('resize', pinCount);
  pinCount();

  if (filterText) document.getElementById('sr-digest-search').value = filterText;
  srTrackResume({ digestKey, label, searchId: searchIdFilter || null }, () => ({ showAll, filterText, starMode: srStarMode }));

  const backToMain = async () => {
    await initSearchResults();
    window.scrollTo(0, srUIState.scrollY);
  };
  document.getElementById('sr-back-btn').onclick = backToMain;
  const rerender = () => renderDigestItems(allItems, sortMode, filterText, key, showAll);
  // Each control shows its current value and opens a small picker
  const setBar = (id, text, quiet) => {
    const out = document.querySelector(`#${id} .sr-row-val`);
    if (!out) return;
    out.textContent = `${text} ›`;
    out.classList.toggle('quiet', quiet);
  };
  const pickOne = (title, options, current, onPick) => {
    const { sheet, close } = fpSheet(title);
    const box = document.createElement('div');
    box.className = 'sr-opts';
    for (const [value, text] of options) box.appendChild(fpButton(text, value === current, 'sr-opt', () => { close(); onPick(value); }));
    sheet.appendChild(box);
  };

  const SORTS = [['newest', 'Newest listed'], ['oldest', 'Oldest listed'], ['ending', 'Ending soon']];
  const drawSortBtn = () => setBar('sr-sort-btn', { newest: 'Newest', oldest: 'Oldest', ending: 'Ending soon' }[sortMode] || 'Newest', sortMode === 'newest');
  document.getElementById('sr-sort-btn').onclick = () => pickOne('Sort', SORTS, sortMode, v => {
    sortMode = v;
    if (sortOwner) { sortOwner.lastSortMode = sortMode; saveData(); }
    drawSortBtn(); rerender();
  });
  drawSortBtn();

  const drawShowBtn = () => setBar('sr-show-all-btn', showAll ? 'All' : 'Unseen', !showAll);
  document.getElementById('sr-show-all-btn').onclick = () => pickOne('Show', [['', 'Unseen only'], ['1', 'All, including seen']], showAll ? '1' : '', v => {
    showAll = !!v;
    drawShowBtn();
    updateDigestCount(allItems, showAll);
    rerender();
  });
  drawShowBtn();

  const loadStars = async () => {
    if (srStarPlayers) return true;
    try {
      const res = await fetch(`${WORKER}/watch-players`);
      if (!res.ok) throw new Error('load failed');
      srStarPlayers = srStarKeys((await res.json()).players || []);
      return true;
    } catch (e) { return false; }
  };
  const drawStarBtn = () => setBar('sr-star-btn', srStarMode === 'hof' ? 'HOF' : srStarMode === 'stars' ? 'Stars' : 'Everyone', !srStarMode);
  document.getElementById('sr-star-btn').onclick = () => pickOne('Players', [['', 'Everyone'], ['stars', 'Stars'], ['hof', 'HOF']], srStarMode, async next => {
    if (next && !(await loadStars())) { setBar('sr-star-btn', 'Failed — try again', true); return; }
    srStarMode = next;
    drawStarBtn();
    rerender();
  });
  drawStarBtn();
  // No button on results for a sport without a list
  const members = !sortOwner ? [] : srData.groups.includes(sortOwner) ? srData.searches.filter(s => s.groupId === sortOwner.id) : [sortOwner];
  if (members.length && !members.some(srStarsApply)) {
    srStarMode = '';
    document.getElementById('sr-star-btn').style.display = 'none';
  }

  document.getElementById('sr-mark-seen-btn').onclick = async (e) => {
    const btn = e.currentTarget;
    // With Stars, a seller or search text filtering the list, only the listings it shows are marked
    const filtered = !!(srStarMode || srSeller.sel.size || srSeller.text || filterText);
    const targets = filtered ? srRenderedItems.filter(i => !i.seen) : allItems;
    if (filtered && targets.length === 0) {
      btn.textContent = 'Nothing to mark';
      setTimeout(() => { btn.textContent = 'Mark All Seen'; }, 1400);
      return;
    }
    const seenUrls = targets.map(i => i.url);
    const byUrl = filtered || !!searchIdFilter;
    btn.disabled = true;
    let res;
    try {
      res = await fetch(`${WORKER}/${byUrl ? 'mark-seen-urls' : 'mark-seen'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify(byUrl ? { key, urls: seenUrls } : { key })
      });
    } catch (err) {}
    // Stay on the listings if the save didn't go through
    if (!res || !res.ok) {
      btn.disabled = false;
      btn.textContent = 'Failed — try again';
      setTimeout(() => { btn.textContent = 'Mark All Seen'; }, 1400);
      return;
    }

    // Sync seen to counterpart Today key by URL overlap
    const otherKey = key.replace('_archive', '');
    try {
      await fetch(`${WORKER}/mark-seen-urls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify({ key: otherKey, urls: seenUrls })
      });
    } catch(e) {}

    // Filtered: stay here so the rest are still one tap away
    if (filtered) {
      const done = new Set(seenUrls);
      allItems = allItems.map(item => done.has(item.url) ? { ...item, seen: true } : item);
      btn.disabled = false;
      if (!btn.isConnected) return;
      updateDigestCount(allItems, showAll);
      renderDigestItems(allItems, sortMode, filterText, key, showAll);
      btn.textContent = `✓ ${seenUrls.length} marked seen`;
      setTimeout(() => { btn.textContent = 'Mark All Seen'; }, 1400);
      return;
    }

    // Back to the main list, unless you already left this page while it was saving
    if (btn.isConnected) await backToMain();
  };

  // Mark Seen: only the listings that have already scrolled past the top of the screen
  document.getElementById('sr-mark-past-btn').onclick = async (e) => {
    const btn = e.currentTarget;
    const flash = (text) => { btn.textContent = text; setTimeout(() => { btn.textContent = 'Mark Seen'; }, 1400); };
    const past = srGetScrolledPast();
    if (past.length === 0) { flash('Nothing above yet'); return; }
    const urls = past.map(i => i.url);

    // Remember the first card still on screen so the list doesn't jump when the marked ones drop out
    const line = srScrolledPastLine();
    const anchorCard = [...document.querySelectorAll('#sr-digest-list .sr-listing-card')].find(c => c.getBoundingClientRect().bottom > line + 1);
    const anchorUrl = anchorCard ? srRenderedItems[+anchorCard.dataset.i]?.url : null;
    const anchorOffset = anchorCard ? anchorCard.getBoundingClientRect().top - line : 0;

    btn.disabled = true;
    try {
      const res = await fetch(`${WORKER}/mark-seen-urls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify({ key, urls })
      });
      if (!res.ok) throw new Error('mark-seen failed');
    } catch (err) {
      btn.disabled = false;
      flash('Failed — try again');
      return;
    }
    // Keep today's key in sync, same as Mark All Seen
    try {
      await fetch(`${WORKER}/mark-seen-urls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
        body: JSON.stringify({ key: key.replace('_archive', ''), urls })
      });
    } catch (err) {}
    btn.disabled = false;

    const done = new Set(urls);
    allItems = allItems.map(item => done.has(item.url) ? { ...item, seen: true } : item);
    updateDigestCount(allItems, showAll);
    renderDigestItems(allItems, sortMode, filterText, key, showAll);
    if (!showAll && anchorUrl) {
      const idx = srRenderedItems.findIndex(i => i.url === anchorUrl);
      const card = idx >= 0 ? document.querySelector(`#sr-digest-list .sr-listing-card[data-i="${idx}"]`) : null;
      if (card) window.scrollBy(0, card.getBoundingClientRect().top - srScrolledPastLine() - anchorOffset);
    }
    flash(`✓ ${urls.length} marked seen`);
  };

  document.getElementById('sr-digest-search').oninput = (e) => {
    filterText = e.target.value.toLowerCase();
    renderDigestItems(allItems, sortMode, filterText, key, showAll);
  };
  // Seller filter: tick favorite sellers, or type any other seller
  let favs = [];
  const drawSellerBtn = () => {
    const picked = [...favs.filter(n => srSeller.sel.has(n.toLowerCase())), ...(srSeller.text ? [srSeller.text] : [])];
    setBar('sr-seller-btn', picked.join(', ') || 'All', !picked.length);
  };
  document.getElementById('sr-seller-btn').onclick = () => {
    const { sheet, close } = fpSheet('Seller', drawSellerBtn);
    const box = document.createElement('div');
    box.className = 'sr-opts';
    for (const n of favs) {
      const k = n.toLowerCase();
      const b = fpButton(n, srSeller.sel.has(k), 'sr-opt', () => {
        if (srSeller.sel.has(k)) srSeller.sel.delete(k); else srSeller.sel.add(k);
        b.classList.toggle('on'); rerender();
      });
      box.appendChild(b);
    }
    const input = document.createElement('input');
    input.className = 'sr-input';
    input.style.marginTop = '10px';
    input.placeholder = 'Another seller…';
    input.value = srSeller.text;
    input.oninput = () => { srSeller.text = input.value.trim().toLowerCase(); rerender(); };
    sheet.append(box, input,
      fpButton('Clear', false, 'sr-opt sr-sheet-clear', () => { srSeller = { sel: new Set(), text: '' }; rerender(); close(); }),
      fpButton('Done', false, 'sr-save-btn sr-sheet-done', close));
  };
  drawSellerBtn();
  fetch(`${WORKER}/sb-data`).then(r => r.json()).then(d => { favs = d.favSellers || []; drawSellerBtn(); }).catch(() => {});

  let allItems = [];
  try {
    const res = await fetch(`${WORKER}/player-digest-json?key=${key}`);
    const data = await res.json();
    allItems = data.items || [];
    if (searchIdFilter) allItems = allItems.filter(i => i.searchId === searchIdFilter);
    // Reopened with the Stars filter on: load the list first, or drop the filter if it can't load
    if (srStarMode && !(await loadStars())) { srStarMode = ''; drawStarBtn(); }
    updateDigestCount(allItems, showAll);
    renderDigestItems(allItems, sortMode, filterText, key, showAll);
    if (resume && resume.scrollY) srRestoreScroll(resume.scrollY);
  } catch(e) {
    document.getElementById('sr-digest-list').innerHTML = '<div class="sr-empty">Failed to load listings.</div>';
  }
}

// Auctions past their end time are hidden everywhere in the list and its counts
function srIsEndedAuction(item) {
  return item.type === 'Auction' && !!item.endDate && new Date(item.endDate) <= Date.now();
}

function updateDigestCount(items, showAll = false) {
  items = items.filter(i => !srIsEndedAuction(i));
  const countEl = document.getElementById('sr-digest-count');
  if (!countEl) return;
  const unseen = items.filter(i => !i.seen).length;
  if (showAll) {
    countEl.textContent = `${items.length} total`;
    countEl.style.color = 'var(--tx3)';
  } else if (unseen > 0) {
    countEl.textContent = `${unseen} unseen`;
    countEl.style.color = 'var(--acc)';
  } else {
    countEl.textContent = `${items.length} total`;
    countEl.style.color = 'var(--tx3)';
  }
}

function resolveItemPlayer(title) {
  const lc = (title || '').toLowerCase();
  let best = null;
  for (const p of (typeof phData !== 'undefined' && phData) || []) {
    const nm = (p.name || '').toLowerCase();
    if (nm && lc.includes(nm)) {
      if (!best || nm.length > best.name.toLowerCase().length) best = p;
    }
  }
  return best;
}
// Slabbed cards (PSA/BGS/SGC/CGC/CSG/HGA) get no estimate: the base-auto price x parallel multiplier is for raw cards. "PSA/DNA" only authenticates the signature.
function isGradedTitle(title) {
  return /\b(psa|bgs|sgc|cgc|csg|hga)\b/i.test(String(title || '').replace(/psa\s*\/?\s*dna/gi, ' '));
}
function getListingExpectedValue(title) {
  if (isGradedTitle(title)) return null;
  const player = resolveItemPlayer(title);
  if (!player) return null;
  const mult = getParallelMultiplier(title, player.name);
  if (mult === null) return null;
  const base = (player.price_cents || 0) / 100;
  if (base <= 0) return null;
  return base * mult;
}
// Estimated value vs the asking price / current bid, for the Watchlist and Home cards: {ev, pct (negative = under), color, text} or null.
function listingEstInfo(title, price) {
  const ev = getListingExpectedValue(title);
  const pr = parseFloat(price);
  if (ev === null || !(ev > 0)) return null;
  if (!(pr > 0)) return { ev, pct: null, color: 'var(--tx2)', text: `Est ${fmtMoney(ev)}` };
  const pct = Math.round((pr - ev) / ev * 100);
  const color = pct <= -10 ? '#4ade80' : pct >= 10 ? '#f87171' : '#eab308';
  return { ev, pct, color, text: `Est ${fmtMoney(ev)} · ${Math.abs(pct)}% ${pct <= 0 ? 'under' : 'over'}` };
}
// The listings currently on screen, in display order (card i on screen = srRenderedItems[i])
let srRenderedItems = [];

// Everything above this line has scrolled out of sight (under the sticky header + count bar)
function srScrolledPastLine() {
  const header = document.querySelector('.sr-digest-header');
  const count = document.getElementById('sr-digest-count');
  return Math.max(header ? header.getBoundingClientRect().bottom : 0, count ? count.getBoundingClientRect().bottom : 0);
}

// Unseen listings whose cards have fully scrolled past the top of the screen
function srGetScrolledPast() {
  const line = srScrolledPastLine();
  return [...document.querySelectorAll('#sr-digest-list .sr-listing-card')]
    .filter(card => card.getBoundingClientRect().bottom <= line + 1)
    .map(card => srRenderedItems[+card.dataset.i])
    .filter(item => item && !item.seen);
}

// Search Options (Card Ladder / COMC / eBay) for a card on screen: same menu as the Watchlist cards.
function srOpenSearchOptions(idx) {
  const item = srRenderedItems[idx];
  if (!item) return;
  const itemId = item.url.match(/itm\/(\d+)/)?.[1];
  showSearchOptionsModal(item.title, itemId ? 'wl:' + itemId : 'sr:' + item.url);
}

function renderDigestItems(allItems, sortMode, filterText, key, showAll = false) {
  const list = document.getElementById('sr-digest-list');
  if (!list) return;

  let items = allItems.filter(item => !srIsEndedAuction(item));

  // Filter to unseen only unless showAll
  if (!showAll) {
    items = items.filter(item => !item.seen);
  }

  // Filter by seller (any of the selected chips, or what was typed)
  if (srSeller.sel.size || srSeller.text) {
    items = items.filter(item => {
      const sl = (item.seller || '').toLowerCase();
      return sl && (srSeller.sel.has(sl) || (srSeller.text && sl.includes(srSeller.text)));
    });
  }

  // Filter by search text
  if (filterText) {
    items = items.filter(item => foldText(item.title).includes(foldText(filterText)));
  }

  // Filter to the saved player list
  if (srStarMode && srStarPlayers) {
    items = items.filter(item => srStarMatch(item.title, srStarMode));
  }

  // Sort
  if (sortMode === 'ending') {
    items.sort((a, b) => {
      if (!a.endDate && !b.endDate) return 0;
      if (!a.endDate) return 1;
      if (!b.endDate) return -1;
      return new Date(a.endDate) - new Date(b.endDate);
    });
  } else if (sortMode === 'deal') {   // Prospect Watch: biggest discount to the estimate first, no estimate last
    const pct = i => { const e = listingEstInfo(i.title, i.price); return e && e.pct !== null ? e.pct : 9999; };
    items.sort((a, b) => pct(a) - pct(b));
  } else if (sortMode === 'oldest') {
    items.sort((a, b) => new Date(a.date) - new Date(b.date));
  } else {
    items.sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  if (items.length === 0) {
    srRenderedItems = [];
    list.innerHTML = '<div class="sr-empty">No listings found.</div>';
    return;
  }

  srRenderedItems = items;
  list.innerHTML = items.map((item, idx) => {
    const date = new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const endDate = item.endDate ? new Date(item.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
    const ev = getListingExpectedValue(item.title);
    const prospect = resolveItemPlayer(item.title);
    let priceColor = '#fff';
    let evHtml = '';
    if (ev !== null) {
      const pct = (safeNum(item.price) - ev) / ev * 100;
      priceColor = pct <= -10 ? '#4ade80' : pct >= 10 ? '#f87171' : '#eab308';
      evHtml = ` <span class="sr-listing-ev" style="color:#fff">Est: ${fmtMoney(ev)}</span>`;
    }
    // Opens the prospect's modal (notes, history, score) for the player named in the title
    if (prospect) evHtml += ` <button class="sr-listing-prospect" data-n="${String(prospect.name).replace(/"/g, '&quot;')}" onclick="phShowModal(this.dataset.n)">Prospect ›</button>`;
    const itemId = item.url.match(/itm\/(\d+)/)?.[1];
    return `
      <div class="sr-listing-card" data-i="${idx}">
        ${item.image ? `<a class="sr-listing-imglink" href="${item.url}" target="_blank" rel="noopener"><img class="sr-listing-img" src="${item.image}" alt="${item.title}" loading="lazy"></a>` : ''}
        <a class="sr-listing-title" href="${item.url}" target="_blank" rel="noopener">${item.title}</a>
        <div class="sr-listing-meta">${item.type} · Listed ${date}${endDate ? ` · Ends ${endDate}` : ''}</div>
        ${itemId ? `<div class="wl-tcg" data-id="${itemId}" data-price="${safeNum(item.price) || ''}" data-auction="${item.type === 'Auction' ? 1 : 0}" data-title="${String(item.title).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>` : ''}
        <div class="sr-listing-bottom">
          <div class="sr-listing-price"><span style="color:${priceColor}">$${item.price}</span>${evHtml}</div>
          ${itemId ? `<button class="sr-listing-link sr-listing-copy" onclick="copyText('${itemId}', this)">Copy ID</button>` : ''}
          <button class="sr-listing-search" title="Search Options" onclick="srOpenSearchOptions(${idx})">🔍<span class="sr-btn-full"> Search</span></button>
          ${item.type === 'Auction' ? `<button class="sr-listing-snipe" onclick="openSnipeModal('${item.url.match(/itm\/(\d+)/)?.[1]}')">🎯 Snipe</button>` : ''}
          <button class="sr-listing-watch" onclick="addToWatch('${item.url.match(/itm\/(\d+)/)?.[1]}', this)">☆ Watch</button>
       </div>
      </div>
    `;
  }).join('');
  tcgDecorate(); // TCGplayer price on card game listings
}
