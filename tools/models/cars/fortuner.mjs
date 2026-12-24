// What is special about the Fortuner when it is made from its model (bakeCar.mjs). The model is all outside: what one sits in
// is made by hand, in fortunerInside.mjs.
import { MAT, OWN } from '../materials.mjs';
import { simplify, weld } from '../mesh.mjs';
import { cover, inside, kit, LOOKS, STEERING } from './fortunerInside.mjs';

/** Materials of its own, those of the inside after them. */
const SILVER = OWN, SPOKE = OWN + 1, RED = OWN + 2, MILK = OWN + 3, RAIL = OWN + 4, INNER = OWN + 5, CLAD = OWN + 6;
const looks = {
  silver: { color: 0xb4b8bd, surface: [0.3, 0, 0, 0], metal: 0.55, rough: 0.42 }, // the plate under the nose
  spoke: { color: 0x6b7074, surface: [0.35, 0, 0, 0], metal: 0.8, rough: 0.4 }, // the darker half of the rims
  red: { color: 0xa00f0c, surface: [0.95, 0, 0.6, 0], metal: 0, rough: 0.16 }, // the red glass of the tail lamps
  milk: { color: 0x8d9398, surface: [0.95, 0, 0, 0], metal: 0.35, rough: 0.2 }, // the clear band in them
  rail: { color: 0x4a4e52, surface: [0.35, 0, 0, 0], metal: 0.7, rough: 0.4 }, // on the roof
  inner: { color: 0x0b0c0e, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 }, // frames behind the glass: they must not shine through it
  clad: { color: 0x1a1c1e, surface: [0.18, 0, 0, 0], metal: 0, rough: 0.6 }, // grilles, arches, steps: lighter than the common black plastic, or nobody sees their pattern
  ...LOOKS,
};

const NAME = /2020_Toyota_Fortuner_Legender_/;
/** The box round a piece: is it this one? (left out: any) */
const within = (b, x0, x1, y0, y1, z0, z1) => b.lo[0] >= x0 && b.hi[0] <= x1 && b.lo[1] >= y0 && b.hi[1] <= y1 && b.lo[2] >= z0 && b.hi[2] <= z1;
/** Badges, lettering (also on the sills under the doors), the caps of the wheels, the block for a number plate. */
const named = (s, b) => s === 'pPlane13SG' || within(b, -0.13, 0.13, 0.86, 1.05, 2.17, 2.34) || within(b, -0.08, 0.08, 1.22, 1.33, -2.33, -2.27) || within(b, -0.35, 0.35, 1.18, 1.22, -2.36, -2.305)
  || within(b, 0.68, 0.84, 0.48, 0.56, -0.76, 0.73) || within(b, -0.84, -0.68, 0.48, 0.56, -0.76, 0.73) || within(b, 0.4, 0.65, 1.0, 1.04, -2.3, -2.2) || within(b, -0.17, 0.17, 0.54, 0.65, 2.27, 2.42) || ((b.lo[0] > 0.86 || b.hi[0] < -0.86) && b.hi[1] - b.lo[1] < 0.07 && b.lo[1] > 0.33 && b.hi[1] < 0.43);

const seen = new Set();
export default {
  licence: 'Changed from "2020 Toyota Fortuner Legender" by David_Holiday, CC BY 4.0.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: { scale: 0.0258, back: false, x: -1.062, y: 0, z: 2.3909 },
  wheel: { at: [0.753, 0.383, 1.357], radius: 0.383, width: 0.266, side: 1 },
  rim: 0.735,
  steering: STEERING,
  // Only the lamps themselves: strips and reflectors low in the bumpers would pull the light down to them.
  lamps: { head: { lo: [0.46, 0.96, 1.74], hi: [0.78, 1.08, 2.14] }, tail: { lo: [0.33, 1.13, -2.31], hi: [0.8, 1.28, -1.82] } },
  counts: { glass: [850, 850, 850, 850], wheel: [4600, 1500, 400, 60], cabin: [60000, 21500, 5100, 1250], shell: [8000, 3500, 850, 230] },
  looks,
  sort({ m, c, n, box: b }) {
    const s = m.replace(NAME, ''), side = Math.abs(c[0]);
    if (/^edge_color|^material$|lambert9SG|frontDoor_L_008|polySurface2921/.test(m)) return null; // (lines, tyres, a seal that is there on one side only, wires of the heater)
    if (named(s, b)) return null;
    // Everything is there twice, once for each side; what is there more often would flicker.
    const key = `${c.map((x) => Math.round(x * 3000))},${n.map((x) => Math.round(x * 2))}`; if (seen.has(key)) return null; seen.add(key);
    const w = Math.min(Math.hypot(c[1] - 0.383, c[2] - 1.357), Math.hypot(c[1] - 0.383, c[2] + 1.365));
    if (side > 0.6 && w < 0.3 && !/light_rear|parts31/.test(s)) {
      if (c[0] < 0 || c[2] < 0 || (s === 'camera1SG' && b.hi[0] < 0.79)) return null;
      return ['wheel', /max5|reflector/.test(s) ? MAT.rim : /group43/.test(s) ? SPOKE : /brakedisk/.test(s) ? (c[0] > 0.8 ? MAT.rim : MAT.disc) : MAT.darkRim];
    }
    if (side > 0.7 && w < 0.24 && /light_rear/.test(s)) return null; // (the callipers: nobody sees them behind these rims)
    const front = c[2] > 1.4;
    switch (s) {
      case 'parts10SG': return n[0] * c[0] + n[1] * (c[1] - 1.2) + n[2] * (c[2] + 0.5) < 0 ? null : ['glass', b.hi[0] - b.lo[0] > 1.4 && b.hi[2] > 1 ? MAT.screen : MAT.glass];
      case 'display30SG': return b.hi[0] - b.lo[0] > 0.3 && front ? (n[2] + n[1] + Math.sign(c[0]) * n[0] > 0 ? ['glass', MAT.glass] : null) : ['body', MAT.lens];
      case 'parts16SG': return ['body', MAT.paint];
      case 'tailgate_window_rear9SG': case 'window_compactor_frontSG': return ['body', MAT.black];
      case 'air_part9SG': return ['body', c[2] > 0 ? MAT.trim : INNER];
      case 'lambert10SG': return ['body', INNER];
      case 'polySurface3216SG': return ['body', c[1] > 0.9 ? RED : MAT.tail]; // (low in the bumper: only reflectors)
      case 'gage_panel_light_front_button1SG': return ['body', MILK];
      case 'Llight_BT3SG': case 'Color_M03': return ['body', front ? MAT.head : MAT.led];
      case 'Side_mirror9SG': return ['body', MILK];
      case 'Side_mirror12SG': return null;
      case 'Rearview_Mirror_part3SG': return ['body', MAT.chrome];
      case 'frontDoor_L_010_GEOSG': return ['body', SILVER];
      case 'polySurface633SG': return ['body', RAIL];
      case 'gage_panel_light_front_reflectorSG': case 'Wheel_front_L_brakediskSG': return ['body', MAT.chrome];
      case 'gage_panel_light_front_cover_partSG': return ['body', MAT.black];
      case 'body_parts3SG': return ['body', c[1] > 0.85 ? MAT.black : CLAD];
      case 'camera1SG': return ['body', c[1] > 1.2 ? MAT.trim : CLAD];
      default: return ['body', MAT.trim];
    }
  },
  extra({ bins }) {
    // Where the badges were: a smooth shield in a ring, all of one piece, and plain caps on the wheels.
    const across = [[0, 0.012], [0.3, 0.011], [0.6, 0.007], [0.88, 0.001], [0.92, 0.0065], [0.97, 0.0065], [1, 0], [1.01, -0.03], [1.01, -0.1]];
    cover(bins, 'body', MAT.black, 32, 8, (a, r) => { const i = Math.min(7, Math.floor(r * 8)), f = r * 8 - i, [w, d] = across[i].map((x, k) => x + (across[i + 1][k] - x) * f), y = 0.955 + 0.084 * w * Math.sin(a); return [0.114 * w * Math.cos(a), y, 2.3 + d - 0.14 * (y - 0.955)]; }, [0, 0.955, 2.2]);
    cover(bins, 'wheel', SPOKE, 24, 4, (a, r) => [0.8685 + 0.004 * (1 - r * r), 0.383 + 0.036 * r * Math.cos(a), 1.357 + 0.036 * r * Math.sin(a)], [0.6, 0.383, 1.357]);
    // Behind the two grilles it is dark, not open to the road.
    const { sheet } = kit(bins);
    for (const [wide, y0, y1, z] of [[0.46, 0.9, 1.06, 2.165], [0.52, 0.56, 0.86, 2.195]]) sheet('body', 8, 1, (u, v) => { const x = (2 * u - 1) * wide; return [x, y0 + (y1 - y0) * v, z - 0.28 * x * x]; }, MAT.trim, { face: [0, 1, 4] });
    // (Points that share their normal also let the tool take triangles away without tearing holes.) Each window is made simple by itself and then kept as it is: all together, whole ones vanished on Low.
    bins.body = even(even(bins.body, (m) => m === MAT.paint || m === MAT.black, 4), (m) => m !== MAT.paint && m !== MAT.black, 1);
    bins.glass = pieces(even(bins.glass, () => true, 2)).flatMap((pane) => curved(fewer(pane, pane[0].mat === MAT.screen ? 110 : 74), pane));
    bins.wheel = even(bins.wheel, () => true, 0);
    inside({ bins });
    // What nobody can see from outside only costs points. (DRAFT=1: quicker, to try things inside.)
    if (process.env.DRAFT) return;
    bins.body = visible(bins.body, [...bins.cabin, ...bins.shell].filter(large), AROUND, [0, 0.9, 0], 2.75);
    // Between the tailgate and the rear corners there is a gap one looks right through once there are few triangles: paint close behind it.
    const skin = bins.body, sheetOf = kit(bins).sheet;
    for (const s of [1, -1]) {
      const at = new Map(), rear = (x, y) => { const key = `${x.toFixed(4)},${y.toFixed(4)}`; if (!at.has(key)) at.set(key, first(skin, x, y)); return at.get(key); };
      sheetOf('body', 5, 8, (u, v) => { const i = Math.min(4, Math.floor(u * 5)), j = Math.min(7, Math.floor(v * 8)), fu = u * 5 - i, fv = v * 8 - j, x = (k) => s * (0.6 + 0.18 * (k / 5)), y = (k) => 0.72 + 0.48 * (k / 8), z = (a, b) => rear(x(a), y(b)); return [s * (0.6 + 0.18 * u), 0.72 + 0.48 * v, (z(i, j) * (1 - fu) + z(i + 1, j) * fu) * (1 - fv) + (z(i, j + 1) * (1 - fu) + z(i + 1, j + 1) * fu) * fv + 0.018]; }, (u, v) => (v > 0.875 ? MAT.black : MAT.paint), { face: [s * 0.7, 1, -5] }); // (black behind the lamp)
    }
    bins.wheel = visible(bins.wheel, [], BESIDE, [0.75, 0.383, 1.357], 0.42, 900, 0.05);
  },
};

/**
 * The same triangles with calmer normals: the panels are of few, long triangles, and what shines shows every step in them. Each point takes the
 * mean of its triangles, then a little of its neighbours; edges sharper than 24 degrees stay.
 */
function even(tris, of, rounds) {
  const own = tris.filter((t) => of(t.mat)), rest = tris.filter((t) => !of(t.mat)), at = new Map(), corners = [], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], near = Math.cos((24 * Math.PI) / 180);
  // One point for each place and direction.
  const points = [];
  for (const t of own) corners.push(t.v.map((v, k) => {
    const key = v.map((x) => Math.round(x * 3000)).join(); let l = at.get(key); if (!l) at.set(key, (l = []));
    let p = l.find((q) => q.mat === t.mat && dot(q.first, t.n[k]) > near); if (!p) { p = { first: t.n[k], mat: t.mat, sum: [0, 0, 0], by: new Map(), v }; l.push(p); points.push(p); }
    const a = t.v[(k + 1) % 3].map((x, j) => x - v[j]), b = t.v[(k + 2) % 3].map((x, j) => x - v[j]), f = unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]), wide = Math.acos(Math.min(1, Math.max(-1, dot(unit(a), unit(b)))));
    if (dot(f, t.n[k]) > 0.3) for (let j = 0; j < 3; j++) p.sum[j] += f[j] * wide;
    return p;
  }));
  for (const p of points) p.n = Math.hypot(...p.sum) > 1e-6 ? unit(p.sum) : p.first;
  for (const c of corners) for (let k = 0; k < 3; k++) for (const o of [c[(k + 1) % 3], c[(k + 2) % 3]]) if (o !== c[k]) c[k].by.set(o, 1 / (0.01 + Math.hypot(...o.v.map((x, j) => x - c[k].v[j]))));
  for (let r = 0; r < rounds; r++) {
    for (const p of points) { const s = [0, 0, 0]; let w = 0; for (const [o, k] of p.by) if (dot(o.n, p.n) > near) { for (let j = 0; j < 3; j++) s[j] += o.n[j] * k; w += k; } p.next = w > 0 ? unit(p.n.map((x, j) => x * 0.5 + (s[j] / w) * 0.5)) : p.n; }
    for (const p of points) p.n = p.next;
  }
  return [...rest, ...own.map((t, i) => ({ ...t, n: corners[i].map((p) => p.n) }))];
}

/** Where one meets the car at (x, y), coming from behind: the first of the triangles there. */
function first(tris, x, y) {
  let z = -2.1;
  for (const { v: [a, b, c] } of tris) {
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1e-9) continue;
    const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d; if (u < 0 || w < 0 || u + w > 1) continue;
    z = Math.min(z, a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]));
  }
  return z;
}
/** What hangs together, each for itself. */
function pieces(tris) {
  const at = new Map(), up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, of = tris.map((t) => { const k = t.v.map((v) => { const key = v.map((x) => Math.round(x * 2000)).join(); let i = at.get(key); if (i === undefined) { at.set(key, (i = up.length)); up.push(i); } return i; }); up[root(k[1])] = root(k[0]); up[root(k[2])] = root(k[0]); return k[0]; }), out = new Map();
  tris.forEach((t, i) => { const r = root(of[i]); if (!out.has(r)) out.set(r, []); out.get(r).push(t); });
  return [...out.values()];
}
/** One piece in about `count` triangles, its edge within 3 mm. */
function fewer(tris, count) {
  const m = simplify(weld(tris), count, 0.3, 0.003), three = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
  return Array.from({ length: m.i.length / 3 }, (_, t) => { const k = [m.i[t * 3], m.i[t * 3 + 1], m.i[t * 3 + 2]]; return { v: k.map((i) => three(m.p, i)), n: k.map((i) => three(m.n, i)), mat: m.mat[k[0]] }; });
}

/** A window with the normals of one smooth bent sheet laid through all points of `whole`: glass shows every step. */
function curved(tris, whole) {
  const sum = [0, 1, 2].map((k) => whole.reduce((s, t) => s + t.n[0][k], 0)), k = sum.map(Math.abs).indexOf(Math.max(...sum.map(Math.abs))), a = (k + 1) % 3, b = (k + 2) % 3, all = whole.flatMap((t) => t.v), mid = [a, b].map((j) => all.reduce((s, v) => s + v[j], 0) / all.length);
  // Height along k over the two others, with squares and cubes: least squares.
  const terms = (v) => { const x = v[a] - mid[0], y = v[b] - mid[1]; return [1, x, y, x * x, x * y, y * y, x * x * x, x * x * y, x * y * y, y * y * y]; }, n = 10, m = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (const v of all) { const t = terms(v); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) m[i][j] += t[i] * t[j]; m[i][n] += t[i] * v[k]; } }
  for (let i = 0; i < n; i++) m[i][i] += 1e-9;
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r; [m[i], m[p]] = [m[p], m[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let j = i; j <= n; j++) m[r][j] -= f * m[i][j]; } }
  const c = m.map((r, i) => r[n] / r[i]), sign = Math.sign(sum[k]);
  return tris.map((t) => ({ ...t, n: t.v.map((v) => {
    const x = v[a] - mid[0], y = v[b] - mid[1], q = [0, 0, 0]; q[k] = sign; q[a] = -sign * (c[1] + 2 * c[3] * x + c[4] * y + 3 * c[6] * x * x + 2 * c[7] * x * y + c[8] * y * y); q[b] = -sign * (c[2] + c[4] * x + 2 * c[5] * y + c[7] * x * x + 2 * c[8] * x * y + 3 * c[9] * y * y);
    const l = Math.hypot(...q); return q.map((z) => z / l);
  }) }));
}

/** Big enough to hide something: half a square centimetre. */
const large = ({ v: [a, b, c] }) => { const p = b.map((x, k) => x - a[k]), q = c.map((x, k) => x - a[k]); return Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]) > 1e-4; };
/** Directions to look from: all round, a little from below. */
const AROUND = Array.from({ length: 84 }, (_, k) => { const y = 1 - ((k + 0.5) / 84) * 1.7, r = Math.sqrt(1 - y * y), a = k * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });
/** On the outside of a wheel (+X). */
const BESIDE = Array.from({ length: 60 }, (_, k) => { const x = 1 - ((k + 0.5) / 60) * 0.92, r = Math.sqrt(1 - x * x), a = k * 2.399963; return [x, r * Math.cos(a), r * Math.sin(a)]; });
/**
 * Those of the triangles that can be seen from these directions, past the others and `more`, at least a little of the time they face us. The model is
 * made to be seen from both sides: what turns its back to us and still is what one sees there comes in turned round.
 * `mid`, `R`: a ball round all of it; `size`: points across the pictures it is looked up in.
 */
function visible(tris, more, dirs, mid, R, size = 1500, least = 0.025) {
  const all = [...tris, ...more], own = tris.length, px = size / (2 * R), depth = new Float32Array(size * size), id = new Int32Array(size * size), seen = [new Float64Array(own), new Float64Array(own)], could = [new Float64Array(own), new Float64Array(own)], f = [0, 0, 0], small = [];
  for (const d of dirs) {
    const l = Math.hypot(d[0], d[2]) || 1, u = Math.hypot(d[0], d[2]) < 1e-6 ? [1, 0, 0] : [d[2] / l, 0, -d[0] / l], v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const to = (p, w) => (p[0] - mid[0]) * w[0] + (p[1] - mid[1]) * w[1] + (p[2] - mid[2]) * w[2];
    depth.fill(-1e9); id.fill(-1); small.length = 0;
    // (First those that face us: of two in the same place the one that is drawn wins.)
    for (const back of [0, 1]) for (let t = 0; t < all.length; t++) {
      const [A, B, C] = all[t].v; for (let j = 0; j < 3; j++) { const p = (j + 1) % 3, q = (j + 2) % 3; f[j] = (B[p] - A[p]) * (C[q] - A[q]) - (B[q] - A[q]) * (C[p] - A[p]); }
      if ((f[0] * d[0] + f[1] * d[1] + f[2] * d[2] > 0) === (back === 1)) continue;
      const ax = (to(A, u) + R) * px, ay = (to(A, v) + R) * px, bx = (to(B, u) + R) * px - ax, by = (to(B, v) + R) * px - ay, cx = (to(C, u) + R) * px - ax, cy = (to(C, v) + R) * px - ay, area = bx * cy - by * cx, big = Math.abs(area) / 2;
      if (big < 1e-7) continue;
      if (t < own) { could[back][t] += big; if (big < 3) small.push(t, back, big); }
      const da = to(A, d) - (back ? 3e-4 : 0), db = to(B, d) - to(A, d), dc = to(C, d) - to(A, d), x0 = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx) - 0.5)), x1 = Math.min(size - 1, Math.floor(ax + Math.max(0, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(ay + Math.min(0, by, cy) - 0.5)), y1 = Math.min(size - 1, Math.floor(ay + Math.max(0, by, cy) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const gx = x + 0.5 - ax, gy = y + 0.5 - ay, w1 = (gx * cy - gy * cx) / area, w2 = (bx * gy - by * gx) / area; if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
        const z = da + w1 * db + w2 * dc, o = y * size + x; if (z > depth[o]) { depth[o] = z; id[o] = t < own ? t * 2 + back : -1; }
      }
    }
    for (let o = 0; o < id.length; o++) { const t = id[o]; if (t >= 0 && could[t & 1][t >> 1] > 0) seen[t & 1][t >> 1]++; }
    // (Smaller than a point of the picture: is anything before its middle?)
    for (let i = 0; i < small.length; i += 3) { const t = small[i], back = small[i + 1], c = [0, 1, 2].map((j) => (all[t].v[0][j] + all[t].v[1][j] + all[t].v[2][j]) / 3), o = Math.floor((to(c, v) + R) * px) * size + Math.floor((to(c, u) + R) * px); if (id[o] === t * 2 + back || to(c, d) - (back ? 0.0015 : 0) > depth[o] - (back ? 0 : 0.0008)) seen[back][t] += small[i + 2]; }
  }
  const out = [], place = (t, s) => `${[0, 1, 2].map((j) => Math.round((t.v[0][j] + t.v[1][j] + t.v[2][j]) * 1500))},${[0, 1, 2].map((j) => Math.round(s * (t.n[0][j] + t.n[1][j] + t.n[2][j]) * 0.7) + 0)}`, there = new Set(tris.map((t) => place(t, 1)));
  for (let t = 0; t < own; t++) for (const back of [0, 1]) if (seen[back][t] > least * could[back][t] && seen[back][t] > 0.2 && !(back && there.has(place(tris[t], -1)))) out.push(back ? { ...tris[t], v: [...tris[t].v].reverse(), n: [...tris[t].n].reverse().map((q) => q.map((x) => -x)) } : tris[t]);
  return out;
}
