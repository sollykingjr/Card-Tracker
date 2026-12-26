// Centering page for the iPhone Shortcut: shows the numbers and lines for the front and back.
const API = 'https://card-app.maxcsolomon.workers.dev';

const el = (tag, css, text) => {
  const n = document.createElement(tag); n.style.cssText = css;
  if (text) n.textContent = text;
  return n;
};

function row(label, [a, b], step) {
  const worst = Math.max(a, b);
  const [verdict, color] = worst > 55 + step ? ['off', '#c62828'] : worst >= 55 - step + 1 ? ['close', '#a15c00'] : ['good', '#2e7d32'];
  return el('div', `font-size:20px;font-weight:600;color:${color}`, `${label}  ${a}/${b}  ${verdict}`);
}

// Draws the four edge and border lines. In adjust mode each one can be dragged or nudged with the arrow keys.
function picture({ url, width: W, height: H, result }) {
  // On a phone, tap near a line to pick it, drag it, then nudge it with the buttons.
  const wrap = el('div', 'margin-top:8px');
  const readout = el('div', '');
  const bar = el('div', 'display:flex;gap:8px;margin:8px 0');
  const box = el('div', 'position:relative;margin:0 auto;overflow:hidden');
  const img = el('img', 'width:100%;height:auto;display:block;max-width:none'); img.src = url;
  if (result.angle) img.style.transform = `rotate(${-result.angle}deg)`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('tabindex', '0');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;outline:none;';
  box.append(img, svg);

  const vertical = side => side === 'L' || side === 'R';
  const start = () => Object.fromEntries(['L', 'R', 'T', 'B'].map(side => {
    if (result.ok) {
      const l = result.lines[side];
      return [side, { outer: { ...l.outer }, inner: { ...l.inner }, mid: l.mid }];
    }
    const dim = vertical(side) ? W : H;
    return [side, { outer: { off: dim * 0.04, slope: 0 }, inner: { off: dim * 0.1, slope: 0 }, mid: (vertical(side) ? H : W) / 2 }];
  }));
  let lines = start(), adjusting = false, selected = null, moved = false;
  const nodes = [];

  const button = (text, onClick) => {
    const n = el('button', 'padding:10px 16px;border:1px solid #bbb;border-radius:6px;background:#f4f4f4;color:#111;cursor:pointer;font:15px -apple-system,sans-serif', text);
    n.onclick = onClick;
    return n;
  };

  function draw() {
    for (const { side, kind, line } of nodes) {
      const l = lines[side], vert = vertical(side), far = side === 'R' || side === 'B';
      const ends = [0.08, 0.92].map(f => {
        const t = (vert ? H : W) * f, d = l[kind].off;
        const p = far ? (vert ? W : H) - 1 - d : d;
        return vert ? [p, t] : [t, p];
      });
      [['x1', ends[0][0]], ['y1', ends[0][1]], ['x2', ends[1][0]], ['y2', ends[1][1]]].forEach(([k, v]) => line.setAttribute(k, v));
      line.setAttribute('stroke-width', (selected?.side === side && selected.kind === kind ? 4 : 1.6) * W / 450);
    }
    readout.textContent = '';
    if (!result.ok && !adjusting) return;
    const width = k => lines[k].inner.off - lines[k].outer.off;
    const [L, R, T, B] = ['L', 'R', 'T', 'B'].map(width);
    if (Math.min(L, R, T, B) <= 0) { readout.textContent = 'Keep each green line inside its pink line.'; return; }
    const pair = (a, b) => [Math.round(a / (a + b) * 100), 100 - Math.round(a / (a + b) * 100)];
    const step = Math.round(100 / (L + R));
    readout.append(row('Left/right', pair(L, R), step), row('Top/bottom', pair(T, B), step));
    if (moved) readout.append(el('div', 'color:#666;font-size:12px', 'Using your adjusted lines.'));
  }

  function move(side, kind, delta) {
    const sign = side === 'R' || side === 'B' ? -1 : 1;
    lines[side][kind].off += sign * delta;
    moved = true;
    draw();
  }

  for (const side of ['L', 'R', 'T', 'B']) {
    for (const [kind, color] of [['outer', '#e000e0'], ['inner', '#00b050']]) {
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('stroke', color);
      svg.append(line);
      nodes.push({ side, kind, line });
    }
  }
  // Touch picks the closest line, so the pink and green lines can sit close together.
  let last = null;
  const point = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  const along = (side, p) => vertical(side) ? p[0] : p[1];
  svg.addEventListener('pointerdown', e => {
    if (!adjusting) return;
    const p = point(e);
    const gap = n => {
      const far = n.side === 'R' || n.side === 'B', off = lines[n.side][n.kind].off;
      return Math.abs(along(n.side, p) - (far ? (vertical(n.side) ? W : H) - 1 - off : off));
    };
    const best = [...nodes].sort((a, b) => gap(a) - gap(b))[0];
    if (gap(best) > W / 12) return;
    e.preventDefault(); svg.setPointerCapture(e.pointerId);
    selected = { side: best.side, kind: best.kind }; last = along(best.side, p); draw();
  });
  svg.addEventListener('pointermove', e => {
    if (last === null) return;
    const now = along(selected.side, point(e)); move(selected.side, selected.kind, now - last); last = now;
  });
  svg.addEventListener('pointerup', () => { last = null; });
  svg.addEventListener('pointercancel', () => { last = null; });

  const help = el('div', 'color:#666;font-size:12px;display:none', 'Tap a line to pick it (it gets thicker). Drag it, or use the arrows. Pink is the card edge, green the border.');
  const adjust = button(result.ok ? 'Adjust' : 'Set lines myself', () => {
    adjusting = !adjusting;
    selected = null;
    adjust.textContent = adjusting ? 'Done' : 'Adjust';
    reset.style.display = adjusting ? '' : 'none';
    help.style.display = adjusting ? '' : 'none';
    nudges.style.display = adjusting ? 'flex' : 'none';
    svg.style.display = result.ok || adjusting || moved ? '' : 'none';
    draw();
  });
  const nudges = el('div', 'display:none;gap:8px;margin:8px 0');
  for (const [label, dx] of [['◀', -1], ['▶', 1], ['▲', -1], ['▼', 1]]) {
    const sideways = label === '◀' || label === '▶';
    nudges.append(button(label, () => { if (selected && vertical(selected.side) === sideways) move(selected.side, selected.kind, dx * 0.5); }));
  }
  const reset = button('Reset', () => { lines = start(); moved = false; selected = null; draw(); });
  reset.style.display = 'none';
  bar.append(adjust, reset);
  if (!result.ok) svg.style.display = 'none';
  svg.style.touchAction = 'pan-y pinch-zoom';
  adjust.addEventListener('click', () => { svg.style.touchAction = adjusting ? 'none' : 'pan-y pinch-zoom'; });
  wrap.append(readout, bar, help, nudges, box);
  draw();
  return wrap;
}

async function side(id, name, title, holder) {
  const section = el('section', 'margin-bottom:24px');
  const status = el('div', 'color:#666', 'Measuring…');
  section.append(el('h2', 'font-size:17px;margin:0 0 6px', title), status);
  holder.append(section);
  try {
    const res = await fetch(`${API}/centering-img?id=${encodeURIComponent(id)}&side=${name}`);
    if (!res.ok) throw new Error('This photo has expired. Run the shortcut again.');
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1520 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, width, height);
    const result = analyzeCentering(ctx.getImageData(0, 0, width, height));
    const notes = [];
    if (!result.ok) notes.push(el('div', 'font-weight:600', `Can't read this one. ${result.reason}.`));
    else if (result.partial) notes.push(el('div', 'color:#666;font-size:13px', 'Read from parts of the border only. Check the lines.'));
    if (Math.min(width, height) < 350 || result.lowRes) notes.push(el('div', 'color:#a15c00;font-size:13px', 'Small photo, so treat this as rough.'));
    status.replaceWith(...notes, picture({ url: URL.createObjectURL(blob), width, height, result }));
  } catch (e) {
    status.textContent = e.message;
  }
}

const params = new URLSearchParams(location.search);
const main = document.querySelector('main');
const sides = (params.get('sides') || 'front').split(',');
if (!params.get('id')) main.textContent = 'Open this page from the Centering shortcut.';
else {
  side(params.get('id'), 'front', 'Front', main);
  if (sides.includes('back')) side(params.get('id'), 'back', 'Back', main);
}
