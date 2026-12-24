// What is special about the M8 when it is made from its model (bakeCar.mjs).
import * as THREE from 'three';
import { MAT, OWN } from '../materials.mjs';
import { readModel } from '../gltf.mjs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { compact, weld } from '../mesh.mjs';

await MeshoptSimplifier.ready;

const bright = (c) => Math.max(c[0], c[1], c[2]), WHEELS = [[0.809, 0.3525, 1.477], [0.799, 0.351, -1.349]], HUB = WHEELS[0];
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  red: { color: 0xb01813, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  // Outside: dark plastic, the black of grille and trims, carbon, the cooler behind the grille, two metals of an exhaust.
  satin: { color: 0x17181a, surface: [0.35, 0, 0, 0], metal: 0.1, rough: 0.45 },
  gloss: { color: 0x0a0b0c, surface: [0.8, 0, 0, 0], metal: 0.1, rough: 0.3 },
  carbon: { color: 0x0f1012, surface: [0.9, 0, 0, 0], metal: 0.25, rough: 0.4 },
  cooler: { color: 0x9a9ea3, surface: [0, 0, 0, 0], metal: 0.4, rough: 0.55 },
  comb: { color: 0x191a1d, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.65 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  dark: { color: 0x2b2d30, surface: [0.5, 0, 0, 0], metal: 0.6, rough: 0.3 },
  pipe: { color: 0xa9adb3, surface: [0, 0, 0, 0], metal: 0.9, rough: 0.25 },
  // Wheels: black, with polished faces.
  rim: { color: 0x0b0c0d, surface: [0.35, 0, 0, 0], metal: 0.3, rough: 0.4 },
  face: { color: 0xc3c4c6, surface: [0.3, 0, 0, 0], metal: 0.45, rough: 0.28 },
  disc: { color: 0x45484c, surface: [0, 0, 0, 0], metal: 0.75, rough: 0.45 },
  // Inside the headlamps: housing, ribs, what mirrors the light, the balls of glass, the blue that is only there for the looks.
  house: { color: 0x17191b, surface: [0.9, 0, 0, 0], metal: 0.15, rough: 0.35 },
  fins: { color: 0x2f3236, surface: [0.9, 0, 0, 0], metal: 0.4, rough: 0.35 },
  mirror: { color: 0x8d9298, surface: [0.8, 0.05, 0, 0], metal: 0.6, rough: 0.25 },
  ball: { color: 0x1d1a22, surface: [1, 0.25, 0, 0], metal: 0.3, rough: 0.1 },
  blue: { color: 0x1c96dd, surface: [0.8, 0.12, 0, 0], metal: 0, rough: 0.3 },
  // Inside the tail lamps, as they look through their clear red cover: the bent band of light, the field round it, its ribs.
  band: { color: 0xbb6c6b, surface: [0.8, 0, 0.6, 0], metal: 0.15, rough: 0.25 },
  field: { color: 0x5f4648, surface: [0.9, 0, 0.05, 0], metal: 0.3, rough: 0.3 },
  rib: { color: 0x3b3032, surface: [0.8, 0, 0.03, 0], metal: 0.3, rough: 0.35 },
  clear: { color: 0xb0b3b6, surface: [0.8, 0, 0, 0], metal: 0.3, rough: 0.3 },
  back: { color: 0x93504e, surface: [0.9, 0, 0, 0], metal: 0.1, rough: 0.3 },
  // The inside.
  soft: { color: 0x131416, surface: [0.08, 0, 0, 0], metal: 0, rough: 0.8 },
  hide: { color: 0x232427, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.62 },
  grey: { color: 0x37393c, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.6 },
  silver: { color: 0x74777b, surface: [0.4, 0, 0, 0], metal: 0.6, rough: 0.35 },
  net: { color: 0x45484c, surface: [0.1, 0, 0, 0], metal: 0.5, rough: 0.5 },
  weave: { color: 0x191a1d, surface: [0.7, 0, 0, 0], metal: 0.2, rough: 0.35 },
  cloth: { color: 0x1a1b1d, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  sign: { color: 0xb9bcc0, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
  seam: { color: 0x3a3d42, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  navy: { color: 0x24408c, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  sky: { color: 0x2f86b8, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  screen: { color: 0x060708, surface: [0.9, 0, 0, 0], metal: 0, rough: 0.15 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));
/** Marks on a triangle's material that `extra` takes off again: belongs to the passenger's seat; to the slat of the grille that is copied to the other side; to a net of the front; to the bonnet. */
const SEAT = 100, SLAT = 200, NET = 300, BONNET = 400;

/** Is this whole piece in the box (left and right alike)? x0 to x1 counts from the middle outwards. */
const within = (b, x0, x1, y0, y1, z0, z1) => {
  if (!b) return false;
  const [lo, hi] = b.lo[0] > -0.001 ? [b.lo[0], b.hi[0]] : b.hi[0] < 0.001 ? [-b.hi[0], -b.lo[0]] : [0, Math.max(-b.lo[0], b.hi[0])];
  return lo >= x0 && hi <= x1 && b.lo[1] >= y0 && b.hi[1] <= y1 && b.lo[2] >= z0 && b.hi[2] <= z1;
};
const size = (b) => Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]);

/**
 * Where a triangle of the lamps or of the inside lies in the model's picture, in pixels of 512: one colour from its middle says little
 * where the picture has ribs, signs and frames. (`sort` is told the colour only.) With it come its corners, to cut it along what is drawn there.
 */
let pictures = null, colour = null;
const spot = (c) => c.map((v) => Math.round(v * 20000)), named = (m, [x, y, z]) => `${m} ${x} ${y} ${z}`;
function inPicture(m, c) {
  if (!pictures) {
    pictures = new Map(); const { parts, colorAt } = readModel(`${process.argv[3] ?? 'car_models/raw'}/m8`); colour = (q, u, v) => colorAt(q, u / 512, v / 512);
    for (const q of parts) if (/LightA|InteriorA|Tilling/.test(q.material)) for (let t = 0; t < q.i.length; t += 3) {
      const k = [q.i[t], q.i[t + 1], q.i[t + 2]], v = k.map((i) => [q.p[i * 3] * 100, q.p[i * 3 + 1] * 100 + 0.007, q.p[i * 3 + 2] * 100]), n = k.map((i) => [q.n[i * 3], q.n[i * 3 + 1], q.n[i * 3 + 2]]);
      const uv = k.map((i) => [q.uv[i * 2] * 512, q.uv[i * 2 + 1] * 512]), mid = (l, j) => (l[0][j] + l[1][j] + l[2][j]) / 3, back = [0, 1].map((j) => Math.floor(mid(uv, j) / 512) * 512);
      for (const w of uv) { w[0] -= back[0]; w[1] -= back[1]; }
      pictures.set(named(q.material, spot([0, 1, 2].map((j) => mid(v, j)))), { q, v, n, uv, at: [mid(uv, 0), mid(uv, 1)] });
    }
  }
  const s = spot(c); for (let i = 0; i < 27; i++) { const p = pictures.get(named(m, [s[0] + [0, 1, -1][i % 3], s[1] + [0, 1, -1][Math.floor(i / 3) % 3], s[2] + [0, 1, -1][Math.floor(i / 9)]])); if (p) return p; }
  return null;
}
/** The parts of the picture of the lamps, in pixels of 512: left, top, right, bottom. */
const LIGHTS = { ribs: [0, 0, 512, 42], ticks: [0, 78, 512, 104], fan: [0, 108, 405, 178], glow: [405, 105, 512, 176], fan2: [0, 180, 512, 218], code: [30, 218, 470, 238], sign: [0, 238, 198, 283], grid: [198, 240, 505, 280], tube: [0, 284, 187, 316], lamp: [188, 282, 336, 350], net: [336, 280, 512, 360], ball: [0, 320, 190, 425], blue: [190, 350, 336, 410], word: [336, 362, 455, 403] };
/** What the picture shows of the inside at a place, as a material: signs are light, names and badges are left out. */
const inner = (q, u, v) => {
  const c = colour(q, u, v), k = Math.round(bright(c) * 255), red = c[0] > 0.6 && c[1] < 0.35, sign = u < 240 && v > 118 && v < 366;
  if (sign && u > 72 && u < 192 && v > 186 && v < 210 || u > 415 && v > 128 && v < 158) return L.hide;
  if (v > 76 && v < 118 && u < 240 && (k > 200 && !red || c[2] > c[0] + 0.1)) return L.hide; // (the colours of the badges)
  if (sign && u > 82 && u < 135 && v > 225 && v < 252) return L.red;
  if (v < 57) return L.hide;
  if (red) return L.red; if (sign) return k > 118 ? L.sign : L.hide;
  return k > 200 ? L.sign : k > 88 ? L.silver : k > 52 ? L.grey : k > 41 ? L.hide : k > 15 ? L.soft : L.screen;
};
/** The coloured stitches along the rim of the steering wheel: rows in the picture, each with its colour. */
const STITCHES = [[60, 62.6, 'red'], [66, 71.5, 'navy'], [72.4, 75.6, 'sky']];
/**
 * What else the picture shows on a triangle of the inside but what most of it is: signs, frames, stitches, as thin sheets a hair's breadth
 * above it. The triangle itself stays whole, so no level of detail gets a hole where a sign is gone. It is cut into quarters down to
 * `leaf` metres, and each of those along the line that runs through it. Gives back what the triangle is made of, and the sheets.
 */
function drawing({ q, v, n, uv }, quilted = false) {
  const mix = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t), over = [], x = v[1].map((w, j) => w - v[0][j]), y = v[2].map((w, j) => w - v[0][j]), f = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const flat = Math.hypot(...f) || 1, face = f.map((w) => w / flat * (n.reduce((s, m) => s + m[0] * f[0] + m[1] * f[1] + m[2] * f[2], 0) < 0 ? -1 : 1)), corners = [0, 1, 2].map((k) => ({ v: v[k], n: n[k], uv: uv[k] })), half = (a, b, t = 0.5) => ({ v: mix(a.v, b.v, t), n: mix(a.n, b.n, t), uv: mix(a.uv, b.uv, t) });
  if (n.reduce((s, m) => s + m[0] * f[0] + m[1] * f[1] + m[2] * f[2], 0) < 0) corners.reverse();
  // Sheets of neighbouring places (2 cm) lie at slightly different heights, so that they do not hang together: a coarse level then drops
  // them one by one. In one piece a thin frame would be drawn together to a few large splinters.
  const put = (l, mat) => { const lift = 0.0003 * (1 + [0, 1, 2].reduce((s, j) => s + Math.floor((l[0].v[j] + l[1].v[j] + l[2].v[j]) / 0.06), 300) % 3); over.push({ v: l.map((c) => c.v.map((w, j) => w + face[j] * lift)), n: l.map((c) => c.n), mat }); };
  /** The part of the triangle where `of` (a sum of its place in the picture) lies between two values. */
  const strip = (of, from, to, mat) => { let l = corners; for (const [at, side] of [[from, 1], [to, -1]]) { const out = []; for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length], da = (of(a.uv) - at) * side, db = (of(b.uv) - at) * side; if (da >= 0) out.push(a); if (da < 0 !== db < 0) out.push(half(a, b, da / (da - db))); } l = out; } for (let i = 1; i + 1 < l.length; i++) put([l[0], l[i], l[i + 1]], mat); };
  if (quilted) {
    // The seams of the quilt, a diamond in each tile of the picture.
    for (const of of [([x, y]) => (x + y) / 512, ([x, y]) => (x - y) / 512]) { const at = uv.map(of); for (let k = Math.floor(Math.min(...at) - 0.6); k + 0.45 < Math.max(...at); k++) strip(of, k + 0.47, k + 0.53, L.seam); }
    return { mat: L.soft, over };
  }
  const low = Math.min(...uv.map((c) => c[1])), high = Math.max(...uv.map((c) => c[1]));
  if (low > 40 && high < 84) { for (const [from, to, name] of STITCHES) strip((p) => p[1], from, to, L[name]); return { mat: L.hide, over }; }
  // (All that is dark counts as one: the grain of the leather would be cut out, too.)
  const kind = (p) => { const m = inner(q, p[0], p[1]); return m === L.hide || m === L.grey || m === L.soft ? -2 : m; }, mid = (l) => [0, 1].map((j) => (l[0].uv[j] + l[1].uv[j] + l[2].uv[j]) / 3);
  const all = (l) => { const [a, b, c] = l.map((p) => p.uv), d = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1])), N = Math.min(40, Math.max(3, Math.ceil(d / 1.5))), m = new Map(); for (let i = 0; i <= N; i++) for (let k = 0; i + k <= N; k++) { const w = kind([a[0] + (b[0] - a[0]) * i / N + (c[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * i / N + (c[1] - a[1]) * k / N]); m.set(w, (m.get(w) ?? 0) + 1); } return m; };
  const share = [...all(corners)].sort((a, b) => b[1] - a[1]), base = share[0][0], own = inner(q, ...mid(corners)); let mat = base;
  if (base === -2) { mat = own; if (kind(mid(corners)) !== -2) mat = L.hide; }
  if (share.length === 1) return { mat, over };
  const leaf = uv.every((c) => c[0] < 242 && c[1] > 116 && c[1] < 368) ? 0.0018 : 0.005;
  const cut = (p, size) => {
    const what = all(p); if (what.size === 1) { const [w] = what.keys(); if (w !== base) put(p, w === -2 ? L.soft : w); return; }
    if (size > leaf) { const [a, b, c] = p, d = half(a, b), e = half(b, c), g = half(c, a); for (const l of [[a, d, g], [d, b, e], [g, e, c], [d, e, g]]) cut(l, size / 2); return; }
    const m = p.map((c) => kind(c.uv)), sheet = (l, w) => { if (w !== base) put(l, w === -2 ? L.soft : w); }, odd = [0, 1, 2].find((k) => m[(k + 1) % 3] === m[(k + 2) % 3] && m[k] !== m[(k + 1) % 3]);
    if (odd === undefined) { sheet(p, m[0] === m[1] ? m[0] : kind(mid(p))); return; }
    // Where the line crosses the two sides from the corner that is different.
    const a = p[odd], b = p[(odd + 1) % 3], c = p[(odd + 2) % 3], cross = (b) => { let lo = 0, hi = 1; for (let i = 0; i < 6; i++) { const t = (lo + hi) / 2; if (kind(mix(a.uv, b.uv, t)) === m[odd]) lo = t; else hi = t; } return half(a, b, (lo + hi) / 2); }, d = cross(b), e = cross(c), o = m[(odd + 1) % 3];
    sheet([a, d, e], m[odd]); sheet([d, b, c], o); sheet([d, c, e], o);
  };
  cut(corners, Math.max(...[0, 1, 2].map((k) => Math.hypot(...v[k].map((w, j) => w - v[(k + 1) % 3][j]))))); return { mat, over };
}
/** What came out of that, for each part of the car. */
const signs = [];
const lit = (m, c) => { const [u, v] = inPicture(m, c)?.at ?? [0, 0]; for (const [k, [a, b, d, e]] of Object.entries(LIGHTS)) if (u >= a && u <= d && v >= b && v <= e) return k; return 'plain'; };

/**
 * The tool has no entry for a level made in a way of its own, so two such are handed in where the levels are counted: `own(k, s, before)` gets the
 * tool's level k and the one before, and gives another one or null.
 */
const withOwn = (counts, own) => Object.assign([...counts], { map(f) { let before = null; return [...counts].map((n, k) => { const s = f(n, k), mine = own(k, s, before); before = s; return mine ?? s; }); } });
/** The wheel on Low and from far away (levels 2 and 3), made in `extra`: its polished lines are so thin that taking triangles away tears them to splinters. */
const coarse = [];
/**
 * The body from far away (level 3), out of level 2, each material by itself: the tool joins points of different ones when it has to come down
 * so far, and then the paint fades to grey in large patches. What is small is left out.
 */
function farBody(m) {
  const black = [MAT.black, MAT.trim, L.gloss, L.satin, L.carbon, L.house, L.hole], share = new Map([[MAT.paint, 870], [MAT.black, 370], [MAT.head, 45], [L.band, 40], [L.field, 20], [L.dark, 30]]), of = new Map([...share.keys()].map((k) => [k, []]));
  for (let t = 0; t < m.i.length; t += 3) { const k = [m.i[t], m.i[t + 1], m.i[t + 2]], was = m.mat[k[1]] === m.mat[k[2]] ? m.mat[k[1]] : m.mat[k[0]], at = (l, i) => [l[i * 3], l[i * 3 + 1], l[i * 3 + 2]]; of.get(black.includes(was) ? MAT.black : was)?.push({ v: k.map((i) => at(m.p, i)), n: k.map((i) => at(m.n, i)), mat: 0, open: k.reduce((s, i) => s + m.ao[i], 0) / 3 }); }
  const out = { p: [], n: [], mat: [], ao: [], i: [] };
  for (const [mat, l] of of) {
    if (!l.length) continue; const w = weld(l), [index] = MeshoptSimplifier.simplifyWithAttributes(w.i, w.p, 3, w.n, 3, [0.1, 0.1, 0.1], null, Math.min(share.get(mat) * 3, w.i.length), 0.25, ['Prune', 'Permissive', 'ErrorAbsolute']), base = out.mat.length, open = l.reduce((s, t) => s + t.open, 0) / l.length;
    for (const x of w.p) out.p.push(x); for (const x of w.n) out.n.push(x); for (let i = 0; i < w.mat.length; i++) { out.mat.push(mat); out.ao.push(open); } for (const i of index) out.i.push(base + i);
  }
  // Dark walls where lamps, grilles and vents have lost most of what they had: standing up, each from one place to another as seen from above.
  for (const [x0, z0, x1, z1, low, high] of [[0.52, 2.2, 0, 2.24, 0.23, 0.42], [0.5, 2.24, 0, 2.28, 0.51, 0.71], [0.88, 1.98, 0.48, 2.22, 0.24, 0.52], [0.9, 1.8, 0.44, 2.18, 0.57, 0.77], [0.89, 0.8, 0.89, 1.08, 0.36, 0.8], [0.28, -2.24, 0.62, -2.14, 0.81, 0.93], [0.62, -2.14, 0.86, -1.8, 0.81, 0.96], [0, -2.2, 0.76, -2.12, 0.27, 0.48], [0.76, -2.1, 0.86, -2, 0.42, 0.68]]) for (const s of [1, -1]) {
    const d = Math.hypot(x1 - x0, z1 - z0), n = [-(z1 - z0) / d * -s, 0, (x1 - x0) / d * -1], b = out.mat.length, q = [[x0, low, z0], [x1, low, z1], [x1, high, z1], [x0, high, z0]];
    for (const [x, y, z] of q) { out.p.push(s * x, y, z); out.n.push(...n); out.mat.push(MAT.black); out.ao.push(0.3); } out.i.push(...(s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((k) => b + k));
  }
  return compact(out);
}

export default {
  licence: 'Changed from "2020 BMW M8 Competition Coupé" by Ddiaz Design, CC BY-NC-SA 4.0; this file is under the same licence, not under the one of the game.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: { scale: 100, back: false, x: 0, y: 0.007, z: 0 },
  wheel: { at: HUB, radius: 0.35, width: 0.285, side: 1 },
  rim: 0.785,
  steering: { at: [0.3953, 0.8966, 0.2596], tilt: 0.343, radius: 0.182 },
  looks,
  counts: { body: withOwn([45000, 15000, 6200, 1600], (k, _, before) => (k === 3 ? farBody(before) : null)), cabin: [60000, 22000, 6500, 1250], shell: [8000, 3500, 1000, 220], wheel: withOwn([5000, 1500, 370, 60], (k) => coarse[k]) },
  lamps: { head: { lo: [0.488, 0.596, 1.795], hi: [0.874, 0.752, 2.263] }, tail: { lo: [0.33, 0.832, -2.311], hi: [0.842, 0.938, -1.832] } },

  sort({ m, o, c, n, rgb, box }) {
    const x = Math.abs(c[0]), light = bright(rgb);
    // ---- the front left wheel stands for all, without its tyre and the inner side of the rim (tyres.ts has both); its cap keeps no badge.
    if (/Wheel1A/.test(m)) {
      if (c[0] < 0.6 || c[2] < 0 || size(box) > 0.6 || box.lo[0] < 0.7 && size(box) > 0.4) return null;
      return ['wheel', light > 0.62 && light < 0.75 && rgb[0] > 0.6 ? L.face : light > 0.45 && rgb[0] > 0.45 && rgb[1] > 0.45 ? L.disc : light > 0.2 && light < 0.3 ? L.disc : L.rim];
    }
    if (/CalliperBadge|BadgeA|ManufacturerPlate|EngineA/.test(m)) return null; // (under the bonnet nobody looks)
    if (/Calliper/.test(m)) return c[0] > 0.6 && c[2] > 0 ? ['wheel', MAT.caliper] : null;
    if (/Paint_/.test(m)) return ['body', within(box, 0, 0.85, 0.67, 1.01, 0.81, 2.38) && size(box) > 1.5 ? BONNET + MAT.paint : MAT.paint];

    // ---- glass. The lamps are left open, so that one sees into them; the inner side of the windows is left out.
    if (/Window_/.test(m)) {
      if (within(box, 0, 0.7, 1.0, 1.3, 0.19, 0.82)) return box.hi[1] > 1.295 ? ['glass', MAT.screen] : null;
      if (within(box, 0, 0.5, 1.07, 1.3, -1.86, -1.03)) return box.hi[1] > 1.2855 ? ['glass', MAT.glass] : null;
      if (within(box, 0.63, 0.81, 0.94, 1.29, -0.59, 0.48)) return Math.max(-box.lo[0], box.hi[0]) > 0.8055 ? ['glass', MAT.glass] : null;
      if (within(box, 0.65, 0.76, 1.03, 1.23, -1.18, -0.65)) return Math.max(-box.lo[0], box.hi[0]) > 0.7545 ? ['glass', MAT.glass] : null;
      return null;
    }
    if (/red_glass/.test(m)) return c[1] < 0.7 ? ['body', L.back] : null; // (the reflectors in the bumper)
    if (/Base_/.test(m)) return ['body', c[1] > 0.9 ? MAT.black : MAT.trim];
    if (/LightA/.test(m)) {
      const what = lit(m, c);
      if (c[2] > 1.5) {
        if (what === 'tube' || what === 'ticks') return ['body', MAT.head];
        if (what === 'blue' || rgb[2] > 0.8 && rgb[0] < 0.2) return ['body', L.blue];
        if (what === 'ball') return ['body', L.ball];
        if (what === 'ribs') return ['body', L.fins];
        if (what === 'sign' || what === 'glow') return ['body', L.house];
        return ['body', light > 0.65 ? MAT.head : light > 0.45 ? L.mirror : L.house];
      }
      if (c[2] > 0) return ['body', L.clear]; // the indicators in the door mirrors
      if (c[1] > 1.2) return ['cabin', L.back]; // the third brake light
      if (what === 'net' || x < 0.17) return null; // (behind the reflectors; over the number plate)
      if (what === 'grid') return ['body', L.clear]; // reversing lights
      if (what === 'code') return ['body', L.field];
      if (/fan/.test(what)) return ['body', L.rib];
      return ['body', light > 0.65 && light < 0.8 ? L.band : light > 0.45 && light < 0.55 ? L.field : MAT.black];
    }

    // ---- nets: loudspeakers inside, the grilles in the bumper (their combs are made below).
    if (/Grille1A/.test(m)) return ['body', NET + L.hole];
    if (/Grille2A/.test(m)) return ['cabin', L.net];
    if (/Grille3A/.test(m)) return ['cabin', L.soft];
    if (/Grille/.test(m)) return null; // (under the bonnet, in the boot; the cooler is made below)

    // ---- carbon: roof, trims, spoiler, mirrors; and what is inside.
    if (/Carbon1/.test(m)) return within(box, 0, 0.29, 0.9, 0.96, 1.1, 1.6) ? null : c[2] < 0.4 && c[1] < 0.8 && x < 0.2 ? ['cabin', L.weave] : ['body', L.carbon];

    // ---- plastic, metal and black parts, outside and inside.
    if (/Coloured/.test(m)) {
      if (/SeatBelt/.test(o)) return ['cabin', L.cloth];
      // One slat of the grille carries a badge: its fellow on the other side stands for both.
      if (within(box, 0.35, 0.42, 0.53, 0.7, 2.29, 2.38)) return c[0] > 0 ? null : ['body', SLAT + (light < 0.12 ? L.gloss : L.satin)];
      if (within(box, 0.44, 0.665, 0.3, 0.41, -2.38, -2.14)) return ['body', light > 0.25 ? L.pipe : L.dark]; // exhausts
      if (x > 0.79 && c[1] > 0.92 && c[2] > 0.35) return ['body', light < 0.06 ? MAT.lens : L.gloss]; // door mirrors
      if (c[2] > 1.7 || c[2] < -1.9 && c[1] < 0.6) return ['body', light > 0.45 ? L.dark : light < 0.12 ? L.gloss : L.satin];
      if (c[2] < -1.2 && c[1] < 0.8 && x < 0.62) return null; // (in the boot)
      if (within(box, 0.25, 0.54, 0.82, 0.93, 0.28, 0.34) || within(box, 0.38, 0.41, 0.8, 0.82, 0.22, 0.25)) return ['steering', L.hide]; // behind the steering wheel: to change up and down
      if (c[2] < -1.2 && c[1] < 0.98 && x < 0.44) return ['cabin', L.soft];
      if (c[2] > 0.76 && c[1] > 0.9 && x < 0.73 || c[2] > 0.9) return ['body', size(box) > 1 ? L.gloss : MAT.trim]; // under the windscreen, wipers
      if (x < 0.72 && c[2] < 0.8 && c[2] > -1.3 && c[1] > 0.27 && size(box) < 0.92) return ['cabin', light > 0.45 ? L.silver : light < 0.06 ? L.screen : light < 0.12 ? L.soft : L.hide];
      return ['body', light < 0.12 ? L.gloss : L.satin];
    }

    // ---- the inside.
    const s = box, seat = c[0] < 0 && within(s, 0.12, 0.68, 0.24, 1.28, -0.53, 0.3) && s.lo[1] < 1.2 ? SEAT : 0, turns = s.lo[0] > 0.2 && s.hi[0] < 0.59 && s.lo[1] > 0.7 && s.hi[1] < 1.08 && s.lo[2] > 0.18 && s.hi[2] < 0.355;
    const draw = (part, p, quilted) => { const { mat, over } = p ? drawing(p, quilted) : { mat: L.hide, over: [] }; for (const t of over) signs.push({ part, t: { ...t, mat: t.mat + (part === 'cabin' ? seat : 0) } }); return mat; };
    if (/ColourZone/.test(m)) return ['cabin', seat + (/Tilling/.test(m) ? draw('cabin', inPicture(m, c), true) : L.grey)];
    if (/InteriorA/.test(m)) {
      // The plates on the headrests keep no name.
      if (within(s, 0.3, 0.49, 1.04, 1.13, -0.48, -0.37)) return size(s) < 0.1 ? null : ['cabin', seat + L.soft];
      const roof = c[1] > 1.12 && !within(s, 0.1, 0.68, 0.24, 1.28, -0.6, 0.3), pillar = c[1] > 1.03 && x > 0.56 && s.hi[1] > 1.3 || c[1] > 1.02 && c[2] < -0.6 && s.hi[1] > 1.3, part = turns ? 'steering' : roof || pillar ? 'shell' : 'cabin', mat = draw(part, inPicture(m, c));
      return [part, part === 'cabin' ? seat + mat : part === 'shell' && mat === L.soft ? L.cloth : mat];
    }
    return ['body', MAT.trim];
  },

  extra({ bins, mesh, add }) {
    for (const part of ['cabin', 'steering', 'shell']) bins[part].push(...simpler(signs.filter((t) => t.part === part).map(({ t }) => t), 0.2, 0.00025));
    // The marks come off: the passenger's seat stands as far back as the driver's (the model has it further ahead); the slat gets its fellow.
    for (const t of bins.cabin) if (t.mat >= SEAT) { t.mat -= SEAT; t.v = t.v.map(([x, y, z]) => [x, y, z - 0.057]); }
    const slat = bins.body.filter((t) => t.mat >= SLAT && t.mat < NET), nets = bins.body.filter((t) => t.mat >= NET && t.mat < BONNET), bonnet = bins.body.filter((t) => t.mat >= BONNET);
    for (const t of slat) { t.mat -= SLAT; bins.body.push({ mat: t.mat, v: t.v.map(([x, y, z]) => [-x, y, z]).reverse(), n: t.n.map(([x, y, z]) => [-x, y, z]).reverse() }); }
    for (const t of nets) t.mat -= NET;
    for (const t of bonnet) t.mat -= BONNET;
    const seams = backing(bins.body, bonnet);
    // The model's wheel leans in a little: upright, or it would wobble when it turns.
    const lean = -0.026, cl = Math.cos(lean), sl = Math.sin(lean), up = ([x, y, z]) => [x * cl - y * sl, x * sl + y * cl, z];
    for (const t of bins.wheel) { t.v = t.v.map((p) => up(p.map((v, k) => v - HUB[k])).map((v, k) => v + HUB[k])); t.n = t.n.map(up); }
    coarseWheel(bins.wheel);
    // The badges sat in rings pressed into bonnet and boot: smooth there.
    flatten(bins.body, 0, 0.747, 0.058, 1); flatten(bins.body, 0, 0.872, 0.066, -1);
    for (const l of Object.values(bins)) smooth(l);
    ribs(bins.body);
    hidden(bins);
    front(bins.body, nets); bins.body.push(...seams);
    // A dark lip with a thin bright edge: the one every wheel gets (tyres.ts, well) is wide and bright.
    for (const [line, mat] of [[[[0.79, 0.281], [0.779, 0.299], [0.758, 0.2995], [0.735, 0.25]], L.rim], [[[0.7835, 0.292], [0.779, 0.301], [0.7735, 0.3015], [0.768, 0.298]], L.face]]) mesh('wheel', turned(new THREE.LatheGeometry(line.map(([r, x]) => new THREE.Vector2(r * 0.35, x * 0.285 / 0.6)), 72)).translate(...HUB), mat);
    // A floor (the model's belongs to the body, which is not drawn round the driver); dark walls behind the dash and in the doors: the coarse levels have fine cracks, and what lay behind them is gone.
    add('cabin', 6, 2, (u, v) => [-0.7 + 1.4 * u, 0.55 + 0.38 * v, 0.64], L.soft, true);
    add('cabin', 6, 8, (u, v) => [-0.86 + 1.72 * u, 0.268, -1.1 + 1.95 * v], L.soft, true);
    for (const s of [1, -1]) add('cabin', 7, 5, (u, v) => [s * (0.84 - 0.035 * Math.max(0, v * 0.65 - 0.43) / 0.22), 0.268 + 0.65 * v, -0.6 + 1.45 * u], L.soft, s < 0);
    // And at the foot of the pillars, where the coarse levels gape between door, dash and windscreen.
    const foot = [[0.8, 0.43, 0.995], [0.79, 0.62, 0.995], [0.765, 0.79, 0.985], [0.69, 0.83, 0.98]];
    for (const s of [1, -1]) add('cabin', 3, 1, (u, v) => { const [x, z, y] = foot[Math.round(u * 3)]; return [s * x, 0.88 + (y - 0.88) * v, z]; }, L.soft, s < 0);
    add('cabin', 6, 3, (u, v) => [-0.84 + 1.68 * u, 0.268 + 0.62 * v, 0.84], L.soft, true);
    // Black frames, plastic and pipes have far more triangles than anybody sees; lamps are looked at from near by.
    const kinds = [[[MAT.paint, MAT.trim], 1, 0], [[MAT.black, L.gloss, L.satin, L.carbon], 0.4, 0.0015], [[L.pipe, L.dark], 0.4, 0.002]], rest = bins.body.filter((t) => !kinds.some(([m]) => m.includes(t.mat)));
    bins.body = [...kinds.flatMap(([m, share, error]) => { const l = bins.body.filter((t) => m.includes(t.mat)); return error ? simpler(l, share, error) : l; }), ...simpler(rest, 0.6, 0.0008)];
  },
};

// ------------------------------------------------------------------ small things made here

const key = (p) => `${Math.round(p[0] * 5000)},${Math.round(p[1] * 5000)},${Math.round(p[2] * 5000)}`;
/** Levels 2 and 3 of the wheel: the polished lines as they are, the brake before a dark dish behind them. In the space of a packed wheel: 1 = radius of the tyre, half its width 0.3. */
function coarseWheel(bin) {
  const pack = (tris) => tris.map((t) => ({ ...t, v: t.v.map((p) => [(p[0] - HUB[0]) / 0.285 * 0.6, (p[1] - HUB[1]) / 0.35, (p[2] - HUB[2]) / 0.35]) })), lines = bin.filter((t) => t.mat === L.face && t.n[0][0] > 0.6 && t.v.some((p) => Math.hypot(p[1] - HUB[1], p[2] - HUB[2]) < 0.264)), brake = bin.filter((t) => t.mat === MAT.caliper && t.n[0][0] > 0.5);
  /** Rings round the axle: [radius, how far out], one after the other, each with its material and how much light it gets. */
  const rings = (line, steps, out) => { for (let i = 0; i + 1 < line.length; i++) for (let k = 0; k < steps; k++) { const [r0, x0, mat, open] = line[i], [r1, x1] = line[i + 1], q = (r, x, a) => [x, r * Math.sin(a), r * Math.cos(a)], a = (k / steps) * 2 * Math.PI, b = ((k + 1) / steps) * 2 * Math.PI, d = Math.hypot(r1 - r0, x1 - x0) || 1, m = (a) => { const s = Math.sign(r0 - r1) || 1; return [Math.abs(r1 - r0) / d, s * (x1 - x0) / d * Math.sin(a), s * (x1 - x0) / d * Math.cos(a)]; }; if (mat === null) continue; const l = [[q(r0, x0, a), m(a)], [q(r1, x1, a), m(a)], [q(r1, x1, b), m(b)], [q(r0, x0, b), m(b)]], put = (...c) => out.push({ v: c.map((e) => e[0]), n: c.map((e) => e[1]), mat, open }); put(l[0], l[1], l[2]); if (r0 > 0.001) put(l[0], l[2], l[3]); } };
  const near = [...pack(simpler(lines, 0.3, 0.0022)).map((t) => ({ ...t, open: 1 })), ...pack(simpler(brake, 0.15, 0.008)).map((t) => ({ ...t, open: 0.5 }))], far = [];
  rings([[0.785, 0.301, L.face, 0.9], [0.768, 0.298, null], [0.768, 0.29, L.rim, 0.6], [0.7, 0.03, L.rim, 0.25], [0.56, 0, L.disc, 0.35], [0.34, 0.02, L.rim, 0.4], [0.27, 0.2, L.rim, 0.6], [0, 0.2]], 14, near);
  // Black spokes under the lines: two from each of five places at the hub.
  for (let i = 0; i < 10; i++) { const b = Math.PI / 2 + Math.floor(i / 2) * Math.PI * 0.4, a = b + (i % 2 ? 0.5 : -0.5), p = (r, a, x, w) => [x, r * Math.sin(a) + w * Math.cos(a), r * Math.cos(a) - w * Math.sin(a)], c = [p(0.26, b, 0.21, -0.055), p(0.26, b, 0.21, 0.055), p(0.77, a, 0.262, 0.05), p(0.77, a, 0.262, -0.05)]; for (const k of [[0, 1, 2], [0, 2, 3]]) near.push({ v: k.map((j) => c[j]), n: k.map(() => [1, 0, 0]), mat: L.rim, open: 0.7 }); }
  rings([[0.785, 0.29, L.rim, 0.5], [0, 0.05]], 10, far);
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (Math.floor(i / 2) + (i % 2 ? 0.17 : -0.17)) * Math.PI * 0.4, b = Math.PI / 2 + Math.floor(i / 2) * Math.PI * 0.4, w = 0.03, p = (r, a, s) => [0.27, r * Math.sin(a) + s * w * Math.cos(a), r * Math.cos(a) - s * w * Math.sin(a)], c = [p(0.2, b, -1), p(0.2, b, 1), p(0.76, a, 1), p(0.76, a, -1)]; for (const k of [[0, 1, 2], [0, 2, 3]]) { const v = k.map((j) => c[j]), e = v[1].map((x, j) => x - v[0][j]), g = v[2].map((x, j) => x - v[0][j]); if (e[1] * g[2] - e[2] * g[1] < 0) v.reverse(); far.push({ v, n: v.map(() => [1, 0, 0]), mat: L.face, open: 0.9 }); } }
  for (const [k, l] of [[2, near], [3, far]]) {
    for (const t of l) { const e = t.v[1].map((x, j) => x - t.v[0][j]), g = t.v[2].map((x, j) => x - t.v[0][j]), f = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; if (f[0] * t.n[0][0] + f[1] * t.n[0][1] + f[2] * t.n[0][2] < 0) { t.v.reverse(); t.n.reverse(); } }
    // How much light a point gets goes into its material's number while points are put together.
    const m = weld(l.map((t) => ({ ...t, mat: t.mat + 100 * Math.round(t.open * 10) }))); coarse[k] = { ...m, ao: m.mat.map((x) => Math.floor(x / 100) / 10), mat: m.mat.map((x) => x % 100) };
  }
}

/**
 * Presses a round place of the paint flat: every point nearer than `r` to (x0, y0) moves along Z onto a sheet that goes on from the paint left
 * and right of it, with the slope it has there. No triangle is lost, so there is no hole. `face`: which way the paint looks, +Z or -Z.
 */
function flatten(bin, x0, y0, r, face) {
  const near = bin.filter((t) => t.mat === MAT.paint && t.v.some((p) => Math.hypot(p[0] - x0, p[1] - y0) < r * 2) && t.n.every((n) => n[2] * face > 0.2)), was = near.map((t) => ({ v: t.v.map((p) => [...p]), n: t.n.map((n) => [...n]) }));
  /** The paint at x, y: how far ahead, and which way it faces. */
  const at = (x, y) => { let best = null; for (const { v: [a, b, c], n } of was) { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d, w = 1 - u - v; if (u < -0.001 || v < -0.001 || w < -0.001) continue; const z = u * a[2] + v * b[2] + w * c[2]; if (!best || z * face > best.z * face) best = { z, n: [0, 1, 2].map((k) => u * n[0][k] + v * n[1][k] + w * n[2][k]) }; } return best; };
  const done = new Map(); let moved = 0;
  const sheet = (x, y) => {
    const id = `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`; if (done.has(id)) return done.get(id);
    const h = Math.sqrt(Math.max(1e-8, r * r - (y - y0) ** 2)), a = at(x0 - h, y), b = at(x0 + h, y); let q = null;
    if (a && b) { const l = 2 * h, t = (x - x0 + h) / l, sa = -a.n[0] / a.n[2] * l, sb = -b.n[0] / b.n[2] * l, t2 = t * t, t3 = t2 * t, z = (2 * t3 - 3 * t2 + 1) * a.z + (t3 - 2 * t2 + t) * sa + (3 * t2 - 2 * t3) * b.z + (t3 - t2) * sb, n = [0, 1, 2].map((k) => a.n[k] * (1 - t) + b.n[k] * t), d = Math.hypot(...n); q = { z, n: n.map((v) => v / d) }; }
    done.set(id, q); return q;
  };
  for (const t of bin) if (t.mat === MAT.paint && t.v.every((p) => Math.hypot(p[0] - x0, p[1] - y0) < r * 3)) t.v.forEach((p, k) => {
    if (Math.hypot(p[0] - x0, p[1] - y0) >= r || Math.abs(p[2] - (at(x0 + r, y0)?.z ?? 9)) > 0.09) return; const q = sheet(p[0], p[1]); if (q) { t.v[k] = [p[0], p[1], q.z]; t.n[k] = q.n; moved++; }
  });
  console.log('flat:', moved, 'points');
}

/** A shape turned round Y, seen from outside, now round X with its top toward +X. */
const turned = (g) => { g.rotateZ(-Math.PI / 2); return g; };

/** Behind the kidneys the fins of the cooler, in the bumper the combs of the three nets: pictures in the model, here strips and cells. */
function front(bin, nets) {
  const sheet = (corners, n, mat) => { for (const k of [[0, 1, 2], [0, 2, 3]]) bin.push({ v: k.map((i) => corners[i]), n: k.map(() => n), mat }); };
  sheet([[-0.33, 0.5, 2.036], [0.33, 0.5, 2.036], [0.33, 0.72, 2.036], [-0.33, 0.72, 2.036]], [0, 0, 1], L.hole);
  for (let y = 0.507; y < 0.71; y += 0.0078) sheet([[-0.322, y, 2.045], [0.322, y, 2.045], [0.322, y + 0.0046, 2.045], [-0.322, y + 0.0046, 2.045]], [0, 0.2, 0.98], L.cooler);
  /** How far ahead a net is at x, y. */
  const at = (x, y) => { for (const { v: [a, b, c] } of nets) { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d; if (u >= 0 && v >= 0 && u + v <= 1) return u * a[2] + v * b[2] + (1 - u - v) * c[2]; } return null; };
  const W = 0.044, H = 0.0268, up = 0.0025, out = 0.004;
  for (let i = -21; i <= 21; i++) for (let k = 0; k < 9; k++) {
    const x = i * W, y = 0.244 + (k + (i % 2 ? 0.5 : 0)) * H, p = (a, b, z) => { const q = at(x + a, y + b); return q === null ? null : [x + a, y + b, q + z]; };
    // The lower half of a cell catches the light from above; between the cells there is a thin edge.
    const lip = [p(-0.0125, -0.0118, out), p(0.0125, -0.0118, out), p(0.0195, 0.0012, up), p(-0.0195, 0.0012, up)], left = [p(-0.0195, 0.0012, up), p(-0.0168, 0.0012, up), p(-0.0105, 0.0118, out), p(-0.0125, 0.0118, out)], right = [p(0.0168, 0.0012, up), p(0.0195, 0.0012, up), p(0.0125, 0.0118, out), p(0.0105, 0.0118, out)];
    if (lip.every(Boolean)) sheet(lip, [0, 0.4, 0.917], L.comb);
    if (left.every(Boolean)) sheet(left, [0.5, 0, 0.87], L.comb); if (right.every(Boolean)) sheet(right, [-0.5, 0, 0.87], L.comb);
  }
}

/**
 * Dark sheets behind the gaps of the body: between bonnet and wings, boot and bumper, behind the vents in the wings and the exhausts. What
 * lies there in the model is too small to be seen, and is gone; without them one looks through the car.
 */
function backing(bin, bonnet) {
  const out = [], quad = (a, b, c, d) => { for (const s of [1, -1]) for (const k of [[a, b, c], [a, c, d]]) { const v = k.map(([x, y, z]) => [s * x, y, z]); if (s < 0) v.reverse(); const e = v[1].map((w, i) => w - v[0][i]), g = v[2].map((w, i) => w - v[0][i]), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], l = Math.hypot(...n) || 1; out.push({ v, n: v.map(() => n.map((w) => w / l)), mat: L.hole }); } };
  // Along the edge of the bonnet a floor under the gap, and a wall on its inner side.
  const points = bonnet.flatMap((t) => t.v), edge = [];
  for (let z = 0.93; z < 1.79; z += 0.06) { const near = points.filter((p) => p[0] > 0 && Math.abs(p[2] - z) < 0.03), far = Math.max(...near.map((p) => p[0])), y = Math.max(...near.filter((p) => p[0] > far - 0.006).map((p) => p[1])); edge.push([far, y, z]); }
  // (Every other piece lies a little lower: in one strip they would stick out of the bonnet on the car that is far away.)
  for (let i = 0; i + 1 < edge.length; i++) { const [a, b] = [edge[i], edge[i + 1]], at = (p, dx, dy) => [p[0] + dx, p[1] + dy - (i % 2) * 0.0008, p[2]]; quad(at(a, 0.035, -0.035), at(a, -0.02, -0.03), at(b, -0.02, -0.03), at(b, 0.035, -0.035)); quad(at(a, -0.02, -0.03), at(a, -0.02, -0.002), at(b, -0.02, -0.002), at(b, -0.02, -0.03)); }
  // Behind the gap between boot and bumper, that goes on between the two halves of a tail lamp: as far behind the skin as it takes.
  const back = bin.filter((t) => t.n[0][2] < -0.1 && t.v[0][2] < -1.7), at = (x, y) => { let best = 0; for (const { v: [a, b, c] } of back) { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d; if (u >= 0 && v >= 0 && u + v <= 1) best = Math.min(best, u * a[2] + v * b[2] + (1 - u - v) * c[2]); } return best; };
  const line = [[0.632, 0.925], [0.622, 0.88], [0.606, 0.83], [0.575, 0.775], [0.525, 0.725], [0.47, 0.67], [0.42, 0.61]];
  for (let i = 0; i + 1 < line.length; i++) { const p = (k, dx) => { const [x, y] = line[k], z = Math.max(...[-0.03, 0, 0.03].map((d) => at(x + d, y)).filter((v) => v < 0)); return [x + dx, y, z + 0.03 + (i % 2) * 0.0008 + Math.max(0, dx) * 0.7]; }; quad(p(i, 0.045), p(i + 1, 0.045), p(i + 1, -0.04), p(i, -0.04)); }
  quad([0.885, 0.37, 1.07], [0.885, 0.37, 0.83], [0.885, 0.79, 0.83], [0.885, 0.79, 1.07]);
  quad([0.69, 0.27, -2.12], [0.4, 0.27, -2.12], [0.4, 0.44, -2.12], [0.69, 0.44, -2.12]);
  return out;
}

/** The slanted ribs in the tail lamps, a picture in the model: the triangles there are cut into bands, every other one black. */
function ribs(bin) {
  const bands = [], cut = (poly, q, at) => { const under = [], over = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], da = q(a.p) - at, db = q(b.p) - at; (da <= 0 ? under : over).push(a); if (da < 0 !== db < 0 && Math.abs(da - db) > 1e-12) { const t = da / (da - db), m = { p: a.p.map((v, k) => v + (b.p[k] - v) * t), n: a.n.map((v, k) => v + (b.n[k] - v) * t) }; under.push(m); over.push(m); } } return [under, over]; };
  for (let i = bin.length - 1; i >= 0; i--) {
    const t = bin[i]; if (t.mat !== L.rib) continue; bin.splice(i, 1);
    const s = Math.sign(t.v[0][0]), outer = t.v.every((p) => Math.abs(p[0]) > 0.62 && p[2] > -2.2), q = outer ? ([x, y, z]) => s * x * 0.725 + z * 0.687 - (y - 0.89) * 0.75 : ([x, y, z]) => s * x * 0.948 + z * 0.32 - (y - 0.89) * 0.3, pitch = outer ? 0.0105 : 0.0125;
    let rest = t.v.map((p, k) => ({ p, n: t.n[k] })); const lo = Math.min(...t.v.map(q)), hi = Math.max(...t.v.map(q));
    for (let b = Math.floor(lo / pitch * 2); b * pitch / 2 < hi && rest.length > 2; b++) { const [under, over] = cut(rest, q, (b + 1) * pitch / 2); rest = over; for (let k = 1; k + 1 < under.length; k++) bands.push({ v: [under[0], under[k], under[k + 1]].map((c) => c.p), n: [under[0], under[k], under[k + 1]].map((c) => c.n), mat: b & 1 ? L.rib : MAT.black }); }
  }
  bin.push(...bands); return bands.length;
}

// ------------------------------------------------------------------ what nobody sees

/** Directions spread evenly over the sphere, from straight up down to y = `low`. */
const around = (n, low) => Array.from({ length: n }, (_, i) => { const y = 1 - (i + 0.5) / n * (1 - low), r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });
/**
 * Marks the triangles of `list` that are seen from far away (`dirs`) or from a place (`eyes`) past all of `list` and `others`:
 * they win a point of the picture, or lie less than `slack` behind what does (for those smaller than a point).
 */
function seen(list, others, dirs, eyes, slack = 0.0025) {
  const all = [...list, ...others], out = new Uint8Array(list.length), P = new Float64Array(all.length * 9); all.forEach((t, i) => t.v.forEach((p, k) => P.set(p, i * 9 + k * 3)));
  const Q = new Float64Array(P.length), ok = new Uint8Array(all.length);
  const picture = (res, back) => {
    const depth = new Float64Array(res * res).fill(-1e9), id = new Int32Array(res * res).fill(-1);
    for (let t = 0; t < all.length; t++) {
      if (!ok[t]) continue; const o = t * 9, ax = Q[o], ay = Q[o + 1], bx = Q[o + 3] - ax, by = Q[o + 4] - ay, cx = Q[o + 6] - ax, cy = Q[o + 7] - ay, area = bx * cy - by * cx; if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(ax + Math.min(0, bx, cx))), x1 = Math.min(res - 1, Math.ceil(ax + Math.max(0, bx, cx))), y0 = Math.max(0, Math.floor(ay + Math.min(0, by, cy))), y1 = Math.min(res - 1, Math.ceil(ay + Math.max(0, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const gx = x + 0.5 - ax, gy = y + 0.5 - ay, u = (gx * cy - gy * cx) / area, v = (bx * gy - by * gx) / area; if (u < 0 || v < 0 || u + v > 1) continue; const z = Q[o + 2] + u * (Q[o + 5] - Q[o + 2]) + v * (Q[o + 8] - Q[o + 2]), k = y * res + x; if (z > depth[k]) { depth[k] = z; id[k] = t; } }
    }
    for (let k = 0; k < id.length; k++) if (id[k] >= 0 && id[k] < list.length) out[id[k]] = 1;
    for (let t = 0; t < list.length; t++) { if (out[t] || !ok[t]) continue; const o = t * 9; for (let s = 0; s < 4 && !out[t]; s++) { const w = s === 0 ? [1 / 3, 1 / 3, 1 / 3] : [0, 1, 2].map((k) => (k === s - 1 ? 0.8 : 0.1)), x = Math.floor(w[0] * Q[o] + w[1] * Q[o + 3] + w[2] * Q[o + 6]), y = Math.floor(w[0] * Q[o + 1] + w[1] * Q[o + 4] + w[2] * Q[o + 7]); if (x < 0 || y < 0 || x >= res || y >= res) continue; if (back(w[0] * Q[o + 2] + w[1] * Q[o + 5] + w[2] * Q[o + 8], depth[y * res + x])) out[t] = 1; } }
  };
  for (const d of dirs) {
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...u), res = 1000, px = res / 5.2; u = u.map((x) => x / l); const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1] - 0.65, z = P[i + 2]; Q[i] = (x * u[0] + y * u[1] + z * u[2] + 2.6) * px; Q[i + 1] = (x * v[0] + y * v[1] + z * v[2] + 2.6) * px; Q[i + 2] = x * d[0] + y * d[1] + z * d[2]; }
    ok.fill(1); picture(res, (z, top) => z + slack >= top);
  }
  for (const e of eyes) for (const [f, u, v] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]]) {
    const res = 800, half = res / 2; ok.fill(1);
    for (let i = 0; i < P.length; i += 3) { const x = P[i] - e[0], y = P[i + 1] - e[1], z = P[i + 2] - e[2], far = x * f[0] + y * f[1] + z * f[2]; if (far < 0.03) { ok[Math.floor(i / 9)] = 0; continue; } Q[i] = ((x * u[0] + y * u[1] + z * u[2]) / far + 1) * half; Q[i + 1] = ((x * v[0] + y * v[1] + z * v[2]) / far + 1) * half; Q[i + 2] = 1 / far; }
    picture(res, (z, top) => 1 / z - slack <= 1 / Math.max(top, 1e-6));
  }
  return out;
}
/** Marks the neighbours of what is marked, too: the head moves a little. */
function next(list, marked) { const at = new Set(); list.forEach((t, i) => { if (marked[i]) t.v.forEach((p) => at.add(key(p))); }); list.forEach((t, i) => { if (t.v.some((p) => at.has(key(p)))) marked[i] = 1; }); }
/** `list` with about `share` of its triangles, no point more than `error` metres off; materials and sharp edges stay as they are. */
function simpler(list, share, error) {
  if (list.length < 50) return list;
  const m = weld(list), [index] = MeshoptSimplifier.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [0.4, 0.4, 0.4], null, Math.floor(m.i.length * share / 3) * 3, error, ['Prune', 'ErrorAbsolute']), out = [];
  const of = (l, i) => [l[i * 3], l[i * 3 + 1], l[i * 3 + 2]];
  for (let t = 0; t < index.length; t += 3) { const k = [index[t], index[t + 1], index[t + 2]]; out.push({ v: k.map((i) => of(m.p, i)), n: k.map((i) => of(m.n, i)), mat: m.mat[k[0]] }); }
  return out;
}
/**
 * One normal for all corners of a material that meet in a point and face nearly the same way (within `cos`). The model has
 * thousands of points whose corners differ by a hair: each would count as a sharp edge, and those are not made simpler.
 */
function smooth(list, cos = 0.9) {
  const at = new Map(); for (const t of list) t.v.forEach((p, k) => { const a = `${key(p)} ${t.mat}`; let l = at.get(a); if (!l) at.set(a, (l = [])); l.push([t, k]); });
  for (const l of at.values()) { const sums = []; for (const [t, k] of l) { const n = t.n[k]; let s = sums.find((q) => { const d = Math.hypot(...q.n) * Math.hypot(...n) || 1; return (q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2]) / d > cos; }); if (!s) sums.push((s = { n: [0, 0, 0], of: [] })); for (let j = 0; j < 3; j++) s.n[j] += n[j]; s.of.push([t, k]); } for (const s of sums) { const d = Math.hypot(...s.n) || 1, n = s.n.map((v) => v / d); for (const [t, k] of s.of) t.n[k] = n; } }
}

/** Leaves out what cannot be seen from anywhere (half of the model), and makes simple what is only seen from below or from the back seats. */
function hidden(bins) {
  // Wheels fill their arches: what is behind them is not seen.
  const discs = []; for (const [x, y, z] of WHEELS) for (const s of [1, -1]) for (const at of [x - 0.1, x + 0.09]) for (let i = 0; i < 20; i++) { const p = (k) => [s * at, y + 0.34 * Math.sin(k * Math.PI / 10), z + 0.34 * Math.cos(k * Math.PI / 10)]; discs.push({ v: [[s * at, y, z], p(i), p(i + 1)] }); }
  const inside = [...bins.cabin, ...bins.shell, ...bins.steering], top = seen(bins.body, [...inside, ...discs], around(64, -0.12), []), below = seen(bins.body, [...inside, ...discs], around(36, -1).filter((d) => d[1] < -0.12), []);
  const eyes = [[0.39, 1.12, -0.15], [0.38, 1.15, -0.16], [0.35, 1.1, -0.13], [0.42, 1.13, -0.17], [0.38, 1.08, -0.2], [0.39, 1.16, -0.25], [-0.39, 1.12, -0.15], [-0.37, 1.1, -0.2]], others = [[0, 1.05, -0.4], [0.3, 1.12, -0.82], [-0.3, 1.12, -0.82]], body = bins.body.filter((_, i) => top[i] || below[i]);
  const said = { body: [bins.body.length], cabin: [bins.cabin.length], shell: [bins.shell.length], steering: [bins.steering.length] };
  for (const part of ['cabin', 'shell']) {
    const rest = [...body, ...(part === 'cabin' ? bins.shell : bins.cabin)], front = seen(bins[part], [...rest, ...bins.steering], [], eyes, 0.003), back = seen(bins[part], [...rest, ...bins.steering], [], others, 0.003), out = seen(bins[part], rest, around(26, 0), [], 0.003);
    next(bins[part], front);
    const first = bins[part].filter((_, i) => front[i]), second = bins[part].filter((_, i) => !front[i] && (back[i] || out[i])); said[part].push(first.length, second.length);
    bins[part] = [...first, ...simpler(second, 0.3, 0.006)];
  }
  const wheel = seen(bins.steering, [], around(60, -0.6).filter((d) => d[2] < 0.35), [], 0.002); bins.steering = bins.steering.filter((_, i) => wheel[i]); said.steering.push(bins.steering.length);
  const above = bins.body.filter((_, i) => top[i]), under = bins.body.filter((_, i) => !top[i] && below[i]); said.body.push(above.length, under.length);
  bins.body = [...above, ...simpler(under, 0.15, 0.03)];
  // From inside one sees the window frames and the feet of the door mirrors, but the game cuts the body off just ahead of the
  // driver (playerModels.ts, hood): the cabin has them too.
  const frames = bins.body.filter((t) => t.mat !== MAT.paint && t.v.some((p) => p[2] < 0.86 && p[2] > -1.25 && p[1] > 0.86 && Math.abs(p[0]) < 0.97)), near = seen(frames, [...bins.cabin, ...bins.shell, ...bins.body.filter((t) => t.mat === MAT.paint)], [], eyes, 0.002);
  bins.cabin.push(...simpler(frames.filter((_, i) => near[i]), 0.5, 0.001)); said.cabin.push(bins.cabin.length);
  console.log('seen', JSON.stringify(said));
}
