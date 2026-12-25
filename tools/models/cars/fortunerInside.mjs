// The inside of the Fortuner, made by hand: its model has none (fortuner.mjs, bakeCar.mjs). First the tools (sheets, plates with soft
// edges, pads, tubes, turned parts, stitches), then the parts: dash, console, steering wheel, doors, seats, roof and pillars, floor.
// Metres, in the car's space (+X left, +Y up, +Z ahead). Everything lands in `bins` as triangles { v, n, mat }, wound to be seen from
// where its normals point, so mirrored parts need no care. No sign or name of any maker is on it.
import { MAT, OWN } from '../materials.mjs';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a, b, t) => (Array.isArray(a) ? a.map((x, k) => x + (b[k] - x) * t) : a + (b - a) * t), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A smooth curve through points (any number of numbers each), t 0..1; `closed`: back to the first. */
function curve(points, closed = false) {
  const n = points.length, last = closed ? n : n - 1, at = (i) => points[closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)];
  return (t) => {
    const s = clamp(t) * last, i = Math.min(last - 1, Math.floor(s)), f = s - i, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    return b.map((x, k) => 0.5 * (2 * x + (c[k] - a[k]) * f + (2 * a[k] - 5 * x + 4 * c[k] - d[k]) * f * f + (3 * x - a[k] - 3 * c[k] + d[k]) * f * f * f));
  };
}

/** Where a flat part stands: (u, v, w) to the car; u to the right, v up and w toward the one who sits before it. `lean`: its top away from him; `turn`: its face to the car's left; `roll`: turned in its plane against the clock. */
function on(at, { lean = 0, turn = 0, roll = 0 } = {}) {
  const cl = Math.cos(lean), sl = Math.sin(lean), ct = Math.cos(turn), st = Math.sin(turn), cr = Math.cos(roll), sr = Math.sin(roll), spin = ([x, y, z]) => [x * ct - z * st, y, x * st + z * ct], R = spin([-1, 0, 0]), U = spin([0, cl, sl]), O = spin([0, sl, -cl]);
  return (u, v, w = 0) => { const a = u * cr - v * sr, b = u * sr + v * cr; return [0, 1, 2].map((k) => at[k] + R[k] * a + U[k] * b + O[k] * w); };
}
/** The same on something that lies: u to the right, v ahead, w up. `tip`: its far end higher, rad. */
const lying = (at, { tip = 0, turn = 0 } = {}) => on(at, { lean: Math.PI / 2 - tip, turn });
/** Something in the place of another: `move` in its u, v, w. */
const moved = (place, u0, v0, w0 = 0, roll = 0) => { const c = Math.cos(roll), s = Math.sin(roll); return (u, v, w = 0) => place(u0 + u * c - v * s, v0 + u * s + v * c, w0 + w); };

/** Outlines, against the clock: a rectangle with round corners (one radius or four: bottom right, top right, top left, bottom left), and any corners made round. */
const rect = (w, h, r = 0, n = 4) => { const q = Array.isArray(r) ? r : [r, r, r, r]; return corners([[w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]], q, n); };
function corners(points, radius, n = 4) {
  const out = [], k = points.length;
  points.forEach((p, i) => {
    const r = Array.isArray(radius) ? radius[i] : radius, a = points[(i + k - 1) % k], b = points[(i + 1) % k], u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), half = Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / (lu * lv), -1, 1)) / 2, cut = Math.min(r / Math.tan(half), lu * 0.49, lv * 0.49);
    if (!(r > 0)) { out.push(p); return; }
    const from = [p[0] + (u[0] / lu) * cut, p[1] + (u[1] / lu) * cut], to = [p[0] + (v[0] / lv) * cut, p[1] + (v[1] / lv) * cut];
    // (A bent line from side to side: near enough to a circle, and right for every corner.)
    for (let j = 0; j <= n; j++) { const t = j / n, w = Math.cos(Math.PI / 2 - half), m = (1 - t) * (1 - t) + 2 * t * (1 - t) * w + t * t; out.push([0, 1].map((q) => ((1 - t) * (1 - t) * from[q] + 2 * t * (1 - t) * w * p[q] + t * t * to[q]) / m)); }
  });
  return out;
}
const circle = (r, n = 24) => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)]);

/** Normals of an outline, to its outside. */
const outward = (o) => o.map((_, i) => { const n = o.length, a = o[(i + n - 1) % n], b = o[i], c = o[(i + 1) % n], u = [b[1] - a[1], a[0] - b[0]], v = [c[1] - b[1], b[0] - c[0]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1, s = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], l = Math.hypot(...s) || 1; return [s[0] / l, s[1] / l]; });

/** Ears off a polygon (against the clock): corners of its triangles. */
function ears(o) {
  const left = o.map((_, i) => i), out = [], area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let turns = 0;
  while (left.length > 3 && turns < 4 * o.length) {
    let best = -1, wide = -1; const n = left.length;
    for (let i = 0; i < n; i++) {
      const a = o[left[(i + n - 1) % n]], b = o[left[i]], c = o[left[(i + 1) % n]], s = area(a, b, c); if (s <= 1e-12) continue;
      if (left.some((k) => { const p = o[k]; return p !== a && p !== b && p !== c && area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0; })) continue;
      const q = s / Math.max(1e-9, (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (b[0] - c[0]) ** 2 + (b[1] - c[1]) ** 2); if (q > wide) { wide = q; best = i; }
    }
    if (best < 0) { left.splice(0, 1); turns++; continue; }
    out.push(left[(best + n - 1) % n], left[best], left[(best + 1) % n]); left.splice(best, 1); turns++;
  }
  if (left.length === 3) out.push(...left);
  return out;
}

/** The kit for one bake: every function puts triangles of material `mat` into `part`. */
export function kit(bins) {
  function tri(part, p, n, mat) {
    const f = cross(sub(p[1], p[0]), sub(p[2], p[0])); if (len(f) < 1e-10) return;
    bins[part].push(f[0] * (n[0][0] + n[1][0] + n[2][0]) + f[1] * (n[0][1] + n[1][1] + n[2][1]) + f[2] * (n[0][2] + n[1][2] + n[2][2]) < 0 ? { v: [p[0], p[2], p[1]], n: [n[0], n[2], n[1]], mat } : { v: p, n, mat });
  }
  const quad = (part, a, b, c, d, na, nb, nc, nd, mat) => { tri(part, [a, b, c], [na, nb, nc], mat); tri(part, [a, c, d], [na, nc, nd], mat); };

  /** A sheet: `at(u, v)`, both 0..1, nu by nv fields. `face`: a point it looks at; `from`: a point it looks away from. `mat` may be a function of the middle of a field (u, v). */
  function sheet(part, nu, nv, at, mat, { face, from, us, vs } = {}) {
    const U = us ?? Array.from({ length: nu + 1 }, (_, i) => i / nu), W = vs ?? Array.from({ length: nv + 1 }, (_, i) => i / nv), e = 1e-3, p = [], n = []; let sign = 0;
    for (const v of W) for (const u of U) {
      const q = at(u, v), d = (a, b) => cross(sub(at(Math.min(1, a + e), b), at(Math.max(0, a - e), b)), sub(at(a, Math.min(1, b + e)), at(a, Math.max(0, b - e)))); let m = d(u, v);
      if (len(m) < 1e-11) m = d(clamp(u, 0.012, 0.988), clamp(v, 0.012, 0.988)); // (at a pole)
      m = unit(m); p.push(q); n.push(m); sign += face ? dot(m, unit(sub(face, q))) : from ? dot(m, unit(sub(q, from))) : 1;
    }
    if (sign < 0) for (const m of n) { m[0] = -m[0]; m[1] = -m[1]; m[2] = -m[2]; }
    const w = U.length;
    for (let j = 0; j + 1 < W.length; j++) for (let i = 0; i + 1 < w; i++) { const a = j * w + i, b = a + 1, c = b + w, d = a + w, k = typeof mat === 'function' ? mat((U[i] + U[i + 1]) / 2, (W[j] + W[j + 1]) / 2) : mat; if (k !== null) quad(part, p[a], p[b], p[c], p[d], n[a], n[b], n[c], n[d], k); }
  }

  /** Points and directions of a flat part through `place`. */
  const through = (place) => (u, v, w, m) => { const p = place(u, v, w), q = place(u + m[0] * 1e-3, v + m[1] * 1e-3, w + m[2] * 1e-3); return [p, unit(sub(q, p))]; };

  /** A plate: an outline, `d` thick, its front edge rounded by `b`; `dome`: how much its face bulges (a function of u, v or a number for the middle). */
  function plate(part, place, outline, mat, { d = 0.004, b = 0.0015, n = 2, sides = true, dome = 0, top = mat } = {}) {
    const to = through(place), out = outward(outline), k = outline.length, rings = [];
    if (sides) rings.push(outline.map((p, i) => to(p[0], p[1], 0, [...out[i], 0])));
    for (let j = 0; j <= n; j++) { const a = (j / n) * (Math.PI / 2), c = Math.cos(a), s = Math.sin(a); rings.push(outline.map((p, i) => to(p[0] - out[i][0] * b * (1 - c), p[1] - out[i][1] * b * (1 - c), d - b + b * s, [out[i][0] * c, out[i][1] * c, s]))); }
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < k; i++) { const j = (i + 1) % k, [a, na] = rings[r][i], [c, nc] = rings[r][j], [e, ne] = rings[r + 1][j], [f, nf] = rings[r + 1][i]; quad(part, a, c, e, f, na, nc, ne, nf, mat); }
    const inner = outline.map((p, i) => [p[0] - out[i][0] * b, p[1] - out[i][1] * b]);
    if (dome) { // rings to the middle
      const mid = [0, 1].map((q) => inner.reduce((s, p) => s + p[q], 0) / k), rise = (t) => dome * (1 - t * t), steps = 4;
      for (let r = 0; r < steps; r++) for (let i = 0; i < k; i++) { const j = (i + 1) % k, at = (p, t) => { const x = mix(mid, p, t), l = Math.hypot(p[0] - mid[0], p[1] - mid[1]) || 1, m = unit([((p[0] - mid[0]) / l) * 2 * dome * t / l, ((p[1] - mid[1]) / l) * 2 * dome * t / l, 1]); return to(x[0], x[1], d + rise(t), m); }, t0 = 1 - r / steps, t1 = 1 - (r + 1) / steps, [a, na] = at(inner[i], t0), [c, nc] = at(inner[j], t0), [e, ne] = at(inner[j], t1), [f, nf] = at(inner[i], t1); quad(part, a, c, e, f, na, nc, ne, nf, top); }
      return;
    }
    const cap = inner.map((p) => to(p[0], p[1], d, [0, 0, 1])), t = ears(inner);
    for (let i = 0; i < t.length; i += 3) tri(part, [cap[t[i]][0], cap[t[i + 1]][0], cap[t[i + 2]][0]], [cap[t[i]][1], cap[t[i + 1]][1], cap[t[i + 2]][1]], top);
  }

  /** A frame between two outlines with as many points each, `d` thick; its inner wall goes down to `deep` below its foot. */
  function frame(part, place, outer, inner, mat, { d = 0.004, b = 0.0015, n = 2, deep = 0, wall = mat, sides = true } = {}) {
    const to = through(place), oo = outward(outer), io = outward(inner).map((q) => [-q[0], -q[1]]), k = outer.length, rows = [];
    if (sides) rows.push(outer.map((p, i) => to(p[0], p[1], 0, [...oo[i], 0])));
    for (let j = 0; j <= n; j++) { const a = (j / n) * (Math.PI / 2), c = Math.cos(a), s = Math.sin(a); rows.push(outer.map((p, i) => to(p[0] - oo[i][0] * b * (1 - c), p[1] - oo[i][1] * b * (1 - c), d - b + b * s, [oo[i][0] * c, oo[i][1] * c, s]))); }
    for (let j = n; j >= 0; j--) { const a = (j / n) * (Math.PI / 2), c = Math.cos(a), s = Math.sin(a); rows.push(inner.map((p, i) => to(p[0] - io[i][0] * b * (1 - c), p[1] - io[i][1] * b * (1 - c), d - b + b * s, [io[i][0] * c, io[i][1] * c, s]))); }
    const at = rows.length; rows.push(inner.map((p, i) => to(p[0], p[1], -deep, [...io[i], 0])));
    for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < k; i++) { const j = (i + 1) % k, [a, na] = rows[r][i], [c, nc] = rows[r][j], [e, ne] = rows[r + 1][j], [f, nf] = rows[r + 1][i]; quad(part, a, c, e, f, na, nc, ne, nf, r + 1 === at ? wall : mat); }
  }

  /** A soft pad, 2 hw by 2 hh, `h` high in the middle, steep at its edges (`p`: the higher the flatter). `bend(u, v)`: added to its height. */
  function pad(part, place, hw, hh, h, mat, { p = 5, nu = 10, nv = 6, bend } = {}) {
    const f = (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), p)), 1 / p), s = (t) => Math.sin(((t * 2 - 1) * Math.PI) / 2), at = (u, v) => { const a = s(u), b = s(v); return place(a * hw, b * hh, h * Math.min(f(a), f(b)) + (bend ? bend(a, b) : 0)); };
    const mid = place(0, 0, -1); sheet(part, nu, nv, at, mat, { from: mid });
  }

  /** A box with round edges: middle at the place's origin, w wide, h high, d deep (toward w). `warp(p)`: bends its points (u, v, w). */
  function block(part, place, w, h, d, r, mat, { nu = 4, nv = 4, nw = 4, warp = (q) => q, round = 2 } = {}) {
    const half = [w / 2, h / 2, d / 2], nn = [nu, nv, nw], ax = (k) => { const a = half[k], q = Math.min(r, a), out = []; for (let i = 0; i <= round; i++) out.push(-a + q * (1 - Math.cos((i / round) * (Math.PI / 2)))); for (let i = 1; i < nn[k]; i++) out.push(-a + q + ((2 * a - 2 * q) * i) / nn[k]); for (let i = round; i >= 0; i--) out.push(a - q * (1 - Math.cos((i / round) * (Math.PI / 2)))); return out; };
    const near = (p) => { const c = p.map((x, k) => clamp(x, -half[k] + Math.min(r, half[k]), half[k] - Math.min(r, half[k]))), o = sub(p, c), l = len(o); return l < 1e-9 ? p : plus(c, o, Math.min(r, half[0], half[1], half[2]) / l); };
    const mid = place(...warp([0, 0, 0]));
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
      const a = (k + 1) % 3, b = (k + 2) % 3, A = ax(a), B = ax(b), at = (i, j) => { const p = [0, 0, 0]; p[k] = s * half[k]; p[a] = i; p[b] = j; const q = warp(near(p)); return place(q[0], q[1], q[2]); }, P = [], N = [], e = 2e-4; let sign = 0;
      for (const j of B) for (const i of A) { const x = clamp(i, -half[a] + e, half[a] - e), y = clamp(j, -half[b] + e, half[b] - e), g = cross(sub(at(x + e, y), at(x - e, y)), sub(at(x, y + e), at(x, y - e))), p = at(i, j), m = unit(g); P.push(p); N.push(m); sign += dot(m, sub(p, mid)); }
      if (sign < 0) for (const m of N) { m[0] = -m[0]; m[1] = -m[1]; m[2] = -m[2]; }
      const W = A.length; for (let j = 0; j + 1 < B.length; j++) for (let i = 0; i + 1 < W; i++) { const q = j * W + i; quad(part, P[q], P[q + 1], P[q + 1 + W], P[q + W], N[q], N[q + 1], N[q + 1 + W], N[q + W], mat); }
    }
  }

  /** Something round pushed along a line. `path(t)`: the line; `size`: radius, or [across, along `up`], or a function of t giving that; `up`: a direction for the second one. */
  function tube(part, path, size, mat, { n = 12, around = 8, up = [0, 1, 0], closed = false, ends = true, square = 1 } = {}) {
    const rows = [], S = (t) => { const s = typeof size === 'function' ? size(t) : size; return Array.isArray(s) ? s : [s, s]; }, e = 1e-3;
    const soft = (x) => Math.sign(x) * Math.pow(Math.abs(x), square);
    const ts = Array.from({ length: n + 1 }, (_, i) => i / n), row = (t, shrink = 1, push = 0) => {
      const p = path(t), dir = unit(closed ? sub(path((t + e) % 1), path((t - e + 1) % 1)) : sub(path(Math.min(1, t + e)), path(Math.max(0, t - e)))), w = typeof up === 'function' ? up(t) : up, side = unit(cross(w, dir)), top = unit(cross(dir, side)), [a, b] = S(t), c = plus(p, dir, push);
      return Array.from({ length: around }, (_, i) => { const g = (i / around) * 2 * Math.PI, x = soft(Math.cos(g)) * a * shrink, y = soft(Math.sin(g)) * b * shrink; const m = unit(plus(plus([0, 0, 0], side, Math.cos(g) / Math.max(1e-4, a)), top, Math.sin(g) / Math.max(1e-4, b))); return [plus(plus(c, side, x), top, y), shrink < 1 ? unit(plus(m, dir, push > 0 ? 1.2 * (1 - shrink) + 0.4 : -1.2 * (1 - shrink) - 0.4)) : m]; });
    };
    if (ends && !closed) { const [a, b] = S(0), r = Math.min(a, b); rows.push(row(0, 0.02, -r), row(0, 0.7, -r * 0.72)); }
    for (const t of ts) rows.push(row(t));
    if (ends && !closed) { const [a, b] = S(1), r = Math.min(a, b); rows.push(row(1, 0.7, r * 0.72), row(1, 0.02, r)); }
    for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < around; i++) { const j = (i + 1) % around, [a, na] = rows[r][i], [b, nb] = rows[r][j], [c, nc] = rows[r + 1][j], [d, nd] = rows[r + 1][i]; quad(part, a, b, c, d, na, nb, nc, nd, mat); }
  }

  /** Turned on a lathe: [radius, height] from one end to the other, height along w. Corners sharper than about 40 degrees stay sharp. `mat` may be a function of the number of the band. */
  function lathe(part, place, line, mat, { n = 24 } = {}) {
    const to = through(place), m = line.slice(1).map((q, i) => { const a = line[i], l = Math.hypot(q[1] - a[1], q[0] - a[0]) || 1; return [(q[1] - a[1]) / l, -(q[0] - a[0]) / l]; }), at = (i, k) => { const o = m[k + (i === k ? -1 : 1)], s = m[k]; if (!o || o[0] * s[0] + o[1] * s[1] < 0.76) return s; const l = Math.hypot(o[0] + s[0], o[1] + s[1]); return [(o[0] + s[0]) / l, (o[1] + s[1]) / l]; };
    for (let k = 0; k + 1 < line.length; k++) for (let i = 0; i < n; i++) {
      const point = (j, g) => { const [r, h] = line[j], [a, b] = at(j, k), c = Math.cos(g), s = Math.sin(g); return to(r * c, r * s, h, [a * c, a * s, b]); }, g0 = (i / n) * 2 * Math.PI, g1 = ((i + 1) / n) * 2 * Math.PI, [a, na] = point(k, g0), [b, nb] = point(k, g1), [c, nc] = point(k + 1, g1), [d, nd] = point(k + 1, g0);
      quad(part, a, b, c, d, na, nb, nc, nd, typeof mat === 'function' ? mat(k) : mat);
    }
  }

  /** Stitches along a line on a surface that faces `up`: little ridges of thread, `pitch` from one to the next. */
  function stitches(part, path, up, mat, { long, pitch = 0.0085, share = 0.62, wide = 0.0009, high = 0.0009 } = {}) {
    const N = 64, pts = Array.from({ length: N + 1 }, (_, i) => path(i / N)), l = [0]; for (let i = 1; i <= N; i++) l.push(l[i - 1] + len(sub(pts[i], pts[i - 1])));
    const all = long ?? l[N], count = Math.max(1, Math.round(all / pitch)), at = (s) => { let i = 1; while (i < N && l[i] < s) i++; return mix(pts[i - 1], pts[i], clamp((s - l[i - 1]) / Math.max(1e-9, l[i] - l[i - 1]))); };
    for (let k = 0; k < count; k++) {
      const a = at((all * (k + (1 - share) / 2)) / count), b = at((all * (k + (1 + share) / 2)) / count), t = (k + 0.5) / count, w = typeof up === 'function' ? up(t) : up, dir = unit(sub(b, a)), side = unit(cross(w, dir)), top = unit(cross(dir, side)), r0 = plus(plus(a, dir, high), top, high), r1 = plus(plus(b, dir, -high), top, high), nl = unit(plus(side, top, 0.8)), nr = unit(plus(top, side, -1 / 0.8)), a0 = plus(a, side, wide), a1 = plus(b, side, wide), b0 = plus(a, side, -wide), b1 = plus(b, side, -wide);
      quad(part, a0, a1, r1, r0, nl, nl, nl, nl, mat); quad(part, b0, b1, r1, r0, nr, nr, nr, nr, mat);
      tri(part, [a0, b0, r0], [unit(plus(top, dir, -1)), unit(plus(top, dir, -1)), unit(plus(top, dir, -1))], mat); tri(part, [a1, b1, r1], [unit(plus(top, dir, 1)), unit(plus(top, dir, 1)), unit(plus(top, dir, 1))], mat);
    }
  }

  /** Thin flat lines on a surface: signs on buttons. Each: points (u, v) of a line, `wide` across. */
  function signs(part, place, lines, mat, { wide = 0.0013, w = 0.0006, closed = false } = {}) {
    const to = through(place);
    for (const l of lines) for (let i = 0; i + 1 < l.length + (closed ? 1 : 0); i++) { const a = l[i], b = l[(i + 1) % l.length], d = [b[0] - a[0], b[1] - a[1]], q = Math.hypot(...d) || 1, s = [(-d[1] / q) * wide / 2, (d[0] / q) * wide / 2], P = [[a[0] + s[0], a[1] + s[1]], [a[0] - s[0], a[1] - s[1]], [b[0] - s[0], b[1] - s[1]], [b[0] + s[0], b[1] + s[1]]].map((p) => to(p[0], p[1], w, [0, 0, 1])); quad(part, P[0][0], P[1][0], P[2][0], P[3][0], P[0][1], P[1][1], P[2][1], P[3][1], mat); }
  }
  return { sheet, plate, frame, pad, block, tube, lathe, stitches, signs, tri, quad };
}

/** For the recipes of other cars that make things by hand. */
export { circle, clamp, corners, curve, lying, mix, moved, on, rect, smooth };

// ------------------------------------------------------------------ what the inside is made of
/** Materials of the inside; the outside has its own before them (fortuner.mjs). */
export const LOOKS = {
  soft: { color: 0x1d1d1f, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.72 }, // the padded black of dash and doors
  hide: { color: 0x2f1411, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.6 }, // leather, a brown that is nearly wine red
  thread: { color: 0x70463a, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  satin: { color: 0x6d7175, surface: [0.35, 0, 0, 0], metal: 0.82, rough: 0.36 }, // dull silver
  cloth: { color: 0x4a4743, surface: [0, 0, 0, 0], metal: 0, rough: 1 }, // roof and pillars
  carpet: { color: 0x141416, surface: [0, 0, 0, 0], metal: 0, rough: 1 },
  mark: { color: 0xc3c7cb, surface: [0, 0, 0, 0], metal: 0, rough: 0.8 }, // signs on buttons
  dull: { color: 0x0a0a0b, surface: [0, 0, 0, 0], metal: 0, rough: 1 }, // what lies in the dark of a gap
  warn: { color: 0xc02015, surface: [0.3, 0, 0, 0], metal: 0, rough: 0.6 },
  strap: { color: 0x232326, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  grey: { color: 0x2b2d30, surface: [0.25, 0, 0, 0], metal: 0.2, rough: 0.5 }, // slats and small parts that must stand out from the dark
};
const [SOFT, HIDE, THREAD, SATIN, CLOTH, CARPET, MARK, DULL, WARN, STRAP, GREY] = Object.keys(LOOKS).map((_, i) => OWN + 7 + i), HARD = MAT.trim, GLOSS = MAT.black, BLACK = MAT.leather;

/** The steering wheel: middle of its rim, how far it leans (its top away from the driver), radius. */
export const STEERING = { at: [0.38, 1.19, 0.34], tilt: 0.42, radius: 0.185 };
/** The dials, and the middle of the dash with the big screen: where fortuner.ts lays the pictures. */
export const DIALS = on([0.38, 1.168, 0.672], { lean: 0.36 }), STACK = on([0, 1.03, 0.585], { lean: 0.17 });

// The room there is: lower edge of the windscreen, side windows, the roof (measured on the model).
const glassZ = (x) => 1.1 - 0.2 * x * x, F = (x) => 0.02 * (x / 0.74) ** 2, windowX = curve([[1.24, 0.744], [1.28, 0.735], [1.4, 0.7], [1.52, 0.659], [1.6, 0.629], [1.7, 0.591]].map((p) => [p[1]])), windowAt = (y) => windowX(clamp(y < 1.4 ? (y < 1.28 ? (y - 1.24) / 0.2 : 0.2 + (y - 1.28) / 0.6) : y < 1.52 ? 0.4 + (y - 1.4) / 0.6 : y < 1.6 ? 0.6 + (y - 1.52) / 0.4 : 0.8 + (y - 1.6) / 0.5))[0];
const EYE = [0.38, 1.5, -0.08], MID = [0, 1.1, -0.3];

export function inside({ bins }) {
  const k = kit(bins), { sheet, plate, frame, pad, block, tube, lathe, stitches, signs } = k, both = (f) => { f((p) => p, 1); f((p) => (u, v, w) => { const q = p(u, v, w); return [-q[0], q[1], q[2]]; }, -1); };
  /** On the face of the dash: x is the middle, u goes to the right (toward -X). */
  const face = (x, y, z = 0.664, lean = 0) => (u, v, w = 0) => [x - u, y + v * Math.cos(lean) + w * Math.sin(lean), z + F(x - u) + v * Math.sin(lean) - w * Math.cos(lean)];

  // ---------------------------------------------------------------- dash: the padded top, and what is under it
  const top = (x) => curve([[glassZ(x), 1.224], [glassZ(x) - 0.08, 1.23], [0.82, 1.236], [0.74, 1.238], [0.695 + F(x), 1.232], [0.672 + F(x), 1.214], [0.664 + F(x), 1.19], [0.667 + F(x), 1.162]]);
  // (Open where the dials stand under their hood.)
  sheet('cabin', 1, 1, (u, v) => { const x = mix(-0.748, 0.748, u), [z, y] = top(x)(v); return [x, y, z]; }, (u, v) => { const x = mix(-0.748, 0.748, u); return x > 0.2 && x < 0.56 && v > 0.5 ? null : SOFT; }, { from: [0, 1.0, 0.86], us: [-0.748, -0.72, -0.68, -0.6, -0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.19, 0.25, 0.31, 0.38, 0.45, 0.51, 0.57, 0.62, 0.68, 0.72, 0.748].map((x) => (x + 0.748) / 1.496), vs: Array.from({ length: 17 }, (_, i) => i / 16) });
  sheet('cabin', 12, 4, (u, v) => { const x = mix(-0.748, 0.748, u), y = mix(1.17, 0.7, v); return [x, y, 0.688 + F(x)]; }, DULL, { face: EYE });
  sheet('cabin', 6, 2, (u, v) => [mix(0.13, 0.63, u), mix(1.14, 1.234, v), 0.716], DULL, { face: EYE });
  sheet('cabin', 8, 4, (u, v) => { const x = mix(-0.748, 0.748, u), [z, y] = curve([[0.69, 0.79], [0.72, 0.74], [0.82, 0.72], [1.12, 0.78]])(v); return [x, y, z]; }, HARD, { face: [0, 0.4, 0.5] });
  for (const [a, b] of [[-0.6, -0.2], [0.6, 0.7]]) stitches('cabin', (t) => { const x = mix(a, b, t), [z, y] = top(x)(0.64); return [x, y + 0.0003, z]; }, [0, 1, -0.3], THREAD, { pitch: 0.0095 });
  // Slots where the air for the windscreen comes out.
  for (const x of [-0.36, 0.36]) { const p = lying([x, 1.2335, 0.93], { tip: -0.09 }); plate('cabin', p, rect(0.42, 0.034, 0.012), HARD, { d: 0.004 }); for (let i = 0; i < 24; i++) plate('cabin', moved(p, -0.19 + i * 0.0165, 0, 0.004), rect(0.004, 0.024, 0.001, 1), DULL, { d: 0.0012, b: 0.0004, n: 1 }); }

  // ---------------------------------------------------------------- the passenger's side: a band of leather, silver below it, two lids
  {
    const band = face(-0.409, 1.119); pad('cabin', band, 0.203, 0.0365, 0.013, HIDE, { p: 9, nu: 18, nv: 8 });
    for (const v of [-0.026, 0.026]) stitches('cabin', (t) => band(mix(-0.192, 0.192, t), v, 0.0128), [0, 0, -1], THREAD);
    tube('cabin', (t) => face(0, 1.073)(mix(0.196, 0.615, t), 0.002 * Math.sin(t * Math.PI), 0.008), [0.0045, 0.006], SATIN, { n: 14, around: 8, up: [0, 1, 0] });
    const upper = face(-0.409, 1.011, 0.662), lower = face(-0.409, 0.862, 0.676, -0.12);
    plate('cabin', moved(upper, 0, 0), bent(rect(0.408, 0.103, [0.012, 0.008, 0.008, 0.012]), 0.05), SOFT, { d: 0.014, b: 0.006, n: 3 });
    stitches('cabin', (t) => upper(mix(-0.19, 0.19, t), 0.04, 0.0142), [0, 0, -1], THREAD);
    plate('cabin', moved(upper, 0, -0.036, 0.014), rect(0.05, 0.014, 0.006), SATIN, { d: 0.004 });
    plate('cabin', moved(lower, 0, 0), bent(rect(0.408, 0.165, [0.025, 0.01, 0.01, 0.025]), 0.05), SOFT, { d: 0.014, b: 0.006, n: 3 });
    frame('cabin', moved(lower, 0, 0.052, 0.012), rect(0.13, 0.034, 0.015), rect(0.118, 0.024, 0.011), SATIN, { d: 0.004, b: 0.001, deep: 0.004 });
    plate('cabin', moved(lower, 0, 0.052, 0.008), rect(0.12, 0.026, 0.011), DULL, { d: 0.0062, b: 0.0005, n: 1 });
  }
  // ---------------------------------------------------------------- a vent: upright, slats across, a silver frame
  const vent = (place, w, h, slats, tab = true) => {
    const o = corners([[w * 0.42, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w * 0.42, -h / 2]], 0.012), q = corners([[w * 0.42 - 0.0055, -h / 2 + 0.0055], [w / 2 - 0.0055, h / 2 - 0.0055], [-w / 2 + 0.0055, h / 2 - 0.0055], [-w * 0.42 + 0.0055, -h / 2 + 0.0055]], 0.008);
    frame('cabin', place, o, q, SATIN, { d: 0.014, b: 0.0027, n: 3, deep: 0.02, wall: DULL });
    plate('cabin', moved(place, 0, 0, -0.022), q, DULL, { d: 0.002, sides: false, n: 1 });
    for (let i = 0; i < slats; i++) { const v = mix(-h / 2 + 0.02, h / 2 - 0.02, i / (slats - 1)), a = mix(w * 0.42, w / 2, v / h + 0.5) - 0.0055, P = (u, y, z) => place(u, v + y * 0.94 - z * 0.34, -0.006 + y * 0.34 + z * 0.94); block('cabin', P, a * 2, 0.0034, 0.02, 0.0015, GREY, { nu: 1, nv: 1, nw: 1, round: 1 }); }
    if (tab) block('cabin', moved(place, 0, 0, 0.004), 0.0075, 0.024, 0.012, 0.003, SATIN, { nu: 1, nv: 1, nw: 1 });
  };
  for (const s of [1, -1]) vent(face(s * 0.672, 1.1, 0.662), 0.074, 0.142, 6);

  // ---------------------------------------------------------------- the driver's side
  {
    const knee = face(0.41, 0.9, 0.672, -0.12), wall = face(0.41, 1.02, 0.676);
    plate('cabin', wall, bent(rect(0.44, 0.17, 0.02), 0.06), SOFT, { d: 0.006 });
    plate('cabin', knee, bent(rect(0.43, 0.2, [0.03, 0.012, 0.012, 0.03]), 0.05), SOFT, { d: 0.018, b: 0.008, n: 3 });
    stitches('cabin', (t) => knee(mix(-0.2, 0.2, t), 0.084, 0.0182), [0, 0, -1], THREAD);
    tube('cabin', (t) => face(0, 1.008)(mix(-0.2, -0.62, t), 0, 0.012), [0.004, 0.006], SATIN, { n: 12, up: [0, 1, 0] });
    // Buttons left of the wheel, the round one that starts the engine right of it.
    const left = face(0.677, 0.965, 0.668), start = face(0.222, 1.062, 0.665);
    plate('cabin', left, rect(0.09, 0.07, 0.012), GLOSS, { d: 0.01, b: 0.003 });
    for (const [u, v] of [[-0.022, 0.017], [0.022, 0.017], [-0.022, -0.015], [0.022, -0.015]]) { plate('cabin', moved(left, u, v, 0.01), rect(0.036, 0.025, 0.004), HARD, { d: 0.004, b: 0.0012 }); signs('cabin', moved(left, u, v, 0.014), [[[-0.006, 0.003], [0.006, 0.003]], [[-0.004, -0.002], [0.004, -0.002]]], MARK); }
    lathe('cabin', start, [[0.022, 0], [0.022, 0.008], [0.0205, 0.0105], [0.018, 0.0105], [0.0175, 0.007]], SATIN, { n: 28 }); lathe('cabin', start, [[0.0172, 0.004], [0.0168, 0.0095], [0.015, 0.0108], [0, 0.0098]], GLOSS, { n: 28 });
    signs('cabin', moved(start, 0, 0, 0.0104), [circle(0.0052, 14).slice(4).concat(circle(0.0052, 14).slice(0, 1)).map(([x, y]) => [y, -x]), [[0, 0.002], [0, 0.0075]]], MARK, { wide: 0.0012 });
  }
  // The hood over the dials: an arch with a soft edge, falling back into the top of the dash.
  {
    const arch = (a, w, h, y0 = 1.108) => { const c = Math.cos(a), s = Math.sin(a); return [0.38 + w * Math.sign(c) * Math.abs(c) ** 0.6, y0 + h * Math.max(0, s) ** 0.6]; }, lip = (a) => 0.592 + 0.045 * (1 - Math.sin(a)) ** 1.5;
    const outer = (u, v) => { const a = u * Math.PI, [x, y] = arch(a, 0.202 + 0.01 * v, 0.177 * (1 - 0.3 * smooth(0.3, 1, v))); return [x, y, mix(lip(a), 0.87, v)]; };
    const inner = (u, v) => { const a = u * Math.PI, [x, y] = arch(a, 0.19 - 0.018 * v, 0.163 - 0.026 * v), q = DIALS(0, 0, 0.012); return [x, y, mix(lip(a), q[2] + (y - q[1]) * 0.36, v)]; };
    sheet('cabin', 36, 10, outer, SOFT, { from: [0.38, 1.12, 0.72] }); sheet('cabin', 36, 4, inner, HARD, { face: [0.38, 1.17, 0.55] });
    tube('cabin', (t) => { const a = t * Math.PI, [x, y] = arch(a, 0.196, 0.17); return [x, y, lip(a) + 0.0005]; }, 0.0072, SOFT, { n: 40, around: 8, up: [0, 0, 1], ends: false });
    stitches('cabin', (t) => plus(outer(0.12 + 0.76 * t, 0.07), [0, 1, 0], 0.0004), (t) => unit(sub(outer(0.12 + 0.76 * t, 0.07), [0.38, 1.05, 0.64])), THREAD);
    // The dials' plate: black glass, a silver ring round each, the rings standing out of it.
    frame('cabin', moved(DIALS, 0, 0, -0.004), rect(0.36, 0.17, 0.055, 6), rect(0.31, 0.126, 0.05, 6), GLOSS, { d: 0.014, b: 0.004, deep: 0.004 });
    for (const u of [-0.095, 0.095]) lathe('cabin', moved(DIALS, u, 0, 0), [[0.0585, 0], [0.0585, 0.0085], [0.057, 0.0105], [0.0548, 0.0105], [0.0532, 0.008], [0.0512, 0.0016]], (b) => (b === 4 ? HARD : SATIN), { n: 48 });
  }

  // ---------------------------------------------------------------- the middle: screen between two vents, buttons, climate, a tray
  {
    const S = (u, v, w = 0) => moved(STACK, u, v, w);
    plate('cabin', S(0, 0, -0.09), corners([[0.136, -0.255], [0.196, 0.04], [0.198, 0.25], [-0.198, 0.25], [-0.196, 0.04], [-0.136, -0.255]], [0.01, 0.05, 0.03, 0.03, 0.05, 0.01]), SOFT, { d: 0.09, b: 0.012, n: 4 });
    for (const s of [1, -1]) vent(S(s * 0.16, 0.152), 0.058, 0.176, 7);
    const screen = S(0, 0.157);
    plate('cabin', screen, rect(0.238, 0.152, 0.012), GLOSS, { d: 0.012, b: 0.0035, n: 3 });
    frame('cabin', screen, rect(0.243, 0.157, 0.0145), rect(0.2385, 0.1525, 0.0122), SATIN, { d: 0.0095, b: 0.0012 });
    // Signs beside the picture: home, map, music, telephone, louder, softer, back, on.
    const sign = [[[-0.004, -0.001], [0, 0.004], [0.004, -0.001]], [[-0.004, 0.003], [-0.001, -0.003], [0.001, 0.003], [0.004, -0.003]], [[-0.002, -0.004], [-0.002, 0.004], [0.003, 0.0025]], [[-0.004, 0.002], [-0.002, -0.003], [0.004, -0.004]]], other = [[[-0.004, 0], [0.004, 0]], [[0, -0.004], [0, 0.004]], [[0.003, 0.004], [-0.002, 0], [0.003, -0.004]], [[-0.003, 0.002], [0, -0.003], [0.003, 0.002]]];
    for (let i = 0; i < 4; i++) { signs('cabin', S(-0.1075, 0.157 + 0.048 - i * 0.032, 0.0121), [sign[i]], MARK, { wide: 0.0012 }); signs('cabin', S(0.1075, 0.157 + 0.048 - i * 0.032, 0.0121), i === 0 ? [other[0], other[1]] : [other[i]], MARK, { wide: 0.0012 }); }
    // Under it: the hazard lights between two flat keys.
    const strip = S(0, 0.062); plate('cabin', strip, rect(0.246, 0.024, 0.006), GLOSS, { d: 0.007, b: 0.002 });
    plate('cabin', moved(strip, 0, 0, 0.007), rect(0.036, 0.018, 0.004), HARD, { d: 0.0035, b: 0.0012 }); signs('cabin', moved(strip, 0, 0, 0.0105), [[[-0.0065, -0.0045], [0.0065, -0.0045], [0, 0.0062]]], WARN, { wide: 0.0016, closed: true });
    for (const u of [-0.08, 0.08]) { plate('cabin', moved(strip, u, 0, 0.007), rect(0.07, 0.016, 0.003), HARD, { d: 0.0025, b: 0.001 }); signs('cabin', moved(strip, u, 0, 0.0095), [[[-0.02, 0], [-0.012, 0]], [[-0.002, -0.003], [0.002, 0.003]], [[0.012, 0], [0.02, 0]]], MARK); }
    // The climate: a pill of black glass in a silver ring, two knobs, a small display with keys below it.
    const air = S(0, -0.012); plate('cabin', air, rect(0.268, 0.096, 0.0475, 8), GLOSS, { d: 0.008, b: 0.003, n: 3 }); frame('cabin', air, rect(0.277, 0.105, 0.052, 8), rect(0.2685, 0.0965, 0.0477, 8), SATIN, { d: 0.0095, b: 0.003 });
    for (const u of [-0.09, 0.09]) {
      const p = moved(air, u, 0, 0.008); lathe('cabin', p, [[0.0335, 0], [0.0335, 0.003], [0.0315, 0.0045], [0.029, 0.003]], SATIN, { n: 36 }); lathe('cabin', p, [[0.0268, 0], [0.0262, 0.02], [0.0245, 0.0235]], HARD, { n: 36 }); lathe('cabin', p, [[0.0245, 0.0235], [0.0232, 0.0245], [0.0215, 0.0238]], SATIN, { n: 36 }); lathe('cabin', p, [[0.0215, 0.0238], [0.02, 0.0225], [0, 0.0222]], BLACK, { n: 36 });
      for (let i = 0; i < 30; i++) { const a = (i / 30) * 2 * Math.PI; tube('cabin', (t) => p(0.0267 * Math.cos(a), 0.0267 * Math.sin(a), 0.002 + t * 0.018), 0.0011, HARD, { n: 1, around: 4, ends: false }); }
      signs('cabin', moved(p, 0, 0, 0.0224), [[[0, 0.011], [0, 0.018]]], MARK, { wide: 0.002 });
    }
    frame('cabin', moved(air, 0, 0.014, 0.0075), rect(0.09, 0.039, 0.005), rect(0.084, 0.033, 0.003), HARD, { d: 0.0025, b: 0.0008 });
    for (let i = 0; i < 4; i++) { const p = moved(air, -0.0345 + i * 0.023, -0.0255, 0.008); plate('cabin', p, rect(0.0205, 0.0145, 0.003), HARD, { d: 0.003, b: 0.001 }); signs('cabin', moved(p, 0, 0, 0.003), [[[[-0.005, 0], [0.005, 0]], [[-0.004, -0.002], [0, 0.003], [0.004, -0.002]], [[-0.004, 0.002], [0.004, 0.002], [0.004, -0.002], [-0.004, -0.002]], [[-0.005, -0.002], [-0.001, 0.002], [0.005, 0.002]]][i]], MARK, { wide: 0.0011 }); }
    // Keys with a silver lower edge.
    for (let i = 0; i < 5; i++) { const p = S(-0.096 + i * 0.048, -0.093); plate('cabin', p, rect(0.0455, 0.032, 0.004), HARD, { d: 0.011, b: 0.003 }); plate('cabin', moved(p, 0, -0.0125, 0.0106), rect(0.04, 0.003, 0.001, 1), SATIN, { d: 0.0012, b: 0.0004, n: 1 }); signs('cabin', moved(p, 0, 0.002, 0.011), [[[-0.006, 0.003 - (i % 3) * 0.002], [0.006, 0.003]], [[-0.004 + (i % 2) * 0.004, -0.004], [0.005, -0.004]]], MARK, { wide: 0.0011 }); }
    // The tray with its sockets.
    const tray = S(0, -0.172); frame('cabin', tray, rect(0.226, 0.09, 0.018), rect(0.206, 0.072, 0.012), SOFT, { d: 0.012, b: 0.004, deep: 0.05, wall: DULL }); plate('cabin', moved(tray, 0, 0, -0.052), rect(0.207, 0.073, 0.012), DULL, { d: 0.003, n: 1 });
    lathe('cabin', moved(tray, -0.045, 0.004, -0.049), [[0.017, 0], [0.017, 0.007], [0.0155, 0.0085], [0.013, 0.0085], [0.013, 0.002], [0, 0.002]], (b) => (b < 4 ? HARD : DULL), { n: 24 }); plate('cabin', moved(tray, 0.045, 0.004, -0.049), rect(0.036, 0.018, 0.003), HARD, { d: 0.006, b: 0.001 }); for (const u of [-0.008, 0.008]) plate('cabin', moved(tray, 0.045 + u, 0.004, -0.043), rect(0.011, 0.006, 0.001, 1), DULL, { d: 0.0006, b: 0.0002, n: 1 });
  }

  // ---------------------------------------------------------------- the console between the seats
  const deck = (z) => curve([[0.8], [0.776], [0.766], [0.763], [0.762], [0.764]])((0.57 - z) / 0.62)[0], wide = (z) => mix(0.123, 0.137, smooth(0.1, 0.5, z));
  {
    const vs = [0.57, 0.5, 0.42, 0.39, 0.3, 0.18, 0.139, 0.031, 0, -0.045].map((z) => (0.57 - z) / 0.615), us = [0, 0.12, 0.2, 0.225, 0.25, 0.28, 0.305, 0.5, 0.695, 0.72, 0.75, 0.775, 0.8, 0.88, 1];
    const at = (u, v) => { const z = 0.57 - 0.615 * v, y = deck(z), h = wide(z), a = Math.min(u, 1 - u), [x, q] = a < 0.2 ? [h, mix(0.53, y - 0.024, a / 0.2)] : a < 0.28 ? [h - 0.024 * (1 - Math.cos(((a - 0.2) / 0.08) * (Math.PI / 2))), y - 0.024 + 0.024 * Math.sin(((a - 0.2) / 0.08) * (Math.PI / 2))] : [(h - 0.024) * (1 - (a - 0.28) / 0.22), y]; return [u < 0.5 ? x : -x, q, z]; };
    sheet('cabin', 1, 1, at, (u, v) => { const z = 0.57 - 0.615 * v; return z < 0.139 && z > 0.031 && u > 0.3 && u < 0.7 ? null : SOFT; }, { from: [0, 0.6, 0.2], us, vs });
    // Silver lines from the vents down to the armrest.
    both((m, s) => tube('cabin', curve([STACK(-s * 0.181, 0.052, 0.003), STACK(-s * 0.17, -0.03, 0.004), STACK(-s * 0.153, -0.13, 0.004), STACK(-s * 0.139, -0.225, 0.004), [s * 0.1355, 0.775, 0.5], [s * 0.1325, 0.7615, 0.4], [s * 0.1265, 0.757, 0.22], [s * 0.1225, 0.757, 0.02]]), [0.0045, 0.0075], SATIN, { n: 40, around: 8, up: [0, 1, 0.2] }));
    // The gear lever: a leather boot in a silver ring, on black glass.
    const p = lying([0, 0.7625, 0.288]); plate('cabin', p, rect(0.176, 0.196, 0.026), GLOSS, { d: 0.006, b: 0.003 }); frame('cabin', p, rect(0.184, 0.204, 0.03), rect(0.1765, 0.1965, 0.0262), SATIN, { d: 0.0072, b: 0.0025 });
    const g = moved(p, 0, 0.018, 0.006); frame('cabin', g, rect(0.092, 0.128, 0.03, 6), rect(0.08, 0.116, 0.025, 6), SATIN, { d: 0.005, b: 0.002 });
    sheet('cabin', 28, 9, (u, v) => { const a = u * 2 * Math.PI, r = curve([[1], [0.96], [0.78], [0.6], [0.42], [0.25], [0.2]])(v)[0], h = 0.07 * v ** 0.9, fold = 1 + 0.07 * Math.sin(v * 17) * (1 - v) + 0.03 * Math.cos(a * 4) * (1 - v), c = Math.cos(a), s = Math.sin(a), q = (0.04 * 0.058) / ((0.058 * Math.abs(c)) ** 3 + (0.04 * Math.abs(s)) ** 3) ** (1 / 3); return g(q * c * r * fold, q * s * r * fold - 0.006 * v, 0.002 + h); }, BLACK, { from: g(0, 0, 0) });
    lathe('cabin', moved(g, 0, -0.006), [[0.0125, 0.066], [0.0125, 0.074], [0.0095, 0.076], [0.0095, 0.084]], SATIN, { n: 20 });
    const knob = moved(g, 0, -0.01, 0.118); block('cabin', knob, 0.05, 0.062, 0.078, 0.024, BLACK, { nu: 2, nv: 3, nw: 4, round: 4, warp: ([u, v, w]) => [u * (0.86 + 2.6 * (w + 0.039)), v * (0.8 + 3.2 * (w + 0.039)), w] });
    plate('cabin', moved(knob, 0, 0, 0.034), rect(0.032, 0.04, 0.012), SATIN, { d: 0.0062, b: 0.003 }); block('cabin', moved(knob, 0.026, 0.004, 0.012), 0.008, 0.022, 0.026, 0.003, SATIN, { nu: 1, nv: 1, nw: 1 });
    signs('cabin', moved(p, 0.069, 0.018, 0.006), [[[0, 0.05], [0, -0.05]], [[-0.005, 0.05], [0.005, 0.05]], [[-0.005, 0.0166], [0.005, 0.0166]], [[-0.005, -0.0166], [0.005, -0.0166]], [[-0.005, -0.05], [0.005, -0.05]]], MARK, { wide: 0.0014 });
    for (const u of [-0.045, 0, 0.045]) { plate('cabin', moved(p, u, -0.072, 0.006), rect(0.038, 0.026, 0.005), HARD, { d: 0.005, b: 0.0015 }); signs('cabin', moved(p, u, -0.072, 0.011), u === 0 ? [circle(0.0055, 12).concat([circle(0.0055, 12)[0]]), [[-0.002, 0], [0.002, 0]]] : [[[-0.006, 0.003], [0.006, 0.003]], [[-0.006, -0.003], [0.002, -0.003]]], MARK, { wide: 0.0012 }); }
    // Two cup holders.
    for (const s of [1, -1]) {
      const q = lying([s * 0.0515, 0.763, 0.085]), n = 32, ring = circle(0.0385, n), box = ring.map(([x, y]) => { const m = Math.max(Math.abs(x) / 0.0515, Math.abs(y) / 0.054); return [x / m, y / m]; });
      frame('cabin', q, box, ring, SOFT, { d: 0.0004, b: 0.0002, n: 1, sides: false }); lathe('cabin', q, [[0.0425, 0], [0.0425, 0.003], [0.0405, 0.0045], [0.0385, 0.003]], SATIN, { n }); lathe('cabin', q, [[0.0385, 0.003], [0.036, -0.058], [0, -0.058]], (b) => (b ? DULL : HARD), { n });
    }
    // The armrest: a lid of brown leather on its box.
    const rest = lying([0, 0.81, -0.235]); block('cabin', rest, 0.232, 0.39, 0.1, 0.012, SOFT, { nu: 1, nv: 2, nw: 1 });
    block('cabin', moved(rest, 0, 0, -0.17), 0.232, 0.39, 0.25, 0.01, HARD, { nu: 1, nv: 1, nw: 1, round: 1 });
    const lid = moved(rest, 0, 0.003, 0.078); block('cabin', lid, 0.226, 0.375, 0.052, 0.02, HIDE, { nu: 6, nv: 8, nw: 1, round: 4, warp: ([u, v, w]) => [u, v, w + (w > 0 ? 0.008 * (1 - (u / 0.113) ** 2) * (1 - (v / 0.19) ** 4) : 0)] });
    for (const s of [1, -1]) stitches('cabin', (t) => { const v = mix(-0.165, 0.165, t); return lid(s * 0.088, v, 0.026 + 0.008 * (1 - (0.088 / 0.113) ** 2) * (1 - (v / 0.19) ** 4)); }, [0, 1, 0], THREAD); plate('cabin', on([0, 0.853, -0.046], { turn: Math.PI }), rect(0.05, 0.016, 0.006), SATIN, { d: 0.004 });
    // Air for those behind.
    const back = on([0, 0.74, -0.43]); plate('cabin', back, rect(0.16, 0.1, 0.02), HARD, { d: 0.006 }); for (const u of [-0.036, 0.036]) { frame('cabin', moved(back, u, 0.014, 0.006), rect(0.064, 0.04, 0.006), rect(0.056, 0.032, 0.004), SATIN, { d: 0.004, b: 0.001 }); for (let i = 0; i < 3; i++) block('cabin', moved(back, u, 0.004 + i * 0.01, 0.009), 0.055, 0.002, 0.005, 0.0008, HARD, { nu: 1, nv: 1, nw: 1, round: 1 }); }
  }

  wheel(k); doors(k, both); seats(k); shell(k, both); floor(k, both);
}

/** A smooth lid over where a badge was: `at(angle, 0..1 from the middle)`, seen from away of `from`. */
export function cover(bins, part, mat, around, rings, at, from) { kit(bins).sheet(part, around, rings, (u, v) => at(u * 2 * Math.PI, 1 - v), mat, { from }); }

/** An outline with more points on its long lines, so that a bent face takes it along. */
const bent = (o, step) => o.flatMap((p, i) => { const q = o[(i + 1) % o.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / step)); return Array.from({ length: n }, (_, j) => mix(p, q, j / n)); });

// ------------------------------------------------------------------ the steering wheel
function wheel(k) {
  const { sheet, plate, frame, block, tube, lathe, stitches, signs } = k, { at, tilt, radius: R } = STEERING, W = on(at, { lean: tilt }), P = 'steering', ring = (a, r = R, w = 0) => W(r * Math.cos(a), r * Math.sin(a), w), N = ring(0, 0, 1).map((x, i) => x - at[i]);
  // The rim: thicker where the hands are, leather all round, a seam inside.
  tube(P, (t) => ring(t * 2 * Math.PI), (t) => { const h = Math.cos(t * 2 * Math.PI); return [0.0142 + 0.0022 * Math.max(0, Math.abs(h) - 0.4), 0.0166 + 0.002 * Math.max(0, Math.abs(h) - 0.4)]; }, BLACK, { n: 72, around: 12, up: N, closed: true });
  stitches(P, (t) => ring(t * 2 * Math.PI, R - 0.0145, 0.0035), (t) => unit(plus(sub(at, ring(t * 2 * Math.PI)), N, 0.06)), THREAD, { pitch: 0.012 });
  for (const a of [0.33, Math.PI - 0.33, -0.62, Math.PI + 0.62]) tube(P, (t) => { const b = t * 2 * Math.PI, r = 0.0152; return plus(ring(a, R + r * Math.cos(b)), N, 0.0176 * Math.sin(b)); }, 0.0011, HARD, { n: 14, around: 4, up: ring(a + Math.PI / 2, 1).map((x, i) => x - at[i]), closed: true }); // (where one leather meets the next)
  // The hub: a smooth cushion without any sign on it.
  const pad = corners([[0.05, -0.066], [0.078, -0.012], [0.07, 0.05], [-0.07, 0.05], [-0.078, -0.012], [-0.05, -0.066]], [0.03, 0.03, 0.026, 0.026, 0.03, 0.03], 5), hub = moved(W, 0, -0.004, 0.0);
  sheet(P, pad.length, 9, (u, v) => { const i = u * pad.length, j = Math.min(pad.length - 1, Math.floor(i)), p = mix(pad[j], pad[(j + 1) % pad.length], i - j), r = 1 - v; return hub(p[0] * r, p[1] * r, 0.004 + 0.026 * Math.pow(1 - Math.pow(r, 4), 0.5) + 0.004 * (1 - r * r)); }, SOFT, { from: W(0, 0, -0.05) });
  tube(P, (t) => { const i = t * pad.length, j = Math.min(pad.length - 1, Math.floor(i)), p = mix(pad[j % pad.length], pad[(j + 1) % pad.length], i - j); return hub(p[0] * 1.012, p[1] * 1.012, 0.0045); }, 0.0016, DULL, { n: pad.length, around: 5, up: N, closed: true }); // (the gap round it)
  plate(P, moved(hub, 0, 0, -0.03), pad.map(([x, y]) => [x * 1.05, y * 1.05]), HARD, { d: 0.032, b: 0.004 });
  lathe(P, moved(W, 0, 0, -0.075), [[0.05, 0], [0.052, 0.03], [0.044, 0.05]], HARD, { n: 28 });
  // Four arms: two flat ones across with the keys, two slender ones down with silver in them.
  for (const s of [1, -1]) {
    const arm = (t, h) => { const u = mix(0.066, R - 0.009, t), v = mix(-0.004, 0.012, t); return [s * u, v + h * mix(0.034, 0.021, smooth(0, 0.8, t))]; };
    sheet(P, 10, 10, (a, b) => { const g = b * 2 * Math.PI, [u, v] = arm(a, Math.sign(Math.sin(g)) * Math.abs(Math.sin(g)) ** 0.7); return W(u, v, mix(0.004, 0, a) + 0.0115 * Math.sign(Math.cos(g)) * Math.abs(Math.cos(g)) ** 0.5); }, SOFT, { from: W(s * 0.12, 0, 0) });
    // The keys on it, in a silver frame.
    const o = corners([[0.076, -0.03], [0.146, -0.012], [0.146, 0.022], [0.076, 0.027]], [0.012, 0.012, 0.012, 0.012]).map(([u, v]) => [s * u, v]), field = s > 0 ? o : [...o].reverse(), small = field.map(([u, v]) => [mix(s * 0.111, u, 0.9), mix(0.002, v, 0.86)]), K = moved(W, 0, 0, 0.0125);
    frame(P, K, field, small, SATIN, { d: 0.0045, b: 0.0018 }); plate(P, K, small, GLOSS, { d: 0.0028, b: 0.0008 });
    const c = [s * 0.107, 0.0025]; lathe(P, moved(K, c[0], c[1], 0.0026), [[0.0185, 0], [0.0182, 0.0024], [0.0165, 0.0032], [0.0098, 0.0026]], HARD, { n: 24 }); lathe(P, moved(K, c[0], c[1], 0.0026), [[0.0095, 0], [0.009, 0.0036], [0, 0.0032]], HARD, { n: 18 });
    signs(P, moved(K, c[0], c[1], 0.0056), [[[-0.003, 0.0125], [0, 0.0148], [0.003, 0.0125]], [[-0.003, -0.0125], [0, -0.0148], [0.003, -0.0125]], [[0.0125, 0.003], [0.0148, 0], [0.0125, -0.003]], [[-0.0125, 0.003], [-0.0148, 0], [-0.0125, -0.003]]], MARK, { wide: 0.0012 });
    for (const v of [0.011, -0.008]) { plate(P, moved(K, s * 0.1365, v, 0.0026), rect(0.0125, 0.0145, 0.003), HARD, { d: 0.0026, b: 0.001 }); signs(P, moved(K, s * 0.1365, v, 0.0052), v > 0 ? [[[-0.003, 0], [0.003, 0]], [[0, -0.003], [0, 0.003]]] : [[[-0.003, 0], [0.003, 0]]], MARK, { wide: 0.0011 }); }
    // The lower arm.
    const low = curve([[0.038, -0.052, 0.006], [0.058, -0.088, 0.006], [0.078, -0.124, 0.003], [0.094, -0.158, 0]]), q = (t) => { const [u, v, w] = low(t); return W(s * u, v, w); };
    tube(P, q, (t) => [mix(0.0165, 0.0125, t), 0.0095], SOFT, { n: 8, around: 10, up: N, square: 0.8 }); tube(P, (t) => plus(q(0.04 + 0.86 * t), N, 0.0085), (t) => [mix(0.0052, 0.0036, t), 0.0026], SATIN, { n: 8, around: 8, up: N });
    // The paddle behind.
const paddle = moved(W, s * 0.118, 0.045, -0.034); block(P, paddle, 0.034, 0.05, 0.005, 0.0022, HARD, { nu: 2, nv: 2, nw: 1, round: 1, warp: ([u, v, w]) => [u, v * (1 - 0.25 * (u * s + 0.017) / 0.034), w] });
  }
}

// ------------------------------------------------------------------ doors
function doors({ sheet, plate, frame, pad, block, tube, lathe, stitches }, both) {
  both((m, s) => {
    const L = s > 0;
    for (const front of [true, false]) {
      const [z0, z1] = front ? [-0.158, 0.86] : [-1.24, -0.262], sill = front ? (z) => 1.256 + 0.012 * smooth(0.2, -0.16, z) : (z) => mix(1.272, 1.31, smooth(-0.3, -1.2, z));
      // Across the door, from the window down: the padded top, a hollow, the pocket.
      const line = (z) => { const y = sill(z); return curve([[0.76, y - 0.004], [0.75, y + 0.004], [0.735, y + 0.002], [0.722, y - 0.012], [0.716, y - 0.05], [0.717, y - 0.1], [0.722, 1.12], [0.738, 1.108], [0.738, 1.04], [0.736, 0.96], [0.728, 0.9], [0.722, 0.84], [0.722, 0.72], [0.728, 0.62], [0.745, 0.5]]); }, wall = (z, y) => { const f = line(z); let a = 0, b = 1; for (let i = 0; i < 16; i++) { const t = (a + b) / 2; if (f(t)[1] > y && t > 0.05) a = t; else if (t <= 0.05) a = t; else b = t; } return f((a + b) / 2)[0]; };
      sheet('cabin', front ? 14 : 12, 26, (u, v) => { const z = mix(z0, z1, u), [x, y] = line(z)(v); return [s * x, y, z]; }, SOFT, { face: MID });
      /** On the door: u ahead (on the left door to the right), v up, w to the inside. */
      const D = (z, y, x) => m((u, v, w = 0) => [(x ?? wall(z + u, clamp(y + v, 0.56, 1.24))) - w, y + v, z + u]), Q = front ? 0 : -0.95;
      stitches('cabin', (t) => { const z = mix(z0 + 0.03, z1 - 0.12, t); return [s * (0.7155), sill(z) - 0.045, z]; }, [-s, 0.1, 0], THREAD, { pitch: front ? 0.0095 : 0.014 });
      // Brown leather in the hollow, with a silver line over it.
      const field = D(0.17 + Q, 1.046, 0.739); pad('cabin', field, front ? 0.3 : 0.24, 0.05, 0.016, HIDE, { p: 8, nu: 14, nv: 8 }); for (const v of [-0.036, 0.036]) if (front || v > 0) stitches('cabin', (t) => field(mix(-0.28, 0.28, t) * (front ? 1 : 0.8), v, 0.0158), [-s, 0, 0], THREAD, { pitch: front ? 0.0085 : 0.014 });
      tube('cabin', (t) => { const z = mix(-0.14, 0.5, t) * (front ? 1 : 0.8) + Q; return [s * (0.7225 + 0.002 * t), 1.1095 + 0.012 * t, z]; }, [0.004, 0.0055], SATIN, { n: 12, around: 6, up: [0, 1, 0] });
      // The armrest, higher toward the front where the switches are.
      const rest = m((u, v, w = 0) => [0.69 - w, 0.955 + v + 0.02 * smooth(0, 0.3, u), 0.14 + Q + u]); block('cabin', rest, front ? 0.56 : 0.46, 0.056, 0.092, 0.018, SOFT, { nu: 10, nv: 2, nw: 2, round: 3, warp: ([u, v, w]) => [u, v - (v < 0 ? 0.02 * (w > 0 ? 0 : 1) : 0), w - 0.03 * smooth(0.1, 0.28, Math.abs(u) - (front ? 0 : 0.06))] });
      const topY = (u) => 0.955 + 0.028 + 0.02 * smooth(0, 0.3, u); block('cabin', m((u, v, w = 0) => [0.688 - v, topY(u) - 0.002 + w, 0.035 + Q + u]), front ? 0.27 : 0.24, 0.07, 0.014, 0.006, HIDE, { nu: 5, nv: 2, nw: 1, round: 2 }); stitches('cabin', (t) => [s * 0.662, topY(-0.1) + 0.0052, mix(-0.08, 0.15, t) + Q], [0, 1, 0], THREAD);
      const keys = m((u, v, w = 0) => { const z = (front ? 0.262 : 0.225) + Q + u; return [0.69 - v, topY(z - 0.14 - Q) - 0.001 + w, z]; });
      plate('cabin', keys, bent(rect(front ? 0.17 : 0.08, 0.062, 0.012), 0.03), GLOSS, { d: 0.005, b: 0.002 });
      const one = (u, v) => { block('cabin', m2(keys, u, v, 0.008), 0.026, 0.02, 0.008, 0.003, HARD, { nu: 1, nv: 1, nw: 1 }); };
      if (front && L) { for (const u of [-0.045, -0.008]) for (const v of [-0.013, 0.013]) one(u, v); for (const v of [-0.012, 0.012]) plate('cabin', m2(keys, 0.028, v, 0.005), rect(0.02, 0.016, 0.003), HARD, { d: 0.003, b: 0.001 }); lathe('cabin', m2(keys, 0.06, 0, 0.005), [[0.013, 0], [0.013, 0.003], [0.009, 0.005], [0.0085, 0.009], [0, 0.0095]], (b) => (b < 2 ? SATIN : HARD), { n: 20 }); } else one(0, 0);
      // The handle to pull it shut: silver, from the armrest up to the front.
      const F1 = front ? 0 : -0.985; tube('cabin', curve([[s * 0.668, 0.988, 0.372 + F1], [s * 0.668, 1.014, 0.43 + F1], [s * 0.682, 1.05, 0.48 + F1], [s * 0.706, 1.09, 0.515 + F1], [s * 0.726, 1.115, 0.535 + F1]]), [0.0085, 0.013], SATIN, { n: 16, around: 10, up: [-s, 0.2, 0], ends: true });
      // The lever that opens it, in its hollow.
      const open = D((front ? 0.6 : -0.42), 1.062, 0.738); frame('cabin', open, rect(0.125, 0.062, 0.022), rect(0.112, 0.05, 0.017), SATIN, { d: 0.008, b: 0.003, deep: 0.012, wall: DULL }); plate('cabin', m2(open, 0, 0, -0.012), rect(0.113, 0.051, 0.017), DULL, { d: 0.002, n: 1 });
      block('cabin', m2(open, 0.004, 0.002, 0.004), 0.088, 0.02, 0.007, 0.003, MAT.chrome, { nu: 3, nv: 1, nw: 1, warp: ([u, v, w]) => [u, v, w + 0.007 * smooth(0, -0.044, u)] });
      // The loudspeaker, the pocket.
      const sp = D(front ? 0.62 : -0.5, front ? 0.74 : 0.76, 0.7215); lathe('cabin', sp, [[0.085, -0.004], [0.084, 0.004], [0.079, 0.006], [0.075, 0.002]], HARD, { n: 32 }); for (let i = 0; i < 5; i++) lathe('cabin', sp, [[0.073 - i * 0.015, 0.0005], [0.0705 - i * 0.015, 0.0034], [0.066 - i * 0.015, 0.0034], [0.0625 - i * 0.015, 0.0005]], HARD, { n: 28 });
      const pocket = m((u, v, w = 0) => [0.7225 - w, 0.66 + v, (front ? 0.18 : -0.86) + u]); block('cabin', pocket, front ? 0.62 : 0.4, 0.17, 0.09, 0.03, SOFT, { nu: 4, nv: 3, nw: 1, round: 3, warp: ([u, v, w]) => [u, v, w * (0.75 + 1.2 * v) - 0.006] });
    }
    // The black corner before the window, with its small loudspeaker.
    plate('cabin', m((u, v, w = 0) => [0.735 - 0.31 * v - w, 1.262 + v, 0.72 + u]), corners([[0.12, -0.01], [0.09, 0.03], [-0.02, 0.105], [-0.05, 0.105], [-0.05, -0.01]], [0.01, 0.02, 0.01, 0.01, 0.01]), SOFT, { d: 0.012, b: 0.005 });
    lathe('cabin', m((u, v, w = 0) => [0.735 - 0.31 * (v + 0.036) - w - 0.012, 1.262 + v + 0.036, 0.718 + u]), [[0.024, 0], [0.0235, 0.003], [0.021, 0.004], [0.0195, 0.0015], [0, 0.003]], (b) => (b < 3 ? SATIN : HARD), { n: 24 });
  });
}
const m2 = (place, u0, v0, w0) => (u, v, w = 0) => place(u0 + u, v0 + v, w0 + w);

// ------------------------------------------------------------------ seats
function seats({ plate, pad, block, tube, stitches }) {
  for (const x of [0.38, -0.38]) {
    const C = (u, v, w = 0) => [x + u, 0.728 + v, -0.16 + w], B = on([x, 1.115, -0.52], { turn: Math.PI, lean: 0.36 });
    // Cushion: higher at its sides and at the front; brown where one sits.
    const cup = ([u, v, w]) => [u * (1 + 0.04 * smooth(-0.1, 0.25, w)), v + (v > 0 ? 0.034 * smooth(0.55, 0.95, Math.abs(u) / 0.255) + 0.03 * smooth(0, 0.27, w) - 0.012 : 0), w];
    block('cabin', C, 0.51, 0.15, 0.56, 0.045, BLACK, { nu: 8, nv: 1, nw: 6, round: 3, warp: cup });
    const seat = (u, v, w = 0) => { const q = cup([u, 0.075, v]); return [x + q[0], 0.728 + q[1] + w, -0.16 + v]; };
    pad('cabin', (u, v, w = 0) => seat(u, v + 0.005, w - 0.004), 0.155, 0.25, 0.011, HIDE, { p: 7, nu: 10, nv: 12 });
    for (const u of [-0.055, 0.055]) stitches('cabin', (t) => seat(u, mix(-0.23, 0.225, t), 0.0071), [0, 1, 0], THREAD, { pitch: 0.012 });
    // Back: narrower at the shoulders, held at the sides.
    const hug = ([u, v, w]) => [u * (1 - 0.2 * smooth(0.12, 0.34, v)), v, w + (w > 0 ? 0.045 * smooth(0.5, 0.95, Math.abs(u) / 0.25) * smooth(0.34, 0.1, v) + 0.012 * Math.cos(v * 5) : 0)], front = (u, v, w = 0) => { const q = hug([u, v, 0.06]); return B(q[0], q[1], q[2] + w); };
    block('cabin', B, 0.5, 0.68, 0.12, 0.045, BLACK, { nu: 8, nv: 8, nw: 1, round: 3, warp: hug }); pad('cabin', (u, v, w = 0) => front(u, v - 0.02, w - 0.004), 0.142, 0.27, 0.011, HIDE, { p: 7, nu: 10, nv: 12 });
    for (const u of [-0.05, 0.05]) stitches('cabin', (t) => front(u, mix(-0.27, 0.23, t), 0.0071), [0, 0, 1], THREAD, { pitch: 0.012 });
    plate('cabin', (u, v, w = 0) => B(-u, v, -0.056 - w), rect(0.4, 0.56, 0.06, 4), HARD, { d: 0.012, b: 0.006 }); block('cabin', (u, v, w = 0) => B(u, v - 0.12, -0.075 + w), 0.34, 0.24, 0.02, 0.008, SOFT, { nu: 1, nv: 1, nw: 1 });
    head(x, B, 0.44); for (const u of [-0.055, 0.055]) tube('cabin', (t) => B(u, mix(0.32, 0.4, t), 0), 0.0065, MAT.chrome, { n: 1, around: 8 });
    // What it stands on, and the levers at its side.
    block('cabin', (u, v, w = 0) => [x + u, 0.6 + v, -0.17 + w], 0.4, 0.13, 0.46, 0.01, HARD, { nu: 1, nv: 1, nw: 1, round: 1 }); block('cabin', (u, v, w = 0) => [x + Math.sign(x) * 0.262 + u, 0.7 + v, -0.2 + w], 0.024, 0.07, 0.42, 0.01, HARD, { nu: 1, nv: 1, nw: 1 });
  }
  function head(x, B, v) { block('cabin', (a, b, w = 0) => B(a, v + b, w + 0.01), 0.27, 0.17, 0.105, 0.04, BLACK, { nu: 4, nv: 3, nw: 1, round: 3, warp: ([u, q, w]) => [u * (1 - 0.8 * Math.max(0, q)), q, w + 0.02 * (u / 0.135) ** 2] }); pad('cabin', (a, b, w = 0) => B(a, v + b, w + 0.062 + 0.02 * (a / 0.135) ** 2), 0.085, 0.055, 0.008, HIDE, { nu: 6, nv: 4 }); }
  // The bench behind: two places and a half.
  const C = (u, v, w = 0) => [u, 0.755 + v, -1.03 + w], B = on([0, 1.15, -1.375], { turn: Math.PI, lean: 0.36 }), two = (u) => Math.max(0, Math.cos((Math.abs(u) - 0.36) * 5)), cup = ([u, v, w]) => [u, v + (v > 0 ? 0.02 - 0.03 * two(u) + 0.02 * smooth(0, 0.24, w) : 0), w], hug = ([u, v, w]) => [u, v, w + (w > 0 ? 0.025 - 0.035 * two(u) : 0)];
  block('cabin', C, 1.36, 0.16, 0.52, 0.045, BLACK, { nu: 18, nv: 1, nw: 4, round: 2, warp: cup }); block('cabin', B, 1.34, 0.66, 0.13, 0.045, BLACK, { nu: 18, nv: 5, nw: 1, round: 2, warp: hug });
  for (const x of [0.37, -0.37]) {
    pad('cabin', (u, v, w = 0) => { const q = cup([x + u, 0.08, v]); return [q[0], 0.755 + q[1] + w - 0.004, -1.03 + v]; }, 0.2, 0.22, 0.012, HIDE, { p: 7, nu: 8, nv: 8 }); pad('cabin', (u, v, w = 0) => { const q = hug([x + u, v - 0.02, 0.065]); return B(q[0], q[1], q[2] + w - 0.004); }, 0.2, 0.26, 0.012, HIDE, { p: 7, nu: 8, nv: 8 });
    head(x, (a, b, w) => B(x + a, b, w), 0.42);
  }
  block('cabin', (u, v, w = 0) => B(u, v - 0.02, w + 0.075), 0.22, 0.4, 0.03, 0.014, BLACK, { nu: 2, nv: 3, nw: 1 }); head(0, (a, b, w) => B(a * 0.85, b, w), 0.4);
  block('cabin', (u, v, w = 0) => [u, 0.62 + v, -1.03 + w], 1.3, 0.16, 0.46, 0.01, HARD, { nu: 1, nv: 1, nw: 1, round: 1 }); plate('cabin', (u, v, w = 0) => B(u, v, -0.066 - w), rect(1.3, 0.62, 0.03), CARPET, { d: 0.01 });
}

// ------------------------------------------------------------------ roof, pillars, what hangs from them
/** The lining of the roof over (x, z). */
const lining = (() => { const skin = curve([[1.684], [1.733], [1.754], [1.766], [1.772], [1.775], [1.777], [1.776], [1.774], [1.771], [1.764], [1.738], [1.69]]); return (x, z) => skin((0.35 - z) / 2.4)[0] - 0.03 * (Math.abs(x) / 0.5) ** 2.2 - mix(0.012, 0.062, smooth(0.3, -0.1, z)) * smooth(0.5, 0.605, Math.abs(x)) ** 1.6; })();
function shell({ sheet, plate, frame, block, tube }, both) {
  const P = 'shell', ahead = (x) => 0.36 - 0.12 * (x / 0.6) ** 4;
  sheet(P, 1, 1, (u, v) => { const x = mix(-0.606, 0.606, u), z = mix(ahead(x), -2.0, v); return [x, lining(x, z), z]; }, CLOTH, { face: MID, us: [0, 0.03, 0.06, 0.09, 0.14, 0.25, 0.375, 0.5, 0.625, 0.75, 0.86, 0.91, 0.94, 0.97, 1], vs: Array.from({ length: 19 }, (_, i) => i / 18) });
  both((m, s) => {
    // Front pillar: from the corner of the dash along the windscreen to the roof.
    const near = curve([[0.722, 1.215, 1.0], [0.694, 1.3, 0.905], [0.668, 1.4, 0.775], [0.638, 1.5, 0.64], [0.6, 1.6, 0.48], [0.572, 1.665, 0.36], [0.555, 1.69, 0.3]]), far = curve([[0.752, 1.215, 0.77], [0.735, 1.3, 0.695], [0.7, 1.4, 0.61], [0.662, 1.5, 0.5], [0.626, 1.6, 0.355], [0.604, 1.665, 0.24], [0.592, 1.7, 0.16]]);
    const A = (u, v, up = 0) => { const p = mix(near(v), far(v), u), h = Math.sin(Math.PI * u) ** 0.75 * 0.024 + up; return [s * (p[0] - h * 0.78), p[1] - h * 0.1, p[2] - h * 0.6]; };
    sheet(P, 9, 14, (u, v) => A(u, v), CLOTH, { face: [0, 1.2, -0.2] });
    // The black edge of the windscreen beside it.
    sheet(P, 1, 14, (u, v) => { const p = near(v); return [s * (p[0] + 0.004 - 0.034 * u), p[1] + 0.004 * u, p[2] + 0.004 + 0.012 * u]; }, GLOSS, { face: [0, 1.2, -0.2] });
    // A handle on it to pull oneself up.
    tube(P, curve([A(0.52, 0.2, -0.004), A(0.5, 0.23, 0.028), A(0.5, 0.3, 0.036), A(0.5, 0.45, 0.037), A(0.5, 0.58, 0.036), A(0.5, 0.65, 0.028), A(0.52, 0.68, -0.004)]), [0.0095, 0.0125], SOFT, { n: 24, around: 10, up: [-s, 0, -0.6] }); for (const v of [0.205, 0.675]) block(P, (a, b, w = 0) => { const p = A(0.5, v + b * 0.9, 0.004 + w); return [p[0], p[1], p[2] + a]; }, 0.034, 0.075, 0.016, 0.006, SOFT, { nu: 1, nv: 1, nw: 1 });
    // Middle pillar, with the belt; the one behind the rear door leans; the last one stands beside the rear window.
    const post = (part, f, y0, y1, mat, n = 8) => sheet(part, 8, n, (u, v) => { const y = mix(y0, y1, v), [a, b, x, h] = f(y), t = Math.sin(Math.PI * u) ** 0.6; return [s * (x - h * t), y, mix(a, b, u)]; }, mat, { face: [0, 1.2, -0.3] });
    const B = (y) => [mix(-0.11, -0.145, smooth(1.2, 1.7, y)), mix(-0.315, -0.27, smooth(1.2, 1.7, y)), y > 1.24 ? windowAt(y) - 0.008 : 0.752, y > 1.24 ? 0.028 : 0.03];
    post(P, B, 1.238, 1.705, CLOTH); post('cabin', B, 0.5, 1.245, SOFT, 5);
    const strap = curve([[s * 0.624, 1.512, -0.2], [s * 0.655, 1.42, -0.212], [s * 0.683, 1.3, -0.215], [s * 0.708, 1.1, -0.215], [s * 0.715, 0.8, -0.215], [s * 0.715, 0.6, -0.215]]); tube(P, strap, [0.0014, 0.024], STRAP, { n: 10, around: 6, up: [0, 0, 1], ends: false }); block(P, (u, v, w = 0) => [s * (0.63 - w), 1.505 + v, -0.2 + u], 0.075, 0.034, 0.014, 0.005, HARD, { nu: 1, nv: 1, nw: 1 });
    const C = (y) => { const t = smooth(1.28, 1.72, y); return [mix(-1.13, -0.84, t), mix(-1.31, -1.0, t), windowAt(y) - 0.006, 0.026]; }; post(P, C, 1.3, 1.705, CLOTH);
    const E = (y) => [mix(-1.84, -1.8, smooth(1.35, 1.7, y)), mix(-2.1, -1.92, smooth(1.35, 1.7, y)), windowAt(y) - 0.012, 0.05]; post(P, E, 1.3, 1.7, CLOTH);
    // The black frames of the doors round their windows.
    const pane = (y, z) => [s * (windowAt(y) + 0.004), y, z];
    for (const line of [[pane(1.25, 0.738), pane(1.32, 0.682), pane(1.4, 0.612), pane(1.5, 0.502), pane(1.6, 0.358), pane(1.66, 0.25), pane(1.697, 0.165), pane(1.702, 0), pane(1.702, -0.11), pane(1.66, -0.135), pane(1.5, -0.12), pane(1.35, -0.104), pane(1.25, -0.102)], [pane(1.26, -0.324), pane(1.4, -0.312), pane(1.55, -0.292), pane(1.68, -0.278), pane(1.702, -0.32), pane(1.702, -0.6), pane(1.7, -0.82), pane(1.62, -0.872), pane(1.5, -0.978), pane(1.4, -1.07), pane(1.3, -1.125)]]) tube(P, curve(line), [0.012, 0.007], HARD, { n: 30, around: 6, up: [-1 * s, 0, 0], ends: false });
    // Below the rear side window, and the inside of the tailgate.
    sheet(P, 6, 6, (u, v) => { const z = mix(-1.22, -2.1, u), y = mix(1.372, 0.78, v); return [s * (0.735 - 0.03 * smooth(1.2, 1.35, y)), y, z]; }, SOFT, { face: MID });
    // Handles over the doors.
    for (const z of s > 0 ? [-0.75] : [0.02, -0.75]) tube(P, curve([[s * 0.592, 1.69, z + 0.1], [s * 0.57, 1.668, z + 0.09], [s * 0.565, 1.662, z + 0.05], [s * 0.565, 1.662, z - 0.05], [s * 0.57, 1.668, z - 0.09], [s * 0.592, 1.69, z - 0.1]]), [0.0075, 0.01], CLOTH, { n: 14, around: 8, up: [0, 1, 0] });
    // Sun visor: a soft board under the roof.
    const x = s * 0.33, z = 0.262, V = on([x, lining(x, z) - 0.006, z], { lean: -Math.PI / 2 + 0.22 }); plate(P, V, rect(0.4, 0.15, 0.022, 4), CLOTH, { d: 0.016, b: 0.007, n: 3 }); frame(P, moved(V, 0, 0, 0.016), rect(0.16, 0.075, 0.008), rect(0.152, 0.067, 0.006), SOFT, { d: 0.0015, b: 0.0005 }); tube(P, (t) => V(mix(-0.17, 0.17, t), 0.071, 0.006), 0.006, SOFT, { n: 1, around: 8 });
  });
  sheet(P, 8, 5, (u, v) => { const x = mix(-0.735, 0.735, u), y = mix(1.36, 0.78, v); return [x, y, mix(-2.11, -2.17, v) + 0.03 * (x / 0.7) ** 4]; }, SOFT, { face: MID });
  sheet(P, 12, 1, (u, v) => { const x = mix(-0.535, 0.535, u); return [x, lining(x, ahead(x)) + 0.004 - 0.02 * v, ahead(x) - 0.004 + 0.034 * v]; }, GLOSS, { face: MID });
  // Lamps and buttons over the mirror.
  const O = on([0, lining(0, 0.2) - 0.002, 0.2], { lean: -Math.PI / 2 + 0.2 }); plate(P, O, rect(0.2, 0.15, 0.03, 5), SOFT, { d: 0.016, b: 0.007, n: 3 }); for (const u of [-0.052, 0.052]) { plate(P, moved(O, u, 0.018, 0.016), rect(0.062, 0.05, 0.012), MARK, { d: 0.002, b: 0.001 }); plate(P, moved(O, u, -0.032, 0.016), rect(0.05, 0.02, 0.005), HARD, { d: 0.003, b: 0.001 }); } plate(P, moved(O, 0, -0.032, 0.016), rect(0.03, 0.02, 0.005), WARN, { d: 0.003, b: 0.001 });
  // The mirror, on its foot at the glass.
  const M = on([0, 1.592, 0.4], { turn: 0.24, lean: -0.05 }); block(P, moved(M, 0, 0, -0.014), 0.252, 0.074, 0.034, 0.02, HARD, { nu: 3, nv: 1, nw: 1, round: 4 }); frame(P, moved(M, 0, 0, 0), rect(0.25, 0.072, 0.03, 6), rect(0.238, 0.062, 0.026, 6), GLOSS, { d: 0.0045, b: 0.002 });
  tube(P, curve([M(0, 0.01, -0.025), M(0, 0.03, -0.045), [0, 1.65, 0.455]]), [0.011, 0.008], HARD, { n: 6, around: 8 }); block(P, (u, v, w = 0) => [u, 1.657 + v, 0.448 - w], 0.075, 0.03, 0.05, 0.01, HARD, { nu: 1, nv: 1, nw: 1 });
}

// ------------------------------------------------------------------ floor and pedals
function floor({ sheet, plate, tube }, both) {
  sheet('cabin', 1, 1, (u, v) => { const x = mix(-0.76, 0.76, u), [z, y] = curve([[-1.5, 0.53], [-0.9, 0.527], [0, 0.522], [0.6, 0.522], [0.8, 0.535], [0.98, 0.62], [1.14, 0.82]])(v); return [x, y, z]; }, CARPET, { face: MID, us: [0, 0.25, 0.5, 0.75, 1], vs: Array.from({ length: 13 }, (_, i) => i / 12) });
  sheet('cabin', 4, 3, (u, v) => [mix(-0.73, 0.73, u), 0.785 - 0.005 * v, mix(-1.45, -2.16, v)], CARPET, { face: MID });
  both((m, s) => {
    sheet('cabin', 5, 3, (u, v) => [s * mix(0.742, 0.69, smooth(0.3, 1, v)), mix(0.8, 0.5, v), mix(0.72, 1.14, u)], CARPET, { face: MID });
    const mat = lying([s * 0.42, 0.524, 0.4]); plate('cabin', mat, rect(0.44, 0.62, 0.05), SOFT, { d: 0.008, b: 0.003 }); plate('cabin', moved(lying([s * 0.42, 0.529, -0.62]), 0, 0), rect(0.44, 0.38, 0.05), SOFT, { d: 0.008, b: 0.003 });
  });
  const pedal = (x, y, z, w, h, lean) => { const p = on([x, y, z], { lean }); plate('cabin', p, rect(w, h, 0.012), HARD, { d: 0.012, b: 0.004 }); for (let i = 0; i < 4; i++) plate('cabin', moved(p, 0, (i - 1.5) * h * 0.22, 0.012), rect(w * 0.8, 0.005, 0.002, 1), SATIN, { d: 0.002, b: 0.0006, n: 1 }); };
  pedal(0.39, 0.68, 0.86, 0.09, 0.06, 0.5); pedal(0.27, 0.65, 0.88, 0.055, 0.16, 0.6); pedal(0.6, 0.62, 0.9, 0.08, 0.22, 0.85); tube('cabin', (t) => mix([0.39, 0.7, 0.875], [0.39, 0.84, 0.99], t), 0.009, HARD, { n: 1 }); tube('cabin', (t) => mix([0.27, 0.72, 0.92], [0.27, 0.84, 1.0], t), 0.008, HARD, { n: 1 });
  // The column of the steering wheel in its shroud, and the two levers on it.
  const { at, tilt } = STEERING, W = on(at, { lean: tilt }), up = [0, 1, 0]; tube('cabin', (t) => W(0, mix(-0.004, 0.0, t), mix(-0.055, -0.36, t)), (t) => [mix(0.047, 0.056, t), mix(0.045, 0.062, t)], HARD, { n: 6, around: 20, up, square: 0.85 });
  for (const s of [1, -1]) { const q = curve([W(-s * 0.035, 0.028, -0.085), W(-s * 0.075, 0.034, -0.08), W(-s * 0.12, 0.042, -0.07), W(-s * 0.158, 0.05, -0.062)]); tube('cabin', q, (t) => [mix(0.006, 0.0095, smooth(0.3, 0.7, t)), mix(0.006, 0.0075, smooth(0.3, 0.7, t))], HARD, { n: 12, around: 10, up }); tube('cabin', (t) => q(0.72 + 0.05 * t), [0.0103, 0.0084], SATIN, { n: 1, around: 10, up, ends: false }); }
}
