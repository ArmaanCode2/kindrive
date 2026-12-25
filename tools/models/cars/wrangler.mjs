// What is special about the Wrangler when it is made from its model (bakeCar.mjs). The model is good from outside and has few triangles: its bodywork is made rounder here, not
// simpler. Its lamps, grille, arches and spare wheel are made by hand (wranglerParts.mjs), and so is all one sits in (wranglerInside.mjs).
import { MAT, OWN } from '../materials.mjs';
import { compact, openness, simplify, weld } from '../mesh.mjs';
import { EDGE, fewer, inward, made, plain, simpler, smooth, stage, wheelLevel, withOwn, within, farBand } from '../refine.mjs';
import { craft, rounder } from './wranglerCraft.mjs';
import { LOOKS } from './wranglerLooks.mjs';
import { outside, wheel as wheelBy } from './wranglerParts.mjs';
import { inside, STEERING } from './wranglerInside.mjs';

const L = Object.fromEntries(Object.keys(LOOKS).map((k, i) => [k, OWN + i]));
/** The driver's eyes. */
const EYE = [0.385, 1.51, -0.13];
export const WHEEL = { at: [0.7875, 0.408, 1.3855], radius: 0.408, width: 0.257 };

/** Small things that stand on the bodywork: hinges and handle of the tailgate, handles of the doors, latches and stops of the bonnet, hooks. Made simple they fall to splinters, so on Low each is a plain box. */
const SMALL = [[0.27, 0.65, 0.74, 1.12, -1.77, -1.71], [0.8, 0.86, 1.09, 1.16, -0.41, -0.17], [0.57, 0.68, 1.03, 1.16, 1.62, 1.69], [0.37, 0.4, 0.7, 0.78, 1.98, 2.05], [0.5, 0.63, 0.43, 0.51, -1.89, -1.76], [0.43, 0.5, 0.85, 1.09, -1.78, -1.7], [0.29, 0.34, 1.23, 1.28, 1.08, 1.13], [0, 0.07, 1.23, 1.26, 1.17, 1.21]];
/** Marks on a material while the bodywork is sorted: such a small thing; the ribs of the roof, which must not be made rounder. */
const THING = 1000, RIB = 2000, things = new Map();

export default {
  licence: 'Changed from "2007 Jeep Wrangler Rubicon" by Ddiaz Design, CC BY-NC-SA 4.0; this version is under the same licence.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: { scale: 100, back: false, x: -0.653, y: 0, z: 1.047 },
  wheel: { ...WHEEL, side: 1 },
  rim: 0.578,
  steering: STEERING,
  looks: LOOKS,
  counts: {
    body: withOwn([45000, 15000, 6500, 1600], (k) => body(k)), glass: [900, 700, 300, 60], wheel: withOwn([5000, 1500, 400, 60], (k) => wheel(k)),
    cabin: withOwn([60000, 22000, 6500, 1500], (k) => room(k, 'cabin')), steering: withOwn([9000, 4000, 900, 100], (k) => room(k, 'steering')), shell: withOwn([8000, 3500, 1000, 250], (k) => room(k, 'shell')),
  },
  lamps: { head: { lo: [0.394, 0.902, 1.74], hi: [0.564, 1.071, 1.8] }, tail: { lo: [0.655, 0.925, -1.75], hi: [0.785, 1.108, -1.7] } },

  sort({ m, o, c, n, box }) {
    const what = o.split('/').at(-2), x = Math.abs(c[0]);
    // ---- wheels: the front left one stands for all, without its tyre (tyres.ts has it).
    if (m === 'llanta') return null;
    if (m === 'WRANGrin') return what === 'Mesh19' ? ['wheel', L.alloy] : null; // (the tool wants one; ours is made by hand: see `counts`)

    // ---- paint. The cover of the spare wheel is our own.
    if (m === 'WRANG') return box.hi[2] < -2 ? null : ['body', MAT.paint];
    if (m === 'plastic') return ['body', c[1] < 1.06 ? L.clad : box.lo[1] > 1.78 && box.hi[0] - box.lo[0] < 0.07 ? RIB + L.top : L.top];
    if (what === 'Mesh1') return ['body', L.clad];

    // ---- glass: only its outer side. The lamps are left open, so that one sees into them.
    if (m === 'glass') {
      if (box.hi[2] > 0.6 || box.hi[0] - box.lo[0] < 0.05 && box.hi[1] - box.lo[1] < 0.05) return null;
      const front = c[2] > 0.3 && box.hi[0] - box.lo[0] > 1, out = front ? n[2] : c[2] < -1.6 ? -n[2] : n[0] * Math.sign(c[0]);
      return out > 0.2 ? ['glass', front ? MAT.screen : MAT.glass] : null;
    }
    if (m === 'vidrios') return ['body', L.band];
    if (m === 'cromo') return within(box, 0.8, 0.96, 1.2, 1.45, 0.2, 0.4) ? ['body', L.mirror] : box.hi[1] > 1.9 ? ['body', L.steel] : null;
    if (/^WRANGluz/.test(m) || m === 'FrontColor') return null;

    // ---- the inside of the model is a dark box: only what one sees of it from outside the car stays.
    if (m === 'WRANGinter') {
      if (within(box, 0, 0.93, 0.35, 0.73, 1.7, 2.04) || within(box, 0, 0.8, 0.47, 0.71, -1.83, -1.45)) return ['body', L.clad];
      if (within(box, 0.81, 0.83, 1.02, 1.07, -0.41, -0.36) || within(box, 0.44, 0.49, 0.8, 0.84, -1.74, -1.72)) return ['body', L.steel];
      return c[1] < 0.41 && box.hi[1] < 0.41 ? ['body', L.under] : null;
    }
    if (m === 'WRANGbajo') return within(box, 0.38, 0.58, 0.88, 1.09, 1.6, 1.8) || c[1] > 1.2 && c[2] > 0.55 ? null : ['body', within(box, 0.69, 0.83, 0.5, 1.8, -0.5, 0.52) || c[1] > 1.2 ? L.hole : L.under];

    // ---- black plastic. Off: the names (Mesh3), the round sign on the right wing, the number plate beside the spare wheel with its lamp, the rim of its cover.
    if (/^Mesh(3|4)$/.test(what)) return null;
    if (what === 'Mesh5') return box.hi[0] - box.lo[0] < 0.02 && box.hi[1] > 1.1 && x > 0.5 ? ['body', L.steel] : null;
    if (within(box, 0.76, 0.81, 1, 1.08, 0.6, 0.69) || c[0] > 0.55 && within(box, 0.55, 0.89, 0.69, 0.92, -1.8, -1.65) || within(box, 0, 0.42, 0.6, 1.43, -2.05, -1.77)) return null;
    if (SMALL.some((s) => within(box, ...s))) { const mat = SMALL.findIndex((s) => within(box, ...s)) in { 3: 1, 4: 1 } ? L.hook : L.clad; things.set(JSON.stringify(box), { box, mat }); return ['body', THING + mat]; }
    // (From the seat the game's own wipers move over the glass: what looks to the driver's eyes of the model's pair goes.)
    if (c[1] > 1.23 && c[2] > 0.52 && c[2] < 0.71 && [0, 1, 2].reduce((s, i) => s + n[i] * (EYE[i] - c[i]), 0) > 0) return null;
    return ['body', within(box, 0.37, 0.56, 0.37, 0.5, -1.76, -1.44) ? L.pipe : L.clad];
  },

  extra({ bins }) {
    smooth(bins.body, 0.94);
    ribs = bins.body.filter((t) => t.mat >= RIB).map((t) => ({ ...t, mat: t.mat - RIB })); small = bins.body.filter((t) => t.mat >= THING && t.mat < RIB).map((t) => ({ ...t, mat: t.mat - THING })); bins.body = bins.body.filter((t) => t.mat < THING);
    model = bins.body;
    // (The tool wants to see something in each part; what it makes of it is not used: see `counts`.)
    const all = { cabin: [], shell: [], steering: [] }; inside(craft(all, 2), L); for (const k of Object.keys(all)) bins[k] = all[k];
    stage({ model });
  },
};

// ------------------------------------------------------------------ levels
let model = [], ribs = [], small = [], block = null;
/** The face with the seven slots; the arches over the wheels. */
const slots = ([, y, z]) => z > 1.744 && y > 0.68, arch = ([x, y, z]) => Math.abs(x) > 0.61 && y > 0.53 && y < 1.06 && (z > 0.68 && z < 1.9 || z < -0.41 && z > -1.58 && Math.abs(x) > 0.785);
/** Triangles for each kind of material of the model on High, Medium, Low and from far away, how far a point may move, and below which size a piece goes (m). */
const SHARES = [
  { mats: [MAT.paint], where: slots, counts: [6000, 830, 460, 190], errors: [0.0004, 0.001, 0.004, 0.02], soft: 0.6 },
  { mats: [MAT.paint], counts: [22000, 2800, 1650, 420], errors: [0.0004, 0.003, 0.008, 0.05], small: [0, 0, 0.03, 0.2], soft: 0.6 },
  { mats: [L.under, L.hole], counts: [1800, 700, 260, 40], errors: [0.002, 0.006, 0.02, 0.06], small: [0, 0.05, 0.1, 0.5], dull: true },
  { mats: [L.clad], where: arch, counts: [4000, 760, 420, 0], errors: [0.0004, 0.0015, 0.006, 0], soft: 0.6 },
  { mats: null, counts: [10400, 2500, 1150, 200], errors: [0.0004, 0.003, 0.01, 0.05], small: [0, 0.012, 0.05, 0.25] },
];
const by = (level) => { const bins = { body: [] }, k = craft(bins, level, [1, 0.44, 0.3, 0.17]); outside(k, L); if (level === 2) for (const { box, mat } of things.values()) { const mid = box.lo.map((x, i) => (x + box.hi[i]) / 2); k.block('body', (u, v, w) => [mid[0] + u, mid[1] + v, mid[2] + w], ...box.lo.map((x, i) => (box.hi[i] - x) * (mid[2] > 1.6 && mid[2] < 1.7 ? 0.62 : mat === L.hook ? 0.6 : 0.9)), 0, mat); } return bins.body; };
/** The model's bodywork, rounder on High, simpler below, with what is made by hand for this level, and the sky each point sees. */
function body(level) {
  const plainly = (t) => t.mat === L.under || t.mat === L.hole;
  // (From far away arches, bumpers and mirrors are made by hand, too: thin black plastic tears to splinters there.)
  const list = level > 2 ? model.filter((t) => [MAT.paint, L.top, L.band].includes(t.mat)) : level ? [...model, ...(level < 2 ? [...ribs, ...small] : [])] : [...model.filter(plainly), ...ribs, ...rounder([...model.filter((t) => !plainly(t)), ...small])];
  block ??= simplify(weld([...model, ...by(1)]), 16000);
  // (The face with the slots keeps the normals of the model on Medium and Low: worked out anew they smear round its many edges.)
  const seven = level === 1 || level === 2 ? model.filter((t) => t.mat === MAT.paint && slots(t.v[0])) : [], m = made(seven.length ? list.filter((t) => !seven.includes(t)) : list, SHARES, level, { what: 'body', extra: [...by(level), ...(level === 2 ? simpler(seven, 0.55, 0.004, 0.2) : seven)] }), s = { ...m, ao: openness(m, [block]) };
  return level ? fewer(s, EDGE[level]) : s;
}
/** From the car's space to the steering wheel's: middle of the rim at the origin, facing the driver, 1 = its radius. (As bakeCar.mjs does it with what it sorted itself.) */
const facing = (() => { const { at, tilt, radius } = STEERING, c = Math.cos(tilt), s = Math.sin(tilt), back = ([x, y, z]) => [x, y * c + z * s, z * c - y * s]; return (t) => ({ mat: t.mat, v: t.v.map((p) => back(p.map((x, i) => (x - at[i]) / radius))), n: t.n.map(back) }); })();
/** The housings of the door mirrors: so near to the driver that the picture of the world is cut off before them (its camera's near plane), so the cabin has them, too. */
const mirrors = (level) => { const l = model.filter((t) => t.mat !== MAT.paint && t.mat !== L.mirror && t.v.every(([x, y, z]) => Math.abs(x) > 0.77 && y > 1.1 && y < 1.46 && z > 0.2 && z < 0.44)); return level ? plain(l, [0, 330, 110][level] ?? 0, [0.001, 0.003, 0.006, 0.012]) : l; };
const rooms = [];
/** The inside, made for this level. */
function room(level, part) {
  rooms[level] ??= (() => { const b = { cabin: [], shell: [], steering: [] }; inside(craft(b, level), L); b.steering = b.steering.map(facing); b.cabin.push(...mirrors(level)); return b; })();
  if (!rooms[level][part].length) return null;
  const m = weld(rooms[level][part]), s = { ...m, ao: part === 'cabin' ? openness(m, [simplify(m, 16000)], undefined, 0.02) : part === 'steering' ? openness(m, [simplify(m, 6000)], undefined, 0.05).map((x) => 0.4 + 0.6 * x) : m.mat.map(() => 1) };
  console.log(part, level, m.i.length / 3); return level > 1 && part !== 'steering' ? inward(compact(s), 0.7, 1.7, 0.01) : s;
}
function wheel(level) {
  const own = { wheel: [] }; wheelBy(craft(own, Math.min(2, level)), L, WHEEL.at); if (level > 2) return wheelLevel(own.wheel, WHEEL, [[[L.alloy], 40, 0.6]], farBand(MAT.rubber));
  return wheelLevel([], WHEEL, [], own.wheel.map((t) => ({ mat: t.mat, n: t.n, v: t.v.map((p) => [(p[0] - WHEEL.at[0]) / WHEEL.width * 0.6, (p[1] - WHEEL.at[1]) / WHEEL.radius, (p[2] - WHEEL.at[2]) / WHEEL.radius]) })));
}
