// ── Centering on owned cards ─────────────────────────────────────────────────
// A slot in the card modal, and a screen to measure the front and back scans and confirm the numbers.
const ccSaved = new Map(); // itemId -> {front, back} | null

const ccOwned = c => !!(CARD_DB_URL && c && c.itemId && !c.salePrice);

async function ccApi(query, body) {
  const r = await fetch(`${CARD_DB_URL}/card-centering${query}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
    body: body ? JSON.stringify(body) : undefined
  });
  const d = await r.json();
  if (!r.ok || d.error) throw new Error(d.error || r.status);
  return d;
}

function ccSlotHtml(idx) {
  const c = cards[idx];
  if (!ccOwned(c) || !ccSaved.has(c.itemId)) return '';
  const data = ccSaved.get(c.itemId);
  const body = data
    ? ['front', 'back'].filter(s => data[s]).map(s =>
        `<div class="sval" style="font-size:14px">${s === 'front' ? 'Front' : 'Back'} &nbsp;L/R ${data[s].lr.map(Number).join('/')} &nbsp;·&nbsp; T/B ${data[s].tb.map(Number).join('/')}</div>`).join('')
    : `<button onclick="ccOpen(${idx})" style="margin-top:4px;padding:0;background:none;border:none;color:var(--acc);font-size:15px;font-weight:700;cursor:pointer;font-family:inherit">Measure →</button>`;
  return `<div class="scard" style="grid-column:1/-1;order:2"><div class="slbl">Centering</div>${body}</div>`;
}

const ccMenuHtml = idx => {
  const c = cards[idx];
  return ccOwned(c) && ccSaved.get(c.itemId) ? `<div class="ct-menu-item" onclick="ccOpen(${idx})">Edit centering</div>` : '';
};

// Fills the slot and the menu item, including in the copy of the modal that "Back" restores
function ccPaint(idx) {
  for (const [name, html] of [['cc-slot', ccSlotHtml(idx)], ['cc-menu', ccMenuHtml(idx)]]) {
    const box = document.getElementById(name);
    if (box) box.innerHTML = html;
    _modalMainHtml = _modalMainHtml.replace(new RegExp(`<!--${name}-->[\\s\\S]*?<!--/${name}-->`), () => `<!--${name}-->${html}<!--/${name}-->`);
  }
}

async function ccModal(idx) {
  const c = cards[idx];
  if (!ccOwned(c)) return;
  if (ccSaved.has(c.itemId)) ccPaint(idx);
  try {
    const d = await ccApi(`?item_id=${encodeURIComponent(c.itemId)}`);
    ccSaved.set(c.itemId, d.data);
    if (ctOpenCardIdx === idx && cards[idx]?.itemId === c.itemId) ccPaint(idx);
  } catch (e) { /* the slot is optional */ }
}

async function ccOpen(idx) {
  const c = cards[idx];
  if (!ccOwned(c)) return;
  const { el, picture, measure } = CenteringView;
  const saved = ccSaved.get(c.itemId) || {};
  ctHydrateScanIndex();
  const scan = ctScanCache[c.itemId] || {};
  const root = el('div', 'max-width:420px;margin:0 auto');
  const back = el('button', 'background:none;border:none;color:var(--acc);font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;padding:0 0 10px', '← Back');
  back.onclick = () => ctOpenCard(idx);
  root.append(back, el('div', 'margin-bottom:12px', 'Centering'));
  root.lastChild.className = 'section-hdr';
  const holder = el('div', '');
  const confirm = el('button', 'width:100%;height:44px;border:1px solid var(--acc-bdr);border-radius:10px;background:var(--acc-bg);color:var(--acc);font-size:14px;font-weight:700;cursor:pointer;font-family:inherit', 'Confirm');
  const status = el('div', 'font-size:12px;color:var(--tx3);margin-top:6px');
  root.append(holder, confirm, status);
  document.getElementById('mcontent').replaceChildren(root);
  document.querySelector('#mwrap .modal').scrollTop = 0;

  const pictures = {};
  let loading = true;
  const refresh = () => {
    if (loading) { confirm.disabled = true; return; }
    const ready = ['front', 'back'].filter(s => pictures[s]?.value() || (!pictures[s] && saved[s]));
    const missing = ['front', 'back'].filter(s => pictures[s] && !pictures[s].value());
    confirm.disabled = !ready.length;
    status.textContent = missing.length && ready.length ? `The ${missing.join(' and ')} has no lines set, so it won't be saved.` : '';
  };
  refresh();

  confirm.onclick = async () => {
    const data = {};
    for (const s of ['front', 'back']) {
      const value = pictures[s] ? pictures[s].value() : saved[s];
      if (value) data[s] = pictures[s] ? { ...value, scan: pictures[s].scanId } : value;
    }
    confirm.disabled = true; status.textContent = 'Saving…';
    try {
      const d = await ccApi('', { itemId: c.itemId, data });
      ccSaved.set(c.itemId, d.data);
      if (root.isConnected) ctOpenCard(idx);
    } catch (e) {
      confirm.disabled = false; status.textContent = "Couldn't save. Try again.";
    }
  };

  for (const s of ['front', 'back']) {
    const title = s === 'front' ? 'Front' : 'Back';
    const section = el('div', 'margin-bottom:22px');
    const note = el('div', 'color:var(--tx3);font-size:13px', 'Measuring…');
    section.append(el('div', 'font-weight:700', title), note);
    holder.append(section);
    const scanId = scan[s]?.id || '';
    try {
      const res = await fetch(`${WORKER_URL}/card-image/${encodeURIComponent(c.itemId)}-${s}.jpg?v=${encodeURIComponent(scanId)}`);
      if (!res.ok) throw new Error(res.status === 404 ? `No ${s} scan found.` : `Couldn't load the ${s} scan.`);
      const shot = await measure(res);
      // Saved lines only fit the same photo they were set on
      const old = saved[s];
      const same = old && old.scan === scanId && old.w === shot.width && old.h === shot.height;
      if (same) shot.result = { ok: true, lines: old.lines, angle: old.angle };
      else if (!shot.result.ok) note.before(el('div', 'font-weight:600;font-size:13px', `Can't read this one. ${shot.result.reason}.`));
      else if (shot.result.partial) note.before(el('div', 'color:var(--tx3);font-size:12px', 'Read from parts of the border only. Check the lines.'));
      const view = picture({ ...shot, onChange: () => queueMicrotask(refresh) });
      view.scanId = scanId;
      pictures[s] = view;
      note.replaceWith(view);
    } catch (e) {
      note.textContent = e.message;
    }
    if (!root.isConnected) return;
  }
  loading = false;
  refresh();
}
