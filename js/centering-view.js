// The card picture with its centering lines, shared by the phone page and the card modal.
const CenteringView = (() => {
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

  // Full-screen adjusting, one edge at a time, zoomed in on it. Drag anywhere to move the chosen line;
  // dragging along the edge looks further up or down it.
  const SIDES = ['L', 'R', 'T', 'B'];
  const NAMES = { L: 'Left', R: 'Right', T: 'Top', B: 'Bottom' };
  const PINK = '#ff2bd6', GREEN = '#00d062';
  const SPEED = 0.5; // the line moves slower than the finger

  function editor({ url, W, H, angle, turn, lines, move, summary, reset, done }) {
    const vertical = side => side === 'L' || side === 'R';
    const place = (side, kind) => {
      const d = lines()[side][kind].off;
      return side === 'R' || side === 'B' ? (vertical(side) ? W : H) - 1 - d : d;
    };
    let side = 'L', kind = 'inner', view = null, wide = false;

    const root = el('div', 'position:fixed;inset:0;z-index:2147483647;background:#111;color:#fff;display:flex;flex-direction:column;align-items:center;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;font:15px -apple-system,sans-serif;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)');
    const column = el('div', 'display:flex;flex-direction:column;width:100%;max-width:700px;height:100%;min-height:0');
    root.append(column);
    const css = 'border:2px solid #444;border-radius:10px;background:#222;color:#fff;cursor:pointer;font:600 15px -apple-system,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;';
    const button = (text, extra, onClick) => {
      const n = el('button', css + extra, text);
      n.type = 'button';
      if (onClick) n.onclick = onClick;
      return n;
    };

    const head = el('div', 'display:flex;align-items:center;gap:10px;padding:10px 12px');
    const numbers = el('div', 'flex:1;font-weight:600;line-height:1.35;white-space:pre-line');
    const zoom = button('Zoom out', 'padding:9px 12px', () => { wide = !wide; show(side); });
    head.append(numbers, zoom, button('Reset', 'padding:9px 12px', () => { reset(); show(side); }), button('Done', 'padding:9px 12px', close));

    const tabs = el('div', 'display:flex;gap:6px;padding:0 12px 8px');
    const tabFor = Object.fromEntries(SIDES.map(s => [s, button(NAMES[s], 'flex:1;padding:9px 0', () => show(s))]));
    tabs.append(...Object.values(tabFor));

    const ns = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs) => {
      const n = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    const svg = make('svg', { preserveAspectRatio: 'none' });
    svg.style.cssText = 'flex:1;width:100%;min-height:0;display:block;touch-action:none;cursor:grab;background:#000';
    const image = make('image', { href: url, width: W, height: H, preserveAspectRatio: 'none' });
    const drawn = { outer: make('line', { stroke: PINK }), inner: make('line', { stroke: GREEN }) };
    svg.append(image, drawn.outer, drawn.inner);

    const kinds = el('div', 'display:flex;gap:8px;padding:10px 12px 0');
    const kindFor = {
      outer: button('Card edge (pink)', 'flex:1;padding:13px 0', () => pick('outer')),
      inner: button('Border (green)', 'flex:1;padding:13px 0', () => pick('inner')),
    };
    kinds.append(kindFor.outer, kindFor.inner);

    // One tap moves half a pixel or turns the photo 0.2°; holding repeats
    let timer = null;
    const stop = () => { clearTimeout(timer); clearInterval(timer); timer = null; };
    const nudge = direction => { move(side, kind, direction * 0.5); paint(); };
    const holder = (text, extra, act) => {
      const n = button(text, extra);
      n.addEventListener('pointerdown', e => {
        e.preventDefault(); stop(); act();
        timer = setTimeout(() => { timer = setInterval(act, 60); }, 350);
      });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) n.addEventListener(type, stop);
      n.addEventListener('click', e => { if (!e.detail) act(); }); // keyboard press
      return n;
    };
    const nudger = direction => holder('', 'flex:1;padding:14px 0;font-size:20px', () => nudge(direction));
    const straighten = el('div', 'display:flex;align-items:center;gap:8px;padding:10px 12px 0');
    const turner = (text, degrees) => holder(text, 'flex:1;padding:9px 0', () => { turn(degrees); paint(); });
    straighten.append(el('div', 'font-weight:600', 'Straighten'), turner('⟲ Left', 0.2), turner('⟳ Right', -0.2));
    const less = nudger(-1), more = nudger(1);
    const next = button('Next', 'flex:1;padding:14px 0', () => {
      const i = SIDES.indexOf(side);
      if (i < 3) show(SIDES[i + 1]); else close();
    });
    const foot = el('div', 'display:flex;gap:8px;padding:8px 12px 12px');
    foot.append(less, more, next);
    column.append(head, tabs, svg, straighten, kinds, foot);

    function paint() {
      if (!view) return;
      image.setAttribute('transform', `rotate(${-angle()} ${W / 2} ${H / 2})`);
      for (const k of ['outer', 'inner']) {
        const p = place(side, k), l = drawn[k];
        const [x1, y1, x2, y2] = vertical(side) ? [p, -H, p, 2 * H] : [-W, p, 2 * W, p];
        for (const [a, v] of [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2]]) l.setAttribute(a, v);
        l.setAttribute('stroke-width', (k === kind ? 2.5 : 1.25) / view.scale);
        l.setAttribute('opacity', k === kind ? 1 : 0.8);
      }
      svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
      numbers.textContent = summary();
    }

    // Zoom in on one edge, far enough out that both of its lines are in sight. Zoomed out shows the whole photo.
    function show(which) {
      side = which;
      const box = svg.getBoundingClientRect();
      const across = vertical(side) ? box.width : box.height;
      const a = place(side, 'outer'), b = place(side, 'inner');
      const scale = wide ? Math.min(box.width / W, box.height / H) : Math.min(box.width / (W * 0.22), across / (Math.abs(a - b) * 1.8 || 1));
      const w = box.width / scale, h = box.height / scale, mid = (a + b) / 2;
      view = { scale, w, h, x: (wide || !vertical(side) ? W / 2 : mid) - w / 2, y: (wide || vertical(side) ? H / 2 : mid) - h / 2 };
      zoom.textContent = wide ? 'Zoom in' : 'Zoom out';
      for (const [s, n] of Object.entries(tabFor)) n.style.borderColor = s === side ? '#fff' : '#444';
      less.textContent = vertical(side) ? '◀' : '▲';
      more.textContent = vertical(side) ? '▶' : '▼';
      next.textContent = side === 'B' ? 'Finish' : 'Next';
      pick(kind);
    }

    function pick(which) {
      kind = which;
      kindFor.outer.style.borderColor = kind === 'outer' ? PINK : '#444';
      kindFor.inner.style.borderColor = kind === 'inner' ? GREEN : '#444';
      paint();
    }

    // Dragging: the first few pixels decide whether it moves the line or slides along the edge
    let drag = null;
    svg.addEventListener('pointerdown', e => {
      e.preventDefault(); svg.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: null };
    });
    svg.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      const [over, along] = vertical(side) ? [dx, dy] : [dy, dx];
      if (!drag.mode) {
        if (Math.hypot(dx, dy) < 6) return;
        drag.mode = Math.abs(over) >= Math.abs(along) ? 'line' : 'pan';
        drag.x = e.clientX; drag.y = e.clientY;
        return;
      }
      drag.x = e.clientX; drag.y = e.clientY;
      if (wide) { // zoomed out: both lines travel together, as fast as the finger
        if (drag.mode === 'line') for (const k of ['outer', 'inner']) move(side, k, over / view.scale);
      } else if (drag.mode === 'line') move(side, kind, over * SPEED / view.scale);
      else {
        const [axis, size, full] = vertical(side) ? ['y', view.h, H] : ['x', view.w, W];
        view[axis] = Math.max(-size / 2, Math.min(full - size / 2, view[axis] - along / view.scale));
      }
      paint();
    });
    for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, () => { drag = null; });

    // Nothing behind may scroll, select or open a menu
    for (const type of ['touchmove', 'contextmenu', 'selectstart', 'dblclick']) root.addEventListener(type, e => e.preventDefault(), { passive: false });
    const keys = e => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (e.key === 'Escape') close();
      else if (step && vertical(side) === (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) nudge(step);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    const resize = () => show(side);
    const overflow = document.body.style.overflow;
    function close() {
      stop();
      document.removeEventListener('keydown', keys, true);
      window.removeEventListener('resize', resize);
      document.body.style.overflow = overflow;
      root.remove();
      done();
    }
    document.addEventListener('keydown', keys, true);
    window.addEventListener('resize', resize);
    document.body.style.overflow = 'hidden';
    document.documentElement.append(root);
    show('L');
  }

  // The card with its lines and numbers, and a button into the adjust screen.
  function picture({ url, width: W, height: H, result, onChange }) {
    const wrap = el('div', 'margin-top:8px');
    const readout = el('div', '');
    const bar = el('div', 'display:flex;gap:8px;margin:8px 0');
    const box = el('div', 'position:relative;margin:0 auto;overflow:hidden');
    const img = el('img', 'width:100%;height:auto;display:block;max-width:none'); img.src = url;
    let angle = result.angle || 0;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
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
    let lines = start(), moved = false;
    const touched = new Set();
    // A card that could not be read has made-up starting lines, so every side has to be set
    const ready = () => result.ok || touched.size === 4;
    const pair = (a, b) => [Math.round(a / (a + b) * 100), 100 - Math.round(a / (a + b) * 100)];
    const widths = () => ['L', 'R', 'T', 'B'].map(k => lines[k].inner.off - lines[k].outer.off);
    const nodes = [];

    const button = (text, onClick) => {
      const n = el('button', 'padding:10px 16px;border:1px solid var(--bdr2,#bbb);border-radius:6px;background:var(--surf2,#f4f4f4);color:var(--tx,#111);cursor:pointer;font:15px -apple-system,sans-serif', text);
      n.onclick = onClick;
      return n;
    };

    function draw() {
      img.style.transform = angle ? `rotate(${-angle}deg)` : '';
      for (const { side, kind, line } of nodes) {
        const l = lines[side], vert = vertical(side), far = side === 'R' || side === 'B';
        const ends = [0.08, 0.92].map(f => {
          const t = (vert ? H : W) * f, d = l[kind].off;
          const p = far ? (vert ? W : H) - 1 - d : d;
          return vert ? [p, t] : [t, p];
        });
        [['x1', ends[0][0]], ['y1', ends[0][1]], ['x2', ends[1][0]], ['y2', ends[1][1]]].forEach(([k, v]) => line.setAttribute(k, v));
        line.setAttribute('stroke-width', 1.6 * W / 450);
      }
      svg.style.display = result.ok || moved ? '' : 'none';
      reset.style.display = moved ? '' : 'none';
      readout.textContent = '';
      if (onChange) onChange();
      if (!result.ok && !moved) return;
      if (!ready()) { readout.textContent = 'Set all four sides to get numbers.'; return; }
      const [L, R, T, B] = widths();
      if (Math.min(L, R, T, B) <= 0) { readout.textContent = 'Keep each green line inside its pink line.'; return; }
      const step = Math.round(100 / (L + R));
      readout.append(row('Left/right', pair(L, R), step), row('Top/bottom', pair(T, B), step));
      if (moved) readout.append(el('div', 'color:var(--tx3,#666);font-size:12px', 'Using your adjusted lines.'));
    }

    function move(side, kind, delta) {
      const sign = side === 'R' || side === 'B' ? -1 : 1;
      lines[side][kind].off += sign * delta;
      moved = true;
      touched.add(side);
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
    const summary = () => {
      if (!ready()) return `Set all four sides\n${touched.size} of 4 done`;
      const [L, R, T, B] = widths();
      if (Math.min(L, R, T, B) <= 0) return 'Keep the green line\ninside the pink one';
      return `Left/right ${pair(L, R).join('/')}\nTop/bottom ${pair(T, B).join('/')}`;
    };
    const reset = button('Reset', () => { lines = start(); angle = result.angle || 0; moved = false; touched.clear(); draw(); });
    const adjust = button(result.ok ? 'Adjust' : 'Set lines myself', () => editor({
      url, W, H, lines: () => lines, move, summary,
      angle: () => angle,
      turn: degrees => { angle = Math.max(-8, Math.min(8, Math.round((angle + degrees) * 100) / 100)); moved = true; draw(); },
      reset: () => reset.onclick(), done: draw,
    }));
    bar.append(adjust, reset);
    wrap.append(readout, bar, box);
    // What would be saved: null until the card was read or the lines were set by hand
    wrap.value = () => {
      if (!moved && !result.ok) return null;
      if (!ready() || Math.min(...widths()) <= 0) return null;
      const [L, R, T, B] = widths();
      return { lr: pair(L, R), tb: pair(T, B), lines, angle, w: W, h: H };
    };
    draw();
    return wrap;
  }

  // Loads a photo, measures it and returns what picture() needs
  async function measure(res) {
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1520 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, width, height);
    const result = analyzeCentering(ctx.getImageData(0, 0, width, height));
    return { url: URL.createObjectURL(blob), width, height, result };
  }

  return { el, picture, measure };
})();
