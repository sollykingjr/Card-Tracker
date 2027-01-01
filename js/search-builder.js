// =============================================================================
// SECTION 1: STATE (~1-65)
// =============================================================================

const SB = {
  players: [],

// Keywords — each kw has state: null | 'include' | 'exclude'
  kwState: {},        // e.g. { auto: 'include', graded: 'exclude' }
  kwLogic: 'OR',
  kwMode: 'include',  // current mode toggle: 'include' | 'exclude'

  // Custom keywords
  kwCustomInclude: [],
  kwCustomExclude: [],

  // Sets
  setSelected: {},
  setLogic: 'OR',
  setCustomInclude: [],
  setCustomExclude: [],

  // Decade/year — single include/exclude mode toggle
  decadeMode: 'include',
  decadesInclude: new Set(),
  decadesExclude: new Set(),
  yearsInclude: new Set(),
  yearsExclude: new Set(),
  yearRangeInclude: { from: '', to: '' },

// Team / Sport — unified include/exclude per item
  tagMode: 'include',
  sellerMode: 'include',
  teams: [],    // { name, mode: 'include'|'exclude' }
  sports: [],   // { name, mode: 'include'|'exclude' }

  // eBay filters
  ebayListingType: 'all',
  ebayUSOnly: false,
  ebaySort: 'newest',
  ebayPriceMin: '',
  ebayPriceMax: '',
  ebaySellers: [],   // { name, exclude: bool }
  ebayFavSellers: ['dcsports87', 'comc_consignment'],

  // COMC filters
  comcListingType: 'all',
  comcExcludeQuality: false,

// Saved searches & filter panel state
  savedSearches: [],
  outputPlatform: 'ebay',
};

// =============================================================================
// SECTION 2: KEYWORD & OPTION DEFINITIONS (~68-130)
// =============================================================================

const SB_KEYWORDS = [
  { id: 'auto',   label: 'Auto',   ebay: 'kw',      comc: 'kw', ebayParam: null },
  { id: 'hof',    label: 'HOF',    ebay: 'kw',      comc: 'kw', ebayParam: null },
  { id: 'rc',     label: 'RC',     ebay: 'kw',      comc: 'kw', ebayParam: null },
  { id: 'serial', label: 'Serial', ebay: 'feature', comc: 'kw', ebayParam: 'Features=Serial%2520Numbered' },
  { id: 'graded', label: 'Graded', ebay: 'feature', comc: 'kw', ebayParam: 'Graded=Yes' },
];

const SB_SPORT_OPTIONS = ['Baseball','Basketball','Football','Hockey','Soccer','Golf','MMA','Wrestling'];

const SB_TEAM_OPTIONS = [
  // MLB
  'Arizona Diamondbacks','Atlanta Braves','Baltimore Orioles','Boston Red Sox',
  'Chicago Cubs','Chicago White Sox','Cincinnati Reds','Cleveland Guardians',
  'Colorado Rockies','Detroit Tigers','Houston Astros','Kansas City Royals',
  'Los Angeles Angels','Los Angeles Dodgers','Miami Marlins','Milwaukee Brewers',
  'Minnesota Twins','New York Mets','New York Yankees','Oakland Athletics',
  'Philadelphia Phillies','Pittsburgh Pirates','San Diego Padres','San Francisco Giants',
  'Seattle Mariners','St. Louis Cardinals','Tampa Bay Rays','Texas Rangers',
  'Toronto Blue Jays','Washington Nationals',
  // NFL
  'Arizona Cardinals','Atlanta Falcons','Baltimore Ravens','Buffalo Bills',
  'Carolina Panthers','Chicago Bears','Cincinnati Bengals','Cleveland Browns',
  'Dallas Cowboys','Denver Broncos','Detroit Lions','Green Bay Packers',
  'Houston Texans','Indianapolis Colts','Jacksonville Jaguars','Kansas City Chiefs',
  'Las Vegas Raiders','Los Angeles Chargers','Los Angeles Rams','Miami Dolphins',
  'Minnesota Vikings','New England Patriots','New Orleans Saints','New York Giants',
  'New York Jets','Philadelphia Eagles','Pittsburgh Steelers','San Francisco 49ers',
  'Seattle Seahawks','Tampa Bay Buccaneers','Tennessee Titans','Washington Commanders',
  // NBA
  'Atlanta Hawks','Boston Celtics','Brooklyn Nets','Charlotte Hornets',
  'Chicago Bulls','Cleveland Cavaliers','Dallas Mavericks','Denver Nuggets',
  'Detroit Pistons','Golden State Warriors','Houston Rockets','Indiana Pacers',
  'Los Angeles Clippers','Los Angeles Lakers','Memphis Grizzlies','Miami Heat',
  'Milwaukee Bucks','Minnesota Timberwolves','New Orleans Pelicans','New York Knicks',
  'Oklahoma City Thunder','Orlando Magic','Philadelphia 76ers','Phoenix Suns',
  'Portland Trail Blazers','Sacramento Kings','San Antonio Spurs','Toronto Raptors',
  'Utah Jazz','Washington Wizards',
  // NHL
  'Anaheim Ducks','Arizona Coyotes','Boston Bruins','Buffalo Sabres',
  'Calgary Flames','Carolina Hurricanes','Chicago Blackhawks','Colorado Avalanche',
  'Columbus Blue Jackets','Dallas Stars','Detroit Red Wings','Edmonton Oilers',
  'Florida Panthers','Los Angeles Kings','Minnesota Wild','Montreal Canadiens',
  'Nashville Predators','New Jersey Devils','New York Islanders','New York Rangers',
  'Ottawa Senators','Philadelphia Flyers','Pittsburgh Penguins','San Jose Sharks',
  'Seattle Kraken','St. Louis Blues','Tampa Bay Lightning','Toronto Maple Leafs',
  'Utah Hockey Club','Vancouver Canucks','Vegas Golden Knights','Washington Capitals',
  'Winnipeg Jets',
];

const SB_DECADES = [
  { label: '1980s', val: '198' },
  { label: '1990s', val: '199' },
  { label: '2000s', val: '200' },
  { label: '2010s', val: '201' },
  { label: '2020s', val: '202' },
];

const SB_WORKER = API_BASE;

// =============================================================================
// SECTION 3: PLAYER DATA HELPERS (~133-185)
// =============================================================================

function sbGetProspectNames() {
  return (phData || []).map(p => ({ name: p.name || '', source: 'prospect' })).filter(p => p.name);
}

function sbGetPortfolioNames() {
  const seen = new Set();
  return (cards || [])
    .filter(c => c.player)
    .map(c => {
      const matched = (phData || []).find(p => normName(p.name) === normName(c.player));
      return matched ? matched.name : c.player;
    })
    .filter(n => { if (seen.has(n)) return false; seen.add(n); return true; })
    .map(n => ({ name: n, source: 'portfolio' }));
}

function sbGetAllPlayerNames() {
  const seen = new Set();
  const out = [];
  [...sbGetProspectNames(), ...sbGetPortfolioNames()].forEach(p => {
    const key = p.name.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(p); }
  });
  return out;
}

// The current Buy Score lists come from the backend (GET /prospect-buy-list): scores since the last Top Rankings post, graduated left out.
async function sbGetBuyScorePlayers(min, max, side) {
  const d = await pibCall('/prospect-buy-list?min=' + encodeURIComponent(min) + '&max=' + encodeURIComponent(max == null ? 5 : max) + (side ? '&side=' + side : ''));
  return (d.players || []).map(p => ({ name: p.name, source: 'prospect' }));
}

// =============================================================================
// SECTION 4: URL / STRING BUILDERS (~188-310)
// =============================================================================

function sbKwsForMode(mode) {
  return SB_KEYWORDS.filter(k => SB.kwState[k.id] === mode);
}

function sbBuildEbayURL() {
  const pNames = SB.players.map(p => p.name);
  if (!pNames.length) return '';

  const playerStr = pNames.length === 1 ? pNames[0] : '(' + pNames.join(',') + ')';

  const kwIncl = sbKwsForMode('include').filter(k => k.ebay === 'kw').map(k => k.id);
  const kwExcl = sbKwsForMode('exclude').filter(k => k.ebay === 'kw').map(k => k.id);
  const customIncl = SB.kwCustomInclude;
  const customExcl = SB.kwCustomExclude;

  let kwStr = '';
  const allIncl = [...kwIncl, ...customIncl];
  if (allIncl.length) {
    kwStr = SB.kwLogic === 'OR' && allIncl.length > 1
      ? '(' + allIncl.join(',') + ')'
      : allIncl.join(' ');
  }
  const exclStr = [...kwExcl, ...customExcl].map(k => '-' + k).join(' ');

  const nkwParts = [playerStr, kwStr, exclStr].filter(Boolean);
  const params = new URLSearchParams();
  params.set('_nkw', nkwParts.join(' '));
  params.set('_from', 'R40');
  params.set('_fss', '1');
  params.set('_dcat', '261328');

  if (SB.ebayListingType === 'auction') params.set('LH_Auction', '1');
  if (SB.ebayListingType === 'bin')     params.set('LH_BIN', '1');
  if (SB.ebayUSOnly)                    params.set('LH_PrefLoc', '1');
  if (SB.ebaySort === 'newest')         params.set('_sop', '10');
  if (SB.ebaySort === 'ending')         params.set('_sop', '1');
  if (SB.ebayPriceMin)                  params.set('_udlo', SB.ebayPriceMin);
  if (SB.ebayPriceMax)                  params.set('_udhi', SB.ebayPriceMax);

  const inclSellers = SB.ebaySellers.filter(s => !s.exclude);
  const exclSellers = SB.ebaySellers.filter(s => s.exclude);
  if (inclSellers.length) {
    params.set('_sasl', inclSellers.map(s => s.name).join(', '));
    params.set('_saslop', '1');
    params.set('LH_SpecificSeller', '1');
  } else if (exclSellers.length) {
    params.set('_sasl', exclSellers.map(s => s.name).join(', '));
    params.set('_saslop', '2');
    params.set('LH_SpecificSeller', '1');
  }

  // eBay feature filters
  const featureVals = [];
  sbKwsForMode('include').filter(k => k.ebay === 'feature').forEach(k => {
    if (k.ebayParam.startsWith('Features=')) featureVals.push(k.ebayParam.replace('Features=', ''));
    else { const [pk, pv] = k.ebayParam.split('='); params.set(pk, pv); }
  });
  if (featureVals.length) { params.set('Features', featureVals.join('%7C')); params.set('_oaa', '1'); }

  // Sport / Team
  const sportsIncl = SB.sports.filter(s => s.mode === 'include').map(s => s.name);
  const teamsIncl  = SB.teams.filter(t => t.mode === 'include').map(t => t.name);
  if (sportsIncl.length) params.set('Sport', sportsIncl.join('%7C'));
  if (teamsIncl.length)  params.set('Team', teamsIncl.join('%7C').replace(/ /g, '%2520'));

  // Years
  if (SB.yearsInclude.size) { params.set('Season', [...SB.yearsInclude].join('%7C')); params.set('_oaa', '1'); }

  return 'https://www.ebay.com/sch/261328/i.html?' + params.toString();
}

function sbBuildEbayString() {
  const pNames = SB.players.map(p => p.name);
  if (!pNames.length) return '';
  const playerStr = pNames.length === 1 ? pNames[0] : '(' + pNames.join(', ') + ')';

  const kwIncl = sbKwsForMode('include').filter(k => k.ebay === 'kw').map(k => k.label);
  const allKwIncl = [...kwIncl, ...SB.kwCustomInclude];
  let kwStr = '';
  if (allKwIncl.length) {
    kwStr = SB.kwLogic === 'OR' && allKwIncl.length > 1
      ? '(' + allKwIncl.join(',') + ')'
      : allKwIncl.join(' ');
  }

  const setIncl = Object.entries(SB.setSelected).filter(([,v])=>v==='include').map(([k])=>k);
  const allSetIncl = [...setIncl, ...SB.setCustomInclude];
  let setStr = '';
  if (allSetIncl.length) {
    setStr = SB.setLogic === 'OR' && allSetIncl.length > 1
      ? '(' + allSetIncl.join(',') + ')'
      : allSetIncl.join(' ');
  }

  const kwExcl = sbKwsForMode('exclude').filter(k => k.ebay === 'kw').map(k => '-' + k.label);
  const setExcl = Object.entries(SB.setSelected).filter(([,v])=>v==='exclude').map(([k])=>'-'+k);

  return [playerStr, kwStr, setStr, ...kwExcl, ...SB.kwCustomExclude.map(k=>'-'+k), ...setExcl, ...SB.setCustomExclude.map(s=>'-'+s)].filter(Boolean).join(' ');
}

function sbBuildComcQuery() {
  const pNames = SB.players.map(p => p.name);
  if (!pNames.length) return '';

  const playerParts = pNames.map(n => n.includes(' ') ? `"${n}"` : n);
  const playerStr = playerParts.length === 1 ? playerParts[0] : '(' + playerParts.join(' | ') + ')';
  const parts = [playerStr];

  const kwIncl = sbKwsForMode('include').filter(k => k.comc === 'kw').map(k => k.id);
  const kwExcl = sbKwsForMode('exclude').filter(k => k.comc === 'kw').map(k => k.id);
  const allIncl = [...kwIncl, ...SB.kwCustomInclude];

  if (allIncl.length) {
    if (SB.kwLogic === 'OR' && allIncl.length > 1) parts.push('(' + allIncl.join('|') + ')');
    else allIncl.forEach(k => parts.push(k));
  }

  SB.sports.filter(s => s.mode === 'include').forEach(s => parts.push(s.name.toLowerCase()));
  SB.teams.filter(t => t.mode === 'include').forEach(t => parts.push(t.name.includes(' ') ? `"${t.name}"` : t.name));

  // Decades / years include
  const dyParts = [];
  SB.decadesInclude.forEach(d => dyParts.push(d + '*'));
  SB.yearsInclude.forEach(y => dyParts.push(y));
  if (SB.yearRangeInclude.from && SB.yearRangeInclude.to) {
    for (let y = parseInt(SB.yearRangeInclude.from); y <= parseInt(SB.yearRangeInclude.to); y++) dyParts.push(String(y));
  }
  if (dyParts.length === 1) parts.push(dyParts[0]);
  else if (dyParts.length > 1) parts.push('(' + dyParts.join('|') + ')');

 // Sets
  const setIncl = Object.entries(SB.setSelected).filter(([,v])=>v==='include').map(([k])=>k);
  const setExcl = Object.entries(SB.setSelected).filter(([,v])=>v==='exclude').map(([k])=>k);
  if (setIncl.length) {
    if (SB.setLogic === 'OR' && setIncl.length > 1) parts.push('(' + setIncl.join('|') + ')');
    else setIncl.forEach(s => parts.push(s));
  }
  [...SB.setCustomInclude].forEach(s => parts.push(s));

  // Exclusions
  [...kwExcl, ...SB.kwCustomExclude].forEach(k => parts.push('-' + k));
  setExcl.forEach(s => parts.push('-' + s));
  [...SB.setCustomExclude].forEach(s => parts.push('-' + s));
  SB.sports.filter(s => s.mode === 'exclude').forEach(s => parts.push('-' + s.name.toLowerCase()));
  SB.teams.filter(t => t.mode === 'exclude').forEach(t => parts.push('-' + (t.name.includes(' ') ? `"${t.name}"` : t.name)));
  SB.decadesExclude.forEach(d => parts.push('-' + d + '*'));
  SB.yearsExclude.forEach(y => parts.push('-' + y));
  if (SB.comcExcludeQuality) parts.push('-COMC');

  return parts.join(' ');
}

function sbBuildComcURL() {
  const query = sbBuildComcQuery();
  if (!query) return '';
  const encoded = sbEncodeComc(query);
  let url = 'https://www.comc.com/Cards,sr,';
  if (SB.comcListingType === 'all')          url += `+(${encoded}),i100`;
  if (SB.comcListingType === 'bin')          url += `+(${encoded}),fb,i100`;
  if (SB.comcListingType === 'auction')      url += `+(${encoded}),fa,i100`;
  if (SB.comcListingType === 'soldout')      url += `+(${encoded}),ot,i100`;
  if (SB.comcListingType === 'auctionsoldout') url += `+(${encoded}),ot,fa,i100`;
  return url;
}

function sbEncodeComc(query) {
  return query
    .replace(/"/g,  '~22')
    .replace(/\|/g, '~7c')
    .replace(/\*/g, '{42}')
    .replace(/\./g, '%7B46%7D')
    .replace(/ /g,  '+');
}

// =============================================================================
// SECTION 5: CLOUDFLARE KV SYNC (~313-365)
// =============================================================================

async function sbLoadFromKV() {
  try {
    const res = await fetch(`${SB_WORKER}/sb-data`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.savedSearches) SB.savedSearches = data.savedSearches;
    if (data.favSellers)    SB.ebayFavSellers = data.favSellers;
  } catch(e) {}
}

async function sbSaveToKV() {
  try {
    await fetch(`${SB_WORKER}/sb-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify({ savedSearches: SB.savedSearches, favSellers: SB.ebayFavSellers })
    });
  } catch(e) {}
}

// =============================================================================
// SECTION 6: SAVED SEARCHES (~368-420)
// =============================================================================

function sbSerializeState() {
  return {
    players: SB.players,
    kwState: SB.kwState,
    kwLogic: SB.kwLogic,
    kwCustomInclude: SB.kwCustomInclude,
    kwCustomExclude: SB.kwCustomExclude,
    decadesInclude: [...SB.decadesInclude],
    decadesExclude: [...SB.decadesExclude],
    yearsInclude: [...SB.yearsInclude],
    yearsExclude: [...SB.yearsExclude],
    yearRangeInclude: SB.yearRangeInclude,
    teams: SB.teams,
    sports: SB.sports,
    setSelected: SB.setSelected,
    setLogic: SB.setLogic,
    setCustomInclude: SB.setCustomInclude,
    setCustomExclude: SB.setCustomExclude,
    ebayListingType: SB.ebayListingType,
    ebayUSOnly: SB.ebayUSOnly,
    ebaySort: SB.ebaySort,
    ebayPriceMin: SB.ebayPriceMin,
    ebayPriceMax: SB.ebayPriceMax,
    ebaySellers: SB.ebaySellers,
    comcListingType: SB.comcListingType,
    comcExcludeQuality: SB.comcExcludeQuality,
  };
}

function sbRestoreState(s) {
  SB.players          = s.players || [];
  SB.kwState          = s.kwState || {};
  SB.kwLogic          = s.kwLogic || 'OR';
  SB.kwCustomInclude  = s.kwCustomInclude || [];
  SB.kwCustomExclude  = s.kwCustomExclude || [];
  SB.decadesInclude   = new Set(s.decadesInclude || []);
  SB.decadesExclude   = new Set(s.decadesExclude || []);
  SB.yearsInclude     = new Set(s.yearsInclude || []);
  SB.yearsExclude     = new Set(s.yearsExclude || []);
  SB.yearRangeInclude = s.yearRangeInclude || { from:'', to:'' };
  SB.teams            = s.teams || [];
  SB.sports           = s.sports || [];
  SB.setSelected      = s.setSelected || {};
  SB.setLogic         = s.setLogic || 'OR';
  SB.setCustomInclude = s.setCustomInclude || [];
  SB.setCustomExclude = s.setCustomExclude || [];
  SB.ebayListingType  = s.ebayListingType || 'all';
  SB.ebayUSOnly       = s.ebayUSOnly || false;
  SB.ebaySort         = s.ebaySort || 'newest';
  SB.ebayPriceMin     = s.ebayPriceMin || '';
  SB.ebayPriceMax     = s.ebayPriceMax || '';
  SB.ebaySellers      = s.ebaySellers || [];
  SB.comcListingType  = s.comcListingType || 'all';
  SB.comcExcludeQuality = s.comcExcludeQuality || false;
}

async function sbSaveSearch() {
  const name = await srAskName('Name this search');
  if (!name) return;
  SB.savedSearches.push({ name, state: sbSerializeState(), ts: Date.now() });
  sbSaveToKV();
  sbRender();
}

function sbLoadSearch(i) {
  sbRestoreState(SB.savedSearches[i].state);
  sbRender();
}

function sbDeleteSearch(i) {
  SB.savedSearches.splice(i, 1);
  sbSaveToKV();
  sbRender();
}

async function sbRenameSearch(i) {
  const name = await srAskName('Rename search', SB.savedSearches[i].name);
  if (!name) return;
  SB.savedSearches[i].name = name;
  sbSaveToKV();
  sbRender();
}

// =============================================================================
// SECTION 7: RENDER — one row per setting, each opening a picker
// =============================================================================

const SB_SETS = ['Topps','Bowman','Chrome','Sapphire','Prizm','Optic','Mosaic','Select','Finest','Heritage','Stadium Club','Phoenix'];
const SB_LISTING = {
  ebay: [['all', 'All'], ['auction', 'Auction'], ['bin', 'Buy It Now']],
  comc: [['all', 'All'], ['auction', 'Auction'], ['bin', 'Buy It Now'], ['soldout', 'All + Sold Out'], ['auctionsoldout', 'Auction + Sold Out']]
};
const SB_SORT = [['newest', 'Newest'], ['ending', 'Ending']];
let sbSheetDraw = null; // redraws the open picker after a change

function sbEsc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function sbRow(label, value, none, onclick) {
  return `<button type="button" class="sr-row" onclick="${onclick}"><span>${label}</span><span class="sr-row-val${value ? '' : ' quiet'}">${sbEsc(value || none)} ›</span></button>`;
}
function sbSummary(included, excluded) {
  return [...included, ...excluded.map(v => '-' + v)].join(', ');
}
function sbYearSummary() {
  const decade = d => SB_DECADES.find(x => x.val === d)?.label || d;
  const range = SB.yearRangeInclude.from ? [`${SB.yearRangeInclude.from}–${SB.yearRangeInclude.to}`] : [];
  return sbSummary([...[...SB.decadesInclude].map(decade), ...SB.yearsInclude, ...range], [...[...SB.decadesExclude].map(decade), ...SB.yearsExclude]);
}

function sbRender() {
  const el = document.getElementById('sb-root');
  if (!el) return;
  const ebay = SB.outputPlatform === 'ebay';
  const picked = (obj, mode) => Object.entries(obj).filter(([, v]) => v === mode).map(([k]) => k);
  const kwNames = mode => SB_KEYWORDS.filter(k => SB.kwState[k.id] === mode).map(k => k.label);
  const tags = (arr, mode) => arr.filter(t => t.mode === mode).map(t => t.name);
  const listing = ebay ? SB.ebayListingType : SB.comcListingType;

  el.innerHTML = `
    <div class="sb-sticky-reset">
      <button onclick="sbReset()">Reset All</button>
    </div>
    <div class="sb-wrap sb-rowsform">
      <div class="sr-rows-title">Start from</div>
      <div class="sr-rows">
        ${sbRow('Buy Score list', '', 'Add players', 'sbOpenPresets()')}
        ${sbRow('Saved searches', SB.savedSearches.length ? String(SB.savedSearches.length) : '', 'None', 'sbOpenSaved()')}
      </div>

      <div class="sr-rows-title">Players</div>
      <div class="sb-typeahead">
        <input id="sb-search" placeholder="Search or type player name, press Enter to add…"
          autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
          oninput="sbOnSearch(this.value)"
          onkeydown="if(event.key==='Enter'){sbAddFromInput();}"
          onblur="sbHideDD()">
        <div class="sb-dropdown" id="sb-dd" style="display:none"></div>
      </div>
      <div class="sb-pool" id="sb-pool"></div>

      <div class="sr-rows-title">Search terms</div>
      <div class="sr-rows">
        ${sbRow('Keywords', sbSummary([...kwNames('include'), ...SB.kwCustomInclude], [...kwNames('exclude'), ...SB.kwCustomExclude]), 'None', "sbOpenSection('Keywords', sbKeywordsHTML)")}
        ${sbRow('Set', sbSummary([...picked(SB.setSelected, 'include'), ...SB.setCustomInclude], [...picked(SB.setSelected, 'exclude'), ...SB.setCustomExclude]), 'Any', "sbOpenSection('Set', sbSetHTML)")}
        ${sbRow('Sport', sbSummary(tags(SB.sports, 'include'), tags(SB.sports, 'exclude')), 'Any', "sbOpenSection('Sport', sbSportHTML)")}
        ${sbRow('Team', sbSummary(tags(SB.teams, 'include'), tags(SB.teams, 'exclude')), 'Any', "sbOpenSection('Team', sbTeamHTML)")}
        ${sbRow('Year', sbYearSummary(), 'Any', "sbOpenSection('Year / Decade', sbYearHTML)")}
      </div>

      <div class="sr-rows-title">Where</div>
      <div class="sr-rows">
        ${sbRow('Site', ebay ? 'eBay' : 'COMC', '', 'sbPickSite()')}
        ${sbRow('Listing type', listing === 'all' ? '' : SB_LISTING[SB.outputPlatform].find(o => o[0] === listing)?.[1], 'All', 'sbPickListing()')}
        ${ebay ? `
          ${sbRow('Sort', SB_SORT.find(o => o[0] === SB.ebaySort)?.[1], '', 'sbPickSort()')}
          <label class="sr-row fp-input"><span>Min price $</span><input type="number" min="0" placeholder="None" value="${sbEsc(SB.ebayPriceMin)}" onchange="SB.ebayPriceMin=this.value;sbUpdateOutput()"></label>
          <label class="sr-row fp-input"><span>Max price $</span><input type="number" min="0" placeholder="None" value="${sbEsc(SB.ebayPriceMax)}" onchange="SB.ebayPriceMax=this.value;sbUpdateOutput()"></label>
          ${sbRow('Sellers', sbSummary(SB.ebaySellers.filter(x => !x.exclude).map(x => x.name), SB.ebaySellers.filter(x => x.exclude).map(x => x.name)), 'Any', "sbOpenSection('Sellers', sbSellersHTML)")}
          ${sbRow('US only', SB.ebayUSOnly ? 'On' : '', 'Off', "sbPickOnOff('US only', 'ebayUSOnly')")}
        ` : sbRow('Exclude COMC quality', SB.comcExcludeQuality ? 'On' : '', 'Off', "sbPickOnOff('Exclude COMC quality (-COMC)', 'comcExcludeQuality')")}
      </div>

      <div class="sb-output" style="margin-top:14px">
        <div class="sb-output-string" id="sb-out-str">—</div>
        <div class="sb-output-btns">
          <button class="sb-out-btn sb-copy" onclick="sbCopy(SB.outputPlatform)">Copy String</button>
          <button class="sb-out-btn ${ebay ? 'sb-open-ebay' : 'sb-open-comc'}" onclick="sbOpen(SB.outputPlatform)">Open in ${ebay ? 'eBay' : 'COMC'}</button>
        </div>
      </div>
      <button class="sb-save-btn" onclick="sbSaveSearch()">Save This Search</button>
    </div>
  `;

  sbUpdatePool();
  sbUpdateOutput();
  if (sbSheetDraw) sbSheetDraw();
}

// ── Pickers ──
function sbOpenSection(title, html) {
  const { sheet, close } = fpSheet(title, () => { sbSheetDraw = null; });
  const body = document.createElement('div');
  body.className = 'sb-sheet';
  sheet.append(body, fpButton('Done', false, 'sr-save-btn sr-sheet-done', close));
  sbSheetDraw = () => {
    // Keep anything typed but not yet added
    const typed = [...body.querySelectorAll('input[id]')].map(i => [i.id, i.value]);
    body.innerHTML = html();
    for (const [id, v] of typed) { const i = document.getElementById(id); if (i && v && !i.value) i.value = v; }
  };
  sbSheetDraw();
}
function sbPickOne(title, options, current, onPick) {
  const { sheet, close } = fpSheet(title);
  const box = document.createElement('div');
  box.className = 'sr-opts';
  for (const [value, text] of options) box.appendChild(fpButton(text, value === current, 'sr-opt', () => { close(); onPick(value); }));
  sheet.appendChild(box);
}
function sbPickSite() {
  sbPickOne('Site', [['ebay', 'eBay'], ['comc', 'COMC']], SB.outputPlatform, v => { SB.outputPlatform = v; sbRender(); });
}
function sbPickListing() {
  const key = SB.outputPlatform === 'ebay' ? 'ebayListingType' : 'comcListingType';
  sbPickOne('Listing type', SB_LISTING[SB.outputPlatform], SB[key], v => { SB[key] = v; sbRender(); });
}
function sbPickSort() {
  sbPickOne('Sort', SB_SORT, SB.ebaySort, v => { SB.ebaySort = v; sbRender(); });
}
function sbPickOnOff(title, key) {
  sbPickOne(title, [['1', 'On'], ['', 'Off']], SB[key] ? '1' : '', v => { SB[key] = !!v; sbRender(); });
}
function sbOpenPresets() {
  const ranges = [['5.0', 5.0, 5.0], ['4.5–4.99', 4.5, 4.99], ['4.0–4.49', 4.0, 4.49]];
  const options = [];
  for (const side of ['hitter', 'pitcher']) {
    for (const [label, min, max] of ranges) options.push([`${min}|${max}|${side}`, `${side === 'hitter' ? 'Hitters' : 'Pitchers'} · BS ${label}`]);
  }
  sbPickOne('Buy Score list', options, null, v => {
    const [min, max, side] = v.split('|');
    sbApplyPresetRange(+min, +max, side);
  });
}
function sbOpenSaved() {
  sbOpenSection('Saved searches', () => SB.savedSearches.length ? SB.savedSearches.map((x, i) => `
    <div class="sb-saved">
      <button type="button" class="sr-opt" onclick="fpCloseCurrent();sbLoadSearch(${i})">${sbEsc(x.name)}</button>
      <button type="button" onclick="sbRenameSearch(${i})">Rename</button>
      <button type="button" class="del" onclick="sbDeleteSearch(${i})">Delete</button>
    </div>`).join('') : '<div class="sb-empty">No saved searches yet</div>');
}

// ── Picker contents ──
function sbModeHTML(current, setter) {
  return `<div class="sb-seg">${['include', 'exclude'].map(m =>
    `<button type="button" class="${current === m ? 'on' : ''}" onclick="${setter}='${m}';sbRender()">${m === 'include' ? 'Include' : 'Exclude'}</button>`).join('')}</div>`;
}
function sbLogicHTML(key) {
  return `<div class="sb-seg">${['OR', 'AND'].map(v =>
    `<button type="button" class="${SB[key] === v ? 'on' : ''}" onclick="SB.${key}='${v}';sbRender()">${v === 'OR' ? 'Match any (OR)' : 'Match all (AND)'}</button>`).join('')}</div>`;
}
function sbGridBtn(label, state, onclick) {
  const cls = state === 'include' ? ' on' : state === 'exclude' ? ' excl' : '';
  return `<button type="button" class="sr-opt${cls}" onclick="${onclick}">${state === 'exclude' ? '− ' : ''}${label}</button>`;
}
function sbChipsHTML(incl, excl, removeFn) {
  return `<div class="sb-picked">
    ${incl.map((v, i) => `<button type="button" class="sb-chip" onclick="${removeFn}('include',${i})">${sbEsc(v)} ×</button>`).join('')}
    ${excl.map((v, i) => `<button type="button" class="sb-chip excl" onclick="${removeFn}('exclude',${i})">-${sbEsc(v)} ×</button>`).join('')}
  </div>`;
}
function sbAddRow(id, placeholder, onclick) {
  return `<div class="sb-row"><input class="sr-input" id="${id}" placeholder="${placeholder}" autocorrect="off" autocapitalize="off"
    onkeydown="if(event.key==='Enter'){${onclick}}"><button type="button" class="sb-add" onclick="${onclick}">Add</button></div>`;
}
function sbKeywordsHTML() {
  return sbModeHTML(SB.kwMode, 'SB.kwMode') + sbLogicHTML('kwLogic')
    + `<div class="sb-grid">${SB_KEYWORDS.map(k => sbGridBtn(k.label, SB.kwState[k.id], `sbToggleKw('${k.id}')`)).join('')}</div>`
    + sbAddRow('sb-kw-custom', 'Custom keyword…', 'sbAddCustomKw(SB.kwMode)')
    + sbChipsHTML(SB.kwCustomInclude, SB.kwCustomExclude, 'sbRemoveCustomKw');
}
function sbSetHTML() {
  return sbModeHTML(SB.kwMode, 'SB.kwMode') + sbLogicHTML('setLogic')
    + `<div class="sb-grid">${SB_SETS.map(n => sbGridBtn(n, SB.setSelected[n], `sbToggleSet('${n}')`)).join('')}</div>`
    + sbAddRow('sb-set-custom', 'Custom set…', 'sbAddCustomSet()')
    + sbChipsHTML(SB.setCustomInclude, SB.setCustomExclude, 'sbRemoveCustomSet');
}
function sbTagChipsHTML(type, arr) {
  return `<div class="sb-picked">${arr.map((v, i) =>
    `<button type="button" class="sb-chip${v.mode === 'exclude' ? ' excl' : ''}" onclick="sbRemoveTag('${type}',${i})">${v.mode === 'exclude' ? '-' : ''}${sbEsc(v.name)} ×</button>`).join('')}</div>`;
}
function sbSportHTML() {
  return sbModeHTML(SB.tagMode, 'SB.tagMode')
    + `<div class="sb-grid">${SB_SPORT_OPTIONS.map(n => sbGridBtn(n, SB.sports.find(x => x.name === n)?.mode, `sbToggleSport('${n}')`)).join('')}</div>`
    + sbAddRow('sb-inp-sport', 'Other sport…', "sbAddTag('sport','manual')")
    + sbTagChipsHTML('sport', SB.sports.filter(x => !SB_SPORT_OPTIONS.includes(x.name)).length ? SB.sports : []);
}
function sbTeamHTML() {
  return sbModeHTML(SB.tagMode, 'SB.tagMode')
    + `<select class="sr-input" id="sb-sel-team" onchange="sbAddTag('team')"><option value="">Pick a team…</option>${SB_TEAM_OPTIONS.map(o => `<option value="${o}">${o}</option>`).join('')}</select>`
    + sbAddRow('sb-inp-team', 'Or type manually…', "sbAddTag('team','manual')")
    + sbTagChipsHTML('team', SB.teams);
}
function sbYearHTML() {
  const chosen = SB.decadeMode === 'include' ? SB.decadesInclude : SB.decadesExclude;
  const other = SB.decadeMode === 'include' ? SB.decadesExclude : SB.decadesInclude;
  const chips = (set, excl) => [...set].map(y =>
    `<button type="button" class="sb-chip${excl ? ' excl' : ''}" onclick="SB.${excl ? 'yearsExclude' : 'yearsInclude'}.delete('${sbEsc(y)}');sbRender()">${excl ? '-' : ''}${sbEsc(y)} ×</button>`).join('');
  return sbModeHTML(SB.decadeMode, 'SB.decadeMode')
    + `<div class="sb-grid">${SB_DECADES.map(d => sbGridBtn(d.label,
        chosen.has(d.val) ? SB.decadeMode : other.has(d.val) ? (SB.decadeMode === 'include' ? 'exclude' : 'include') : null,
        `sbToggleDecade('${d.val}')`)).join('')}</div>`
    + sbAddRow('sb-yr-inp', 'Years e.g. 2021,2022', 'sbAddYears()')
    + `<div class="sb-picked">${chips(SB.yearsInclude, false)}${chips(SB.yearsExclude, true)}</div>
    <div class="sb-row">
      <input class="sr-input" id="sb-yr-from" placeholder="From year" inputmode="numeric" value="${sbEsc(SB.yearRangeInclude.from)}">
      <input class="sr-input" id="sb-yr-to" placeholder="To year" inputmode="numeric" value="${sbEsc(SB.yearRangeInclude.to)}">
      <button type="button" class="sb-add" onclick="sbSetRange()">Set</button>
    </div>
    ${SB.yearRangeInclude.from ? `<button type="button" class="sb-add" onclick="SB.yearRangeInclude={from:'',to:''};['sb-yr-from','sb-yr-to'].forEach(i=>document.getElementById(i).value='');sbRender()">Clear range</button>` : ''}`;
}
function sbSellersHTML() {
  const names = [...new Set([...SB.ebayFavSellers, ...SB.ebaySellers.map(x => x.name)])];
  return sbModeHTML(SB.sellerMode, 'SB.sellerMode')
    + `<div class="sb-grid one">${names.map(n => {
        const x = SB.ebaySellers.find(y => y.name === n);
        return sbGridBtn(sbEsc(n), x ? (x.exclude ? 'exclude' : 'include') : null, `sbToggleSeller(${names.indexOf(n)})`);
      }).join('')}</div>`
    + sbAddRow('sb-seller-custom', 'Another seller…', 'sbAddSellerCustom()')
    + `<button type="button" class="sb-add" onclick="sbSaveFavSeller()">⭐ Save typed seller as favorite</button>`;
}

// =============================================================================
// =============================================================================
// SECTION 9: PLAYER POOL HANDLERS (~643-690)
// =============================================================================

let _sbAllPlayers = null;
let _sbDDTimeout = null;

function sbOnSearch(val) {
  clearTimeout(_sbDDTimeout);
  const dd = document.getElementById('sb-dd');
  if (!dd) return;
  if (!val || val.length < 2) { dd.style.display = 'none'; return; }
  if (!_sbAllPlayers) _sbAllPlayers = sbGetAllPlayerNames();
  const q = foldText(val);
  const matches = _sbAllPlayers.filter(p => foldText(p.name).includes(q)).slice(0, 20);
  if (!matches.length) { dd.style.display = 'none'; return; }
  dd.innerHTML = matches.map(p =>
    `<div class="sb-dd-item" onmousedown="sbAddPlayer('${p.name.replace(/'/g,"\\'")}','${p.source}')">
      ${p.name} <span class="sb-dd-badge">${p.source}</span>
    </div>`
  ).join('');
  dd.style.display = 'block';
}

function sbHideDD() {
  _sbDDTimeout = setTimeout(() => {
    const dd = document.getElementById('sb-dd');
    if (dd) dd.style.display = 'none';
  }, 200);
}

function sbAddFromInput() {
  const inp = document.getElementById('sb-search');
  if (!inp || !inp.value.trim()) return;
  if (!_sbAllPlayers) _sbAllPlayers = sbGetAllPlayerNames();
  const names = inp.value.split(',').map(n => n.trim()).filter(Boolean);
  names.forEach(name => {
    const match = _sbAllPlayers.find(p => p.name.toLowerCase() === name.toLowerCase());
    sbAddPlayer(match ? match.name : name, match ? match.source : 'manual');
  });
  inp.value = '';
  const dd = document.getElementById('sb-dd');
  if (dd) dd.style.display = 'none';
}

function sbAddPlayer(name, source) {
  name = name.trim();
  if (!name) return;
  if (SB.players.find(p => p.name.toLowerCase() === name.toLowerCase())) return;
  SB.players.push({ name, source });
  sbUpdatePool();
  sbUpdateOutput();
}

function sbRemovePlayer(i) {
  SB.players.splice(i, 1);
  sbUpdatePool();
  sbUpdateOutput();
}

function sbUpdatePool() {
  const el = document.getElementById('sb-pool');
  if (!el) return;
  if (!SB.players.length) { el.innerHTML = '<span class="sb-empty">No players added yet</span>'; return; }
  el.innerHTML = SB.players.map((p,i) =>
    `<span class="sb-chip">${p.name}<button class="sb-chip-x" onclick="sbRemovePlayer(${i})">×</button></span>`
  ).join('');
}

async function sbApplyPreset(minScore) {
  SB.players = await sbGetBuyScorePlayers(minScore);
  sbUpdatePool();
  sbUpdateOutput();
}

async function sbApplyPresetRange(min, max, side) {
  const results = await sbGetBuyScorePlayers(min, max, side);

  // Merge into existing pool
  results.forEach(p => {
    if (!SB.players.find(x => x.name.toLowerCase() === p.name.toLowerCase())) {
      SB.players.push(p);
    }
  });
  // Auto-add Bowman to set
  SB.setSelected['Bowman'] = 'include';
  sbUpdatePool();
  sbUpdateOutput();
  sbRender();
}

// =============================================================================
// SECTION 10: KEYWORD HANDLERS (~693-720)
// =============================================================================

function sbToggleKw(id) {
  if (SB.kwState[id] === SB.kwMode) delete SB.kwState[id];
  else SB.kwState[id] = SB.kwMode;
  sbRender();
}

function sbSetLogic(val) { SB.kwLogic = val; sbRender(); }

function sbAddCustomKw(mode) {
  const inp = document.getElementById('sb-kw-custom');
  if (!inp || !inp.value.trim()) return;
  const val = inp.value.trim();
  if (mode === 'include' && !SB.kwCustomInclude.includes(val)) SB.kwCustomInclude.push(val);
  if (mode === 'exclude' && !SB.kwCustomExclude.includes(val)) SB.kwCustomExclude.push(val);
  inp.value = '';
  sbRender();
}

function sbRemoveCustomKw(mode, i) {
  if (mode === 'include') SB.kwCustomInclude.splice(i, 1);
  else SB.kwCustomExclude.splice(i, 1);
  sbRender();
}

function sbToggleSet(name) {
  if (SB.setSelected[name] === SB.kwMode) delete SB.setSelected[name];
  else SB.setSelected[name] = SB.kwMode;
  sbRender();
}

function sbAddCustomSet() {
  const inp = document.getElementById('sb-set-custom');
  if (!inp || !inp.value.trim()) return;
  const val = inp.value.trim();
  if (SB.kwMode === 'include' && !SB.setCustomInclude.includes(val)) SB.setCustomInclude.push(val);
  if (SB.kwMode === 'exclude' && !SB.setCustomExclude.includes(val)) SB.setCustomExclude.push(val);
  inp.value = '';
  sbRender();
}

function sbRemoveCustomSet(mode, i) {
  if (mode === 'include') SB.setCustomInclude.splice(i, 1);
  else SB.setCustomExclude.splice(i, 1);
  sbRender();
}

// =============================================================================
// SECTION 11: SPORT / TEAM TAG HANDLERS (~723-755)
// =============================================================================

function sbAddTag(type, manual) {
  const arr = type === 'sport' ? SB.sports : SB.teams;
  let val;
  if (manual === 'manual') {
    const inp = document.getElementById(`sb-inp-${type}`);
    val = inp ? inp.value.trim() : '';
    if (inp) inp.value = '';
  } else {
    const sel = document.getElementById(`sb-sel-${type}`);
    val = sel ? sel.value : '';
  }
  if (!val) return;
  if (!arr.find(x => x.name === val)) arr.push({ name: val, mode: SB.tagMode });
  sbRender();
}

function sbToggleSport(name) {
  const at = SB.sports.findIndex(x => x.name === name);
  if (at >= 0 && SB.sports[at].mode === SB.tagMode) SB.sports.splice(at, 1);
  else if (at >= 0) SB.sports[at].mode = SB.tagMode;
  else SB.sports.push({ name, mode: SB.tagMode });
  sbRender();
}

function sbRemoveTag(type, i) {
  if (type === 'sport') SB.sports.splice(i, 1);
  else SB.teams.splice(i, 1);
  sbRender();
}

// =============================================================================
// SECTION 12: YEAR / DECADE HANDLERS (~758-790)
// =============================================================================

function sbToggleDecade(val) {
  const incl = SB.decadeMode === 'include';
  const set = incl ? SB.decadesInclude : SB.decadesExclude;
  set.has(val) ? set.delete(val) : set.add(val);
  sbRender();
}

function sbAddYears() {
  const inp = document.getElementById('sb-yr-inp');
  if (!inp) return;
  inp.value.split(',').map(y => y.trim()).filter(Boolean).forEach(y => {
    if (SB.decadeMode === 'include') SB.yearsInclude.add(y);
    else SB.yearsExclude.add(y);
  });
  inp.value = '';
  sbRender();
}

function sbSetRange() {
  const from = (document.getElementById('sb-yr-from')||{}).value;
  const to   = (document.getElementById('sb-yr-to')||{}).value;
  if (!from || !to) return;
  SB.yearRangeInclude = { from, to };
  sbRender();
}

// =============================================================================
// SECTION 13: SELLER HANDLERS (~793-840)
// =============================================================================

function sbRemoveSeller(i) { SB.ebaySellers.splice(i, 1); sbRender(); }

function sbToggleSeller(i) {
  const names = [...new Set([...SB.ebayFavSellers, ...SB.ebaySellers.map(x => x.name)])];
  const name = names[i];
  const at = SB.ebaySellers.findIndex(x => x.name === name);
  if (at >= 0) SB.ebaySellers.splice(at, 1);
  else SB.ebaySellers.push({ name, exclude: SB.sellerMode === 'exclude' });
  sbRender();
}

function sbAddSellerCustom() {
  const inp = document.getElementById('sb-seller-custom');
  if (!inp || !inp.value.trim()) return;
  const name = inp.value.trim();
  if (!SB.ebaySellers.find(s => s.name === name)) SB.ebaySellers.push({ name, exclude: SB.sellerMode === 'exclude' });
  inp.value = '';
  sbRender();
}

function sbSaveFavSeller() {
  const inp = document.getElementById('sb-seller-custom');
  if (!inp || !inp.value.trim()) return;
  const name = inp.value.trim().toLowerCase();
  if (!SB.ebayFavSellers.includes(name)) {
    SB.ebayFavSellers.push(name);
    sbSaveToKV();
  }
  sbRender();
}

// =============================================================================
// SECTION 14: OUTPUT UPDATE & ACTIONS (~843-890)
// =============================================================================

function sbUpdateOutput() {
  const str = document.getElementById('sb-out-str');
  if (!str) return;
  const text = SB.players.length
    ? (SB.outputPlatform === 'ebay' ? sbBuildEbayString() : sbBuildComcQuery()) || '—'
    : '—';
  str.textContent = text;
}

function sbCopy(platform) {
  let text = platform === 'ebay' ? sbBuildEbayString() : sbBuildComcQuery();
  if (!text) return;
  navigator.clipboard.writeText(text).then(() => {
    const btn = event.target;
    const orig = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = orig, 1500);
  }).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); document.body.removeChild(ta);
  });
}

function sbOpen(platform) {
  const url = platform === 'ebay' ? sbBuildEbayURL() : sbBuildComcURL();
  if (url) window.open(url, '_blank');
}

// =============================================================================
// SECTION 15: RESET & INIT (~893-930)
// =============================================================================

function sbReset() {
  SB.players          = [];
  SB.kwState          = {};
  SB.kwLogic          = 'OR';
  SB.kwCustomInclude  = [];
  SB.kwCustomExclude  = [];
  SB.decadeMode       = 'include';
  SB.decadesInclude   = new Set();
  SB.decadesExclude   = new Set();
  SB.yearsInclude     = new Set();
  SB.yearsExclude     = new Set();
  SB.yearRangeInclude = { from:'', to:'' };
  SB.teams            = [];
  SB.sports           = [];
  SB.setSelected      = {};
  SB.setLogic         = 'OR';
  SB.setCustomInclude = [];
  SB.setCustomExclude = [];
  SB.ebayListingType  = 'all';
  SB.ebayUSOnly       = false;
  SB.ebaySort         = 'newest';
  SB.ebayPriceMin     = '';
  SB.ebayPriceMax     = '';
  SB.ebaySellers      = [];
  SB.comcListingType  = 'all';
  SB.comcExcludeQuality = false;
  _sbAllPlayers       = null;
  sbRender();
}

async function sbInit() {
  _sbAllPlayers = null;
  await sbLoadFromKV();
}

async function sbShow() {
  await sbInit();
  const root = document.getElementById('sb-root');
  if (!root) return;
  sbRender();
}
