// What is special about the Swift when it is made from its model (bakeCar.mjs).
import { MAT, OWN } from '../materials.mjs';
import { simplify, weld } from '../mesh.mjs';

/** Its own materials (`looks`, in this order): the light trims, the plastic between them, the grille. */
const TRIM = OWN, PANEL = OWN + 1, GRILLE = OWN + 2;
/** Paint on the door handles: only until `extra` has made them. */
const HANDLE = 99;
/** The dark cover of the instruments: `extra` moves it back, behind the game's own. */
const COVER = 98;
/** The switches on the left spoke of the steering wheel: `extra` makes the right ones from them. */
const SWITCHES = 97;
/** The clear covers of the lamps: moved inwards and black they close what is behind the lamps (`extra`). */
const COVERS = 96;
/** The middles of the wheels along the car, and their height. */
const AXLES = [1.133, -1.317], AXLE = 0.299;
/** The black lining of the wheel arches: how far from the axle it is, from ahead over the top to behind (every 15 degrees from -15 on), and how far out its edge. */
const ARCHES = [
  { z: AXLES[0], r: [0.363, 0.357, 0.357, 0.361, 0.367, 0.368, 0.366, 0.364, 0.366, 0.369, 0.367, 0.36, 0.357, 0.355, 0.361], x: [0.805, 0.834, 0.844, 0.851, 0.854, 0.858, 0.859, 0.86, 0.86, 0.86, 0.859, 0.853, 0.846, 0.82, 0.805] },
  { z: AXLES[1], r: [0.357, 0.346, 0.345, 0.348, 0.347, 0.343, 0.339, 0.336, 0.338, 0.342, 0.35, 0.353, 0.353, 0.356, 0.37], x: [0.84, 0.846, 0.845, 0.856, 0.861, 0.862, 0.862, 0.862, 0.861, 0.86, 0.861, 0.856, 0.844, 0.822, 0.777] },
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], middle = (v) => [0, 1, 2].map((j) => (v[0][j] + v[1][j] + v[2][j]) / 3);

/** Only what can be seen from somewhere outside: `list` without the triangles that `blockers` always hide. The others get their share of the count. `mid`, `R`: a ball round it all; `way`: only from this side. */
function seen(list, blockers, { mid = [0, 0.7, 0], R = 2.3, RES = 1100, count = 120, SLACK = 0.007, way = null } = {}) {
  const px = RES / (2 * R), keep = new Uint8Array(list.length), depth = new Float32Array(RES * RES);
  for (let i = 0; i < count; i++) {
    const y = 0.99 - (i / count) * 1.3, r = Math.sqrt(1 - y * y), a = i * 2.399963, d = [r * Math.cos(a), y, r * Math.sin(a)], u = [d[2] / r, 0, -d[0] / r], v = cross(d, u); if (way && dot(d, way) < 0.2) continue;
    const at = (q) => { const x = q[0] - mid[0], h = q[1] - mid[1], z = q[2] - mid[2]; return [(x * u[0] + h * u[1] + z * u[2] + R) * px, (x * v[0] + h * v[1] + z * v[2] + R) * px, x * d[0] + h * d[1] + z * d[2]]; };
    depth.fill(-9);
    for (const t of blockers) {
      const [ax, ay, az] = at(t.v[0]), [bx, by, bz] = at(t.v[1]), [cx, cy, cz] = at(t.v[2]), e = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(e) < 1e-6) continue;
      const y1 = Math.min(RES - 1, Math.max(ay, by, cy)), x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(RES - 1, Math.max(ax, bx, cx));
      for (let h = Math.max(0, Math.floor(Math.min(ay, by, cy))); h <= y1; h++) for (let x = x0; x <= x1; x++) {
        const gx = x + 0.5 - ax, gy = h + 0.5 - ay, w1 = (gx * (cy - ay) - gy * (cx - ax)) / e, w2 = ((bx - ax) * gy - (by - ay) * gx) / e; if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
        const z = az + w1 * (bz - az) + w2 * (cz - az); if (z > depth[h * RES + x]) depth[h * RES + x] = z;
      }
    }
    list.forEach((t, k) => {
      if (keep[k] || t.n.every((n) => dot(n, d) <= 0)) return;
      const c = middle(t.v);
      for (const q of [c, ...t.v.map((p) => p.map((x, j) => x * 0.85 + c[j] * 0.15))]) { const [x, h, z] = at(q); if (z + SLACK >= depth[Math.floor(h) * RES + Math.floor(x)]) { keep[k] = 1; return; } }
    });
  }
  return list.filter((_, k) => keep[k]);
}

/** The same things with about `count` triangles, moved by `error` metres at most: small parts may not use up what the paint needs at the simple levels. */
function fewer(list, count, error = 0.002, soft = 0.3) {
  const m = simplify(weld(list), count, soft, error), out = [], at = (l, i) => [l[i * 3], l[i * 3 + 1], l[i * 3 + 2]];
  for (let t = 0; t < m.i.length; t += 3) { const k = [m.i[t], m.i[t + 1], m.i[t + 2]]; out.push({ v: k.map((i) => at(m.p, i)), n: k.map((i) => at(m.n, i)), mat: m.mat[k[0]] }); }
  return out;
}

/**
 * The lines of light in the left lamps, as bands: pairs of points on their two edges (how far out, how high), seen from ahead and from behind. The model has thousands of triangles
 * for them, of which the simple levels keep the wrong ones; how deep they lie is still measured on the model.
 */
const LINES = {
  head: [[[0.757, 0.8005], [0.776, 0.801]], [[0.7415, 0.784], [0.7735, 0.775]], [[0.738, 0.75], [0.77, 0.755]], [[0.737, 0.724], [0.762, 0.724]], [[0.724, 0.7105], [0.752, 0.6985]], [[0.69, 0.7065], [0.7, 0.6885]], [[0.62, 0.699], [0.63, 0.68]], [[0.558, 0.6925], [0.548, 0.6765]]],
  tail: [[[0.752, 0.9185], [0.745, 0.935]], [[0.7, 0.9145], [0.7, 0.9395]], [[0.655, 0.908], [0.645, 0.941]], [[0.617, 0.902], [0.589, 0.9365]], [[0.607, 0.872], [0.572, 0.886]], [[0.595, 0.845], [0.559, 0.85]], [[0.5885, 0.823], [0.5445, 0.7905]], [[0.65, 0.822], [0.65, 0.7915]], [[0.71, 0.826], [0.71, 0.797]], [[0.768, 0.818], [0.772, 0.799]]],
};
/** One of them, on both sides of the car, 14 mm before the model's own (`from`), so that nothing behind it comes through. `dir`: 1 seen from ahead, -1 from behind. */
function line(from, bands, dir, mat) {
  const left = from.filter((t) => t.v[0][0] > 0), deep = (x, y) => {
    let best = -9, near = [9, 0];
    for (const { v: [a, b, c] } of left) {
      const e = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / e, w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / e;
      if (u >= 0 && w >= 0 && u + w <= 1) best = Math.max(best, dir * (a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]))); const d = Math.hypot(a[0] - x, a[1] - y); if (d < near[0] - 0.001 || (d < near[0] + 0.001 && dir * a[2] > near[1])) near = [d, dir * a[2]];
    }
    return dir * (best > -9 ? best : near[1]) + dir * 0.014;
  };
  const edge = bands.flatMap((p, i) => (i ? [0.25, 0.5, 0.75, 1] : [1]).map((k) => p.map((q, j) => { const o = bands[Math.max(0, i - 1)][j], x = o[0] + k * (q[0] - o[0]), y = o[1] + k * (q[1] - o[1]); return [x, y, deep(x, y)]; }))), n = [0.36, 0.1, dir * 0.93], out = [];
  for (let i = 0; i + 1 < edge.length; i++) for (const v of [[edge[i][0], edge[i][1], edge[i + 1][1]], [edge[i][0], edge[i + 1][1], edge[i + 1][0]]]) {
    if (dot(cross(sub(v[1], v[0]), sub(v[2], v[0])), n) < 0) v.reverse();
    out.push({ v, n: [n, n, n], mat }, { v: v.map(([x, y, z]) => [-x, y, z]).reverse(), n: [0, 1, 2].map(() => [-n[0], n[1], n[2]]), mat });
  }
  return out;
}

/** How a surface runs around a place: the mean normal of all of it within `near` metres, each piece by its size (collected in small cubes, or it takes minutes). */
function around(tris, near) {
  const small = new Map(), big = new Map(), id = (q, c) => (Math.floor(q[0] / c) + 500) * 1e6 + (Math.floor(q[1] / c) + 500) * 1e3 + Math.floor(q[2] / c) + 500, FINE = near / 3;
  for (const { v: [a, b, c], f, area } of tris) {
    const ab = sub(b, a), ac = sub(c, a), n = Math.min(80, Math.ceil(Math.max(Math.hypot(...ab), Math.hypot(...ac), Math.hypot(...sub(c, b))) / FINE)), w = area / (n * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 2 * (n - i) - 1; k++) {
      const o = k % 2 ? 0.67 : 0.33, s = (i + o) / n, t = ((k >> 1) + o) / n, p = [0, 1, 2].map((j) => a[j] + s * ab[j] + t * ac[j]), h = id(p, FINE); let g = small.get(h);
      if (!g) small.set(h, (g = [0, 0, 0, 0, 0, 0, 0])); for (let j = 0; j < 3; j++) { g[j] += p[j] * w; g[3 + j] += f[j] * w; } g[6] += w;
    }
  }
  for (const g of small.values()) { for (let j = 0; j < 3; j++) g[j] /= g[6]; const h = id(g, near); if (!big.has(h)) big.set(h, []); big.get(h).push(g); }
  return (p) => {
    const s = [0, 0, 0];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const g of big.get(id([p[0] + i * near, p[1] + j * near, p[2] + k * near], near)) ?? []) if (Math.hypot(g[0] - p[0], g[1] - p[1], g[2] - p[2]) < near) for (let l = 0; l < 3; l++) s[l] += g[3 + l];
    return Math.hypot(...s) > 1e-9 ? unit(s) : null;
  };
}

/**
 * The painted panels without their folded edges. Where two of them meet, the model has two folds with a gap between: thousands of small triangles, and what is left of them at the
 * simple levels throws spots of light on the paint. So the folds go and the panels end flat; what is under the gap: `under`.
 */
function panels(list) {
  const ids = new Map(), at = [], edges = new Map(), near = new Map(), tris = [], E = 1e7;
  for (const { v, n } of list) {
    const i = v.map((q) => { const k = q.map((x) => Math.round(x * 8000)).join(); let id = ids.get(k); if (id === undefined) { ids.set(k, (id = at.length)); at.push(q); } return id; }), f = cross(sub(v[1], v[0]), sub(v[2], v[0])), area = Math.hypot(...f) / 2;
    if (i[0] === i[1] || i[1] === i[2] || i[0] === i[2] || !area) continue;
    const q = { v, n, i, f: unit(f), area, fold: false }; tris.push(q);
    for (let k = 0; k < 3; k++) { const a = i[k], b = i[(k + 1) % 3], e = Math.min(a, b) * E + Math.max(a, b); if (!edges.has(e)) edges.set(e, []); edges.get(e).push(q); if (!near.has(a)) near.set(a, []); near.get(a).push(q); }
  }
  // From the open edges inwards: as long as it is steep against what is around, it is a fold.
  const whole = around(tris, 0.021), steep = (q) => (q.steep ??= dot(q.f, whole(middle(q.v)) ?? q.f) < 0.8), todo = [], fold = (q) => { if (!q.fold && steep(q)) { q.fold = true; todo.push(q); } };
  for (const l of edges.values()) if (l.length === 1) fold(l[0]);
  while (todo.length) for (const i of todo.pop().i) near.get(i).forEach(fold);
  const kept = tris.filter((q) => !q.fold), open = new Map(), mine = new Set();
  for (const [e, l] of edges) { const k = l.filter((q) => !q.fold); if (k.length === 1) { open.set(e, k[0]); mine.add(Math.floor(e / E)); mine.add(e % E); } }
  // Along the new edges the paint looks where the panel looks.
  const flat = new Map(), panel = around(kept, 0.021); for (const q of kept) if (q.i.some((i) => mine.has(i))) for (const i of q.i) if (!flat.has(i)) flat.set(i, panel(at[i]));
  const out = kept.map((q) => ({ v: q.v, mat: MAT.paint, n: q.n.map((n, k) => { const f = flat.get(q.i[k]); return f && dot(f, n) > 0.4 ? f : n; }) }));
  // The hollows behind the handles are softer than they are, more so toward their middle: at the simple levels a few corners are left of them, and shone.
  const wide = around(kept, 0.06), soft = ([x, y, z]) => (Math.abs(x) < 0.72 ? 0 : Math.max(...[[0.858, -0.17], [0.881, -1.07]].map(([h, l]) => Math.min(1, Math.max(0, (1 - Math.hypot((y - h) / 0.09, (z - l) / 0.19)) / 0.45)))));
  for (const t of out) t.n = t.n.map((n, k) => { const m = 0.7 * soft(t.v[k]); if (!m) return n; const o = wide(t.v[k]) ?? n; return unit(n.map((x, j) => (1 - m) * x + m * o[j])); });
  console.log(`paint: ${tris.length} triangles, ${tris.length - kept.length} of them folds`);
  return out;
}

/**
 * A dark sheet 6 cm under the paint (nearer, and it comes through at the simple levels), so that nobody looks through the gaps between the panels: they are the lines one sees on the car. Seen from one side at a time (`u`, `v`: the axes
 * across and up, `w`: toward the eye, `sign` its direction), on a grid of 4.5 cm. It is smooth, so the simple levels need only a few triangles for it.
 */
function under(paint, { u, v, w, sign, from, to }, mat) {
  const STEP = 0.045, nu = Math.round((to[0] - from[0]) / STEP), nv = Math.round((to[1] - from[1]) / STEP), hit = new Array((nu + 1) * (nv + 1)).fill(null), id = (i, k) => k * (nu + 1) + i, deep = (h) => sign * h.p[w], out = [];
  for (const t of paint) {
    const n = unit(cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0]))); if (n[w] * sign < 0.45) continue;
    const [p, q, r] = t.v.map((x) => [(x[u] - from[0]) / STEP, (x[v] - from[1]) / STEP]), e = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); if (Math.abs(e) < 1e-9) continue;
    for (let k = Math.max(0, Math.ceil(Math.min(p[1], q[1], r[1]))); k <= Math.min(nv, Math.max(p[1], q[1], r[1])); k++) for (let i = Math.max(0, Math.ceil(Math.min(p[0], q[0], r[0]))); i <= Math.min(nu, Math.max(p[0], q[0], r[0])); i++) {
      const g = ((i - p[0]) * (r[1] - p[1]) - (k - p[1]) * (r[0] - p[0])) / e, h = ((q[0] - p[0]) * (k - p[1]) - (q[1] - p[1]) * (i - p[0])) / e; if (g < 0 || h < 0 || g + h > 1) continue;
      const at = t.v[0].map((x, j) => x + g * (t.v[1][j] - x) + h * (t.v[2][j] - x)), was = hit[id(i, k)]; if (!was || sign * at[w] > deep(was)) hit[id(i, k)] = { p: at, n };
    }
  }
  // Over a gap: between what is on both sides of it.
  for (let turn = 0; turn < 2; turn++) { const old = hit.slice(), h = (i, k) => (i < 0 || k < 0 || i > nu || k > nv ? null : old[id(i, k)]); for (let k = 0; k <= nv; k++) for (let i = 0; i <= nu; i++) if (!old[id(i, k)]) for (const [x, y] of [[h(i - 1, k), h(i + 1, k)], [h(i, k - 1), h(i, k + 1)], [h(i - 1, k - 1), h(i + 1, k + 1)], [h(i - 1, k + 1), h(i + 1, k - 1)]]) if (x && y && Math.abs(deep(x) - deep(y)) < 0.06) { hit[id(i, k)] = { p: x.p.map((c, j) => (c + y.p[j]) / 2), n: unit(x.n.map((c, j) => c + y.n[j])) }; break; } }
  for (let k = 0; k < nv; k++) for (let i = 0; i < nu; i++) {
    const c = [hit[id(i, k)], hit[id(i + 1, k)], hit[id(i + 1, k + 1)], hit[id(i, k + 1)]]; if (c.some((h) => !h) || Math.max(...c.map(deep)) - Math.min(...c.map(deep)) > 0.07) continue;
    const q = c.map((h) => h.p.map((x, j) => (j === w ? x - 0.06 * sign : x)));
    for (const l of [[0, 1, 2], [0, 2, 3]]) { const o = dot(cross(sub(q[l[1]], q[l[0]]), sub(q[l[2]], q[l[0]])), c[0].n) < 0 ? [...l].reverse() : l; out.push({ v: o.map((j) => q[j]), n: o.map((j) => c[j].n), mat }); }
  }
  return out;
}

export default {
  licence: 'Changed from "2024 Suzuki Swift Hybrid Plus" by Ddiaz Design, CC BY-NC-SA 4.0; this file is under the same licence, not under the one of the game.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: { scale: 1, back: false, x: 0, y: 0.2409, z: -0.0869 },
  wheel: { at: [0.764, AXLE, AXLES[0]], radius: 0.299, width: 0.19, side: 1 },
  rim: 0.76,
  /** (Its top is further ahead than its lower end: with the other sign it would wobble when it turns.) */
  steering: { at: [0.33, 0.929, 0.289], tilt: 0.445, radius: 0.183 },
  /** (By hand: the reflectors in the bumper are red too, and far lower than the lamps.) */
  lamps: { head: { lo: [0.544, 0.673, 1.472], hi: [0.778, 0.803, 1.786] }, tail: { lo: [0.544, 0.79, -1.861], hi: [0.77, 0.943, -1.614] } },
  counts: { cabin: [59000, 21000, 5700, 1400], body: [44500, 13800, 6400, 1500], wheel: [4950, 1480, 390, 58] },
  looks: { trim: { color: 0x92928f, surface: [0.35, 0, 0, 0], metal: 0, rough: 0.5 }, panel: { color: 0x7f8081, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 }, grille: { color: 0x14171a, surface: [0.6, 0, 0, 0], metal: 0, rough: 0.35 } },
  sort({ m, o, c, n, box: s }) {
    const size = [0, 1, 2].map((k) => s.hi[k] - s.lo[k]), mid = [0, 1, 2].map((k) => (s.hi[k] + s.lo[k]) / 2), most = Math.max(...size), x = Math.abs(mid[0]);
    // Badges and lettering: nothing is missing under them. The same part of the file has the heads of the wheel bolts.
    if (/badge-accent/.test(o) || (/branding/.test(o) && !(x > 0.8 && most < 0.03))) return null;
    if (/^(rubber|Plate|inGlass|Reflection)$/.test(m)) return null; // (tyres are the game's)
    if (m === 'Glass.002') return 0.4 * n[0] * Math.sign(c[0]) + 0.92 * n[2] * Math.sign(c[2]) > 0.3 ? ['body', COVERS] : null; // (the lamps show what is in them without their covers)
    const axle = AXLES.find((z) => x > 0.66 && most < 0.46 && Math.hypot(mid[1] - AXLE, mid[2] - z) < 0.2);
    if (axle !== undefined) {
      if (mid[0] < 0 || axle !== AXLES[0]) return null;
      if (m === 'chrome') return ['wheel', MAT.rim];
      if (m === 'Ext_Plaastic') return most < 0.03 ? null : ['wheel', MAT.black]; // the dark sides of the spokes (not the valve)
      return null; // (barrel and disc are turned below: extra; a caliper of this colour would turn with the wheel)
    }
    if (m === 'Interior' && s.lo[2] > 0.515 && s.hi[2] < 0.57 && s.lo[1] > 0.87 && s.hi[1] < 1.04 && s.lo[0] > 0.15) return ['cabin', COVER];
    if (/^(Interior|interior-accent2?)$/.test(m)) {
      if (m === 'interior-accent' && most < 0.05 && Math.hypot(mid[0] - 0.33, mid[1] - 0.915) < 0.02) return null; // the badge on the steering wheel
      if (m === 'interior-accent' && most < 0.1 && Math.hypot(mid[0] - 0.33, mid[1] - 0.915) < 0.02) return ['steering', MAT.darkRim]; // the ring that was round it, dark: a white one alone looks like a badge again
      if (m === 'Interior' && size[0] > 0.07 && size[0] < 0.085 && size[1] < 0.04 && s.lo[1] > 0.9 && s.hi[1] < 0.95 && s.lo[2] > 0.26 && s.hi[2] < 0.32) return mid[0] > 0.33 ? ['steering', SWITCHES] : null; // (the right ones have 25 times the triangles of the left ones)
      const turns = Math.abs(mid[0] - 0.33) < 0.12 && s.lo[1] > 0.74 && s.hi[1] < 1.12 && s.lo[2] > 0.15 && s.hi[2] < 0.4, mat = m === 'interior-accent' ? TRIM : m === 'interior-accent2' ? PANEL : MAT.leather;
      // Roof and pillars: whole pieces, or of the big ones what is above the doors.
      const high = s.hi[1] > 1.2 && (s.lo[1] > 0.9 || c[1] > 1.02) && !(Math.abs(mid[0]) < 0.6 && s.lo[1] < 0.9 && size[0] < 1);
      return turns ? ['steering', mat] : high ? ['shell', mat] : ['cabin', mat];
    }
    if (m === 'Exterior') {
      if (most < 0.03 || (s.lo[2] > 1.4 && s.lo[1] > 0.66 && s.hi[1] < 0.81 && x > 0.6 && x < 0.7) || (s.lo[2] > 1.8 && size[0] < 0.02)) return null; // odd ends, and paint right under the lines of light
      const hollow = mid[2] < 0 && size[0] < 0.3 && s.lo[1] > 0.7 && s.hi[1] < 0.97 && x < 0.66 && most > 0.4; // behind a tail lamp
      if (x > 0.78 && most < 0.2 && s.lo[1] > 0.82 && s.hi[1] < 0.92 && s.lo[2] > -1.25) return ['body', HANDLE];
      return ['body', c[1] > 1.036 || s.lo[1] > 0.97 || hollow ? MAT.black : MAT.paint]; // (the frames of the windows are black)
    }
    if (m === 'Exterior.003') { const foot = Math.abs(c[0]) < 0.8 && c[2] > 0.41 && c[2] < 0.62 && s.lo[1] > 0.96 && most < 0.22; return foot ? [['body', MAT.black], ['cabin', MAT.trim]] : ['body', MAT.black]; } // (the foot of the door mirror: the driver sees it too)
    if (m === 'Exterior.004') return ['body', MAT.rim];
    if (m === 'exterior-roof') return ['body', MAT.black];
    if (m === 'Glass') { // One side of one pane: they are double.
      const out = n[0] * c[0] * 1.4 + n[1] * (c[1] - 0.8) + n[2] * (c[2] + 0.25), inner = x < 0.1 && ((size[0] > 1.19 && size[0] < 1.2) || (size[0] > 1.32 && size[0] < 1.33));
      return out < 0 || inner ? null : ['glass', c[2] > 0 && x < 0.1 ? MAT.screen : MAT.glass];
    }
    if (m === 'lights-beam') return most > 0.1 ? ['body', MAT.head] : null; // the line of light (not the bulb under it)
    if (m === 'Chrome_Light') return ['body', c[2] > 0 && s.lo[1] > 0.72 ? MAT.head : MAT.chrome]; // the lens of the headlamp, and mirrors
    if (m === 'Red_Emis') return ['body', s.lo[1] > 0.7 ? MAT.led : MAT.tail]; // lines of light and the third brake light; reflectors and fog lamp
    if (m === 'mirrored-glass') return ['body', MAT.chrome];
    if (m === 'dark-chrome') return ['body', MAT.darkRim];
    if (/grill/.test(o)) return ['body', GRILLE];
    if (m === 'Ext_Plaastic' || m === 'Lpas_Light') {
      if (s.lo[1] > 0.98 && s.lo[2] > 0.9 && s.hi[1] < 1.08) return null; // the wipers in front: the game has its own
      if (x > 0.6 && s.lo[1] < 0.2) return AXLES.some((z) => Math.abs(c[2] - z) < 0.4) ? null : ['body', MAT.trim]; // (the wheel arches are lined below, smooth and closed: extra)
      return ['body', size[0] > 1 && s.lo[1] > 0.9 ? MAT.trim : MAT.black];
    }
    return ['body', MAT.trim];
  },
  extra({ bins, add }) {
    for (const t of bins.cabin) if (t.mat === COVER) { t.mat = MAT.black; t.v = t.v.map(([x, y, z]) => [x, y, z + 0.05]); }
    const covers = bins.body.filter((t) => t.mat === COVERS); bins.body = bins.body.filter((t) => t.mat !== COVERS);
    bins.steering = bins.steering.flatMap((t) => (t.mat !== SWITCHES ? [t] : [{ ...t, mat: MAT.leather }, { mat: MAT.leather, v: t.v.map(([x, y, z]) => [0.66 - x, y, z]).reverse(), n: t.n.map(([x, y, z]) => [-x, y, z]).reverse() }]));
    const before = bins.body.length; bins.body = seen(bins.body, [...bins.body, ...bins.cabin, ...bins.shell]); console.log(`body: ${before - bins.body.length} of ${before} never seen`);
    const of = (mat) => bins.body.filter((t) => t.mat === mat), handles = fewer(of(HANDLE), 1100, 0.0008).map((t) => ({ ...t, mat: MAT.paint })), rest = [...bins.body.filter((t) => t.mat !== MAT.paint && t.mat !== HANDLE), ...handles];
    const paint = panels(of(MAT.paint)), dark = [
      ...[1, -1].flatMap((sign) => under(paint, { u: 2, v: 1, w: 0, sign, from: [-1.9, 0.2], to: [1.9, 1.04] }, MAT.trim)), ...[1, -1].flatMap((sign) => under(paint, { u: 0, v: 1, w: 2, sign, from: [-0.86, 0.2], to: [0.86, 1.04] }, MAT.trim)),
      ...under(paint, { u: 0, v: 2, w: 1, sign: 1, from: [-0.86, -1.94], to: [0.86, 1.94] }, MAT.trim)], sheet = fewer(dark, 500, 0.009, 0.02);
    console.log(`under the paint: ${dark.length}, made ${sheet.length}`); bins.body = [...rest, ...paint, ...sheet];
    // What is small or behind something else gets fewer triangles from the start.
    const some = (part, test, count, error, soft) => { const t = [], rest = []; for (const q of bins[part]) (test(q.mat, middle(q.v)) ? t : rest).push(q); bins[part] = [...rest, ...fewer(t, count, error, soft)]; }, lamp = (c) => Math.abs(c[0]) > 0.46 && ((c[1] > 0.57 && c[1] < 0.87 && c[2] > 1.3) || (c[1] > 0.71 && c[1] < 0.97 && c[2] < -1.55));
    const lens = (c) => Math.abs(c[0]) > 0.655 && Math.abs(c[0]) < 0.72 && c[2] < 1.557, light = (m, c) => (m === MAT.led && c[1] < 1) || (m === MAT.head && !lens(c)), lines = bins.body.filter((t) => light(t.mat, middle(t.v)));
    bins.body = [...bins.body.filter((t) => !lines.includes(t)), ...line(lines.filter((t) => t.mat === MAT.head), LINES.head, 1, MAT.head), ...line(lines.filter((t) => t.mat === MAT.led), LINES.tail, -1, MAT.led)];
    some('body', (m, c) => m === MAT.led && c[1] > 1, 60, 0.002, 0.05); some('body', (m) => m === MAT.tail, 130); some('body', (m, c) => m === MAT.head && lens(c), 160, 0.003, 0.05);
    some('body', (m, c) => m === MAT.chrome && lamp(c), 500, 0.005, 0.1); some('body', (m, c) => m === MAT.black && lamp(c), 1500, 0.003, 0.15);
    // Behind the lamps: 45 mm in, deeper where the lens of the headlamp stands, and a little wider than the lamp, under the paint.
    const deep = (y, z) => (z < 0 ? 0.055 : 0.045 + 0.06 * Math.min(1, Math.max(0, (y - 0.7) / 0.04)));
    const back = covers.map((t) => { const side = Math.sign(t.v[0][0]), end = Math.sign(t.v[0][2]), n = [side * 0.4, 0, end * 0.92], [x0, y0] = end > 0 ? [0.66, 0.745] : [0.64, 0.84]; return { mat: MAT.black, n: [n, n, n], v: t.v.map(([x, y, z]) => [side * (x0 + 1.07 * (side * x - x0)) - deep(y, z) * n[0], y0 + 1.07 * (y - y0), z - deep(y, z) * n[2]]) }; });
    bins.body.push(...fewer(back, 240, 0.004, 0.02));
    some('body', (m) => m === GRILLE, 7000);
    // The hub and the spokes of the steering wheel: nobody sees them from ahead, past the dash. (The rim one does.)
    const { at: hub, tilt } = this.steering, axis = [0, Math.sin(tilt), -Math.cos(tilt)], rimmed = (t) => { const d = sub(middle(t.v), hub), k = dot(d, axis); return Math.hypot(...d.map((x, j) => x - k * axis[j])) > 0.15; };
    const wheel = bins.steering, inner = seen(wheel.filter((t) => !rimmed(t)), wheel, { mid: hub, R: 0.25, RES: 500, count: 160, SLACK: 0.002, way: axis }); bins.steering = [...wheel.filter(rimmed), ...inner]; console.log(`steering wheel: ${wheel.length - bins.steering.length} of ${wheel.length} never seen`);
    const rim = bins.wheel.length; bins.wheel = seen(bins.wheel, bins.wheel, { mid: [0.764, AXLE, AXLES[0]], R: 0.28, RES: 500, count: 160, SLACK: 0.002, way: [1, 0, 0] }); console.log(`wheel: ${rim - bins.wheel.length} of ${rim} never seen`);
    // Barrel, brake disc and what is behind them: [how far out, radius] from one edge to the other, turned round the axle.
    const lathe = (mat, a, b, steps = 24) => add('wheel', steps, 1, (u, v) => { const [x, r] = v ? b : a, w = u * 2 * Math.PI; return [x, AXLE + Math.sin(w) * r, AXLES[0] + Math.cos(w) * r]; }, mat, true);
    lathe(MAT.black, [0.842, 0.229], [0.842, 0.1915]); lathe(MAT.darkRim, [0.842, 0.1915], [0.785, 0.182]); lathe(MAT.darkRim, [0.785, 0.182], [0.69, 0.1915]); lathe(MAT.trim, [0.69, 0.1915], [0.69, 0.05]);
    lathe(MAT.disc, [0.784, 0.126], [0.784, 0.074]); lathe(MAT.darkRim, [0.784, 0.074], [0.804, 0.074]); lathe(MAT.darkRim, [0.804, 0.074], [0.804, 0.02]);
    for (const { z, r, x } of ARCHES) for (const side of [1, -1]) {
      const at = (l, u) => { const k = Math.min(13, Math.floor(u * 14)); return l[k] + (u * 14 - k) * (l[k + 1] - l[k]); }, on = (u, far, out) => { const a = ((-18 + u * 216) * Math.PI) / 180; return [side * out, AXLE + Math.sin(a) * far, z + Math.cos(a) * far]; };
      add('body', 14, 1, (u, v) => (v ? on(u, at(r, u), 0.63) : on(u, at(r, u) + 0.03, at(x, u) - 0.028)), MAT.trim, side > 0);
      add('body', 14, 1, (u, v) => on(u, v ? 0.31 : at(r, u), 0.63), MAT.trim, side > 0);
    }
  },
};
