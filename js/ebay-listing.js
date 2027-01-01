// ── ebay-listing.js — per-card eBay listing: form → review (with checks) → publish ──
function ebayGuessGraderGrade(gradeText) {
  const t = (gradeText || '').trim();
  if (!t) return { grader: '', grade: '' };
  const m = t.match(/^([A-Za-z]+)\s+([\d.]+)$/);
  if (m) return { grader: m[1], grade: m[2] };
  return { grader: '', grade: t };
}


const EBAY_TCG_GAMES = ['Pokémon', 'Yu-Gi-Oh!', 'Magic: The Gathering', 'Lorcana', 'One Piece', 'Other'];

function ebayBuildDefaultListing(c) {
  const isGraded = !!(c.grade && c.grade.trim());
  const { grader, grade } = ebayGuessGraderGrade(c.grade);
  const autographed = /auto/i.test(c.variation || '') || /auto/i.test(c.version || '');
  return {
    cardType: 'sports',
    game: EBAY_TCG_GAMES[0],
    title: c.fullCard || c.playerDisplay || '',
    team: '',
    price: '',
    quantity: 1,
    format: 'FixedPrice',
    allowOffers: true,
    offerAuto: '',
    offerMin: '',
    action: 'scheduled',
    schedule: '', // the form fills in 30 minutes from now
    description: 'Please see scan for condition. Please reach out with any questions.',
    condition: 'Excellent',
    sport: c.sport || '',
    player: c.playerDisplay || '',
    manufacturer: '',
    season: c.year || '',
    parallel: c.variation || '',
    set: c.set || '',
    league: '',
    autographed: autographed ? 'Yes' : 'No',
    cardNo: c.cardNo || '',
    printRun: c.qtyManufactured || '',
    grader: isGraded ? grader : '',
    grade: isGraded ? grade : '',
    country: 'United States',
    isGraded
  };
}

// ── Form rows: tap a row for a small picker, type straight into the others ──
const FP_SPORTS = ['Baseball', 'Basketball', 'Football', 'Hockey', 'Soccer'];

function fpGroup(title, inner) {
  return `<div class="sr-rows-title">${title}</div><div class="sr-rows">${inner}</div>`;
}
function fpInput(label, id, value, type = 'text', extra = '') {
  return `<label class="sr-row fp-input"><span>${label}</span><input type="${type}" id="${id}" value="${ebayEsc(value)}" autocomplete="off" ${extra}></label>`;
}
function fpRow(label, id, onclick) {
  return `<button type="button" class="sr-row" data-for="${id}" onclick="${onclick}"><span>${label}</span><span class="sr-row-val"></span></button>`;
}
// The hidden select/checkbox holds the value, so the form is read the same way as before
function fpSelect(label, id, options, value, onchange = '') {
  return `<div>${fpRow(label, id, `fpOpen('${id}','${label}')`)}<select id="${id}" hidden onchange="${onchange}">${
    options.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
}
function fpToggle(label, id, checked, onchange = '') {
  return `<div>${fpRow(label, id, `fpOpen('${id}','${label}')`)}<input type="checkbox" id="${id}" hidden ${checked ? 'checked' : ''} onchange="${onchange}"></div>`;
}
function fpSport(id, value) {
  const v = String(value || '').trim();
  const known = FP_SPORTS.find(s => s.toLowerCase() === v.toLowerCase());
  return `<div>${fpRow('Sport', id, `fpOpenSport('${id}')`)}<input type="hidden" id="${id}" value="${ebayEsc(known || v)}"></div>`;
}
function fpSchedule(id, inner) {
  return `<div>${fpRow('Start time', id, `fpOpenPanel('${id}-panel','Start time (max 3 weeks out)')`)}<div hidden><div id="${id}-panel">${inner}</div></div></div>`;
}

// Writes each row's current value
function fpRefresh() {
  document.querySelectorAll('#mcontent .sr-row[data-for]').forEach(row => {
    const el = document.getElementById(row.dataset.for);
    if (!el) return;
    let text, quiet = false;
    if (el.type === 'checkbox') { text = el.checked ? 'On' : 'Off'; quiet = !el.checked; }
    else if (el.tagName === 'SELECT') text = el.selectedOptions[0]?.textContent || '';
    else if (el.type === 'datetime-local') {
      const d = new Date(el.value);
      text = isNaN(d) ? 'Choose' : d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      quiet = isNaN(d);
    } else { text = el.value || 'Choose'; quiet = !el.value; }
    const out = row.lastElementChild;
    out.textContent = `${text} ›`;
    out.classList.toggle('quiet', quiet);
  });
}

let fpCloseCurrent = null;
function fpSheet(title, onClose) {
  if (fpCloseCurrent) fpCloseCurrent();
  const back = document.createElement('div');
  back.className = 'sr-sheet-back open fp-back';
  const sheet = document.createElement('div');
  sheet.className = 'sr-sheet open';
  const head = document.createElement('div');
  head.className = 'sr-sheet-title';
  head.textContent = title;
  sheet.appendChild(head);
  back.appendChild(sheet);
  document.body.appendChild(back);
  const close = () => {
    fpCloseCurrent = null;
    if (onClose) onClose();
    back.remove();
    fpRefresh();
  };
  fpCloseCurrent = close;
  back.onclick = e => { if (e.target === back) close(); };
  return { sheet, close };
}
function fpButton(text, on, cls, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls + (on ? ' on' : '');
  b.textContent = text;
  b.onclick = onclick;
  return b;
}
// Picker for a select or an on/off setting
function fpOpen(id, title) {
  const el = document.getElementById(id);
  const isBox = el.type === 'checkbox';
  const options = isBox ? [['1', 'On'], ['', 'Off']] : [...el.options].map(o => [o.value, o.textContent]);
  const current = isBox ? (el.checked ? '1' : '') : el.value;
  const { sheet, close } = fpSheet(title);
  const box = document.createElement('div');
  box.className = 'sr-opts';
  for (const [value, text] of options) {
    box.appendChild(fpButton(text, value === current, 'sr-opt', () => {
      if (isBox) el.checked = !!value; else el.value = value;
      el.dispatchEvent(new Event('change'));
      close();
    }));
  }
  sheet.appendChild(box);
}
// Sport picker: the main sports, or Other with your own text
function fpOpenSport(id) {
  const el = document.getElementById(id);
  const custom = el.value && !FP_SPORTS.includes(el.value);
  const { sheet, close } = fpSheet('Sport');
  const box = document.createElement('div');
  box.className = 'sr-opts';
  const other = document.createElement('div');
  other.className = 'fp-other';
  other.hidden = !custom;
  const input = document.createElement('input');
  input.className = 'sr-input';
  input.placeholder = 'Type the sport';
  input.value = custom ? el.value : '';
  const use = () => { if (input.value.trim()) { el.value = input.value.trim(); close(); } };
  input.onkeydown = e => { if (e.key === 'Enter') use(); };
  other.append(input, fpButton('Use this sport', false, 'sr-save-btn sr-sheet-done', use));
  for (const name of FP_SPORTS) box.appendChild(fpButton(name, el.value === name, 'sr-opt', () => { el.value = name; close(); }));
  box.appendChild(fpButton('Other…', custom, 'sr-opt', () => {
    other.hidden = false;
    input.focus();
  }));
  sheet.append(box, other);
}
// Borrows a block from the form into a picker and puts it back on close
function fpOpenPanel(panelId, title) {
  const panel = document.getElementById(panelId);
  const home = panel.parentElement;
  const { sheet, close } = fpSheet(title, () => home.appendChild(panel));
  sheet.appendChild(panel);
  sheet.appendChild(fpButton('Done', false, 'sr-save-btn sr-sheet-done', close));
}

function ebayField(label, id, value, opts = {}) {
  const safeVal = (value ?? '').toString().replace(/"/g, '&quot;');
  if (opts.type === 'textarea') {
    return `
      <div style="margin-bottom:12px">
        <div class="sr-rows-title">${label}</div>
        <textarea id="${id}" rows="3" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-family:inherit;resize:vertical">${safeVal}</textarea>
      </div>`;
  }
  return `
    <div style="margin-bottom:12px">
      <div class="sr-rows-title">${label}</div>
      <input type="text" id="${id}" value="${safeVal}" autocomplete="off" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:14px;font-family:inherit">
    </div>`;
}

function ebayRenderOfferFields(l) {
  if (l.format !== 'FixedPrice') return '';
  return `
    ${fpToggle('Allow offers', 'el-allowOffers', l.allowOffers, 'ebayToggleOfferFields()')}
    <div id="el-offer-fields" style="display:${l.allowOffers ? 'block' : 'none'}">
      ${fpInput('Auto-accept $', 'el-offerAuto', l.offerAuto, 'number', 'placeholder="None"')}
      ${fpInput('Minimum offer $', 'el-offerMin', l.offerMin, 'number', 'placeholder="None"')}
    </div>`;
}

function ebayToggleOfferFields() {
  const box = document.getElementById('el-allowOffers');
  const fields = document.getElementById('el-offer-fields');
  if (box && fields) fields.style.display = box.checked ? 'block' : 'none';
}

function ebayToggleFormatFields() {
  const format = document.getElementById('el-format').value;
  const offerBlock = document.getElementById('el-offer-block');
  if (!offerBlock) return;
  const current = {
    format,
    allowOffers: document.getElementById('el-allowOffers')?.checked ?? false,
    offerAuto: document.getElementById('el-offerAuto')?.value ?? '',
    offerMin: document.getElementById('el-offerMin')?.value ?? ''
  };
  offerBlock.innerHTML = format === 'FixedPrice' ? ebayRenderOfferFields(current) : '';
  fpRefresh();
}

// ── Live / Scheduled (eBay allows scheduling up to 3 weeks out) ──
const EBAY_MAX_SCHEDULE_DAYS = 21;

// Every listing is scheduled; anything saved as 'live' or 'draft' before is treated the same
function ebayNormalizeAction() {
  return 'scheduled';
}

function ebayLocalInputValue(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function ebayRenderActionFields(l) {
  const now = new Date();
  const min = ebayLocalInputValue(new Date(now.getTime() + 5 * 60 * 1000));
  const max = ebayLocalInputValue(new Date(now.getTime() + EBAY_MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000));
  const inputStyle = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:13px;font-family:inherit';
  return `
    <input type="hidden" id="el-action" value="scheduled">
    <div>
      ${ebayPresetButtons('el-schedule')}
      <input type="datetime-local" id="el-schedule" value="${ebayFutureSchedule(l.schedule)}" min="${min}" max="${max}" style="${inputStyle}">
      ${ebayNudgeButtons('el-schedule')}
    </div>`;
}

// Start-time shortcuts: 30 minutes from now, or 8 PM on a coming day. Saturday and Sunday mean
// the next one that hasn't passed (today counts).
const EBAY_PRESETS = [['Today', 'soon'], ['Tonight', -1], ['Tomorrow', null], ['Saturday', 6], ['Sunday', 0]];
function ebayPresetValue(day) {
  if (day === 'soon') return ebayLocalInputValue(new Date(Date.now() + 30 * 60 * 1000));
  const d = new Date();
  d.setHours(20, 0, 0, 0);
  if (day === null) d.setDate(d.getDate() + 1);
  else if (day !== -1) {
    d.setDate(d.getDate() + (day - d.getDay() + 7) % 7);
    if (d.getTime() <= Date.now() + 5 * 60 * 1000) d.setDate(d.getDate() + 7);
  }
  return ebayLocalInputValue(d);
}
const EBAY_SCHED_BTN = 'height:34px;border:1px solid var(--bdr2);border-radius:8px;background:var(--surf2);color:var(--tx);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;padding:0 4px';
function ebayPresetButtons(inputId) {
  return `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:6px">
      ${EBAY_PRESETS.map(([label, day]) => {
        // Tonight greys out once 8 PM has passed
        const past = day === -1 && new Date(ebayPresetValue(day)).getTime() <= Date.now();
        return `<button type="button" ${past ? 'disabled' : ''} onclick="document.getElementById('${inputId}').value=ebayPresetValue(${JSON.stringify(day).replace(/"/g, '&#39;')})" style="${EBAY_SCHED_BTN}${past ? ';opacity:.4;cursor:default' : ''}">${day === 'soon' ? 'Today +30 min' : `${label} 8 PM`}</button>`;
      }).join('')}
      <button type="button" onclick="ebayCustomSchedule('${inputId}')" style="${EBAY_SCHED_BTN}">Custom</button>
    </div>`;
}
// Custom keeps whatever is already set, so a preset can be adjusted from there
function ebayCustomSchedule(inputId) {
  const input = document.getElementById(inputId);
  if (!input.value) input.value = ebayDefaultScheduleValue();
  input.focus();
  try { input.showPicker(); } catch (e) { /* not supported everywhere */ }
}
function ebayNudgeButtons(inputId) {
  return `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:6px">
      ${[[-60, '−1 hr'], [-1, '−1 min'], [1, '+1 min'], [60, '+1 hr']].map(([m, label]) =>
        `<button type="button" onclick="ebayNudgeSchedule(${m}, '${inputId}')" style="${EBAY_SCHED_BTN}">${label}</button>`).join('')}
    </div>`;
}

// Default start: 30 minutes from now
function ebayDefaultScheduleValue() {
  return ebayPresetValue('soon');
}
// Keeps a saved start time unless it has already passed
function ebayFutureSchedule(value) {
  return value && new Date(value).getTime() > Date.now() ? value : ebayDefaultScheduleValue();
}

// +/- buttons: shift the start time by N minutes (spreads auction end times).
function ebayNudgeSchedule(minutes, inputId = 'el-schedule') {
  const input = document.getElementById(inputId);
  if (!input) return;
  const base = input.value ? new Date(input.value) : new Date(ebayDefaultScheduleValue());
  if (isNaN(base)) return;
  input.value = ebayLocalInputValue(new Date(base.getTime() + minutes * 60 * 1000));
}

// Returns an error string, or null if the listing's action/schedule is publishable right now.
function ebayScheduleProblem(l) {
  if (ebayNormalizeAction(l.action) !== 'scheduled') return null;
  if (!l.schedule) return 'Scheduled but no start time set';
  const d = new Date(l.schedule); // datetime-local string → local time
  if (isNaN(d.getTime())) return 'Invalid start time';
  const diff = d.getTime() - Date.now();
  if (diff <= 0) return 'Start time is in the past';
  if (diff > EBAY_MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000) return 'Start time is more than 3 weeks out';
  return null;
}

// ── Shipping policies (business policy IDs) ──
const EBAY_BUBBLE_ID = '239080494017';
const EBAY_SHIPPING_OPTIONS = [
  { id: '254806132017', label: 'PWE - Not Flat Rate' },
  { id: '239080494017', label: 'Calculated Bubble Mailers' },
  { id: '251924633017', label: 'PWE Free Shipping' }
];

function ebayShippingLabel(id) {
  const o = EBAY_SHIPPING_OPTIONS.find(x => x.id === id);
  return o ? o.label : id;
}

function ebayDefaultShippingId() {
  let saved = '';
  try { saved = localStorage.getItem('ebayShippingPolicyId') || ''; } catch (e) {}
  return EBAY_SHIPPING_OPTIONS.some(o => o.id === saved) ? saved : EBAY_SHIPPING_OPTIONS[0].id;
}

// Grader/grade names eBay recognizes (mirrors worker/ebay-publish.js).
const EBAY_GRADERS = ['PSA', 'BCCG', 'BVG', 'BGS', 'CSG', 'CGC', 'SGC', 'KSA', 'GMA', 'HGA', 'ISA', 'PCA', 'GSG', 'PGS', 'MNT', 'TAG', 'RCG', 'PCG', 'ACE', 'CGA', 'TCG', 'ARK', 'OTHER'];
const EBAY_GRADES = ['10', '9.5', '9', '8.5', '8', '7.5', '7', '6.5', '6', '5.5', '5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1', 'AUTHENTIC'];

function ebayEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ebayMoney(v) {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

// In-memory draft so "Back to Edit" keeps everything typed. "Save as draft" (drafts.js) stores it.
let ebayDraft = null; // { itemId, listing }
let ebayScanState = { front: 'loading', back: 'loading' };
let ebayLiveState = { state: 'loading' }; // live eBay check: active | scheduled | none | unknown
let ebayFeeState = { state: 'idle' };      // fee estimate: idle | loading | done | error
let ebayPreparedItemId = null;             // card with unpublished eBay records from Review (cleaned up if not published)
let ebayDiscardPromise = null;

// Swap the modal to a new screen and start it at the top. Without the reset the Review
// page opens scrolled to where the (longer) form was, and iOS Safari can lock the
// scroll area when its content is replaced while scrolled past the new bottom.
function ebayShowScreen(html) {
  const content = document.getElementById('mcontent');
  const scroller = content.closest('.modal') || content.parentElement;
  content.innerHTML = html;
  if (scroller) {
    scroller.scrollTop = 0;
    // Nudge iOS to re-measure the scroll area on the next frame.
    requestAnimationFrame(() => { scroller.style.overflowY = 'hidden'; void scroller.offsetHeight; scroller.style.overflowY = ''; scroller.scrollTop = 0; });
  }
}

// ── 1) Form ──
async function ebayOpenListingForm(itemId, keepDraft) {
  const c = cards.find(x => x.itemId === itemId);
  if (!c) return;
  ebayDiscardPrepared(false); // leaving a Review without publishing
  const l = (keepDraft && ebayDraft && ebayDraft.itemId === itemId) ? ebayDraft.listing : ebayBuildDefaultListing(c);
  if (!l.shippingPolicyId) l.shippingPolicyId = ebayDefaultShippingId();

  const html = `
    <div style="position:sticky;top:0;background:var(--bg);padding:10px 0 8px;z-index:10;margin-bottom:6px">
      <button onclick="document.getElementById('mcontent').innerHTML=_modalMainHtml"
        style="display:flex;align-items:center;gap:6px;background:none;border:none;color:var(--acc);font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;padding:0">
        ← Back
      </button>
    </div>
    <div class="section-hdr">List on eBay</div>
    <div style="margin-top:12px">
      ${ebayField('Title', 'el-title', l.title)}
      <div style="margin:-6px 0 12px;display:flex;justify-content:flex-end">
        <button type="button" onclick="ebayOpenTitleEditor('${itemId.replace(/'/g, "\\'")}')" style="padding:5px 10px;border:1px solid var(--acc-bdr);border-radius:8px;background:var(--acc-bg);color:var(--acc);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">Suggest title</button>
      </div>
      ${fpGroup('Listing', `
        ${fpInput('Price $', 'el-price', l.price, 'number', 'placeholder="0.00"')}
        ${fpSelect('Format', 'el-format', [['FixedPrice', 'Fixed price'], ['Auction', 'Auction']], l.format, 'ebayToggleFormatFields()')}
        <div id="el-offer-block">${ebayRenderOfferFields(l)}</div>
        ${fpSchedule('el-schedule', ebayRenderActionFields(l))}
        ${fpInput('Promote %', 'el-adRate', l.adRate ?? '', 'number', 'min="2" max="100" step="0.1" placeholder="None"')}
        ${fpSelect('Shipping', 'el-shipping', EBAY_SHIPPING_OPTIONS.map(o => [o.id, o.label]), l.shippingPolicyId, "document.getElementById('el-weight-wrap').style.display = this.value === EBAY_BUBBLE_ID ? 'none' : ''")}
        <div id="el-weight-wrap" style="${l.shippingPolicyId === EBAY_BUBBLE_ID ? 'display:none' : ''}">
          ${fpSelect('Envelope weight', 'el-weightOz', [1, 2, 3].map(n => [n, `${n} oz`]), l.weightOz || 1)}
        </div>
      `)}
      ${fpGroup('Card', `
        ${fpSelect('Card type', 'el-cardType', [['sports', 'Sports card'], ['tcg', 'TCG card']], l.cardType || 'sports', 'ebaySetCardType(this.value)')}
        ${!l.isGraded ? fpSelect('Condition', 'el-condition', ['Near mint or better', 'Excellent', 'Very good', 'Poor'].map(v => [v, v]), l.condition) : ''}
        <div id="el-sports-fields" style="display:${(l.cardType || 'sports') === 'sports' ? 'block' : 'none'}">
          ${fpSport('el-sport', l.sport)}
          ${fpInput('Player', 'el-player', l.player)}
          ${fpInput('Team', 'el-team', l.team)}
          ${fpInput('League', 'el-league', l.league)}
          ${fpSelect('Autographed', 'el-autographed', [['No', 'No'], ['Yes', 'Yes']], l.autographed)}
        </div>
        <div id="el-tcg-fields" style="display:${l.cardType === 'tcg' ? 'block' : 'none'}">
          ${fpSelect('Game', 'el-game', EBAY_TCG_GAMES.map(g => [g, g]), l.game || EBAY_TCG_GAMES[0])}
        </div>
        ${fpInput('Manufacturer', 'el-manufacturer', l.manufacturer)}
        ${fpInput('Year', 'el-season', l.season)}
        ${fpInput('Parallel', 'el-parallel', l.parallel)}
        ${fpInput('Set', 'el-set', l.set)}
        ${fpInput('Card number', 'el-cardNo', l.cardNo)}
        ${fpInput('Print run /', 'el-printRun', l.printRun)}
        ${l.isGraded ? fpInput('Grader', 'el-grader', l.grader) : ''}
        ${l.isGraded ? fpInput('Grade', 'el-grade', l.grade) : ''}
        ${fpInput('Country', 'el-country', l.country)}
      `)}
      ${ebayField('Description', 'el-description', l.description, { type: 'textarea' })}
      <input type="hidden" id="el-isGraded" value="${l.isGraded ? '1' : ''}">
      <button onclick="ebayReviewListing('${itemId.replace(/'/g, "\\'")}')"
        style="width:100%;height:44px;border:none;border-radius:10px;background:var(--acc);color:#fff;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:8px">
        Review
      </button>
      <button type="button" onclick="draftSaveSingle('${itemId.replace(/'/g, "\\'")}', this, true)" style="width:100%;height:42px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:8px">Save as draft</button>
    </div>
  `;

  ebayShowScreen(html);
  fpRefresh();
}

// Title editor: same chips / Suggested cleanup as the site searches, applied to the listing title.
function ebayOpenTitleEditor(itemId) {
  const c = cards.find(x => x.itemId === itemId) || {};
  const input = document.getElementById('el-title');
  const original = c.fullCard || c.playerDisplay || (input ? input.value : '');
  openSearchEditor({
    text: original,
    startText: input ? input.value : '',
    playerHint: c.playerDisplay || '',
    heading: 'Edit Title',
    applyLabel: 'Use as Title',
    fullLabel: 'Original',
    maxLen: 80,
    onApply: t => { const el = document.getElementById('el-title'); if (el) el.value = t; }
  });
}

function ebaySetCardType(type) {
  document.getElementById('el-sports-fields').style.display = type === 'sports' ? 'block' : 'none';
  document.getElementById('el-tcg-fields').style.display = type === 'tcg' ? 'block' : 'none';
}

function ebayCollectForm(itemId) {
  const val = id => document.getElementById(id)?.value ?? '';
  const checked = id => document.getElementById(id)?.checked ?? false;
  const isGraded = val('el-isGraded') === '1';
  const cardType = val('el-cardType') || 'sports';
  return {
    itemId,
    cardType,
    game: cardType === 'tcg' ? val('el-game') : '',
    title: val('el-title').trim(),
    price: val('el-price'),
    quantity: 1, // one card per SKU
    format: val('el-format'),
    allowOffers: val('el-format') === 'FixedPrice' && checked('el-allowOffers'),
    offerAuto: val('el-offerAuto'),
    offerMin: val('el-offerMin'),
    adRate: val('el-adRate').trim(),
    action: ebayNormalizeAction(val('el-action')),
    schedule: val('el-action') === 'scheduled' ? val('el-schedule') : '',
    shippingPolicyId: val('el-shipping'),
    weightOz: val('el-weightOz'),
    description: val('el-description'),
    condition: isGraded ? '' : val('el-condition'),
    sport: cardType === 'sports' ? val('el-sport') : '',
    player: cardType === 'sports' ? val('el-player') : '',
    team: cardType === 'sports' ? val('el-team') : '',
    manufacturer: val('el-manufacturer'),
    season: val('el-season'),
    parallel: val('el-parallel'),
    set: val('el-set'),
    league: cardType === 'sports' ? val('el-league') : '',
    autographed: cardType === 'sports' ? val('el-autographed') : '',
    cardNo: val('el-cardNo'),
    printRun: val('el-printRun'),
    grader: isGraded ? val('el-grader') : '',
    grade: isGraded ? val('el-grade') : '',
    country: val('el-country'),
    isGraded
  };
}

// ── 2) Checks ── blocks stop publishing; warnings can be published past.
function ebayRunChecks(itemId, l) {
  const blocks = [], warns = [];
  const c = cards.find(x => x.itemId === itemId) || {};

  const tags = typeof ctGetTags === 'function' ? ctGetTags(c) : [];
  if (tags.includes('Sold')) blocks.push('This card is tagged Sold');

  // Live eBay check is the source of truth for listed/scheduled (tags can lag 15 min).
  const live = ebayLiveState;
  const fmtStart = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (live.state === 'scheduled') blocks.push(`Already scheduled on eBay${live.startTime ? ` — starts ${fmtStart(live.startTime)}` : ''}${live.listingId ? ` (#${live.listingId})` : ''}`);
  else if (live.state === 'active') blocks.push(`Already live on eBay${live.listingId ? ` (#${live.listingId})` : ''}`);
  else if (live.state === 'unknown') blocks.push(`Couldn't check eBay for an existing listing${live.error ? ` (${live.error})` : ''} — go back and review again`);
  else if (live.state === 'none' && tags.includes('Listed') && !tags.includes('Sold')) warns.push('Tagged Listed, but not live or scheduled on eBay — OK to repost (tag clears on next sync)');

  const price = ebayMoney(l.price);
  if (price === null || price <= 0) blocks.push('Price is missing');
  if (!l.title) blocks.push('Title is missing');
  else if (l.title.length > 80) warns.push(`Title is ${l.title.length} characters — eBay will cut it to 80`);

  if (!l.shippingPolicyId) blocks.push('Shipping policy is missing');

  // Shipping sanity check: under $20 usually goes PWE, $20+ shouldn't.
  const PWE_POLICY_IDS = ['254806132017', '251924633017'];
  if (l.shippingPolicyId && price !== null && price > 0) {
    const isPWE = PWE_POLICY_IDS.includes(l.shippingPolicyId);
    if (price < 20 && !isPWE) warns.push(`Under $20 but shipping is ${ebayShippingLabel(l.shippingPolicyId)} (not PWE)`);
    if (price >= 20 && isPWE) warns.push(`$20 or more but shipping is ${ebayShippingLabel(l.shippingPolicyId)}`);
  }

  const sched = ebayScheduleProblem(l);
  if (sched) blocks.push(sched);

  if (l.adRate !== '' && l.adRate !== undefined) {
    const r = parseFloat(l.adRate);
    if (isNaN(r) || r < 2 || r > 100) blocks.push('Promote % must be between 2 and 100 (or blank)');
  }

  if (l.isGraded) {
    if (!EBAY_GRADERS.includes((l.grader || '').trim().toUpperCase())) blocks.push(`Grader "${l.grader || ''}" isn't one eBay recognizes (e.g. PSA, BGS, SGC, CGC)`);
    if (!EBAY_GRADES.includes((l.grade || '').trim().toUpperCase())) blocks.push(`Grade "${l.grade || ''}" isn't one eBay recognizes (e.g. 10, 9.5, 9)`);
  }

  if (ebayScanState.front === 'missing') blocks.push('Front scan is missing');
  if (ebayScanState.back === 'missing') warns.push('Back scan is missing — will list with the front only');

  const cost = ebayMoney(c.purchasePrice);
  if (price !== null && cost !== null && cost > 0 && price < cost) warns.push(`Price $${price.toFixed(2)} is below what you paid ($${cost.toFixed(2)})`);

  if (l.allowOffers && price !== null) {
    const auto = ebayMoney(l.offerAuto), min = ebayMoney(l.offerMin);
    if (auto !== null && auto >= price) warns.push(`Auto-accept ($${auto.toFixed(2)}) is at or above the price`);
    if (min !== null && min >= price) warns.push(`Minimum offer ($${min.toFixed(2)}) is at or above the price`);
    if (auto !== null && min !== null && min > auto) warns.push(`Minimum offer ($${min.toFixed(2)}) is above auto-accept ($${auto.toFixed(2)})`);
  }

  if (ebayFeeState.state === 'done' && ebayFeeState.total > 0) warns.push(`Publishing will cost $${ebayFeeState.total.toFixed(2)} in eBay fees`);
  if (ebayFeeState.state === 'error') warns.push(`Couldn't get eBay's fee estimate (${ebayFeeState.error}) — any fee would show in Seller Hub`);

  const scansPending = ebayScanState.front === 'loading' || ebayScanState.back === 'loading' || ebayLiveState.state === 'loading'
    || ebayFeeState.state === 'loading' || (ebayFeeState.state === 'idle' && !blocks.length);
  return { blocks, warns, scansPending };
}

function ebayRenderChecks() {
  if (!ebayDraft) return;
  const { blocks, warns, scansPending } = ebayRunChecks(ebayDraft.itemId, ebayDraft.listing);
  const box = document.getElementById('el-checks');
  const btn = document.getElementById('el-publish-btn');
  if (!box || !btn) return;

  const row = (icon, text, color) => `<div style="display:flex;gap:8px;align-items:flex-start;font-size:14px;line-height:1.4;color:${color};margin-bottom:6px"><span>${icon}</span><span>${ebayEsc(text)}</span></div>`;
  let html = blocks.map(b => row('🛑', b, 'var(--dn)')).join('') + warns.map(w => row('⚠', w, 'var(--tx2)')).join('');
  if (ebayScanState.front === 'loading' || ebayScanState.back === 'loading') html += row('…', 'Checking scans', 'var(--tx3)');
  if (ebayLiveState.state === 'loading') html += row('…', 'Checking eBay for an existing listing', 'var(--tx3)');
  if (ebayFeeState.state === 'loading') html += row('…', 'Getting eBay fee estimate', 'var(--tx3)');
  if (!blocks.length && !warns.length && !scansPending) html = row('✓', 'All checks passed', 'var(--up)');
  box.innerHTML = html;

  ebayRenderFeeLine(blocks.length > 0);
  // Once scans + the live check are done and nothing blocks, ask eBay what publishing will cost.
  const readyForFees = !blocks.length && ebayFeeState.state === 'idle' && ebayLiveState.state === 'none'
    && ebayScanState.front !== 'loading' && ebayScanState.back !== 'loading';
  if (readyForFees) ebayCheckFees(ebayDraft.itemId);

  const canPublish = !blocks.length && !scansPending;
  btn.disabled = !canPublish;
  btn.style.opacity = canPublish ? '1' : '.45';
  btn.style.cursor = canPublish ? 'pointer' : 'not-allowed';
  btn.textContent = blocks.length ? 'Fix the issues above to publish'
    : scansPending ? 'Checking…'
    : warns.length ? `Publish anyway (${warns.length} warning${warns.length > 1 ? 's' : ''})`
    : 'Publish';
}

function ebayScanLoaded(side, ok) {
  ebayScanState[side] = ok ? 'ok' : 'missing';
  const img = document.getElementById(`el-scan-${side}`);
  if (img && !ok) img.parentElement.innerHTML = `<div style="height:100%;display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--dn)">No ${side} scan</div>`;
  ebayRenderChecks();
}

async function ebayCheckLiveStatus(itemId) {
  let st;
  try {
    const res = await fetch(`${WORKER_URL}/ebay-listing-status?itemId=${encodeURIComponent(itemId)}`, { headers: { 'X-App-Key': APP_KEY } });
    st = await res.json();
    if (!res.ok && !st.state) st = { state: 'unknown', error: st.error || `HTTP ${res.status}` };
  } catch (e) {
    st = { state: 'unknown', error: e.message };
  }
  if (!ebayDraft || ebayDraft.itemId !== itemId) return; // user moved on
  ebayLiveState = st;
  ebayRenderChecks();
}

function ebayPublishBody(itemId, l) {
  const mode = ebayNormalizeAction(l.action);
  return {
    itemId,
    listing: l,
    shippingPolicyId: l.shippingPolicyId,
    mode,
    startDate: mode === 'scheduled' ? new Date(l.schedule).toISOString() : undefined,
    imageSides: ebayScanState.back === 'ok' ? ['front', 'back'] : ['front']
  };
}

async function ebayCheckFees(itemId) {
  if (!ebayDraft || ebayDraft.itemId !== itemId) return;
  ebayFeeState = { state: 'loading' };
  ebayRenderChecks();
  if (ebayDiscardPromise) { try { await ebayDiscardPromise; } catch (e) {} }
  const draft = ebayDraft;
  let st;
  try {
    ebayPreparedItemId = itemId; // records may now exist on eBay (unpublished)
    const res = await fetch(`${WORKER_URL}/ebay-fee-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify(ebayPublishBody(itemId, draft.listing))
    });
    const data = await res.json();
    if (res.ok && data.na) st = { state: 'na' }; // eBay can't estimate this format (auctions)
    else if (res.ok && data.ok) st = { state: 'done', total: data.total || 0, fees: data.fees || [] };
    else {
      const err = data.error;
      st = { state: 'error', error: typeof err === 'string' ? err : (err && `${err.step}: ${err.message}`) || `HTTP ${res.status}` };
    }
  } catch (e) {
    st = { state: 'error', error: e.message };
  }
  if (ebayDraft !== draft) return; // user moved on
  ebayFeeState = st;
  ebayRenderChecks();
}

function ebayRenderFeeLine(blocked) {
  const el = document.getElementById('el-fee-value');
  if (!el) return;
  const f = ebayFeeState;
  if (blocked && f.state === 'idle') { el.innerHTML = '<span style="color:var(--tx3)">—</span>'; return; }
  const names = { InsertionFee: 'insertion' };
  if (f.state === 'done') {
    if (f.total > 0) {
      const parts = f.fees.filter(x => x.amount - x.discount > 0).map(x => `${names[x.type] || x.type.replace(/Fee$/, '').toLowerCase()} $${(x.amount - x.discount).toFixed(2)}`);
      el.innerHTML = `<span style="color:var(--dn)">$${f.total.toFixed(2)}</span>${parts.length ? `<div style="font-size:12px;color:var(--tx3);font-weight:500">${ebayEsc(parts.join(' · '))}</div>` : ''}`;
    } else {
      el.innerHTML = '<span style="color:var(--up)">$0.00 · free</span>';
    }
  } else if (f.state === 'na') el.innerHTML = '<span style="color:var(--tx3)">Not available for auctions</span>';
  else if (f.state === 'error') el.innerHTML = '<span style="color:var(--tx3)">Unavailable</span>';
  else el.innerHTML = '<span style="color:var(--tx3)">Checking…</span>';
}

// Removes the unpublished records a Review created, if the card wasn't published.
function ebayDiscardPrepared(useBeacon) {
  const itemId = ebayPreparedItemId;
  if (!itemId) return;
  ebayPreparedItemId = null;
  const opts = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
    body: JSON.stringify({ itemId }),
    keepalive: !!useBeacon
  };
  ebayDiscardPromise = fetch(`${WORKER_URL}/ebay-discard`, opts).catch(() => {}).finally(() => { ebayDiscardPromise = null; });
}

// Clean up when the modal is closed or the page goes away mid-review.
document.getElementById('closebtn')?.addEventListener('click', () => ebayDiscardPrepared(false));
document.getElementById('mwrap')?.addEventListener('click', e => { if (e.target === document.getElementById('mwrap')) ebayDiscardPrepared(false); });
window.addEventListener('pagehide', () => ebayDiscardPrepared(true));

// ── 3) Review page ──
function ebayReviewListing(itemId, useDraft) {
  const l = (useDraft && ebayDraft && ebayDraft.itemId === itemId) ? ebayDraft.listing : ebayCollectForm(itemId);
  ebayDraft = { itemId, listing: l };
  ebayScanState = { front: 'loading', back: 'loading' };
  ebayLiveState = { state: 'loading' };
  // eBay's fee estimate only supports fixed-price listings.
  ebayFeeState = l.format === 'Auction' ? { state: 'na' } : { state: 'idle' };
  try { localStorage.setItem('ebayShippingPolicyId', l.shippingPolicyId); } catch (e) {}
  ebayCheckLiveStatus(itemId);

  const price = ebayMoney(l.price);
  const when = ebayNormalizeAction(l.action) === 'live'
    ? 'Live now'
    : (l.schedule ? new Date(l.schedule).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No start time');
  const offers = !l.allowOffers ? 'Off'
    : [l.offerAuto ? `auto-accept $${ebayMoney(l.offerAuto)?.toFixed(2)}` : null, l.offerMin ? `min $${ebayMoney(l.offerMin)?.toFixed(2)}` : null].filter(Boolean).join(' · ') || 'On';
  const cond = l.isGraded ? `${l.grader} ${l.grade}` : (l.condition || '—');
  // Same photos as the card modal: Drive thumbnails from the photo index. Only cards not in the
  // index fall back to the worker's full-size link (the one eBay pulls from).
  if (typeof ctHydrateScanIndex === 'function') ctHydrateScanIndex();
  const indexed = (typeof ctScanCache !== 'undefined' && ctScanCache[itemId]) || null;
  const img = side => indexed
    ? (indexed[side] ? indexed[side].thumb : '')
    : `https://card-app.maxcsolomon.workers.dev/card-image/${encodeURIComponent(itemId)}-${side}.jpg`;
  const scanBox = side => {
    const src = img(side);
    if (!src) setTimeout(() => ebayScanLoaded(side, false), 0); // indexed, but no photo for this side
    return `
    <div style="flex:1;aspect-ratio:5/7;border:1px solid var(--bdr2);border-radius:8px;overflow:hidden;background:var(--surf2)">
      <img id="el-scan-${side}" src="${src}" alt="${side}" style="width:100%;height:100%;object-fit:contain;display:block"
        onload="ebayScanLoaded('${side}', true)" onerror="ebayScanLoaded('${side}', false)">
    </div>`;
  };
  const line = (label, value) => `
    <div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--bdr)">
      <div style="font-size:13px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.04em;flex-shrink:0">${label}</div>
      <div style="font-size:16px;color:var(--tx);font-weight:600;text-align:right">${value}</div>
    </div>`;

  const html = `
    <div style="position:sticky;top:0;background:var(--bg);padding:10px 0 8px;z-index:10;margin-bottom:6px">
      <button onclick="ebayOpenListingForm('${itemId.replace(/'/g, "\\'")}', true)"
        style="display:flex;align-items:center;gap:6px;background:none;border:none;color:var(--acc);font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;padding:0">
        ← Back to Edit
      </button>
    </div>
    <div class="section-hdr">Review Listing</div>
    <div style="margin-top:12px">
      <div style="display:flex;gap:10px;margin-bottom:14px">${scanBox('front')}${scanBox('back')}</div>
      <div style="font-size:20px;font-weight:700;line-height:1.3;color:var(--tx)">${ebayEsc(l.title) || '<span style="color:var(--dn)">No title</span>'}</div>
      <div style="font-size:12px;color:${l.title.length > 80 ? 'var(--dn)' : 'var(--tx3)'};margin:4px 0 10px">${l.title.length}/80 characters</div>
      ${line('Price', price !== null ? `$${price.toFixed(2)}` : '<span style="color:var(--dn)">Missing</span>')}
      ${line('Format', l.format === 'Auction' ? 'Auction (7 days)' : 'Fixed price')}
      ${l.format === 'FixedPrice' ? line('Offers', ebayEsc(offers)) : ''}
      ${line('Posting', ebayEsc(when))}
      ${line('Shipping', ebayEsc(ebayShippingLabel(l.shippingPolicyId) + (l.shippingPolicyId === EBAY_BUBBLE_ID ? '' : ` · ${l.weightOz || 1} oz`)))}
      ${line('Promoted', l.adRate ? `${ebayEsc(l.adRate)}%` : 'No')}
      ${line('Listing fees', '<span id="el-fee-value"><span style="color:var(--tx3)">Checking…</span></span>')}
      ${line('Condition', ebayEsc(cond))}
      <div style="margin-top:16px">
        <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">Checks</div>
        <div id="el-checks"></div>
      </div>
      <button id="el-publish-btn" onclick="ebayPublishListing()"
        style="width:100%;height:48px;border:none;border-radius:10px;background:var(--acc);color:#fff;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:12px">
        Publish
      </button>
      <button type="button" onclick="draftSaveSingle('${itemId.replace(/'/g, "\\'")}', this)" style="width:100%;height:42px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx);font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:8px">Save as draft</button>
    </div>
  `;
  ebayShowScreen(html);
  ebayRenderChecks();
}

// ── 4) Publish + result ──
async function ebayPublishListing() {
  if (!ebayDraft) return;
  const { itemId, listing: l } = ebayDraft;
  const { blocks, scansPending } = ebayRunChecks(itemId, l);
  if (blocks.length || scansPending) { ebayRenderChecks(); return; }

  const btn = document.getElementById('el-publish-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Publishing…'; }

  let data = null, httpStatus = 0, networkError = null;
  ebayPreparedItemId = itemId; // if publishing fails, leftovers get cleaned up on close
  try {
    const res = await fetch(`${WORKER_URL}/ebay-publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
      body: JSON.stringify(ebayPublishBody(itemId, l))
    });
    httpStatus = res.status;
    data = await res.json();
  } catch (e) {
    networkError = e.message;
  }

  const ok = data && data.ok;
  if (ok) ebayPreparedItemId = null; // it's live/scheduled now — nothing to clean up
  if (ok && typeof draftRemove === 'function') draftRemove(`single:${itemId}`);
  if (ok && typeof ctTagCache === 'object') {
    // Mark locally right away so it can't be listed twice; the 15-min sync makes it permanent.
    const cur = ctTagCache[itemId] || [];
    if (!cur.includes('Listed')) ctTagCache[itemId] = [...cur, 'Listed'];
  }
  ebayRenderResult(ok, data, httpStatus, networkError);
}

function ebayRenderResult(ok, data, httpStatus, networkError) {
  const { itemId, listing: l } = ebayDraft;
  const back = itemId.replace(/'/g, "\\'");
  let body;
  if (ok) {
    const mode = ebayNormalizeAction(l.action);
    const when = mode === 'live' ? 'Listed now' : `Scheduled for ${new Date(l.schedule).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    let promo = '';
    if (data.promo && data.promo.ok) promo = `<div style="font-size:14px;color:var(--tx2);margin-top:6px">Promoted at ${ebayEsc(data.promo.rate)}%</div>`;
    else if (data.promo && data.promo.error) promo = `<div style="font-size:14px;color:var(--dn);margin-top:6px">⚠ Not promoted: ${ebayEsc(data.promo.error.message || data.promo.error)}</div>`;
    body = `
      <div style="font-size:40px;line-height:1;color:var(--up)">✓</div>
      <div style="font-size:20px;font-weight:700;margin-top:10px;color:var(--tx)">${ebayEsc(when)}</div>
      <div style="font-size:15px;color:var(--tx2);margin-top:6px">${ebayEsc(l.title)}</div>
      ${promo}
      <a href="https://www.ebay.com/itm/${encodeURIComponent(data.listingId)}" target="_blank" rel="noopener"
        style="display:flex;align-items:center;justify-content:center;height:44px;border-radius:10px;background:var(--acc);color:#fff;font-size:14px;font-weight:700;text-decoration:none;margin-top:18px">
        View on eBay (#${ebayEsc(data.listingId)})
      </a>
      <button onclick="ebayDraft=null;document.getElementById('mcontent').innerHTML=_modalMainHtml;if(typeof ctOpenCardIdx!=='undefined'&&ctOpenCardIdx!==null&&typeof ctRenderTags==='function'){ctRenderTags(ctOpenCardIdx);cardTcgModal(ctOpenCardIdx)}"
        style="width:100%;height:40px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx2);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:8px">
        Done
      </button>`;
  } else {
    const err = data && data.error;
    const msg = networkError || (typeof err === 'string' ? err : (err && `${err.step}: ${err.message}`)) || `HTTP ${httpStatus}`;
    body = `
      <div style="font-size:40px;line-height:1;color:var(--dn)">✗</div>
      <div style="font-size:20px;font-weight:700;margin-top:10px;color:var(--tx)">Not published</div>
      <div style="font-size:14px;color:var(--dn);margin-top:8px;line-height:1.4">${ebayEsc(msg)}</div>
      <button onclick="ebayOpenListingForm('${back}', true)"
        style="width:100%;height:44px;border:none;border-radius:10px;background:var(--acc);color:#fff;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:18px">
        ← Back to Edit
      </button>
      <button onclick="ebayReviewListing('${back}', true)"
        style="width:100%;height:40px;border:1px solid var(--bdr2);border-radius:10px;background:var(--surf2);color:var(--tx2);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;margin-top:8px">
        Try again
      </button>`;
  }
  ebayShowScreen(`
    <div class="section-hdr">List on eBay</div>
    <div style="margin-top:20px;text-align:center">${body}</div>`);
}
