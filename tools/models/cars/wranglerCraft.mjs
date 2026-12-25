// The tools the hand-made parts of the Wrangler are built with (wranglerParts.mjs, wranglerInside.mjs): those of the Fortuner's inside,
// with fewer corners on each simpler level. A part made simply keeps its shape; one that is made finely and thinned out falls to splinters.
import { circle, clamp, corners, curve, kit, lying, mix, moved, on, rect, smooth } from './fortunerInside.mjs';

export { circle, clamp, corners, curve, lying, mix, moved, on, rect, smooth };

/** How many of its corners a round part keeps on High, Medium, Low and from far away. */
const SHARE = [1, 0.62, 0.36, 0.22];

/**
 * The tools for one level; all they make goes to `bins`. `n(count, least)`: so many steps here. `upTo(level, make)`: only made on High to that level.
 * `both(make)`: made on the left and mirrored to the right: `make(p => p, 1)`, then with every place turned over and -1.
 */
export function craft(bins, level) {
  const k = kit(bins), q = SHARE[level], n = (count, least = 1) => Math.max(least, Math.round(count * q));
  return {
    ...k, level, bins, n,
    upTo: (most, make) => { if (level <= most) make(); },
    both: (make) => { make((p) => p, 1); make((p) => (u, v, w) => { const [x, y, z] = p(u, v, w); return [-x, y, z]; }, -1); },
    /** Outlines with fewer points in their corners. */
    box: (w, h, r = 0, c = 4) => rect(w, h, r, n(c)), ring: (r, c = 24, least = 6) => circle(r, n(c, least)),
    plate: (part, place, line, mat, o = {}) => k.plate(part, place, line, mat, { ...o, n: level > 1 ? 1 : n(o.n ?? 2) }),
    frame: (part, place, a, b, mat, o = {}) => k.frame(part, place, a, b, mat, { ...o, n: level > 1 ? 1 : n(o.n ?? 2) }),
    pad: (part, place, hw, hh, h, mat, o = {}) => k.pad(part, place, hw, hh, h, mat, { ...o, nu: n(o.nu ?? 10, 4), nv: n(o.nv ?? 6, 4) }),
    block: (part, place, w, h, d, r, mat, o = {}) => k.block(part, place, w, h, d, level > 2 ? 0.0001 : r, mat, { ...o, nu: n(o.nu ?? 1), nv: n(o.nv ?? 1), nw: n(o.nw ?? 1), round: level > 1 ? 1 : n(o.round ?? 2) }),
    tube: (part, path, size, mat, o = {}) => k.tube(part, path, size, mat, { ...o, n: (o.n ?? 12) === 1 ? 1 : n(o.n ?? 12, 2), around: n(o.around ?? 8, level > 2 ? 3 : 4), ends: level < 2 && (o.ends ?? true) }),
    lathe: (part, place, line, mat, o = {}) => k.lathe(part, place, line, mat, { ...o, n: n(o.n ?? 24, 6) }),
  };
}

const sub = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const key = (p, n) => `${p.map((x) => Math.round(x * 5000)).join()} ${n.map((x) => Math.round(x * 40)).join()}`;
/**
 * `list` with every triangle cut into four and the new points moved out onto the round shape its normals tell of: what has few corners in the model
 * becomes round. An edge where the faces on its two sides do not share their normals stays straight, and so does one that bends by more than `most` (its cosine). `short`: edges under this length are not cut, m.
 */
export function rounder(list, { most = 0.6, short = 0.012, swell = 1 } = {}) {
  const edge = new Map(), name = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const t of list) { const k = t.v.map((p, i) => key(p, t.n[i])), place = t.v.map((p) => key(p, [0, 0, 0])); for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, e = name(place[i], place[j]), full = name(k[i], k[j]); const s = edge.get(e); if (!s) edge.set(e, { full, same: true, count: 1 }); else { s.count++; if (s.full !== full) s.same = false; } } }
  const out = [];
  for (const t of list) {
    const place = t.v.map((p) => key(p, [0, 0, 0])), cut = [0, 1, 2].map((i) => {
      const j = (i + 1) % 3, [a, b] = [t.v[i], t.v[j]], d = sub(b, a), l = Math.hypot(...d); if (l < short) return null;
      const [na, nb] = [t.n[i], t.n[j]], s = edge.get(name(place[i], place[j])), n = unit(na.map((x, k) => x + nb[k])), mid = a.map((x, k) => (x + b[k]) / 2);
      if (s.same && s.count === 2 && dot(na, nb) > most) { // half way to what the two tangent planes say: on a circle that is the circle
        const pa = dot(sub(mid, a), na), pb = dot(sub(mid, b), nb); return { p: mid.map((x, k) => x - swell * 0.25 * (pa * na[k] + pb * nb[k])), n };
      }
      return { p: mid, n };
    });
    const V = t.v, N = t.n, put = (...q) => out.push({ mat: t.mat, v: q.map((x) => x[0]), n: q.map((x) => x[1]) }), c = [0, 1, 2].map((i) => [V[i], N[i]]), m = cut.map((x) => x && [x.p, x.n]), many = m.filter(Boolean).length;
    if (many === 3) { put(c[0], m[0], m[2]); put(m[0], c[1], m[1]); put(m[2], m[1], c[2]); put(m[0], m[1], m[2]); }
    else if (many === 0) out.push(t);
    else if (many === 1) { const i = m.findIndex(Boolean), j = (i + 1) % 3, k = (i + 2) % 3; put(c[i], m[i], c[k]); put(m[i], c[j], c[k]); }
    else { const i = m.findIndex((x) => !x), j = (i + 1) % 3, k = (i + 2) % 3; put(c[i], c[j], m[j]); put(c[i], m[j], m[k]); put(m[j], c[k], m[k]); }
  }
  return out;
}
