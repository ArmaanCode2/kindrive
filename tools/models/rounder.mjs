// Rounder than the model: a car made of few triangles shows corners where the real one has arcs (wheel arches, the edges of lamps
// and windows, the hood over the dials). Each edge that should be an arc, as the normals at its ends say, gets a point in its
// middle, moved out onto the arc; its triangles are cut there. Lists of triangles { v, n, mat }, metres, as in refine.mjs.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (n) => { const d = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / d, n[1] / d, n[2] / d]; };
const key = (p) => `${Math.round(p[0] * 5000)},${Math.round(p[1] * 5000)},${Math.round(p[2] * 5000)}`;

/**
 * `least`: an arc that rises less than this over its edge stays straight, m; `most`: one that rises more is no arc but a corner; `turn`: cosine of the angle from which on
 * the rim of an open sheet has a corner; `short`: edges below this length stay, m. All triangles that share an edge must be in the list, or a gap opens there.
 */
export function rounder(list, { least = 0.0006, most = 0.012, turn = 0.72, short = 0.01, passes = 1 } = {}) {
  for (let pass = 0; pass < passes; pass++) {
    const edges = new Map(), names = list.map((t) => t.v.map(key)), id = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    list.forEach((t, i) => { for (let k = 0; k < 3; k++) { const j = (k + 1) % 3, a = names[i][k], b = names[i][j]; if (a === b) continue; const q = id(a, b), way = a < b; let e = edges.get(q); if (!e) edges.set(q, (e = { a: way ? a : b, b: way ? b : a, p: way ? t.v[k] : t.v[j], q: way ? t.v[j] : t.v[k], of: [] })); e.of.push(way ? [t.n[k], t.n[j]] : [t.n[j], t.n[k]]); } });
    // The rim of an open sheet: what comes before and after each of its points.
    const rim = new Map(); for (const e of edges.values()) if (e.of.length === 1) for (const [x, to] of [[e.a, e.q], [e.b, e.p]]) { let l = rim.get(x); if (!l) rim.set(x, (l = [])); l.push(to); }
    /** Which way the rim runs at `at`, coming from `other` or going there (the same way as `along`); null: a corner. */
    const runs = (name, at, other, along) => { const l = rim.get(name); if (!l || l.length !== 2) return null; const far = key(l[0]) === key(other) ? l[1] : l[0], d = unit(sub(at, far)), s = unit(sub(other, at)); if (dot(d, s) < turn) return null; const m = unit([d[0] + s[0], d[1] + s[1], d[2] + s[2]]); return dot(m, along) < 0 ? m.map((x) => -x) : m; };
    const mids = new Map();
    for (const [q, e] of edges) {
      const ab = sub(e.q, e.p), long = Math.hypot(...ab); if (long < short) continue;
      const d = [0, 0, 0], sides = e.of.map(([n, m]) => { if (dot(n, m) < 0.35) return null; const x = dot(ab, n), y = -dot(ab, m), on = unit([n[0] + m[0], n[1] + m[1], n[2] + m[2]]); return { on, high: -(x * dot(n, on) + y * dot(m, on)) / 8 }; }).filter(Boolean);
      // On both sheets that meet here at once: each says how far out along its own normal.
      for (let k = 0; k < 8; k++) for (const s of sides) { const by = s.high - dot(d, s.on); for (let j = 0; j < 3; j++) d[j] += s.on[j] * by; }
      if (e.of.length === 1) { const along = unit(ab), s = runs(e.a, e.p, e.q, along), t = runs(e.b, e.q, e.p, along), c = [0, 1, 2].map((j) => ((s ?? along)[j] - (t ?? along)[j]) * long / 8), on = sides[0]?.on; if (on) { const k = dot(c, on); for (let j = 0; j < 3; j++) d[j] += c[j] - k * on[j]; } }
      const high = Math.hypot(...d); if (high < least || high > Math.min(most, long * 0.25)) continue;
      mids.set(q, [0, 1, 2].map((j) => (e.p[j] + e.q[j]) / 2 + d[j]));
    }
    const out = [];
    list.forEach((t, i) => {
      const m = [0, 1, 2].map((k) => mids.get(id(names[i][k], names[i][(k + 1) % 3]))), count = m.filter(Boolean).length; if (!count) { out.push(t); return; }
      const v = t.v, n = t.n, half = [0, 1, 2].map((k) => unit(n[k].map((x, j) => x + n[(k + 1) % 3][j]))), add = (...c) => out.push({ mat: t.mat, v: c.map((x) => x[0]), n: c.map((x) => x[1]) }), P = [0, 1, 2].map((k) => [v[k], n[k]]), M = [0, 1, 2].map((k) => [m[k], half[k]]);
      if (count === 3) { add(P[0], M[0], M[2]); add(M[0], P[1], M[1]); add(M[2], M[1], P[2]); add(M[0], M[1], M[2]); return; }
      if (count === 1) { const k = m.findIndex(Boolean), a = k, b = (k + 1) % 3, c = (k + 2) % 3; add(P[a], M[k], P[c]); add(M[k], P[b], P[c]); return; }
      const k = m.findIndex((x) => !x), a = k, b = (k + 1) % 3, c = (k + 2) % 3; // (the edge from a to b is whole)
      add(M[c], M[b], P[c]); if (Math.hypot(...sub(P[a][0], M[b][0])) < Math.hypot(...sub(P[b][0], M[c][0]))) { add(P[a], P[b], M[b]); add(P[a], M[b], M[c]); } else { add(P[a], P[b], M[c]); add(P[b], M[b], M[c]); }
    });
    list = out;
  }
  return list;
}
