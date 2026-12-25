// What is special about the Wrangler when it is made from its model (bakeCar.mjs). The model is good from outside and has few triangles: its bodywork is made rounder here, not
// simpler. Its lamps, grille, arches and spare wheel are made by hand (wranglerParts.mjs), and so is all one sits in (wranglerInside.mjs).
import { MAT, OWN } from '../materials.mjs';
import { openness, simplify, weld } from '../mesh.mjs';
import { compact } from '../mesh.mjs';
import { EDGE, fewer, inward, made, smooth, stage, wheelLevel, withOwn, within, farBand } from '../refine.mjs';
import { craft, rounder } from './wranglerCraft.mjs';
import { LOOKS } from './wranglerLooks.mjs';
import { outside, rims } from './wranglerParts.mjs';
import { inside, STEERING } from './wranglerInside.mjs';

const L = Object.fromEntries(Object.keys(LOOKS).map((k, i) => [k, OWN + i]));
export const WHEEL = { at: [0.7875, 0.408, 1.3855], radius: 0.408, width: 0.257 };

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
    if (m === 'WRANGrin') return what === 'Mesh19' ? ['wheel', MAT.rim] : null;

    // ---- paint. The cover of the spare wheel is our own.
    if (m === 'WRANG') return box.hi[2] < -2 ? null : ['body', MAT.paint];
    if (m === 'plastic') return ['body', c[1] > 1.06 ? L.top : L.clad];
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
    if (m === 'WRANGbajo') return within(box, 0.38, 0.58, 0.88, 1.09, 1.6, 1.8) || c[1] > 1.2 && c[2] > 0.55 || c[1] > 1.7 && c[2] < -1.6 ? null : ['body', within(box, 0.69, 0.83, 0.5, 1.8, -0.5, 0.52) ? L.hole : L.under];

    // ---- black plastic. Off: the names (Mesh3), the round sign on the right wing, the number plate beside the spare wheel with its lamp, the rim of its cover.
    if (/^Mesh(3|4)$/.test(what)) return null;
    if (what === 'Mesh5') return box.hi[0] - box.lo[0] < 0.02 && box.hi[1] > 1.1 && x > 0.5 ? ['body', L.steel] : null;
    if (within(box, 0.76, 0.81, 1, 1.08, 0.6, 0.69) || c[0] > 0.55 && within(box, 0.55, 0.89, 0.69, 0.92, -1.8, -1.65) || within(box, 0, 0.42, 0.6, 1.43, -2.05, -1.77)) return null;
    return ['body', L.clad];
  },

  extra({ bins }) {
    for (const t of bins.body) if (t.v.some((p) => p[1] > 1.9)) t.mat = L.steel;
    smooth(bins.body, 0.94);
    model = bins.body; rimsOf = bins.wheel;
    // (The tool wants to see something in each part; what it makes of it is not used: see `counts`.)
    const all = { cabin: [], shell: [], steering: [] }; inside(craft(all, 2), L); for (const k of Object.keys(all)) bins[k] = all[k];
    stage({ model, rimsOf });
  },
};

// ------------------------------------------------------------------ levels
let model = [], rimsOf = [], block = null;
/** Triangles for each kind of material of the model on High, Medium, Low and from far away, how far a point may move, and below which size a piece goes (m). */
const SHARES = [
  { mats: [MAT.paint], counts: [22000, 4600, 2300, 640], errors: [0.0004, 0.003, 0.008, 0.05], small: [0, 0, 0.03, 0.2], soft: 0.6 },
  { mats: [L.under, L.hole], counts: [2600, 1100, 420, 60], errors: [0.002, 0.006, 0.02, 0.06], small: [0, 0.05, 0.1, 0.5], dull: true },
  { mats: null, counts: [15000, 5200, 2100, 460], errors: [0.0004, 0.003, 0.01, 0.05], small: [0, 0.012, 0.05, 0.25] },
];
const by = (level) => { const bins = { body: [] }; outside(craft(bins, level), L); return bins.body; };
/** The model's bodywork, rounder on High, simpler below, with what is made by hand for this level, and the sky each point sees. */
function body(level) {
  const list = level ? model : model.flatMap((t) => (t.mat === L.under || t.mat === L.hole ? [t] : [])).concat(rounder(model.filter((t) => t.mat !== L.under && t.mat !== L.hole)));
  block ??= simplify(weld([...model, ...by(1)]), 16000);
  const m = made(list, SHARES, level, { what: 'body', extra: by(level) }), s = { ...m, ao: openness(m, [block]) };
  return level ? fewer(s, EDGE[level]) : s;
}
const rooms = [];
/** The inside, made for this level. */
function room(level, part) {
  rooms[level] ??= (() => { const b = { cabin: [], shell: [], steering: [] }; inside(craft(b, level), L); return b; })();
  if (!rooms[level][part].length) return null;
  const m = weld(rooms[level][part]), s = { ...m, ao: part === 'cabin' ? openness(m, [simplify(m, 16000)], undefined, 0.02) : part === 'steering' ? openness(m, [simplify(m, 6000)], undefined, 0.05).map((x) => 0.4 + 0.6 * x) : m.mat.map(() => 1) };
  console.log(part, level, m.i.length / 3); return level > 1 && part !== 'steering' ? inward(compact(s), 0.7, 1.7, 0.01) : s;
}
const wheel = (level) => wheelLevel(level < 2 ? rimsOf : rimsOf, WHEEL, [[[MAT.rim], [4000, 1200, 340, 44][level], level > 1 ? -0.6 : -3]], level > 2 ? farBand(MAT.rubber) : []);
void rims;
