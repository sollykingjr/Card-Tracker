// Finds the card edge and printed border on each side of a straight-on card image.
(function (root) {
  const RATIO = 2.5 / 3.5;
  function sideLines(img, side) {
    // Returns the raw edge points for one side; fitSide turns them into lines.
    const { data, width: W, height: H } = img;
    const vert = side === 'L' || side === 'R';
    const len = vert ? H : W, dim = vert ? W : H, depth = Math.floor(dim * 0.25), N = 80;
    const px = (t, d) => {
      const x = vert ? (side === 'L' ? d : W - 1 - d) : t;
      const y = vert ? t : (side === 'T' ? d : H - 1 - d);
      return (y * W + x) * 4;
    };
    const pts = [], ts = [];
    for (let n = 0; n < N; n++) {
      const t = Math.round(len * (0.12 + 0.76 * n / (N - 1))); ts.push(t);
      const g = new Float32Array(depth);
      for (let d = 1; d < depth - 1; d++) {
        const a = px(t, d - 1), b = px(t, d + 1);
        g[d] = Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]);
      }
      for (let d = 2; d < depth - 2; d++) {
        if (g[d] > 14 && g[d] >= g[d - 1] && g[d] > g[d + 1]) {
          const den = g[d - 1] - 2 * g[d] + g[d + 1];
          pts.push({ n, t, d: d + (den ? 0.5 * (g[d - 1] - g[d + 1]) / den : 0), s: g[d] });
        }
      }
    }
    return { pts, ts, mid: len / 2, px, depth, N };
  }

  // Every line on a card is level or vertical once the card is straight, so all sides share one tilt.
  const TURN = { T: 1, R: 1, B: -1, L: -1 };
  function findTilt(sides) {
    let best = 0, bestScore = -1;
    for (let step = -30; step <= 30; step++) {
      const tilt = step * 0.0015;
      let score = 0;
      for (const k in sides) {
        const s = sides[k], bins = new Float32Array(s.depth * 2 + 2);
        for (const p of s.pts) {
          const b = Math.round((p.d - TURN[k] * tilt * (p.t - s.mid)) * 2);
          if (b >= 0 && b < bins.length) bins[b]++;
        }
        for (let i = 1; i < bins.length; i++) { const v = bins[i] + bins[i - 1]; if (v > s.N * 0.3) score += v * v; }
      }
      if (score > bestScore + 1e-9 || (score === bestScore && Math.abs(tilt) < Math.abs(best))) { best = tilt; bestScore = score; }
    }
    return best;
  }

  function fitSide(s, slope) {
    const { pts, mid, depth, N } = s;
    const fit = (pts, minSupport) => {
      const found = [];
      const bins = Array.from({ length: depth * 2 + 1 }, () => []);
      for (const p of pts) {
        const b = Math.round((p.d - slope * (p.t - mid)) * 2);
        if (b >= 0 && b < bins.length) bins[b].push(p);
      }
      for (let b = 2; b < bins.length - 2; b++) {
        const best = new Map();
        for (let k = -3; k <= 3; k++) for (const p of bins[b + k] || []) {
          const err = Math.abs(p.d - slope * (p.t - mid) - b / 2);
          if (!best.has(p.n) || err < best.get(p.n).err) best.set(p.n, { err, p });
        }
        const support = best.size / N;
        if (support < minSupport) continue;
        let err = 0, str = 0, off = 0;
        for (const v of best.values()) { err += v.err; str += v.p.s; off += v.p.d - slope * (v.p.t - mid); }
        found.push({ hits: [...best.keys()], off: off / best.size, slope, support, strength: str / best.size, q: support - 0.08 * err / best.size });
      }
      found.sort((a, b) => b.q - a.q);
      const lines = [];
      for (const f of found) if (!lines.some(l => Math.abs(l.off - f.off) < 4)) lines.push(f);
      return lines.sort((a, b) => a.off - b.off);
    };
    s.lines = fit(pts, 0.55);
    s.dark = fit(pts.filter(p => p.s > 220), 0.12);
  }

  // A real border is close to one flat colour between the card edge and the printed line.
  function flatness(img, s, o, i, hits) {
    const cols = [], inset = Math.max(3, (i.off - o.off) * 0.2);
    for (const t of hits ? hits.map(n => s.ts[n]) : s.ts) {
      const a = o.off + o.slope * (t - s.mid) + inset, b = i.off + i.slope * (t - s.mid) - inset;
      for (let d = Math.ceil(a); d <= b; d += 2) {
        const k = s.px(t, d); cols.push([img.data[k], img.data[k + 1], img.data[k + 2]]);
      }
    }
    if (cols.length < 40) return 0;
    const med = [0, 1, 2].map(c => cols.map(v => v[c]).sort((x, y) => x - y)[cols.length >> 1]);
    return cols.filter(v => Math.abs(v[0] - med[0]) + Math.abs(v[1] - med[1]) + Math.abs(v[2] - med[2]) < 36).length / cols.length;
  }

  // Last resort, for foil: a border is one colour from the card edge to the printed line at any given spot.
  // Foil borders shade along their length, so each scan row is judged on its own.
  function shadedFlatness(img, s, o, i) {
    const inset = Math.max(3, (i.off - o.off) * 0.2);
    let rows = 0, clean = 0;
    for (const t of s.ts) {
      const a = o.off + o.slope * (t - s.mid) + inset, b = i.off + i.slope * (t - s.mid) - inset;
      const cols = [];
      for (let d = Math.ceil(a); d <= b; d++) { const k = s.px(t, d); cols.push([img.data[k], img.data[k + 1], img.data[k + 2]]); }
      if (cols.length < 4) continue;
      rows++;
      // Shading changes gradually; a printed edge is a sharp step.
      if (cols.every((v, n) => !n || Math.abs(v[0] - cols[n - 1][0]) + Math.abs(v[1] - cols[n - 1][1]) + Math.abs(v[2] - cols[n - 1][2]) < 70)) clean++;
    }
    return rows < 20 ? 0 : clean / rows;
  }

  // Which of a line's scan rows have a clean, single-colour margin out to the card edge?
  function cleanRows(img, s, o, i) {
    const inset = Math.max(3, (i.off - o.off) * 0.2);
    const rows = [];
    for (const n of i.hits) {
      const t = s.ts[n];
      const a = o.off + o.slope * (t - s.mid) + inset, b = i.off + i.slope * (t - s.mid) - inset;
      const cols = [];
      for (let d = Math.ceil(a); d <= b; d++) { const k = s.px(t, d); cols.push([img.data[k], img.data[k + 1], img.data[k + 2]]); }
      if (cols.length < 4) continue;
      const med = [0, 1, 2].map(c => cols.map(v => v[c]).sort((x, y) => x - y)[cols.length >> 1]);
      if (cols.every(v => Math.abs(v[0] - med[0]) + Math.abs(v[1] - med[1]) + Math.abs(v[2] - med[2]) < 36)) rows.push(med);
    }
    if (!rows.length) return 0;
    const all = [0, 1, 2].map(c => rows.map(v => v[c]).sort((x, y) => x - y)[rows.length >> 1]);
    return rows.filter(v => Math.abs(v[0] - all[0]) + Math.abs(v[1] - all[1]) + Math.abs(v[2] - all[2]) < 36).length;
  }

  // The card's edge on one side, found by separating card from background. Returns null when
  // the two are too alike (a white border on a white scan), so the line-based search is used instead.
  function outline(img, s, slope) {
    const found = [];
    const colour = (t, d) => { const k = s.px(t, d); return [img.data[k], img.data[k + 1], img.data[k + 2]]; };
    const gap = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    for (const t of s.ts) {
      const bg = [0, 1, 2].map(c => [1, 2, 3].map(d => colour(t, d)[c]).sort((x, y) => x - y)[1]);
      for (let d = 3; d < s.depth - 14; d++) {
        // Card starts where the colour leaves the background and stays away from it.
        if (![0, 2, 4, 6, 8, 10].every(n => gap(colour(t, d + n), bg) > 55)) continue;
        const half = gap(colour(t, d + 8), bg) / 2;
        let e = Math.max(1, d - 8);
        while (e < d + 8 && gap(colour(t, e), bg) < half) e++;
        found.push(e - 0.5 - slope * (t - s.mid));
        break;
      }
    }
    if (found.length < s.ts.length * 0.7) return null;
    found.sort((a, b) => a - b);
    const off = found[found.length >> 1];
    const close = found.filter(v => Math.abs(v - off) <= 2.5).length;
    return close < s.ts.length * 0.6 ? null : { off, slope, support: close / s.ts.length };
  }

  // With the card outlined, walk inward from its edge on every scan row and note the first
  // colour step. The border is the width most rows agree on, so print, glare and art that
  // disturb some rows are outvoted.
  function borderWidth(img, s, o, cardW) {
    const lo = Math.round(cardW * 0.022), hi = Math.round(cardW * 0.1);
    for (const minStep of [45, 30, 20]) {
      const first = [];
      for (const t of s.ts) {
        const edge = o.off + o.slope * (t - s.mid);
        const at = d => { const k = s.px(t, Math.round(edge + d)); return [img.data[k], img.data[k + 1], img.data[k + 2]]; };
        const step = d => { const a = at(d - 1), b = at(d + 1); return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); };
        for (let d = lo; d < hi; d++) {
          if (step(d) < minStep) continue;
          while (step(d + 1) > step(d)) d++;
          const p = step(d - 1), c = step(d), n = step(d + 1), den = p - 2 * c + n;
          first.push(d + (den ? 0.5 * (p - n) / den : 0));
          break;
        }
      }
      // Print inside a border can only make it look narrower, so of the widths that enough
      // rows agree on, take the widest.
      let width = 0;
      for (const v of first) {
        const near = first.filter(x => Math.abs(x - v) <= 1.5);
        const mean = near.reduce((a, b) => a + b, 0) / near.length;
        if (near.length >= s.ts.length * 0.3 && mean > width) width = mean;
      }
      if (width) return width;
    }
    return softWidth(img, s, o, lo, hi);
  }

  // Some borders fade into the art with no sharp step (gold into blue on a card back). Find where
  // each row has moved halfway from the border's own colour to the colour beyond it.
  function softWidth(img, s, o, lo, hi) {
    const first = [];
    for (const t of s.ts) {
      const edge = o.off + o.slope * (t - s.mid);
      const at = d => { const k = s.px(t, Math.round(edge + d)); return [img.data[k], img.data[k + 1], img.data[k + 2]]; };
      const gap = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      const from = Math.round(lo * 0.5), cols = [];
      for (let d = from; d <= lo; d++) cols.push(at(d));
      const own = [0, 1, 2].map(c => cols.map(v => v[c]).sort((x, y) => x - y)[cols.length >> 1]);
      for (let d = lo; d < hi; d++) {
        if (![0, 2, 4].every(n => gap(at(d + n), own) > 45)) continue;
        const half = gap(at(d + 4), own) / 2;
        let e = d - 4;
        while (e < d + 4 && gap(at(e), own) < half) e++;
        first.push(e - 0.5);
        break;
      }
    }
    let width = 0, votes = 0;
    for (const v of first) {
      const near = first.filter(x => Math.abs(x - v) <= 2);
      if (near.length > votes) { votes = near.length; width = near.reduce((a, b) => a + b, 0) / near.length; }
    }
    return votes >= s.ts.length * 0.4 ? width : 0;
  }

  function fromOutline(img, sides, tilt) {
    const { width: W, height: H } = img, cardW = W * 0.9, got = {};
    for (const k of ['L', 'R', 'T', 'B']) {
      const s = sides[k], o = outline(img, s, TURN[k] * tilt);
      if (!o) return null;
      const width = borderWidth(img, s, o, cardW);
      // A border is plain. Art is not, which is how a missed card edge (white card on white) shows up.
      if (!width || shadedFlatness(img, s, o, { off: o.off + width, slope: o.slope }) < 0.5) return null;
      got[k] = { o, i: { off: o.off + width, slope: o.slope }, width };
    }
    const w = W - got.L.o.off - got.R.o.off, h = H - got.T.o.off - got.B.o.off;
    const shape = W > H ? 1 / RATIO : RATIO;
    if (Math.abs(w / h / shape - 1) > 0.03) return null;
    const lr = got.L.width / (got.L.width + got.R.width), tb = got.T.width / (got.T.width + got.B.width);
    if (Math.abs(lr - 0.5) > 0.35 || Math.abs(tb - 0.5) > 0.35) return null;
    const lines = {};
    for (const k in got) lines[k] = { outer: { off: got[k].o.off, slope: got[k].o.slope }, inner: { off: got[k].i.off, slope: got[k].i.slope }, mid: sides[k].mid };
    const pct = v => Math.round(v * 100);
    return { ok: true, outlined: true, angle: Math.atan(tilt) * 180 / Math.PI, lr: [pct(lr), 100 - pct(lr)], tb: [pct(tb), 100 - pct(tb)],
             step: Math.round(100 / (got.L.width + got.R.width)), lowRes: Math.min(...Object.values(got).map(g => g.width)) < 12, lines };
  }

  function analyze(img, partial, shaded) {
    const sides = {};
    for (const k of ['L', 'R', 'T', 'B']) sides[k] = sideLines(img, k);
    const tilt = findTilt(sides);
    for (const k in sides) fitSide(sides[k], TURN[k] * tilt);
    const { width: W, height: H } = img;
    const shape = W > H ? 1 / RATIO : RATIO;
    const cardW = W * 0.9;
    const options = k => {
      const s = sides[k], out = [];
      // Start from each printed line and take the nearest solid edge outside it as the card edge.
      for (const i of partial ? s.dark : s.lines) {
        if (!partial && (i.support < 0.8 || i.strength < 60)) continue;
        const near = s.lines.filter(l => l.support >= 0.85 && i.off - l.off > cardW * 0.022 && i.off - l.off < cardW * 0.14);
        const o = near[near.length - 1];
        if (!o) continue;
        const rows = partial ? cleanRows(img, s, o, i) : 0;
        const flat = partial ? (rows >= 9 ? rows / i.hits.length : 0) : (shaded ? shadedFlatness : flatness)(img, s, o, i);
        if (flat < (partial ? 0.3 : shaded ? 0.75 : 0.9)) continue;
        out.push({ o, i, width: i.off - o.off, score: partial ? rows / 20 + 0.3 * o.support + flat : i.support * Math.min(i.strength, 400) / 400 + 0.3 * o.support + flat });
      }
      return out;
    };
    if (!partial && !shaded) {
      const outlined = fromOutline(img, sides, tilt);
      if (outlined) return outlined;
    }
    const angle = Math.atan(tilt) * 180 / Math.PI;
    const opt = { L: options('L'), R: options('R'), T: options('T'), B: options('B') };
    const missing = Object.keys(opt).filter(k => !opt[k].length);
    if (missing.length) return { ok: false, angle, reason: 'No clean printed border found' };
    let best = null;
    for (const L of opt.L) for (const R of opt.R) for (const T of opt.T) for (const B of opt.B) {
      const w = W - L.o.off - R.o.off, h = H - T.o.off - B.o.off;
      const err = Math.abs(w / h / shape - 1);
      if (err > 0.03) continue;
      const lr = L.width / (L.width + R.width), tb = T.width / (T.width + B.width);
      if (Math.abs(lr - 0.5) > 0.35 || Math.abs(tb - 0.5) > 0.35) continue;
      const score = L.score + R.score + T.score + B.score - err * 40;
      if (!best || score > best.score) best = { score, L, R, T, B, lr, tb };
    }
    if (!best) return { ok: false, angle, reason: 'Could not find a card-shaped outline' };
    const lines = {};
    for (const k of ['L', 'R', 'T', 'B']) lines[k] = {
      outer: { off: best[k].o.off, slope: best[k].o.slope }, inner: { off: best[k].i.off, slope: best[k].i.slope }, mid: sides[k].mid,
    };
    const pct = v => Math.round(v * 100);
    const minW = Math.min(best.L.width, best.R.width, best.T.width, best.B.width);
    return { ok: true, angle, lr: [pct(best.lr), 100 - pct(best.lr)], tb: [pct(best.tb), 100 - pct(best.tb)],
             step: Math.round(100 / (best.L.width + best.R.width)), lowRes: minW < 12, lines };
  }
  // First insist on borders that run the whole side. If that fails, work from the clear stretches.
  root.analyzeCentering = img => {
    const full = analyze(img, false);
    if (full.ok) return full;
    const part = analyze(img, true);
    if (!part.ok) {
      const foil = analyze(img, false, true);
      if (foil.ok) return { ...foil, partial: true };
    }
    const angle = full.angle ?? part.angle;
    return part.ok ? { ...part, partial: true } : { ...full, angle };
  };
})(typeof self !== 'undefined' ? self : globalThis);
