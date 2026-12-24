// What is special about the BRZ when it is made from its model (bakeCar.mjs).
import * as THREE from 'three';
import { MAT, OWN } from '../materials.mjs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { weld } from '../mesh.mjs';

await MeshoptSimplifier.ready;

const bright = (c) => Math.max(c[0], c[1], c[2]), WHEELS = [[0.766, 0.316, 1.275], [0.772, 0.316, -1.296]];
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  red: { color: 0xa31a16, surface: [0.3, 0, 0, 0], metal: 0, rough: 0.6 },
  // Outside: grained plastic, the black rims, the cooler behind the grille, the two metals of an exhaust.
  satin: { color: 0x141517, surface: [0.3, 0, 0, 0], metal: 0, rough: 0.55 },
  rim: { color: 0x101113, surface: [0.28, 0, 0, 0], metal: 0.35, rough: 0.5 },
  disc: { color: 0x54575c, surface: [0, 0, 0, 0], metal: 0.75, rough: 0.5 },
  cooler: { color: 0x7d8185, surface: [0, 0, 0, 0], metal: 0.3, rough: 0.6 },
  dark: { color: 0x26282c, surface: [0.6, 0, 0, 0], metal: 0.85, rough: 0.16 },
  pipe: { color: 0xa9adb3, surface: [0, 0, 0, 0], metal: 0.9, rough: 0.2 },
  // Inside the headlamps: what shines, what mirrors it, and the glass of the lenses.
  mirror: { color: 0xc6ccd3, surface: [0.8, 0.16, 0, 0], metal: 0.45, rough: 0.2 },
  shade: { color: 0x7b8188, surface: [0.8, 0.07, 0, 0], metal: 0.6, rough: 0.25 },
  deep: { color: 0x33373c, surface: [0.9, 0.03, 0, 0], metal: 0.5, rough: 0.25 },
  // Inside the tail lamps, as they look through their clear red cover: the bent band, what lies within it, its ribs.
  band: { color: 0xc99a9a, surface: [0.8, 0, 0.34, 0], metal: 0.2, rough: 0.25 },
  rose: { color: 0x94666a, surface: [0.8, 0, 0.2, 0], metal: 0.3, rough: 0.3 },
  rib: { color: 0x5d3a3e, surface: [0.8, 0, 0.12, 0], metal: 0.3, rough: 0.3 },
  // Lamps that are off as long as nobody brakes or reverses: red ones, clear ones, and the ground behind a clear one.
  brake: { color: 0x6e0a08, surface: [0.95, 0, 0, 0], metal: 0, rough: 0.2 },
  clear: { color: 0x9aa0a6, surface: [0.8, 0, 0, 0], metal: 0.45, rough: 0.25 },
  bowl: { color: 0x2b2e33, surface: [0.9, 0, 0, 0], metal: 0.4, rough: 0.3 },
  marker: { color: 0xb3a07e, surface: [0.9, 0, 0, 0], metal: 0, rough: 0.3 },
  // The inside.
  soft: { color: 0x121315, surface: [0.08, 0, 0, 0], metal: 0, rough: 0.8 },
  hide: { color: 0x1d1f22, surface: [0.16, 0, 0, 0], metal: 0, rough: 0.6 },
  grey: { color: 0x3a3c40, surface: [0.35, 0, 0, 0], metal: 0.1, rough: 0.45 },
  silver: { color: 0x73777d, surface: [0.4, 0, 0, 0], metal: 0.65, rough: 0.35 },
  thread: { color: 0x43464b, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  cloth: { color: 0x202226, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));

/** Is this whole piece in the box (left and right alike)? x0 to x1 counts from the middle outwards. */
const within = (b, x0, x1, y0, y1, z0, z1) => {
  if (!b) return false;
  const [lo, hi] = b.lo[0] > -0.001 ? [b.lo[0], b.hi[0]] : b.hi[0] < 0.001 ? [-b.hi[0], -b.lo[0]] : [0, Math.max(-b.lo[0], b.hi[0])];
  return lo >= x0 && hi <= x1 && b.lo[1] >= y0 && b.hi[1] <= y1 && b.lo[2] >= z0 && b.hi[2] <= z1;
};
const size = (b) => Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]);

export default {
  licence: 'Changed from "2024 Subaru BRZ tS" by Ddiaz Design, CC BY-NC-SA 4.0; this file is under the same licence, not under the one of the game.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: { scale: 100, back: false, x: 0, y: 0.0011, z: 0 },
  wheel: { at: [0.766, 0.316, 1.275], radius: 0.316, width: 0.239, side: 1 },
  rim: 0.76,
  steering: { at: [0.356, 0.773, 0.209], tilt: 0.28, radius: 0.182 },
  looks,
  counts: { body: [45000, 15000, 6200, 1750], cabin: [60000, 22000, 6500, 1250], shell: [8000, 3500, 1000, 220], wheel: [5000, 1500, 370, 60] },
  lamps: { head: { lo: [0.463, 0.565, 1.553], hi: [0.77, 0.73, 1.93] }, tail: { lo: [0.41, 0.713, -1.988], hi: [0.715, 0.849, -1.776] } },

  sort({ m, c, n, rgb, box }) {
    const x = Math.abs(c[0]), light = bright(rgb);
    // ---- the front left wheel stands for all; the caps and the calipers keep no lettering.
    if (/Wheel1A/.test(m)) {
      const r = Math.hypot(c[1] - 0.316, c[2] - 1.275); if (c[0] < 0.6 || c[2] < 0 || r > 0.243) return null;
      return ['wheel', r < 0.034 || light < 0.25 ? L.rim : c[0] > 0.8 ? MAT.rim : L.disc];
    }
    if (/CalliperBadge|BadgeA|ManufacturerPlate|Textured/.test(m)) return null;
    if (/Calliper/.test(m)) return c[0] > 0.6 && c[2] > 0 ? ['wheel', MAT.caliper] : null;
    if (/EngineA/.test(m)) return c[1] < 0.42 ? ['body', MAT.trim] : null; // (under the bonnet nobody looks)
    if (/Paint_/.test(m)) return ['body', MAT.paint];

    // ---- glass. The lamps are left open, so that one sees into them; the inner side of the windows is left out.
    if (/Window_/.test(m)) {
      if (within(box, 0, 0.7, 0.86, 1.21, 0.14, 0.81)) return size(box) > 1.3 && box.hi[1] > 1.2 ? ['glass', MAT.screen] : null;
      if (within(box, 0, 0.53, 0.98, 1.2, -1.59, -0.96)) return box.hi[1] > 1.19 ? ['glass', MAT.glass] : null;
      if (within(box, 0.6, 0.77, 0.85, 1.17, -0.96, 0.49)) return box.hi[0] > 0.7655 || box.lo[0] < -0.7655 || Math.max(-box.lo[0], box.hi[0]) > 0.7325 && box.lo[2] < -0.9 ? ['glass', MAT.glass] : null;
      return null;
    }
    if (/red_glass/.test(m)) return within(box, 0.4, 0.72, 0.7, 0.86, -2, -1.78) ? null : ['body', c[2] < -2 ? L.brake : MAT.tail];
    if (/orange_glass/.test(m)) return ['body', L.marker];
    if (/LightA/.test(m)) {
      if (c[2] > 0) {
        if (x > 0.8) return null; // (behind the marker on the wing)
        if (within(box, 0.44, 0.78, 0.55, 0.74, 1.55, 1.95) && size(box) > 0.2) return ['body', light > 0.35 ? MAT.head : MAT.black]; // the bent band round the lamp, and its housing
        return ['body', light > 0.7 ? L.mirror : light > 0.35 ? L.shade : light > 0.15 ? L.deep : MAT.black];
      }
      if (within(box, 0, 0.23, 0.25, 0.36, -2.12, -2)) return x < 0.071 ? null : ['body', L.clear]; // reversing lights
      if (x < 0.3) return null; // (over the number plate, and behind the third brake light)
      if (within(box, 0.45, 0.63, 0.76, 0.83, -1.95, -1.82)) return ['body', L.bowl]; // the clear part (its lights: `lamps` below)
      if (light < 0.12) return ['body', MAT.black];
      return ['body', light > 0.7 ? L.band : light > 0.35 ? L.rose : L.rib];
    }

    // ---- grilles, and mats and nets inside that come with them.
    if (/GrilleNoAlpha1A/.test(m)) return ['body', L.cooler];
    if (/GrilleNoAlpha2A/.test(m)) return c[2] > 1 ? ['body', L.satin] : null;
    if (/Grille/.test(m)) {
      if (/NoAlpha3A/.test(m)) return ['cabin', L.soft]; // the top of the dash
      if (c[2] > 0.95) return /NoAlpha3A|NoAlpha4A/.test(m) ? ['cabin', L.soft] : ['body', MAT.trim];
      return x < 0.76 ? ['cabin', /NoAlpha9A/.test(m) ? L.grey : /Alpha8A/.test(m) ? L.hide : L.soft] : ['body', MAT.trim];
    }

    // ---- plastic, chrome and black parts, outside and inside.
    if (/Coloured/.test(m)) {
      // Badges and lettering: ahead and behind, and in the grille.
      if (within(box, 0, 0.07, 0.52, 0.59, 2.04, 2.12) || within(box, 0, 0.066, 0.74, 0.815, -2.06, -2.03) || within(box, 0.16, 0.342, 0.67, 0.705, -2.06, -2.01) || within(box, 0.28, 0.5, 0.32, 0.372, 1.98, 2.1) && c[0] > 0) return null;
      if (within(box, 0.28, 0.51, 0.2, 0.35, -2.1, -1.82)) return ['body', light > 0.3 ? L.pipe : L.dark]; // exhausts
      if (within(box, 0.79, 1.01, 0.78, 1.01, 0.14, 0.38)) return ['body', light < 0.08 ? MAT.lens : MAT.black]; // door mirrors
      if (c[1] > 1.15 && c[2] < -0.6 && x < 0.04) return ['body', MAT.black]; // the fin on the roof
      if (x < 0.7 && c[2] < 0.6 && c[2] > -1.5 && c[1] > 0.27 && !within(box, 0, 0.8, 0.78, 1.25, -1.66, 0.9) && !within(box, 0.6, 0.8, 0.8, 1.2, -1.1, 0.6)) return ['cabin', light > 0.4 ? L.silver : L.hide];
      if (light > 0.4) return ['body', L.pipe];
      return ['body', light < 0.1 || c[1] > 0.6 && c[2] < 0.95 || c[2] < -1.8 && c[1] > 0.6 ? MAT.black : L.satin];
    }

    // ---- the inside. The colours sit in a small texture: nearly black, dark, grey, silver, red; signs and seams have holes in it.
    if (/InteriorA/.test(m)) {
      const s = box, red = rgb[0] > 0.45 && rgb[1] < 0.35;
      // (Signs on the switches and on the hub are too small to be made of triangles: plain there.)
      const sign = rgb[3] < 0.95 || light > 0.97, hub = within(s, 0.27, 0.44, 0.68, 0.84, 0.14, 0.25), small = sign && (light > 0.3 && size(s) < 0.2 || x < 0.1 && c[1] < 0.6);
      const over = c[1] > 1.1, pillar = c[1] > 0.86 && x > 0.57 && c[2] > 0.02 && c[2] < 0.8 && n[1] < 0.72 && s.hi[1] > 1.1, start = c[0] > 0.11 && c[0] < 0.165 && c[1] > 0.605 && c[1] < 0.66 && c[2] > 0.322 && c[2] < 0.338, mat = start && light > 0.1 ? (red || sign ? L.red : L.silver) : hub || small ? L.hide : over && light > 0.05 ? L.grey : red ? L.red : sign ? L.thread : light > 0.4 ? (light < 0.515 || within(s, 0.09, 0.116, 0.765, 0.79, 0.3, 0.32) ? L.silver : L.hide) : light > 0.15 ? L.grey : light > 0.05 ? L.hide : L.soft;
      if (red && x < 0.03 && c[1] > 0.8 && c[2] > 0.3) return ['cabin', L.soft]; // (the hazard switch: made below)
      const turns = s.lo[0] > 0.17 && s.hi[0] < 0.545 && s.lo[1] > 0.59 && s.hi[1] < 0.95 && s.lo[2] > 0.12 && s.hi[2] < 0.3 && !(s.lo[2] > 0.25);
      if (turns) return ['steering', mat];
      return pillar || c[1] > 1.02 && !(c[2] < -0.45 && x < 0.52 && s.hi[1] < 1.12) ? ['shell', mat === L.soft ? L.cloth : mat] : ['cabin', mat];
    }
    return ['body', MAT.trim];
  },

  extra({ bins, mesh, add }) {
    // A dark lip on the rim: the one every wheel gets (tyres.ts, well) is bright.
    const lip = new THREE.LatheGeometry([[0.772, 0.279], [0.76, 0.2965], [0.735, 0.2965], [0.715, 0.25]].map(([r, x]) => new THREE.Vector2(r * 0.316, x * 0.239 / 0.6)), 64); mesh('wheel', turned(lip).translate(0.766, 0.316, 1.275), L.rim);
    lamps(bins, mesh);
    // The badge on the nose sits in a hole of the paint: close it.
    close(bins.body, MAT.paint, (p) => p[2] > 1.9 && Math.hypot(p[0] / 0.0735, (p[1] - 0.5595) / 0.0325) < 1);
    // So does the one on the steering wheel.
    close(bins.steering, L.hide, (p) => p[2] < 0.2 && Math.hypot((p[0] - 0.3575) / 0.034, (p[1] - 0.7725) / 0.018) < 1, -1);
    for (const l of Object.values(bins)) smooth(l);
    hidden(bins);
    // Dark walls behind the dash and in the doors: the coarse levels have fine cracks, and what lay behind them is gone.
    add('cabin', 6, 2, (u, v) => [-0.66 + 1.32 * u, 0.62 + 0.21 * v, 0.5], L.soft, true);
    for (const s of [1, -1]) add('cabin', 5, 3, (u, v) => [s * 0.768, 0.3 + 0.5 * v, -0.5 + 0.95 * u], L.soft, s < 0);
    // Black frames, plastic and pipes have far more triangles than anybody sees; lamps are looked at from near by.
    const kinds = [[[MAT.paint, MAT.trim], 1, 0], [[MAT.black, L.satin], 0.3, 0.0018], [[L.pipe, L.dark], 0.3, 0.0025]], rest = bins.body.filter((t) => !kinds.some(([m]) => m.includes(t.mat)));
    bins.body = [...kinds.flatMap(([m, share, error]) => { const l = bins.body.filter((t) => m.includes(t.mat)); return error ? simpler(l, share, error) : l; }), ...simpler(rest, 0.45, 0.0009)];
    // The hazard switch: its red sign.
    const g = new THREE.CircleGeometry(0.0085, 3, Math.PI / 2); g.rotateY(Math.PI).rotateX(0.29).translate(0, 0.8415, 0.3432); mesh('cabin', g, L.red);
  },
};

// ------------------------------------------------------------------ small things made here

/** A shape turned round Y, seen from outside, now round X with its top toward +X. */
const turned = (g) => { g.rotateZ(-Math.PI / 2); return g; };
/** The four round lights in the clear part of each tail lamp: a picture in the model, here a ring, a bowl and a lens. */
function lamps(bins, mesh) {
  const plate = bins.body.filter((t) => t.mat === L.bowl && t.v.every((p) => p[0] > 0.45 && p[0] < 0.63 && p[1] > 0.76 && p[1] < 0.83 && p[2] < -1.8));
  /** Where the plate is at x, y: its height over the triangle there, and which way it faces. */
  const on = (x, y) => { for (const t of plate) { const [a, b, c] = t.v, d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]), u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d; if (u >= -0.001 && v >= -0.001 && u + v <= 1.001) return [[x, y, u * a[2] + v * b[2] + (1 - u - v) * c[2]], t.n[0]]; } return null; };
  for (const [x, y, r] of [[0.5, 0.7925, 0.0125], [0.532, 0.795, 0.0115], [0.562, 0.7975, 0.01], [0.588, 0.7995, 0.008]]) {
    const q = on(x, y); if (!q) continue; const to = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...q[1]).normalize());
    for (const s of [1, -1]) for (const [points, mat] of [[[[r, 0], [r * 0.98, 0.0022], [r * 0.8, 0.002]], L.clear], [[[r * 0.8, 0.002], [r * 0.45, 0.0006]], L.bowl], [[[r * 0.45, 0.0006], [r * 0.4, 0.003], [r * 0.2, 0.0042], [0, 0.0045]], L.clear]]) {
      const g = new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(...p)), 14).applyQuaternion(to).translate(...q[0]); if (s < 0) mirrored(g); mesh('body', g, mat);
    }
  }
}
/** The same on the right side. */
function mirrored(g) { g.scale(-1, 1, 1); const i = g.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; return g; }

// ------------------------------------------------------------------ closing a hole

const key = (p) => `${Math.round(p[0] * 5000)},${Math.round(p[1] * 5000)},${Math.round(p[2] * 5000)}`;
/**
 * Takes all triangles of `mat` away that have a point where `inside` says so, and closes the hole with a sheet that goes on
 * smoothly from its edge. The sheet faces +Z or -Z; it follows a bent surface laid through what is round the hole.
 */
function close(bin, mat, inside, face = 1) {
  const gone = [], edges = new Map(), normals = new Map(), near = [];
  for (let i = bin.length - 1; i >= 0; i--) if (bin[i].mat === mat && bin[i].v.some(inside)) { gone.push(bin[i]); bin.splice(i, 1); }
  // The edge: the sides that only one of the triangles left has, and that were not an edge before.
  const mine = new Set(gone.flatMap((t) => t.v.map(key)));
  for (const t of bin) if (t.mat === mat) for (let k = 0; k < 3; k++) { const a = key(t.v[k]), b = key(t.v[(k + 1) % 3]); if (mine.has(a) && !normals.has(a) && t.n[k][2] * face > 0.3) normals.set(a, [t.v[k], t.n[k]]); if (mine.has(a) && mine.has(b)) edges.set(a < b ? `${a} ${b}` : `${b} ${a}`, 1); }
  const loop = [...normals.values()], mid = [0, 1, 2].map((k) => loop.reduce((s, q) => s + q[0][k], 0) / loop.length);
  loop.sort((a, b) => Math.atan2(a[0][1] - mid[1], a[0][0] - mid[0]) - Math.atan2(b[0][1] - mid[1], b[0][0] - mid[0]));
  const far = Math.max(...loop.map((q) => Math.hypot(q[0][0] - mid[0], q[0][1] - mid[1])));
  for (const t of bin) if (t.mat === mat) t.v.forEach((p, k) => { if (Math.hypot(p[0] - mid[0], p[1] - mid[1]) < far * 1.7 && t.n[k][2] * face > 0.3 && Math.abs(p[2] - mid[2]) < far) near.push(p); });
  // z = a + bx + cy + dx² + ey² + fxy, by least squares.
  const row = (p) => { const x = (p[0] - mid[0]) / far, y = (p[1] - mid[1]) / far; return [1, x, y, x * x, y * y, x * y]; }, A = Array.from({ length: 6 }, () => new Array(7).fill(0));
  for (const p of near) { const r = row(p); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) A[i][j] += r[i] * r[j]; A[i][6] += r[i] * p[2]; } }
  for (let i = 0; i < 6; i++) { let k = i; for (let j = i; j < 6; j++) if (Math.abs(A[j][i]) > Math.abs(A[k][i])) k = j; [A[i], A[k]] = [A[k], A[i]]; for (let j = 0; j < 6; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let l = i; l < 7; l++) A[j][l] -= f * A[i][l]; } }
  const w = A.map((r, i) => r[6] / r[i]), fit = (p) => row(p).reduce((s, v, i) => s + v * w[i], 0), RINGS = 4;
  const slope = (p) => { const x = (p[0] - mid[0]) / far, y = (p[1] - mid[1]) / far, n = [-(w[1] + 2 * w[3] * x + w[5] * y) / far, -(w[2] + 2 * w[4] * y + w[5] * x) / far, 1], l = Math.hypot(...n) * face; return n.map((v) => v / l); };
  const at = (i, k) => { const [p, n] = loop[i % loop.length], t = 1 - k / RINGS, q = [mid[0] + (p[0] - mid[0]) * t, mid[1] + (p[1] - mid[1]) * t, 0], s = slope(q), m = n.map((v, j) => v * t * t + s[j] * (1 - t * t)), l = Math.hypot(...m); q[2] = fit(q) + (p[2] - fit(p)) * t * t; return [k === 0 ? p : q, k === 0 ? n : m.map((v) => v / l)]; };
  const put = (...c) => { if (face < 0) c.reverse(); bin.push({ v: c.map((q) => q[0]), n: c.map((q) => q[1]), mat }); };
  for (let i = 0; i < loop.length; i++) for (let k = 0; k < RINGS; k++) { const a = at(i, k), b = at(i + 1, k), c = at(i + 1, k + 1), d = at(i, k + 1); put(a, b, d); if (k < RINGS - 1) put(b, c, d); }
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
  const discs = []; for (const [x, y, z] of WHEELS) for (const s of [1, -1]) for (const at of [x - 0.1, x + 0.09]) for (let i = 0; i < 20; i++) { const p = (k) => [s * at, y + 0.3 * Math.sin(k * Math.PI / 10), z + 0.3 * Math.cos(k * Math.PI / 10)]; discs.push({ v: [[s * at, y, z], p(i), p(i + 1)] }); }
  const inside = [...bins.cabin, ...bins.shell, ...bins.steering], top = seen(bins.body, [...inside, ...discs], around(64, -0.12), []), below = seen(bins.body, [...inside, ...discs], around(36, -1).filter((d) => d[1] < -0.12), []);
  const eyes = [[0.357, 1.063, -0.16], [0.35, 1.09, -0.17], [0.32, 1.05, -0.14], [0.39, 1.07, -0.18], [0.35, 1.03, -0.2], [0.36, 1.1, -0.25], [-0.357, 1.07, -0.16], [-0.34, 1.05, -0.2]], others = [[0.0, 1.0, -0.4], [0.28, 1.08, -0.86], [-0.28, 1.08, -0.86]], body = bins.body.filter((_, i) => top[i] || below[i]);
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
  const frames = bins.body.filter((t) => t.mat !== MAT.paint && t.v.some((p) => p[2] < 0.62 && p[2] > -1.1 && p[1] > 0.8 && Math.abs(p[0]) < 0.87)), near = seen(frames, [...bins.cabin, ...bins.shell, ...bins.body.filter((t) => t.mat === MAT.paint)], [], eyes, 0.002);
  bins.cabin.push(...simpler(frames.filter((_, i) => near[i]), 0.5, 0.001)); said.cabin.push(bins.cabin.length);
  console.log('seen', JSON.stringify(said));
}
