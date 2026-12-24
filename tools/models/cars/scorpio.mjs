// What is special about the Scorpio when it is made from its model (bakeCar.mjs).
import * as THREE from 'three';
import { MAT, OWN } from '../materials.mjs';
import { readModel } from '../gltf.mjs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { compact, openness, simplify, weld, WHEEL_DIRS } from '../mesh.mjs';

await MeshoptSimplifier.ready;

const RIM = { at: [0.39, 1.2035, 0.417], tilt: 0.405, radius: 0.178 };
const WHEELS = [[0.787, 0.38, 1.479], [0.787, 0.38, -1.273]], HUB = WHEELS[0], PLACE = { scale: 1, back: true, x: 0, y: 0, z: -0.086 };
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  // Outside: the dull black of arches, sills and bumpers; the black of frames and grille; the silver of bars, rails and plates; what is behind gaps.
  clad: { color: 0x141517, surface: [0.12, 0, 0, 0], metal: 0, rough: 0.62 },
  frame: { color: 0x0a0b0c, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.45 },
  seal: { color: 0x08090a, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.8 }, // round the doors, seen through the windows
  slat: { color: 0x1b1c1f, surface: [0.35, 0, 0, 0], metal: 0.1, rough: 0.45 },
  alloy: { color: 0x7f8d94, surface: [0.4, 0, 0, 0], metal: 0.35, rough: 0.38 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  mirror: { color: 0x8b979d, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.15 },
  // Wheels: black, with silver faces.
  rim: { color: 0x0c0d0e, surface: [0.35, 0, 0, 0], metal: 0.2, rough: 0.45 },
  face: { color: 0x8794a0, surface: [0.4, 0, 0, 0], metal: 0.45, rough: 0.32 },
  disc: { color: 0x303337, surface: [0, 0, 0, 0], metal: 0.7, rough: 0.45 },
  // Headlamps: housing, its grey parts, the silver hooks under the lenses.
  house: { color: 0x101113, surface: [0.7, 0, 0, 0], metal: 0.1, rough: 0.4 },
  fins: { color: 0x2b2c2b, surface: [0.6, 0, 0, 0], metal: 0.1, rough: 0.45 },
  hook: { color: 0x8fa0a8, surface: [0.7, 0.08, 0, 0], metal: 0.5, rough: 0.25 },
  // Tail lamps, as all this looks through their red cover: the band of light, the frame round it, what is behind that, the reversing light, its ribs.
  glow: { color: 0xd01a14, surface: [0.85, 0, 0.75, 0], metal: 0, rough: 0.25 },
  wine: { color: 0x860f14, surface: [0.7, 0, 0.06, 0], metal: 0, rough: 0.25 },
  back: { color: 0x9c2119, surface: [0.9, 0, 0.12, 0], metal: 0, rough: 0.3 },
  pink: { color: 0xc4545f, surface: [0.9, 0, 0.1, 0], metal: 0.1, rough: 0.25 },
  pale: { color: 0xd8b4b6, surface: [0.9, 0, 0, 0], metal: 0.1, rough: 0.25 },
  clear: { color: 0xc9ccce, surface: [0.8, 0, 0, 0], metal: 0.2, rough: 0.3 },
  reflect: { color: 0xb00f14, surface: [0.9, 0, 0.1, 0], metal: 0, rough: 0.25 },
  // The inside: dark leather, its orange-brown, cream, hard dark plastic, glossy black, carpet, belts, silver, signs.
  hide: { color: 0x232021, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.68 },
  tan: { color: 0xa85434, surface: [0.12, 0, 0, 0], metal: 0, rough: 0.6 },
  cream: { color: 0xbd9f88, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  pearl: { color: 0xb8b0aa, surface: [0, 0, 0, 0], metal: 0, rough: 0.85 },
  hard: { color: 0x141416, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.55 },
  gloss: { color: 0x08090a, surface: [0.7, 0, 0, 0], metal: 0, rough: 0.3 },
  carpet: { color: 0x1c1c1c, surface: [0, 0, 0, 0], metal: 0, rough: 0.98 },
  cloth: { color: 0x101010, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  silver: { color: 0x7c8a92, surface: [0.35, 0, 0, 0], metal: 0.4, rough: 0.38 },
  red: { color: 0xb01a1e, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  lamp: { color: 0xd9d8d2, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.4 },
  sign: { color: 0xb9bcc0, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
  sky: { color: 0x2f7fc0, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));
/** Plastic and metal without soft reflections: only its shape counts when triangles are taken away, and it gets normals of its own afterwards. */
const PLAIN = [L.clad, L.frame, L.seal, L.slat, L.house, L.fins, L.hard, L.gloss, L.carpet, L.cloth];
/** Marks on a triangle's material that `extra` takes off again: is there on the other side, too; belongs to the cover of a tail lamp. */
const BOTH = 100, COVER = 200;

/** Is this whole piece in the box (left and right alike)? x0 to x1 counts from the middle outwards. */
const within = (b, x0, x1, y0, y1, z0, z1) => {
  if (!b) return false;
  const [lo, hi] = b.lo[0] > -0.001 ? [b.lo[0], b.hi[0]] : b.hi[0] < 0.001 ? [-b.hi[0], -b.lo[0]] : [0, Math.max(-b.lo[0], b.hi[0])];
  return lo >= x0 && hi <= x1 && b.lo[1] >= y0 && b.hi[1] <= y1 && b.lo[2] >= z0 && b.hi[2] <= z1;
};
const size = (b) => Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]);
/** The name of the thing a triangle belongs to. (The last name on its path has its material in it, and those say little.) */
const node = (o) => o.split('/').at(-2);
/** What changes sides: this one is made for driving on the left, its steering wheel is on the right. */
const INSIDE = /^(scorpio_n_int_|int_door_|movsteer|speedo_lights|roof_lights|scorpion_screen_glass)/;
/** Written signs are read below (`signs`): as they come they are whole sheets, the writing is only a picture on them. */
const WRITTEN = /^(movsteer_1\.0\.[34]|scorpio_n_int_seats-stiches|scorpio_n_ext_1\.2|scorpio_n_int_roof\.4|boot\.5|scorpio_n_ext_chassis\.3)/;
/** What the materials of the inside are; their names come from where they were used first. */
const INNER = { 'wheel_rf.0': 'hard', 'wheel_rf.1': 'silver', 'wheel_rf.2': 'gloss', 'wheel_rf.3': 'red', 'movsteer_1.0.5': 'hide', 'scorpio_n_int_dashboard.6': 'tan', 'scorpio_n_int_sidewall.7': 'cream', 'sunroof_m.1': 'pearl', 'foglight_m.0': 'hard', 'scorpio_n_int_body.1': 'carpet', 'scorpio_n_int_body.2': 'cloth', 'headlight_f.2': 'hard', 'taillight_r.6': 'silver', right_front_light: 'lamp' };

/**
 * The tool has no entry for a level made in a way of its own, so such are handed in where the levels are counted: `own(k, s, before)` gets the
 * tool's level k and the one before, and gives another one or null.
 */
const withOwn = (counts, own) => Object.assign([...counts], { map(f) { let before = null; return [...counts].map((n, k) => { const s = f(n, k), mine = own(k, s, before); before = s; return mine ?? s; }); } });

export default {
  licence: 'Changed from "2022 Mahindra Scorpio-N" by BHP3D, CC BY 4.0.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: PLACE,
  mirror: ({ o }) => INSIDE.test(node(o)),
  wheel: { at: HUB, radius: 0.38, width: 0.265, side: 1 },
  rim: 0.655,
  steering: RIM,
  looks,
  counts: { wheel: withOwn([5000, 1500, 400, 60], (k) => (k < 2 ? null : wheel(k))), body: withOwn([43000, 15000, 6500, 1600], body), cabin: withOwn([43000, 16000, 5000, 1000], cabin), steering: withOwn([9000, 3650, 900, 100], (k, s) => (k < 2 ? and(s, signs[k].steering) : null)) },
  lamps: { head: { lo: [0.523, 0.923, 1.93], hi: [0.828, 1.05, 2.1] }, tail: { lo: [0.58, 1.055, -2.14], hi: [0.797, 1.3, -1.98] } },

  sort({ m, o, c, n, box }) {
    const what = node(o), x = Math.abs(c[0]);
    if (WRITTEN.test(m)) return null;
    // ---- the front left wheel stands for all, without its tyre (tyres.ts has it); its cap keeps no badge.
    if (/^wheel_rf/.test(what)) {
      if (c[0] < 0 || c[2] < 0 || size(box) > 0.7 || m === 'wheel_rf.1' && within(box, 0.86, 0.88, 0.36, 0.396, 1.45, 1.51)) return null;
      return ['wheel', m === 'wheel_rf.3' ? MAT.caliper : m === 'wheel_rf.1' ? L.face : m === 'wheel_rf.0' ? L.disc : L.rim];
    }

    // ---- the inside.
    if (INSIDE.test(what)) {
      if (/^movsteer/.test(what)) return within(box, 0.36, 0.42, 1.18, 1.23, 0.37, 0.4) ? null : ['steering', L[INNER[m]]];
      // Dials, needles and both screens are drawn by the game (src/render/cars/scorpio.ts).
      if (/^speedo_lights|screen_glass/.test(what) || within(box, 0.23, 0.56, 1.14, 1.26, 0.68, 0.735) && size(box) < 0.12) return null;
      if (/dashboard$/.test(what) && within(box, 0.54, 0.61, 1.14, 1.165, 0.64, 0.66)) return null; // (the frame of a name on the dash)
      const part = /_(roof|sidewall)$|^roof_lights/.test(what) ? 'shell' : 'cabin';
      return [part, L[INNER[m]] ?? L.hard];
    }

    // ---- glass: only its outer side. The lamps are left open, so that one sees into them.
    if (/^glass/.test(m)) {
      if (/^taillight_r_glass/.test(what) && size(box) > 0.5) return ['body', COVER + L.back];
      if (!/^(windscreen|window_|sunroof)/.test(what)) return null;
      const out = what === 'windscreen' ? n[1] * 0.5 + n[2] : what === 'windscreen_r' ? -n[2] : what === 'sunroof_glass' ? n[1] : n[0] * Math.sign(c[0]);
      return out > 0.25 ? ['glass', what === 'windscreen' ? MAT.screen : MAT.glass] : null;
    }
    if (/^sunroof/.test(what)) return m === 'sunroof_m.1' ? ['shell', L.pearl] : [['body', L.frame], ['shell', L.hard]];
    if (what === 'int_boot') return ['cabin', L[INNER[m]] ?? L.hard];

    // ---- the lamps.
    if (/^indicator_[lr]m/.test(what)) return c[0] < 0 ? ['body', BOTH + MAT.amber] : null;
    if (/^indicator_[lr]r/.test(what)) return ['body', MAT.amber];
    // (The two headlamps of the file are not alike: the left one is right, and stands for both.)
    if (/^(headlight|indicator)/.test(what)) return c[0] < 0 ? null : ['body', BOTH + (/^indicator/.test(what) || m === 'headlight_f.3' ? MAT.amber : what === 'headlight_led' ? MAT.head : m === 'wheel_rf.1' ? L.hook : m === 'headlight_f.2' ? L.fins : L.house)];
    if (/^foglight_[lr]$/.test(what)) return ['body', MAT.head];
    if (what === 'foglight_m') return ['body', L.house];
    if (/^(breaklight|taillight|reverselight)/.test(what)) {
      if (/^breaklight_m/.test(what)) return ['body', m === 'breaklight_r' ? L.glow : m === 'wheel_rf.2' ? L.frame : L.wine];
      if (c[1] < 0.7) return ['body', /^breaklight/.test(what) ? L.reflect : m === 'headlight_f.2' ? L.slat : L.clear];
      if (/^breaklight|led$/.test(what)) return ['body', L.glow];
      return ['body', m === 'foglight_m.0' ? (size(box) > 0.4 ? L.wine : L.house) : m === 'wheel_rf.2' ? L.house : m === 'taillight_r.6' ? L.pale : m === 'taillight_r.5' ? (size(box) > 0.3 ? L.glow : L.pink) : L.pink];
    }

    // ---- badges, names and number plates with what holds them.
    if (what === 'boot' && (m === 'wheel_rf.3' || m === 'wheel_rf.1' && !(c[0] > 0 && within(box, 0.38, 0.56, 1.12, 1.16, -2.26, -2.2)) || within(box, 0, 0.25, 0.84, 0.98, -2.24, -2.2) && size(box) > 0.4)) return null;
    if (what === 'boot' && m === 'wheel_rf.2' && within(box, 0.35, 0.6, 0.72, 0.78, -2.25, -2.17)) return null;
    if (what === 'chassis' && within(box, 0, 0.0665, 0.93, 1.03, 2.24, 2.29)) return null;
    if (what === 'scorpio_n_ext_4' && within(box, 0, 0.23, 0.44, 0.58, 2.31, 2.34)) return null;
    if (within(box, 0.75, 0.785, 1.32, 1.35, -1.86, -1.75)) return null;

    // (The box round a tail lamp is seen through its red cover, too.)
    if (what === 'scorpio_n_ext_chassis' && m === 'wheel_rf.2' && within(box, 0.56, 0.83, 1, 1.69, -2.16, -1.8)) return ['body', L.wine];

    // ---- both door mirrors are the one on the driver's side: it is turned to the right, and the game shows the left one on both sides.
    const mirror = within(box, 0.82, 1.15, 1.2, 1.42, 0.45, 0.8) ? BOTH : 0;
    if (mirror && c[0] > 0) return null;
    // (The frames of the side windows are black outside; the paint of their inner side is so near behind that a simpler one stands before it.)
    if (m === 'primary' && what === 'boot' && c[1] > 1.236 && c[1] < 1.33 && c[2] < -2 && n[2] < 0) return null; // (full of round holes, behind the black panel under the rear window)
    if (m === 'primary') return ['body', /^door_/.test(what) && !mirror && c[1] > 1.25 + 0.062 * Math.min(1, Math.max(0, (-0.75 - c[2]) * 4)) ? L.frame : mirror + MAT.paint];
    if (m === 'wheel_rf.1') return ['body', mirror + (mirror ? L.mirror : L.alloy)];
    if (mirror) return ['body', mirror + MAT.black];
    if (/^door_/.test(what)) return ['body', within(box, 0.64, 0.87, 0.4, 1.73, -1.25, 0.88) && size(box) > 1 ? L.seal : c[1] < 0.6 ? L.clad : L.frame];
    if (what === 'scorpio_n_ext_1' && within(box, 0.6, 0.79, 0.45, 1.7, -1.2, 0.85) && size(box) > 0.8 || what === 'chassis' && within(box, 0, 0.75, 1.1, 1.3, 0.9, 1.4) && size(box) > 1) return ['body', L.seal];
    if (what === 'boot' || c[1] > 1.1) return ['body', c[1] < 0.75 && what === 'boot' ? L.clad : L.frame];
    return ['body', what === 'scorpio_n_ext_4' && c[2] > 2 && c[1] > 0.5 && x < 0.52 || what === 'scorpio_n_ext_3' && c[2] > 2.2 && c[1] > 0.58 ? L.slat : L.clad];
  },

  extra({ bins, mesh, add }) {
    const body = [], covers = [], other = (t) => ({ mat: t.mat, v: t.v.map(([x, y, z]) => [-x, y, z]).reverse(), n: t.n.map(([x, y, z]) => [-x, y, z]).reverse() });
    for (const t of bins.body) {
      if (t.mat >= COVER) covers.push({ ...t, mat: t.mat - COVER });
      else if (t.mat >= BOTH) {
        t.mat -= BOTH; if (t.v[0][1] > 1.2) t.v = t.v.map(([x, y, z]) => [x - Math.sign(x) * 0.012, y, z]); // (door mirrors a little nearer: others take the car to be this wide)
        if (t.mat === MAT.head) t.v = t.v.map(([x, y, z]) => [x, y, z + 0.006]); // (its bowl is so near behind it that a simpler one stands before it)
        body.push(t, other(t));
      } else body.push(t);
    }
    // Bowls and lenses of the lamps are open at the back, and some face that way: all of them face out of the car.
    for (const t of body) if ([L.pink, L.pale, L.clear, L.fins, L.house, L.hook, MAT.head].includes(t.mat)) { const ahead = t.v[0][2] > 0 ? 1 : -1; if ((t.n[0][2] + t.n[1][2] + t.n[2][2]) * ahead < -0.3) { t.v.reverse(); t.n = t.n.map((n) => n.map((x) => -x)).reverse(); } }
    bins.body = body;
    // The badge on the boot and the one on the steering wheel sat in hollows of their own shape.
    flatten(bins.body.filter((t) => t.mat === MAT.paint && t.v[0][2] < -2 && Math.abs(t.v[0][0]) < 0.3), (p) => p, (p) => p, 0.0665, 1.02, 1.119);
    const c = Math.cos(RIM.tilt), s = Math.sin(RIM.tilt), [rx, ry, rz] = RIM.at;
    flatten(bins.steering.filter((t) => t.mat === L.hide), ([x, y, z]) => [x - rx, (y - ry) * c + (z - rz) * s, (z - rz) * c - (y - ry) * s], ([x, y, z]) => [x + rx, y * c - z * s + ry, y * s + z * c + rz], 0.0265, -0.03, 0.0125, bins.steering);
    written();
    for (const k of Object.keys(bins)) { smooth(bins[k]); bins[k] = thin(bins[k], k === 'wheel'); }
    // The red cover of a tail lamp stands behind its lamps instead: there it shows in the gaps between them.
    for (const t of covers) if (t.n[0][2] < 0.3) bins.body.push({ ...t, v: t.v.map((p, k) => p.map((v, j) => v - t.n[k][j] * 0.03)) });
    hidden(bins);
    // The lip every wheel gets (tyres.ts, well) is much brighter than this rim: one in its own silver before it.
    mesh('wheel', turned(new THREE.LatheGeometry([[0.66, 0.281], [0.65, 0.299], [0.636, 0.2995], [0.62, 0.27]].map(([r, x]) => new THREE.Vector2(r * 0.38, x * 0.265 / 0.6)), 72)).translate(...HUB), L.face);
    // The same outside, behind lamps and grille, the openings of both bumpers, the sills: on the simpler levels there are cracks at the edges.
    const wall = (from, to, low, high, at, n) => { for (let i = 0; i < 6; i++) { const [a, b] = [i / 6, (i + 1) / 6].map((t) => from + (to - from) * t), c = [[a, low], [b, low], [b, high], [a, high]].map(([t, y]) => at(t, y)); for (const k of [[0, 1, 2], [0, 2, 3]]) { const v = k.map((j) => c[j]), e = v[1].map((x, j) => x - v[0][j]), g = v[2].map((x, j) => x - v[0][j]), f = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; if (f[0] * n[0] + f[1] * n[1] + f[2] * n[2] < 0) v.reverse(); bins.body.push({ v, n: v.map(() => n), mat: L.hole }); } } };
    wall(-0.8, 0.8, 0.8, 1.04, (x, y) => [x, y, 2.1 - 0.33 * x * x], [0, 0, 1]);
    wall(-0.6, 0.6, 0.97, 1.085, (x, y) => [x, y, 2.02 - 0.33 * x * x], [0, 0, 1]);
    for (const s of [1, -1]) wall(1, 1.98, 0.76, 0.84, (z, x) => [s * x, 1.175 - (z - 1) * 0.122, z], [0, 1, 0]); // (under the gap beside the bonnet)
    wall(-0.84, 0.84, 0.26, 0.74, (x, y) => [x, y, 2.15 - 0.36 * x * x], [0, 0, 1]);
    wall(-0.8, 0.8, 0.45, 0.9, (x, y) => [x, y, -2.08 + 0.15 * x * x], [0, 0, -1]);
    for (const s of [1, -1]) wall(-0.8, 0.95, 0.33, 0.6, (z, y) => [s * 0.79, y, z], [s, 0, 0]);
    // Dark walls behind the gaps between door, pillar and floor, and behind the dash: the coarse levels have fine cracks, and what lay behind them is gone.
    for (const s of [1, -1]) add('cabin', 6, 3, (u, v) => [s * (0.838 - 0.01 * v), 0.4 + 0.8 * v, -1.25 + 2.2 * u], L.hard, s < 0);
    add('cabin', 6, 8, (u, v) => [-0.84 + 1.68 * u, 0.44, -1.6 + 2.55 * v], L.carpet, true);
    add('cabin', 6, 3, (u, v) => [-0.8 + 1.6 * u, 0.44 + 0.8 * v, 0.95], L.hard, true);
    all = bins.body; room = bins.cabin; rims = bins.wheel;
    console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

// ------------------------------------------------------------------ small things made here

const key = (p) => `${Math.round(p[0] * 5000)},${Math.round(p[1] * 5000)},${Math.round(p[2] * 5000)}`;
/** A shape turned round Y, seen from outside, now round X with its top toward +X. */
const turned = (g) => { g.rotateZ(-Math.PI / 2); return g; };
/**
 * Presses a hollow flat: every point of `near` with |x| < `wide` and y from `low` to `high`, as `to` sees it (looking along +Z), moves onto the
 * sheet between what is left and right of it. No triangle is lost, so there is no hole. `from`: the way back.
 */
function flatten(near, to, from, wide, low, high, cover = null) {
  const turn = (f, n) => { const a = f(n), b = f([0, 0, 0]); return a.map((x, k) => x - b[k]); }, was = near.map((t) => ({ v: t.v.map(to), n: t.n.map((n) => turn(to, n)) })).filter((t) => t.n.every((n) => n[2] < -0.3) && t.v.some((p) => Math.abs(p[0]) < wide * 2 && p[1] > low - 0.03 && p[1] < high + 0.03));
  /** The outermost place at x, y. */
  const at = (x, y) => { let best = null; for (const { v: [a, b, c], n } of was) { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d, w = 1 - u - v; if (u < -0.001 || v < -0.001 || w < -0.001) continue; const z = u * a[2] + v * b[2] + w * c[2]; if (!best || z < best.z) best = { z, n: [0, 1, 2].map((k) => u * n[0][k] + v * n[1][k] + w * n[2][k]) }; } return best; };
  const rows = new Map(), row = (y) => { const k = Math.round(y * 1e5); if (!rows.has(k)) rows.set(k, [at(wide, y), at(-wide, y)]); return rows.get(k); }; let moved = 0;
  for (const t of near) t.v.forEach((q, k) => {
    const p = to(q); if (Math.abs(p[0]) >= wide || p[1] <= low || p[1] >= high) return;
    const [a, b] = row(p[1]); if (!a || !b || p[2] > Math.min(a.z, b.z) + 0.03) return; const s = (p[0] + wide) / (2 * wide);
    t.v[k] = from([p[0], p[1], b.z + (a.z - b.z) * s]); t.n[k] = turn(from, a.n.map((x, j) => b.n[j] + (x - b.n[j]) * s)); moved++;
  });
  // (There was nothing behind the badge of the steering wheel: a sheet of its own over the place, a hair's breadth before it.)
  if (cover) for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const p = (a, b) => { const y = low + (high - low) * b / 6, [l, r] = row(y), s = a / 6; return l && r ? { v: from([wide * (2 * s - 1), y, r.z + (l.z - r.z) * s - 0.0003]), n: turn(from, l.n.map((x, k) => r.n[k] + (x - r.n[k]) * s)) } : null; }, c = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
    if (c.every(Boolean)) for (const k of [[0, 2, 1], [0, 3, 2]]) cover.push({ v: k.map((q) => c[q].v), n: k.map((q) => c[q].n), mat: near[0].mat });
  }
  console.log('flat:', moved, 'points');
}

/** What is written on switches and dash, for High and for Medium, as small sheets: [0] rows of half a millimetre, [1] of one. */
const signs = [0, 1].map(() => ({ cabin: [], steering: [] }));
/** What is not taken over: both screens and the dials (the game draws them), names, warnings of the airbag. Left, top, right, bottom in the picture, 0..1. */
const UNWANTED = [[0, 0, 0.72, 0.29], [0, 0.29, 0.5, 0.48], [0.45, 0.26, 0.72, 0.32], [0.49, 0.5, 1, 0.76], [0.84, 0.17, 1, 0.31]];
/**
 * Signs come as sheets with a picture that is clear round the writing. Each is cut into rows, and what is not clear in a row becomes a strip.
 * They are moved to the other side as they are, not mirrored with what they stand on: nobody can read mirror writing.
 */
function written() {
  const { parts, colorAt } = readModel(`${process.argv[3] ?? 'car_models/raw'}/scorpio`);
  for (const q of parts) {
    const what = node(q.path); if (q.material !== 'movsteer_1.0.3' || !/^(movsteer|int_door|scorpio_n_int_(dash|console))/.test(what)) continue;
    const at = (i) => [-q.p[i * 3] + PLACE.x, q.p[i * 3 + 1], -q.p[i * 3 + 2] + PLACE.z], up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, ids = new Map(), of = Array.from({ length: q.p.length / 3 }, (_, i) => { const k = key(at(i)); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); });
    for (let t = 0; t < q.i.length; t += 3) { up[root(of[q.i[t + 1]])] = root(of[q.i[t]]); up[root(of[q.i[t + 2]])] = root(of[q.i[t]]); }
    const pieces = new Map(); for (let t = 0; t < q.i.length; t += 3) { const r = root(of[q.i[t]]); if (!pieces.has(r)) pieces.set(r, []); pieces.get(r).push([q.i[t], q.i[t + 1], q.i[t + 2]]); }
    for (const l of pieces.values()) {
      const uv = l.flat().map((i) => [q.uv[i * 2], q.uv[i * 2 + 1]]), box = [Math.min(...uv.map((x) => x[0])), Math.min(...uv.map((x) => x[1])), Math.max(...uv.map((x) => x[0])), Math.max(...uv.map((x) => x[1]))], mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      if (UNWANTED.some(([a, b, c, d]) => mid[0] > a && mid[1] > b && mid[0] < c && mid[1] < d)) continue;
      const xs = l.flat().map((i) => at(i)[0]), shift = -(Math.min(...xs) + Math.max(...xs));
      for (const k of l) {
        const v = k.map((i) => { const p = at(i); return [p[0] + shift, p[1], p[2]]; }), w = k.map((i) => [q.uv[i * 2], q.uv[i * 2 + 1]]), n = [0, 1, 2].map((j) => -(q.n[k[0] * 3 + j] + q.n[k[1] * 3 + j] + q.n[k[2] * 3 + j]) / 3 * (j === 1 ? -1 : 1)), long = Math.hypot(...n) || 1;
        const d = (w[1][1] - w[2][1]) * (w[0][0] - w[2][0]) + (w[2][0] - w[1][0]) * (w[0][1] - w[2][1]); if (Math.abs(d) < 1e-9) continue;
        const place = (a, b) => { const x = ((w[1][1] - w[2][1]) * (a - w[2][0]) + (w[2][0] - w[1][0]) * (b - w[2][1])) / d, y = ((w[2][1] - w[0][1]) * (a - w[2][0]) + (w[0][0] - w[2][0]) * (b - w[2][1])) / d; return [0, 1, 2].map((j) => x * v[0][j] + y * v[1][j] + (1 - x - y) * v[2][j] + n[j] / long * 0.0003); };
        const o = place(w[0][0], w[0][1]), far = (a, b) => Math.hypot(...place(w[0][0] + a, w[0][1] + b).map((x, j) => x - o[j])) / 0.01, along = 0.0002 / far(0.01, 0);
        for (const [level, high] of [[0, 0.0005], [1, 0.001]]) {
          const step = high / far(0, 0.01), low = Math.min(...w.map((x) => x[1])), rows = Math.round((Math.max(...w.map((x) => x[1])) - low) / step);
          for (let r = 0; r < rows; r++) {
            const b = low + (r + 0.5) * step, cross = []; for (let i = 0; i < 3; i++) { const [p, e] = [w[i], w[(i + 1) % 3]]; if ((p[1] < b) !== (e[1] < b)) cross.push(p[0] + (e[0] - p[0]) * (b - p[1]) / (e[1] - p[1])); }
            if (cross.length < 2) continue; const from = Math.min(...cross), to = Math.max(...cross), steps = Math.max(1, Math.round((to - from) / along)); let start = -1, sum = [0, 0, 0], n0 = 0;
            for (let i = 0; i <= steps; i++) {
              const c = i < steps ? colorAt(q, from + (to - from) * (i + 0.5) / steps, b) : null, on = c && c[3] > 0.5 && Math.max(c[0], c[1], c[2]) > 0.25;
              if (on) { if (start < 0) { start = i; sum = [0, 0, 0]; n0 = 0; } for (let j = 0; j < 3; j++) sum[j] += c[j]; n0++; }
              else if (start >= 0) {
                const [red, green, blue] = sum.map((x) => x / n0), mat = red > 0.5 && green < 0.35 ? L.red : blue > red + 0.2 ? L.sky : L.sign, a0 = from + (to - from) * start / steps, a1 = from + (to - from) * i / steps, c4 = [place(a0, b - step / 2), place(a1, b - step / 2), place(a1, b + step / 2), place(a0, b + step / 2)]; start = -1;
                const e = c4[1].map((x, j) => x - c4[0][j]), g = c4[2].map((x, j) => x - c4[0][j]), f = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], turned = f[0] * n[0] + f[1] * n[1] + f[2] * n[2] < 0;
                for (const m of turned ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) signs[level][/^movsteer/.test(what) ? 'steering' : 'cabin'].push({ v: m.map((j) => c4[j]), n: m.map(() => n.map((x) => x / long)), mat });
              }
            }
          }
        }
      }
    }
  }
  // (Those on the steering wheel in its own space: see bakeCar.mjs.)
  const c = Math.cos(RIM.tilt), s = Math.sin(RIM.tilt), back = ([x, y, z]) => [x, y * c + z * s, -y * s + z * c];
  for (const l of signs) for (const t of l.steering) { t.v = t.v.map((p) => back(p.map((x, k) => (x - RIM.at[k]) / RIM.radius))); t.n = t.n.map(back); }
  console.log('signs', signs.map((l) => `${l.cabin.length} + ${l.steering.length}`).join(', '));
}
/** The body as it goes to the tool. */
let all = [], room = [], rims = [], block = null, inner = null;
/**
 * Triangles for each kind of material on High, Medium, Low and from far away, how far a point may move (m), which materials, and below which size a piece is left out (m). In one pot the many
 * small edges of the black plastic take all of them, and the paint gets dents; from far away it would fade to grey.
 */
const SHARES = [
  [[19500, 5750, 2280, 560], [0.003, 0.004, 0.01, 0.05], [MAT.paint]],
  [[7000, 2350, 1350, 100], [0.002, 0.004, 0.01, 0.05], [L.clad, L.frame], [0, 0.03, 0.26, 0.6]],
  [[850, 400], [0.004, 0.01], [L.seal], [0, 0.1]], // (then: see sheets)
  [[3600, 1300], [0.002, 0.003], [L.slat]], // (then: see grille)
  [[2900, 1000, 400, 70], [0.004, 0.004, 0.008, 0.03], [L.alloy, L.mirror]],
  [[2600, 900, 300], [0.0015, 0.003, 0.006], [L.house, L.fins], [0, 0.06, 0.2]],
  [[4300, 1550, 740, 130], [0.003, 0.003, 0.004, 0.02], null],
];
/** On Low the lamps stand so far before their housings, m: those are so coarse there that they would cover them. */
const AHEAD = [0, 0.006, 0.012, 0.03];
/** The bars and the net of the grille as a few strips, for Low and far away. */
function grille() {
  const out = [], strip = (y0, y1, wide0, wide1, z0, z1, bend, n, mat) => { for (let i = 0; i < 4; i++) { const x = (k, w) => (k / 2 - 1) * w, p = (k, w, y, z) => [x(k, w), y, z - bend * x(k, w) ** 2], [a, b, c, d] = [p(i, wide0, y0, z0), p(i + 1, wide0, y0, z0), p(i + 1, wide1, y1, z1), p(i, wide1, y1, z1)]; for (const v of [[a, b, c], [a, c, d]]) out.push({ v, n: v.map(() => n), mat }); } };
  strip(0.84, 1.05, 0.4, 0.51, 2.225, 2.215, 0.255, [0, 0, 1], L.hole);
  for (let i = 0; i < 6; i++) { const y = 0.862 + i * 0.031, w = i < 2 ? 0.42 + i * 0.035 : 0.495; strip(y - 0.012, y + 0.008, w, w, 2.25, 2.232, 0.255, [0, 0.55, 0.835], L.slat); }
  out.push(...[[[-0.043, 0.937, 2.272], [0.043, 0.937, 2.272], [0.066, 1.027, 2.262]], [[-0.043, 0.937, 2.272], [0.066, 1.027, 2.262], [-0.066, 1.027, 2.262]]].map((v) => ({ v, n: v.map(() => [0, 0.1, 0.995]), mat: L.frame })));
  strip(0.572, 0.704, 0.46, 0.4, 2.262, 2.262, 0.12, [0, 0, 1], L.hole);
  for (let i = 0; i < 5; i++) { const y = 0.582 + i * 0.026, w = 0.45 - i * 0.012; strip(y - 0.004, y + 0.007, w, w, 2.27, 2.266, 0.12, [0, 0.4, 0.917], L.slat); }
  return out;
}
/** Black sheets a little inside the shape, for the simpler levels: arches, corners of the bumpers, pillars, what lies under the windscreen. What the car has there falls apart when it is made that simple. */
function sheets() {
  const out = [], sheet = (from, to, n, at, mat) => { for (let i = 0; i < n; i++) { const [a, b] = [i / n, (i + 1) / n].map((t) => from + (to - from) * t), c = [at(a, 0), at(b, 0), at(b, 1), at(a, 1)]; for (const s of [1, -1]) for (const k of [[0, 1, 2], [0, 2, 3]]) { const v = k.map((j) => [s * c[j][0], c[j][1], c[j][2]]), e = v[1].map((x, j) => x - v[0][j]), g = v[2].map((x, j) => x - v[0][j]), f = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], m = v[0].map((_, j) => (v[0][j] + v[1][j] + v[2][j]) / 3), d = Math.hypot(...f) || 1, side = f[0] * m[0] + f[1] * (m[1] - 0.8) + f[2] * m[2] * 0.4 < 0 ? -1 : 1; if (side < 0) v.reverse(); out.push({ v, n: v.map(() => f.map((x) => x * side / d)), mat }); } } };
  for (const [, y, z] of WHEELS) sheet(-0.45, Math.PI + 0.45, 12, (a, t) => { const r = t ? 0.57 : 0.425; return [t ? 0.885 : 0.9, Math.max(0.3, y + 0.02 + Math.sin(a) * r), z + Math.cos(a) * r]; }, L.clad);
  const path = (l, t) => { const i = Math.min(l.length - 2, Math.floor(t)), k = t - i; return [0, 1].map((j) => l[i][j] + (l[i + 1][j] - l[i][j]) * k); };
  const back = [[0, -2.275], [0.5, -2.22], [0.74, -2.1], [0.86, -1.86], [0.895, -1.7]], front = [[0, 2.21], [0.5, 2.12], [0.74, 1.98], [0.86, 1.86]];
  sheet(0, 4, 4, (a, t) => { const [x, z] = path(back, a); return [x, t ? 0.66 : 0.4, z]; }, L.clad);
  sheet(0, 3, 3, (a, t) => { const [x, z] = path(front, a); return [x, t ? 0.46 : 0.3, z]; }, L.clad);
  sheet(0, 0.6, 2, (x, t) => [x, t ? 1.3 : 1.1, (t ? -2.16 : -2.19) + 0.16 * x * x], L.frame);
  sheet(0, 0.74, 3, (x, t) => [x, t ? 1.24 : 1.17, (t ? 0.9 : 1.24) - 0.1 * x * x], L.frame);
  for (const [a, b] of [[-0.25, -0.03], [-1.22, -1.05]]) sheet(a, b, 1, (z, t) => [t ? 0.67 : 0.83, t ? 1.69 : 1.21, z], L.frame);
  return out;
}
/** The lenses, the line of light round the fog lamps, the lamps in the rear bumper and the silver bars of the grille as single sheets, for Low and far away; on Medium those of the bumper. */
function lights(level) {
  const out = [], poly = (points, n, mat) => { for (const s of [1, -1]) for (let i = 1; i + 1 < points.length; i++) { const v = [points[0], points[i], points[i + 1]].map(([x, y, z]) => [s * x, y, z]); const e = v[1].map((x, j) => x - v[0][j]), g = v[2].map((x, j) => x - v[0][j]); if ((e[0] * g[1] - e[1] * g[0]) * n[2] < 0) v.reverse(); out.push({ v, n: v.map(() => [s * n[0], n[1], n[2]]), mat }); } };
  const back = (x) => -2.262 + Math.max(0, x - 0.54) * 0.42;
  poly([[0.612, 0.462], [0.692, 0.476], [0.704, 0.536], [0.604, 0.53]].map(([x, y]) => [x, y, back(x)]), [0.4, 0, -0.92], L.clear);
  poly([[0.55, 0.458], [0.598, 0.46], [0.596, 0.53], [0.548, 0.524]].map(([x, y]) => [x, y, back(x)]), [0.25, 0, -0.97], L.reflect);
  if (level < 2) return out;
  poly([[0.556, 0.95, 2.128], [0.632, 0.95, 2.092], [0.636, 1.005, 2.082], [0.622, 1.022, 2.086], [0.556, 1.02, 2.12]], [0.42, 0, 0.9], MAT.head);
  poly([[0.727, 0.975, 2.032], [0.744, 0.962, 2.02], [0.776, 0.962, 1.994], [0.788, 0.982, 1.982], [0.788, 1.01, 1.98], [0.77, 1.026, 1.994], [0.742, 1.026, 2.016], [0.727, 1.008, 2.028]], [0.6, 0, 0.8], MAT.head);
  const line = [[0.608, 0.687], [0.752, 0.682], [0.776, 0.665], [0.772, 0.57], [0.752, 0.55], [0.672, 0.546]], z = (x) => 2.212 - (x - 0.6) * 0.5;
  for (let i = 0; i + 1 < line.length; i++) { const [a, b] = [line[i], line[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[1] - a[1]) / d * 0.0045, -(b[0] - a[0]) / d * 0.0045]; poly([[a[0] + u[0], a[1] + u[1]], [b[0] + u[0], b[1] + u[1]], [b[0] - u[0], b[1] - u[1]], [a[0] - u[0], a[1] - u[1]]].map(([x, y]) => [x, y, z(x)]), [0.45, 0, 0.89], MAT.head); }
  poly([[0.617, 0.653], [0.635, 0.638], [0.653, 0.653], [0.635, 0.668]].map(([x, y]) => [x, y, z(x)]), [0.45, 0, 0.89], MAT.head);
  for (const [low, high, far] of [[0.103, 0.121, 2.287], [0.234, 0.257, 2.274], [0.359, 0.388, 2.254]]) poly([[low - 0.011, 0.845, far - 0.004], [low + 0.011, 0.845, far - 0.004], [high + 0.011, 1.022, far - 0.012], [high - 0.011, 1.022, far - 0.012]], [0, 0.1, 0.995], L.alloy);
  return out;
}
/** `list` without its pieces that are smaller than `least` metres. */
function large(list, least) {
  const up = [], ids = new Map(), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, of = list.map((t) => t.v.map((p) => { const k = key(p); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); }));
  for (const [a, b, c] of of) { up[root(b)] = root(a); up[root(c)] = root(a); }
  const boxes = new Map(); list.forEach((t, i) => { const r = root(of[i][0]); let b = boxes.get(r); if (!b) boxes.set(r, (b = { lo: [9, 9, 9], hi: [-9, -9, -9] })); for (const p of t.v) for (let j = 0; j < 3; j++) { b.lo[j] = Math.min(b.lo[j], p[j]); b.hi[j] = Math.max(b.hi[j], p[j]); } });
  return list.filter((_, i) => size(boxes.get(root(of[i][0]))) >= least);
}
/** The same for the inside; High is made by the tool. */
const ROOM = [
  [[0, 4200, 1650, 330], [0, 0.0025, 0.005, 0.03], [L.hide], [0, 0, 0.05, 0.2]],
  [[0, 3600, 1050, 230], [0, 0.002, 0.005, 0.03], [L.tan], [0, 0, 0.05, 0.2]],
  [[0, 2000, 520, 90], [0, 0.0015, 0.004, 0.02], [L.silver], [0, 0, 0.03, 0.15]],
  [[0, 4800, 1300, 250], [0, 0.0012, 0.005, 0.03], [L.hard, L.gloss, L.frame, L.clad, L.seal], [0, 0.015, 0.06, 0.2]],
  [[0, 900, 330, 80], [0, 0.002, 0.006, 0.03], null, [0, 0, 0.04, 0.2]],
];
/** A level out of these triangles, each kind of material by itself. */
function made(list, shares, level, what) {
  const named = [...shares.flatMap(([, , l]) => l ?? []), L.hole], out = { p: [], n: [], mat: [], i: [] }, said = [];
  const put = (c) => { const base = out.mat.length; for (const x of c.p) out.p.push(x); for (const x of c.n) out.n.push(x); for (const x of c.mat) out.mat.push(x); for (const x of c.i) out.i.push(x + base); said.push(c.i.length / 3); };
  for (const [counts, errors, mats, small] of shares) {
    const aim = counts[level]; let l = list.filter((t) => (mats ? mats.includes(t.mat) : !named.includes(t.mat)));
    if (aim === undefined) l = mats[0] === L.slat ? grille() : mats[0] === L.seal ? [...sheets(), ...lights(level)] : []; else if (small?.[level]) l = large(l, small[level]);
    else if (level > 1 && mats?.includes(L.alloy)) l = l.filter((t) => !(t.v[0][2] > 2.2 && t.v[0][1] > 0.83 && t.v[0][1] < 1.026 && Math.abs(t.v[0][0]) < 0.41)); // (the bars of the grille: see lights)
    else if (!mats) l = l.filter((t) => !level || t.mat !== L.clear && t.mat !== L.reflect && (level < 2 || t.mat !== MAT.head)).map((t) => (t.mat === MAT.head || t.mat === MAT.amber || t.mat === L.glow ? { ...t, v: t.v.map(([x, y, z]) => [x, y, z + Math.sign(z) * AHEAD[level]]) } : t));
    if (!l.length) continue;
    // On High paint and lamps keep the normals of the model; on the simpler levels all is taken by its shape, which holds together much longer.
    if (aim === undefined) put(weld(l));
    else if (level || mats && PLAIN.includes(mats[0])) put(weld(plain(l, aim, [1, 1.7, 2.5, 4, 6, 9, 14].map((x) => x * errors[level]), [0.7, 0.7, 0.55, 0.4][level])));
    else {
      const m = weld(l), soft = mats?.[0] === MAT.paint ? 0.6 : 0.3; let index = m.i;
      for (const [share, times, how] of [[1, 1, ['Prune']], [0.3, 1, ['Prune', 'Permissive']], [0.1, 5, ['Permissive']]]) if (index.length > aim * 3.4) [index] = MeshoptSimplifier.simplifyWithAttributes(index, m.p, 3, m.n, 3, [soft * share, soft * share, soft * share], null, aim * 3, errors[level] * times, ['ErrorAbsolute', ...how]);
      put(compact({ ...m, i: index }));
    }
  }
  if (level === 1 && shares === SHARES) put(weld([...sheets(), ...lights(level)]));
  put(weld(list.filter((t) => t.mat === L.hole)));
  console.log(what, level, said.join(' + '), '=', out.i.length / 3); return { p: Float32Array.from(out.p), n: Float32Array.from(out.n), mat: out.mat, i: Uint32Array.from(out.i) };
}
function body(level) {
  block ??= simplify(weld(all), 16000); const m = made(all, SHARES, level, 'body'), ao = openness(m, [block]);
  // (In the hollow for the number plate a few points stand for a large sheet: one in the shadow of the edge above darkens half of it.)
  for (let k = 0; k < ao.length; k++) if (m.mat[k] === MAT.paint && Math.abs(m.p[k * 3]) < 0.36 && m.p[k * 3 + 1] > 0.79 && m.p[k * 3 + 1] < 1.02 && m.p[k * 3 + 2] < -2.1) ao[k] = Math.max(ao[k], 0.8);
  return level ? fewer({ ...m, ao }, EDGE[level]) : { ...m, ao };
}
/** The wheel on Low and from far away, in the space of a packed wheel (bakeCar.mjs): 1 = radius of the tyre, half its width 0.3. The silver faces keep their shape longest. */
function wheel(level) {
  const packed = rims.map((t) => ({ mat: t.mat, v: t.v.map((p) => [(p[0] - HUB[0]) / 0.265 * 0.6, (p[1] - HUB[1]) / 0.38, (p[2] - HUB[2]) / 0.38]), n: t.n })), out = [], far = level > 2;
  for (const [mats, count] of [[[L.face], far ? 32 : 186], [[L.rim], far ? 20 : 146], [[MAT.caliper, L.disc], far ? 0 : 50]]) {
    // (Only what looks outward; from far away only the faces and a dark dish behind them.)
    let l = packed.filter((t) => mats.includes(t.mat) && t.n[0][0] + t.n[1][0] + t.n[2][0] > (mats[0] === L.rim ? -0.6 : 0.9)); if (!count) continue;
    if (far && mats[0] === L.rim) { l = []; for (let i = 0; i < 12; i++) { const at = (k) => [0.12, 0.65 * Math.sin(k * Math.PI / 6), 0.65 * Math.cos(k * Math.PI / 6)]; l.push({ v: [[0.1, 0, 0], at(i + 1), at(i)], n: [[1, 0, 0], [1, 0, 0], [1, 0, 0]], mat: L.rim }); } out.push(...l); continue; }
    out.push(...plain(l, count, [0.008, 0.02, 0.04, 0.08, 0.15], 0.5));
  }
  // (From far away the tyre of the game is a little too small, the more so the higher its side is: a plain band brings this one down to the road.)
  if (far) for (let i = 0; i < 8; i++) { const [a, b] = [i, i + 1].map((k) => [Math.sin(k * Math.PI / 4), Math.cos(k * Math.PI / 4)]), c = [[-0.24, ...a], [0.24, ...a], [0.24, ...b], [-0.24, ...b]], n = [[0, ...a], [0, ...a], [0, ...b], [0, ...b]]; for (const k of [[0, 1, 2], [0, 2, 3]]) out.push({ v: k.map((j) => c[j]), n: k.map((j) => n[j]), mat: MAT.rubber }); }
  const m = weld(out); return { ...m, ao: openness(m, [simplify(weld(packed), 6000, 0.4)], WHEEL_DIRS).map((x) => 0.12 + 0.88 * x) };
}
function cabin(level, tool) {
  if (!level) return and(tool, signs[0].cabin);
  inner ??= simplify(weld(room), 16000); const m = made(room, ROOM, level, 'inside'), s = fewer({ ...m, ao: openness(m, [inner], undefined, 0.02) }, EDGE[level]); return level < 2 ? and(s, signs[1].cabin) : s;
}
/** A simple level with fewer points: those of one place and material that look nearly the same way (`edge`: cosine) are one, with one normal. Half of its weight on the way are points that stand there two or three times. */
function fewer(m, edge) {
  const at = new Map(), now = [], out = { p: [], n: [], mat: [], ao: [], i: [] }, sums = [];
  for (let k = 0; k < m.mat.length; k++) {
    const p = [m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]], n = [m.n[k * 3], m.n[k * 3 + 1], m.n[k * 3 + 2]], id = `${key(p)} ${m.mat[k]}`; let l = at.get(id); if (!l) at.set(id, (l = []));
    let q = l.find((o) => (o.n[0] * n[0] + o.n[1] * n[1] + o.n[2] * n[2]) / (Math.hypot(...o.n) || 1) > (m.mat[k] === MAT.paint ? Math.max(edge, 0.6) : edge)); if (!q) { q = { n: [0, 0, 0], ao: 0, count: 0, id: sums.length, p, mat: m.mat[k] }; sums.push(q); l.push(q); }
    for (let j = 0; j < 3; j++) q.n[j] += n[j]; q.ao += m.ao[k]; q.count++; now.push(q.id);
  }
  for (const q of sums) { const d = Math.hypot(...q.n) || 1; out.p.push(...q.p); out.n.push(...q.n.map((x) => x / d)); out.mat.push(q.mat); out.ao.push(q.ao / q.count); }
  for (let t = 0; t < m.i.length; t += 3) { const k = [now[m.i[t]], now[m.i[t + 1]], now[m.i[t + 2]]]; if (k[0] !== k[1] && k[1] !== k[2] && k[0] !== k[2]) out.i.push(...k); }
  return compact({ ...out, p: Float32Array.from(out.p), n: Float32Array.from(out.n), i: Uint32Array.from(out.i) });
}
/** How nearly alike normals have to be to become one, on each level; 1: they stay. */
const EDGE = [1, 0.8, 0.35, 0.2];
/** A level the tool has made, with these triangles as they are: it would leave out such small things first. */
function and(m, tris) {
  const w = weld(tris), n = m.mat.length;
  return { p: Float32Array.from([...m.p, ...w.p]), n: Float32Array.from([...m.n, ...w.n]), mat: [...m.mat, ...w.mat], ao: [...m.ao, ...w.mat.map(() => 0.9)], i: Uint32Array.from([...m.i, ...Array.from(w.i, (x) => x + n)]) };
}
/**
 * Each material by itself, before anything is left out: what has holes where nobody sees it cannot be made simpler any more. The model has three
 * times the triangles of the others. Dull black plastic takes a millimetre more or less, paint and lamps do not.
 */
function thin(list, wheel) {
  const by = new Map(), out = []; for (const t of list) { let l = by.get(t.mat); if (!l) by.set(t.mat, (l = [])); l.push(t); }
  for (const [mat, l] of by) for (const t of !wheel && PLAIN.includes(mat) ? plain(l, l.length * 0.03, [0.0008], 0.6) : simpler(l, 0.05, wheel ? 0.0002 : 0.0004)) out.push(t);
  return out;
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
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...u), res = 1100, px = res / 5.8; u = u.map((x) => x / l); const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1] - 0.92, z = P[i + 2]; Q[i] = (x * u[0] + y * u[1] + z * u[2] + 2.9) * px; Q[i + 1] = (x * v[0] + y * v[1] + z * v[2] + 2.9) * px; Q[i + 2] = x * d[0] + y * d[1] + z * d[2]; }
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
/**
 * `list` with about `count` triangles: only its shape counts, no point moves more than the first of `errors` that is enough. Each corner then gets the
 * normal of all faces round it that look nearly the same way (`edge`: cosine), so that edges stay edges.
 */
function plain(list, count, errors, edge = 0.7) {
  const m = weld(list.map((t) => ({ ...t, n: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] }))); let index = m.i;
  for (const e of errors) if (index.length > count * 3.4) { const [less] = MeshoptSimplifier.simplify(index, m.p, 3, Math.floor(count) * 3, e, ['Prune', 'ErrorAbsolute']); if (less.length > count * 1.8) index = less; }
  const faces = [], round = new Map(), of = (i) => [m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]];
  for (let t = 0; t < index.length; t += 3) {
    const k = [index[t], index[t + 1], index[t + 2]], v = k.map(of), a = v[1].map((x, j) => x - v[0][j]), b = v[2].map((x, j) => x - v[0][j]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], d = Math.hypot(...n); if (d < 1e-10) continue;
    const f = { k, v, n, unit: n.map((x) => x / d), mat: m.mat[k[0]] }; faces.push(f); for (const i of k) { let l = round.get(i); if (!l) round.set(i, (l = [])); l.push(f); }
  }
  return faces.map(({ k, v, unit, mat }) => ({ v, mat, n: k.map((i) => { const s = [0, 0, 0]; for (const o of round.get(i)) if (o.unit[0] * unit[0] + o.unit[1] * unit[1] + o.unit[2] * unit[2] > edge) for (let j = 0; j < 3; j++) s[j] += o.n[j]; const d = Math.hypot(...s) || 1; return s.map((x) => x / d); }) }));
}
/** `list` with about `share` of its triangles, no point more than `error` metres off; materials and sharp edges stay as they are. */
function simpler(list, share, error, soft = 0.4) {
  if (list.length < 50) return list;
  const m = weld(list), [index] = MeshoptSimplifier.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [soft, soft, soft], null, Math.floor(m.i.length * share / 3) * 3, error, ['Prune', 'ErrorAbsolute']), out = [];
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
  const discs = []; for (const [x, y, z] of WHEELS) for (const s of [1, -1]) for (const at of [x - 0.1, x + 0.09]) for (let i = 0; i < 20; i++) { const p = (k) => [s * at, y + 0.37 * Math.sin(k * Math.PI / 10), z + 0.37 * Math.cos(k * Math.PI / 10)]; discs.push({ v: [[s * at, y, z], p(i), p(i + 1)] }); }
  const inside = [...bins.cabin, ...bins.shell, ...bins.steering], top = seen(bins.body, [...inside, ...discs], around(44, -0.12), []), below = seen(bins.body, [...inside, ...discs], around(20, -1).filter((d) => d[1] < -0.12), []);
  const eyes = [[0.38, 1.48, -0.04], [0.38, 1.5, -0.08], [0.35, 1.46, 0], [0.42, 1.49, -0.05], [0.38, 1.44, -0.1], [0.38, 1.53, -0.12], [-0.38, 1.48, -0.04], [-0.36, 1.46, -0.1]], others = [[0, 1.42, -0.35], [0.3, 1.5, -0.87], [-0.3, 1.5, -0.87]], body = simpler(bins.body.filter((_, i) => top[i]), 0.04, 0.008); next(bins.body, top);
  const said = { body: [bins.body.length], cabin: [bins.cabin.length], shell: [bins.shell.length], steering: [bins.steering.length] };
  for (const part of ['cabin', 'shell']) {
    const rest = [...body, ...(part === 'cabin' ? bins.shell : bins.cabin)], front = seen(bins[part], [...rest, ...bins.steering], [], eyes, 0.003), back = seen(bins[part], [...rest, ...bins.steering], [], others, 0.003), out = seen(bins[part], rest, around(16, 0), [], 0.003);
    next(bins[part], front);
    const first = bins[part].filter((_, i) => front[i]), second = bins[part].filter((_, i) => !front[i] && (back[i] || out[i])); said[part].push(first.length, second.length);
    bins[part] = [...first, ...simpler(second, 0.3, 0.006)];
  }
  const wheel = seen(bins.steering, [], around(60, -0.6).filter((d) => d[2] < 0.35), [], 0.002); bins.steering = bins.steering.filter((_, i) => wheel[i]); said.steering.push(bins.steering.length);
  const above = bins.body.filter((_, i) => top[i]), under = bins.body.filter((_, i) => !top[i] && below[i]); said.body.push(above.length, under.length);
  bins.body = [...above, ...simpler(under, 0.15, 0.03)];
  // From inside one sees the window frames and the feet of the door mirrors, but the game cuts the body off just ahead of the
  // driver (playerModels.ts, hood): the cabin has them too.
  const frames = bins.body.filter((t) => t.mat !== MAT.paint && t.v.some((p) => p[2] < 1 && p[2] > -1.8 && p[1] > 1.1 && Math.abs(p[0]) < 0.97)), near = seen(frames, [...bins.cabin, ...bins.shell], [], eyes, 0.002); next(frames, near);
  bins.cabin.push(...simpler(frames.filter((_, i) => near[i]), 0.3, 0.001, 0.15)); said.cabin.push(bins.cabin.length);
  console.log('seen', JSON.stringify(said));
}
