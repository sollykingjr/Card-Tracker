// ── Home ──────────────────────────────────────────────────────────────────────
let homeQuery = '';
let homeWatchItems = [];
let homeWatchFetched = 0;   // when the watch list was last loaded (ms)
let homeWatchTimer = null;
let homeWatchFailed = '';    // why the watch list couldn't be read, shown as a notice

const HOME_TILES = [
  ['cardtracker', 'Card Collection', '<rect x="4" y="3" width="12" height="17" rx="1.5"/><path d="M16 6l4 1.2-3.6 13L11 19"/>'],
  ['searchresults', 'Search Results', '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'],
  ['watchlist', 'eBay Watchlist', '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'],
  ['ebaylistings', 'eBay Listings', '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>'],
  ['portfolio', 'Portfolio', '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'],
  ['prospects', 'Prospects', '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'],
  ['searchbuilder', 'Search Builder', '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'],
  ['settings', 'Settings', '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>']
];

function renderHome() {
  const root = document.getElementById('home-root');

  root.innerHTML = `
    <div class="home-wrap">
      ${searchBarHTML('home', 'Search your collection...')}
      <div class="home-notes-wrap">
        <div class="home-label">Notifications</div>
        <div class="home-notes">
          <div id="auction-banner"></div>
          <div id="intake-banner"></div>
          <div id="tcg-banner"></div>
          <div id="tags-banner"></div>
          <div id="prospect-banner"></div>
        </div>
      </div>
      <div class="home-tiles">
        ${HOME_TILES.map(([s, label, icon]) => `<button class="home-tile" onclick="setSection('${s}')"><svg viewBox="0 0 24 24">${icon}</svg><span>${label}</span></button>`).join('')}
      </div>
    </div>
  `;

  wireSearchBar('home', () => homeQuery, v => homeQuery = v, () => {
    const q = homeQuery.trim().toLowerCase();
    renderSearchDropdown('home', q ? cards.filter(c => ctMatches(c, q)) : []);
  }, () => {
    ctOpenSearch(homeQuery);
    setSection('cardtracker');
  });

  homeRenderAuctions();
  homeLoadAuctions();
  clearInterval(homeWatchTimer);
  homeWatchTimer = setInterval(() => {
    if (section !== 'home') { clearInterval(homeWatchTimer); return; }
    homeRenderAuctions();
    homeLoadAuctions();
  }, 30000);
  if (typeof intakeRenderBanner === 'function') { intakeRenderBanner(); intakeRefreshCounts(); }
  if (typeof pibRenderBanner === 'function') { pibRenderBanner(); pibRefreshCounts(); }
  if (typeof cardTcgBanner === 'function') { cardTcgBanner(); cardTcgLoad().then(cardTcgBanner); }
  if (typeof ctTagBanner === 'function') { ctTagBanner(); Promise.all([ctLoadTags(), ctLoadInHand()]).then(ctTagBanner); }
}

// Shows what the Watchlist tab would (the same /watchlist request), then asks eBay for anything newer.
// At most every 5 minutes unless forced by the refresh button; a failed load is retried on the next tick.
async function homeLoadAuctions(force) {
  if (!force && Date.now() - homeWatchFetched < 5 * 60000) return;
  homeWatchFetched = Date.now();
  let loaded = false, why = '';
  for (const path of ['/watchlist', '/watchlist?refresh=1']) {
    try {
      const data = await (await fetch(WORKER_URL + path)).json();
      if (data.error) { why = data.error; continue; }
      homeWatchItems = data.items || [];
      loaded = true;
      homeRenderAuctions();
    } catch (e) { why = e.message; }
  }
  homeWatchFailed = loaded ? '' : why;
  if (!loaded) homeWatchFetched = 0;
  homeRenderAuctions();
}

// Auctions only, never Buy It Now: those ending within 1 hour, else within 24 hours, else no notice
function homeRenderAuctions() {
  const box = document.getElementById('auction-banner');
  if (!box) return;
  if (homeWatchFailed) {
    box.innerHTML = `<button class="intake-banner" onclick="setSection('watchlist')"><span>Couldn’t check watched auctions</span><span class="intake-banner-go">Open ›</span></button>`;
    return;
  }
  const left = homeWatchItems
    .filter(i => wlIsAuction(i) && i.endTime) // by eBay's listing type, same as the Watchlist tab
    .map(i => new Date(i.endTime).getTime() - Date.now())
    .filter(ms => ms > 0);
  let n = left.filter(ms => ms <= 3600000).length;
  let span = '1 hour';
  if (!n) { n = left.filter(ms => ms <= 86400000).length; span = '24 hours'; }
  box.innerHTML = n ? `<button class="intake-banner" onclick="setSection('watchlist')"><span>${n} watched auction${n === 1 ? ' ends' : 's end'} within ${span}</span><span class="intake-banner-go">Open ›</span></button>` : '';
}
