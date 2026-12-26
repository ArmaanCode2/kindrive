// The tools the hand-made parts of the Wrangler are built with (wranglerParts.mjs, wranglerInside.mjs): those of the Fortuner's inside,
// with fewer corners on each simpler level. A part made simply keeps its shape; one that is made finely and thinned out falls to splinters.
import { circle, clamp, corners, curve, kit, lying, mix, moved, on, rect, smooth } from './fortunerInside.mjs';

export { circle, clamp, corners, curve, lying, mix, moved, on, rect, smooth };

/** How many of its corners a round part keeps on High, Medium, Low and from far away. */
const SHARE = [1, 0.47, 0.3, 0.2];

/**
 * The tools for one level; all they make goes to `bins`. `n(count, least)`: so many steps here. `upTo(level, make)`: only made on High to that level.
 * `shares`: other ones than those above. `both(make)`: made on the left and mirrored to the right: `make(p => p, 1)`, then with every place turned over and -1.
 */
export function craft(bins, level, shares = SHARE) {
  const k = kit(bins), q = shares[level], n = (count, least = 1) => Math.max(least, Math.round(count * q));
  return {
    ...k, level, bins, n,
    upTo: (most, make) => { if (level <= most) make(); },
    both: (make) => { make((p) => p, 1); make((p) => (u, v, w) => { const [x, y, z] = p(u, v, w); return [-x, y, z]; }, -1); },
    /** Outlines with fewer points in their corners. */
    box: (w, h, r = 0, c = 4) => rect(w, h, r, n(c)), ring: (r, c = 24, least = 6) => circle(r, n(c, least)),
    plate: (part, place, line, mat, o = {}) => k.plate(part, place, line, mat, { ...o, n: level > 1 ? 1 : n(o.n ?? 2) }),
    frame: (part, place, a, b, mat, o = {}) => k.frame(part, place, a, b, mat, { ...o, n: level > 1 ? 1 : n(o.n ?? 2) }),
    pad: (part, place, hw, hh, h, mat, o = {}) => k.pad(part, place, hw, hh, h, mat, { ...o, nu: n(o.nu ?? 10, 4), nv: n(o.nv ?? 6, 4) }),
    /** (Simply made it is a plain box: twelve triangles; one that is bent keeps its round edges down to Low.) */
    block: (part, place, w, h, d, r, mat, o = {}) => {
      if (level < 1 || (level < 2 && Math.max(w, h, d) > 0.12) || (level < 3 && o.warp)) { k.block(part, place, w, h, d, r, mat, { ...o, nu: n(o.nu ?? 1), nv: n(o.nv ?? 1), nw: n(o.nw ?? 1), round: level > 1 ? 1 : n(o.round ?? 2) }); return; }
      const bend = o.warp ?? ((q) => q), at = (x, y, z) => place(...bend([x * w / 2, y * h / 2, z * d / 2])), mid = at(0, 0, 0);
      for (const i of [0, 1, 2]) for (const e of [1, -1]) { const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => { const q = [0, 0, 0]; q[i] = e; q[(i + 1) % 3] = a; q[(i + 2) % 3] = b; return at(...q); }), m = unit(sub(c[0].map((_, j) => (c[0][j] + c[1][j] + c[2][j] + c[3][j]) / 4), mid)); k.quad(part, ...c, m, m, m, m, mat); }
    },
    tube: (part, path, size, mat, o = {}) => k.tube(part, path, size, mat, { ...o, n: (o.n ?? 12) === 1 ? 1 : n(o.n ?? 12, 2), around: n(o.around ?? 8, level > 2 ? 3 : 4), ends: level < 2 && (o.ends ?? true) }),
    lathe: (part, place, line, mat, o = {}) => k.lathe(part, place, line, mat, { ...o, n: n(o.n ?? 24, 6) }),
    /** A small block with a narrower top, w by h at its foot and d high: ten triangles, for studs, ribs and bars. */
    nub: (part, place, w, h, d, mat, top = 0.7) => {
      const a = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], b = a.map(([x, y]) => [x - Math.sign(x) * Math.min(w, h) * (1 - top) / 2, y - Math.sign(y) * Math.min(w, h) * (1 - top) / 2]), low = a.map((q) => place(q[0], q[1], 0)), high = b.map((q) => place(q[0], q[1], d)), o = place(0, 0, 0), up = unit(sub(place(0, 0, d || 1e-3), o));
      k.quad(part, high[0], high[1], high[2], high[3], up, up, up, up, mat);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, m = a[i].map((x, q) => (x + a[j][q]) / 2), side = unit(sub(place(m[0], m[1], 0), o)), f = unit(side.map((x, q) => x + up[q] * 0.3)); k.quad(part, low[i], low[j], high[j], high[i], f, f, f, f, mat); }
    },
  };
}

const sub = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const key = (p, n) => `${p.map((x) => Math.round(x * 5000)).join()} ${n.map((x) => Math.round(x * 40)).join()}`;
/**
 * `list` with its bent edges cut in two and the new points moved out onto the round shape the normals tell of: what has few corners in the model becomes
 * round. Edges of flat faces stay whole, and so do those where the faces on both sides do not share their normals, or which bend by more than `most` (a cosine). `short`: edges under this length are not cut, m.
 * `holes`: where it is true, the sharp edges of round holes are cut, too, and follow the round line their neighbours tell of: lamps and slots have corners there.
 */
export function rounder(list, { most = 0.6, short = 0.012, swell = 1, flat = 0.9992, holes = null } = {}) {
  const edge = new Map(), name = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const t of list) { const k = t.v.map((p, i) => key(p, t.n[i])), place = t.v.map((p) => key(p, [0, 0, 0])); for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, e = name(place[i], place[j]), full = name(k[i], k[j]); const s = edge.get(e); if (!s) edge.set(e, { full, same: true, count: 1 }); else { s.count++; if (s.full !== full) s.same = false; } } }
  const rim = new Map(), sharp = (s) => s.count === 1 || (s.count === 2 && !s.same);
  if (holes) for (const t of list) for (let i = 0; i < 3; i++) { const [a, b] = [t.v[i], t.v[(i + 1) % 3]], [p, q] = [key(a, [0, 0, 0]), key(b, [0, 0, 0])]; if (p === q || !holes(a) || !holes(b) || !sharp(edge.get(name(p, q)))) continue; for (const [from, to, at] of [[p, q, b], [q, p, a]]) { if (!rim.has(from)) rim.set(from, new Map()); rim.get(from).set(to, at); } }
  /** Which way a sharp edge from a to b runs at its end at `at`: half way to the next one, or its own way where that is much shorter (a straight line ends there); null: a corner. */
  const way = (at, from, d, l) => { const next = [...rim.get(at)].filter(([k]) => k !== from); if (next.length !== 1) return null; const e = next[0][1], q = [e, at.split(' ')[0].split(',').map((x) => x / 5000)], f = sub(q[0], q[1]), m = Math.hypot(...f), u = d.map((x) => x / l), w = f.map((x) => x / m), c = dot(u, w); if (c < 0.62) return null; return l > 2 * m ? u : m > 2 * l ? w : unit(u.map((x, k) => x + w[k])); };
  const out = [];
  for (const t of list) {
    const place = t.v.map((p) => key(p, [0, 0, 0])), cut = [0, 1, 2].map((i) => {
      const j = (i + 1) % 3, [a, b] = [t.v[i], t.v[j]], d = sub(b, a), l = Math.hypot(...d);
      if (holes && l > 0.004 && rim.get(place[i])?.has(place[j]) && sharp(edge.get(name(place[i], place[j])))) {
        const e = way(place[j], place[i], d, l), s = way(place[i], place[j], d.map((x) => -x), l); if (e && s) { const off = e.map((x, k) => (-s[k] - x) * l / 8); if (Math.hypot(...off) > 0.0002) return { p: a.map((x, k) => (x + b[k]) / 2 + off[k]), n: unit(t.n[i].map((x, k) => x + t.n[j][k])) }; }
        return null;
      }
      if (l < short) return null;
      const [na, nb] = [t.n[i], t.n[j]], s = edge.get(name(place[i], place[j])), bend = dot(na, nb); if (!s.same || s.count !== 2 || bend < most || bend > flat) return null;
      // Half way to what the two tangent planes say: on a circle that is the circle.
      const mid = a.map((x, k) => (x + b[k]) / 2), pa = dot(sub(mid, a), na), pb = dot(sub(mid, b), nb); return { p: mid.map((x, k) => x - swell * 0.25 * (pa * na[k] + pb * nb[k])), n: unit(na.map((x, k) => x + nb[k])) };
    });
    const V = t.v, N = t.n, put = (...q) => out.push({ mat: t.mat, v: q.map((x) => x[0]), n: q.map((x) => x[1]) }), c = [0, 1, 2].map((i) => [V[i], N[i]]), m = cut.map((x) => x && [x.p, x.n]), many = m.filter(Boolean).length;
    if (many === 3) { put(c[0], m[0], m[2]); put(m[0], c[1], m[1]); put(m[2], m[1], c[2]); put(m[0], m[1], m[2]); }
    else if (many === 0) out.push(t);
    else if (many === 1) { const i = m.findIndex(Boolean), j = (i + 1) % 3, k = (i + 2) % 3; put(c[i], m[i], c[k]); put(m[i], c[j], c[k]); }
    else { const i = m.findIndex((x) => !x), j = (i + 1) % 3, k = (i + 2) % 3; put(c[i], c[j], m[j]); put(c[i], m[j], m[k]); put(m[j], c[k], m[k]); }
  }
  return out;
}
