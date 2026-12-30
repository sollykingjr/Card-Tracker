// Centering page for the iPhone Shortcut: shows the numbers and lines for the front and back.
const API = 'https://card-app.maxcsolomon.workers.dev';

const { el, picture, measure } = CenteringView;
// The Shortcut's link carries a pass for this upload, so no app key is needed here
const PASS = new URLSearchParams(location.search).get('pass') || '';
const query = id => `id=${encodeURIComponent(id)}&pass=${encodeURIComponent(PASS)}`;

async function side(id, name, title, holder, saved, onChange) {
  const section = el('section', 'margin-bottom:24px');
  const status = el('div', 'color:#666', 'Measuring…');
  section.append(el('h2', 'font-size:17px;margin:0 0 6px', title), status);
  holder.append(section);
  try {
    const res = await fetch(`${API}/centering-img?${query(id)}&side=${name}`);
    if (!res.ok) throw new Error('This photo has expired. Run the shortcut again.');
    const shot = await measure(res);
    const { width, height } = shot;
    // Lines confirmed earlier only fit a photo of the same size
    const old = (await saved).data?.[name];
    const k = old ? width / old.w : 0; // the same photo at another size keeps its shape
    if (k && Math.abs(old.h * k - height) <= height * 0.01) {
      const grow = l => ({ off: l.off * k, slope: l.slope });
      const lines = Object.fromEntries(Object.entries(old.lines).map(([s, l]) => [s, { outer: grow(l.outer), inner: grow(l.inner), mid: l.mid * k }]));
      shot.result = { ok: true, lines, angle: old.angle };
    }
    const { result } = shot;
    const notes = [];
    if (!result.ok) notes.push(el('div', 'font-weight:600', `Can't read this one. ${result.reason}.`));
    else if (result.partial) notes.push(el('div', 'color:#666;font-size:13px', 'Read from parts of the border only. Check the lines.'));
    if (Math.min(width, height) < 350 || result.lowRes) notes.push(el('div', 'color:#a15c00;font-size:13px', 'Small photo, so treat this as rough.'));
    const view = picture({ ...shot, onChange });
    status.replaceWith(...notes, view);
    return view;
  } catch (e) {
    status.textContent = e.message;
  }
}

// What was confirmed for this photo before, and whether it can be saved at all
async function lookUp(id) {
  try { return await (await fetch(`${API}/centering-saved?${query(id)}`)).json(); }
  catch { return {}; }
}

// The saved result, large at the top: front and back side by side
function savedPanel(box, data, when) {
  box.style.cssText = 'border:2px solid #bbb;border-radius:14px;padding:14px 8px 18px;margin-bottom:22px;text-align:center';
  const column = s => {
    const d = data[s];
    const [L, R] = ['L', 'R'].map(k => d.lines[k].inner.off - d.lines[k].outer.off);
    const step = Math.round(100 / (L + R));
    const col = el('div', 'flex:1');
    col.append(el('div', 'font-size:22px;font-weight:700', s === 'front' ? 'Front' : 'Back'));
    for (const [label, [a, b]] of [['Left/right', d.lr.map(Number)], ['Top/bottom', d.tb.map(Number)]]) {
      const worst = Math.max(a, b);
      const color = worst > 55 + step ? '#c62828' : worst >= 55 - step + 1 ? '#a15c00' : '#2e7d32';
      col.append(el('div', 'font-size:14px;color:#666;margin-top:12px', label),
        el('div', `font-size:40px;font-weight:800;line-height:1.1;color:${color}`, `${a}/${b}`));
    }
    return col;
  };
  const columns = el('div', 'display:flex;gap:8px;margin-top:8px');
  columns.append(...['front', 'back'].filter(s => data[s]).map(column));
  box.replaceChildren(el('div', 'font-size:15px;color:#666', `Saved ${when.toLocaleDateString()}`), columns);
}

async function start(id, sides, main) {
  const saved = lookUp(id);
  const top = el('div', '');
  main.append(top);
  const views = {};
  const confirm = el('button', 'width:100%;padding:13px 0;border:1px solid #bbb;border-radius:8px;background:#f4f4f4;color:#111;font:600 16px -apple-system,sans-serif', 'Confirm and save');
  const status = el('div', 'color:#666;font-size:13px;margin:8px 0 20px');
  let loading = true;
  const refresh = () => {
    confirm.disabled = loading || !Object.values(views).some(v => v?.value());
    confirm.textContent = 'Confirm and save';
    status.textContent = '';
  };

  const jobs = ['front', 'back'].filter(s => sides.includes(s)).map(s =>
    side(id, s, s === 'front' ? 'Front' : 'Back', main, saved, () => queueMicrotask(refresh)).then(v => { views[s] = v; }));

  const before = await saved;
  if (before.data) savedPanel(top, before.data, new Date(before.savedAt.replace(' ', 'T') + 'Z'));
  if (!before.canSave) return;

  main.append(confirm, status);
  refresh();
  confirm.onclick = async () => {
    // A side that was not set this time keeps what was saved before
    const data = {};
    for (const s of ['front', 'back']) {
      const value = views[s]?.value() || before.data?.[s];
      if (value) data[s] = value;
    }
    confirm.disabled = true; status.textContent = 'Saving…';
    try {
      const res = await fetch(`${API}/centering-saved?${query(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, data }) });
      if (!res.ok) throw new Error(res.status === 404 ? 'This photo has expired. Run the shortcut again.' : "Couldn't save. Try again.");
      before.data = data;
      savedPanel(top, data, new Date());
      confirm.textContent = 'Saved ✓'; status.textContent = '';
    } catch (e) {
      confirm.disabled = false; status.textContent = e.message;
    }
  };
  await Promise.all(jobs);
  loading = false;
  refresh();
}

const params = new URLSearchParams(location.search);
const main = document.querySelector('main');
const id = params.get('id');
if (!id) main.textContent = 'Open this page from the Centering shortcut.';
else start(id, (params.get('sides') || 'front').split(','), main);
