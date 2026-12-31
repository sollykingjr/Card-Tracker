// ── drafts.js — save a single or lot listing and come back to it (stored in the app, not on eBay) ──
let drafts = [];

async function draftsLoad() {
  try {
    const res = await fetch(`${WORKER_URL}/drafts`, { headers: { 'X-App-Key': APP_KEY } });
    const data = await res.json();
    if (data.drafts) { drafts = data.drafts; draftsRefresh(); }
  } catch (e) { /* keep what we have */ }
}

async function draftsPost(path, body) {
  const res = await fetch(`${WORKER_URL}${path}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
}

async function draftSave(draft, btn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Saving…';
  let saved = false;
  try {
    await draftsPost('/draft-save', draft);
    saved = true;
    drafts = [{ ...draft, updatedAt: new Date().toISOString() }, ...drafts.filter(d => d.draftId !== draft.draftId)];
    draftsRefresh();
    btn.textContent = 'Draft saved ✓';
  } catch (e) {
    btn.textContent = `Not saved: ${e.message}`;
  }
  setTimeout(() => { btn.disabled = false; btn.textContent = label; }, 2500);
  return saved;
}

async function draftRemove(draftId) {
  try { await draftsPost('/draft-delete', { draftId }); } catch (e) { return; }
  drafts = drafts.filter(d => d.draftId !== draftId);
  draftsRefresh();
}
function draftDelete(draftId) {
  if (confirm('Delete this draft?')) draftRemove(draftId);
}

// ── Saving from the two listing screens ──
function draftSaveSingle(itemId, btn, fromForm) {
  const listing = fromForm ? ebayCollectForm(itemId) : ebayDraft.listing;
  ebayDraft = { itemId, listing };
  draftSave({ draftId: `single:${itemId}`, kind: 'single', itemIds: [itemId], title: listing.title, data: { listing } }, btn);
}
// Carries the photos once they've been built
function lotDraftRecord() {
  if (!lotDraft.draftId) lotDraft.draftId = `lot:${lotDraft.lotId}`;
  return { draftId: lotDraft.draftId, kind: 'lot', itemIds: lotCards().map(c => c.itemId), title: lotDraft.form.title,
    data: { lotId: lotDraft.lotId, form: lotDraft.form, picks: [...lotDraft.picks], photos: lotDraft.photos } };
}
async function draftSaveLot(btn) {
  const draft = lotDraft;
  const saved = await draftSave(lotDraftRecord(), btn);
  if (!saved || lotDraft !== draft) return;
  // The draft holds the cards now, so empty the list on Card Collection
  lotDiscard();
  lotClear();
  lotScreenOpen = false;
  ebayShowScreen('<div class="section-hdr">Draft saved</div><p style="color:var(--tx2)">Find it under eBay Listings → Drafts.</p>');
}

// ── Opening ──
function draftOpen(draftId) {
  const d = drafts.find(x => x.draftId === draftId);
  if (!d) return;
  const found = d.itemIds.filter(id => cards.some(c => c.itemId === id));
  if (d.kind === 'single') {
    if (!found.length) { alert('That card is no longer in your collection.'); return; }
    ctOpenCard(cards.findIndex(c => c.itemId === found[0]));
    ebayDraft = { itemId: found[0], listing: { ...d.data.listing } };
    ebayOpenListingForm(found[0], true);
    return;
  }
  // A lot draft takes over the current pick list
  if (lotIds.length && lotIds.join() !== found.join() && !confirm('Replace your current lot list with this draft\'s cards?')) return;
  lotIds = [...found];
  lotDraft = { key: found.join(), draftId: d.draftId, lotId: d.data.lotId, form: { ...d.data.form, mode: 'scheduled', schedule: ebayFutureSchedule(d.data.form.schedule) }, picks: new Set(d.data.picks.filter(id => found.includes(id))) };
  lotSave();
  // With saved photos and all its cards, go straight back to the review screen
  const photos = d.data.photos;
  if (!photos || found.length !== d.itemIds.length) { lotOpen(); return; }
  lotDraft.photos = photos;
  lotDraft.urls = [];
  photos.forEach(p => { if ('group' in p) lotDraft.urls[p.group] = `${WORKER_URL}/lot-image/${d.data.lotId}-${p.group}.jpg?t=${Date.now()}`; });
  document.getElementById('mwrap').classList.add('on');
  lotDiscard();
  lotReview();
}

// ── Showing them ──
function draftProblem(d) {
  for (const id of d.itemIds) {
    const c = cards.find(x => x.itemId === id);
    if (!c) return 'A card is no longer in your collection';
    const tag = ctGetTags(c).find(t => t === 'Sold' || t === 'Listed');
    if (tag) return d.kind === 'single' ? `Card is ${tag.toLowerCase()}` : `A card is ${tag.toLowerCase()}`;
  }
  return '';
}
function draftRow(d) {
  const problem = draftProblem(d), id = ebayEsc(d.draftId);
  return `
    <div style="display:flex;align-items:center;gap:6px;border-top:1px solid var(--bdr)">
      <button onclick="draftOpen('${id}')" style="flex:1;min-width:0;text-align:left;background:none;border:none;color:var(--tx);font-size:12px;font-family:inherit;padding:8px 0;cursor:pointer">
        <span style="color:var(--acc);font-weight:700">${d.kind === 'lot' ? `Lot of ${d.itemIds.length}` : 'Single'}</span> · ${ebayEsc(d.title || 'Untitled')}
        ${problem ? `<div style="color:var(--dn)">${problem}</div>` : ''}
      </button>
      <button onclick="draftDelete('${id}')" aria-label="Delete draft" style="background:none;border:none;color:var(--tx3);font-size:18px;cursor:pointer;padding:6px 8px">×</button>
    </div>`;
}
// The Drafts view on the eBay Listings page (the search box there filters these too)
function draftListHTML(query) {
  const q = foldText(query || '');
  const shown = drafts.filter(d => !q || foldText(d.title || '').includes(q) || d.itemIds.some(id => id.includes(query)));
  if (!shown.length) return `<div style="padding:24px 0;text-align:center;color:var(--tx3);font-size:14px">${drafts.length ? 'No drafts match' : 'No saved drafts'}</div>`;
  return `<div style="background:var(--bg2);border:1px solid var(--bdr2);border-radius:12px;padding:0 10px">${shown.map(draftRow).join('')}</div>`;
}
function draftCardHTML(itemId) {
  const mine = drafts.filter(d => d.itemIds.includes(itemId));
  if (!mine.length) return '';
  return `
    <div style="background:var(--surf);border:1px solid var(--acc-bdr);border-radius:10px;padding:8px 10px;margin-bottom:12px">
      <div style="font-size:11px;color:var(--tx3);font-weight:700;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">Listing draft${mine.length > 1 ? 's' : ''}</div>
      ${mine.map(draftRow).join('')}
    </div>`;
}
// Fills the slot in the open card modal (and in the copy "Back" restores)
function draftShowOnCard(idx) {
  const c = cards[idx];
  if (!c) return;
  const html = `<!--ct-dr-->${draftCardHTML(c.itemId)}<!--/ct-dr-->`;
  if (typeof _modalMainHtml === 'string') _modalMainHtml = _modalMainHtml.replace(/<!--ct-dr-->[\s\S]*?<!--\/ct-dr-->/, () => html);
  const box = document.getElementById('ct-drafts');
  if (box) box.innerHTML = html;
}
function draftsRefresh() {
  if (typeof section !== 'undefined' && section === 'ebaylistings') renderEbayListings();
  if (typeof ctOpenCardIdx !== 'undefined' && ctOpenCardIdx !== null) draftShowOnCard(ctOpenCardIdx);
}

document.addEventListener('DOMContentLoaded', draftsLoad);
document.addEventListener('visibilitychange', () => { if (!document.hidden) draftsLoad(); });
