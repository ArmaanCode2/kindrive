// What is special about the Wrangler when it is made from its model (bakeCar.mjs). The model is good from outside and has few triangles: its bodywork is made rounder here, not
// simpler. Its lamps, grille, arches and spare wheel are made by hand (wranglerParts.mjs), and so is all one sits in (wranglerInside.mjs).
import { MAT, OWN } from '../materials.mjs';
import { compact, openness, simplify, weld } from '../mesh.mjs';
import { EDGE, fewer, inward, made, plain, simpler, smooth, stage, wheelLevel, withOwn, within, farBand } from '../refine.mjs';
import { corners, craft, mix, rounder } from './wranglerCraft.mjs';
import { LOOKS } from './wranglerLooks.mjs';
import { outside, wheel as wheelBy } from './wranglerParts.mjs';
import { inside, STEERING } from './wranglerInside.mjs';

const L = Object.fromEntries(Object.keys(LOOKS).map((k, i) => [k, OWN + i]));
/** The driver's eyes. */
const EYE = [0.385, 1.51, -0.13];
export const WHEEL = { at: [0.7875, 0.408, 1.3855], radius: 0.408, width: 0.257 };

/** Small things that stand on the bodywork: hinges and handle of the tailgate, handles of the doors, latches and stops of the bonnet, hooks. Made simple they fall to splinters, so on Low each is a plain box. */
const SMALL = [[0.27, 0.65, 0.74, 1.12, -1.77, -1.71], [0.8, 0.86, 1.09, 1.16, -0.41, -0.17], [0.57, 0.68, 1.03, 1.16, 1.62, 1.69], [0.37, 0.4, 0.7, 0.78, 1.98, 2.05], [0.5, 0.63, 0.43, 0.51, -1.89, -1.76], [0.43, 0.5, 0.85, 1.09, -1.78, -1.7], [0.29, 0.34, 1.23, 1.28, 1.08, 1.13], [0, 0.07, 1.23, 1.26, 1.17, 1.21], [0.35, 0.45, 1.61, 1.77, -1.7, -1.62]];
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
    // (The two nozzles before the windscreen and the knuckles of the bonnet's hinges are black: from the seat a red nub stood behind the compass.)
    if (m === 'WRANG') return box.hi[2] < -2 ? null : ['body', within(box, 0.07, 0.16, 1.27, 1.3, 0.56, 0.6) || within(box, 0.3, 0.4, 1.23, 1.29, 0.77, 0.82) ? L.clad : MAT.paint];
    if (m === 'plastic') return ['body', c[1] < 1.06 ? L.clad : box.lo[1] > 1.78 && box.hi[0] - box.lo[0] < 0.07 ? RIB + L.top : L.top];
    if (what === 'Mesh1') return ['body', L.clad];

    // ---- glass: only its outer side. The lamps are left open, so that one sees into them.
    if (m === 'glass') {
      if (box.hi[2] > 0.6 || box.hi[0] - box.lo[0] < 0.05 && box.hi[1] - box.lo[1] < 0.05) return null;
      const front = c[2] > 0.3 && box.hi[0] - box.lo[0] > 1, out = front ? n[2] : c[2] < -1.6 ? -n[2] : n[0] * Math.sign(c[0]);
      return out > 0.2 ? ['glass', front ? MAT.screen : MAT.glass] : null;
    }
    // The black border printed on the panes. (That of the rear window is made by hand: there the whole pane is glass, without its round edge, which caught the sky in a white line.)
    if (m === 'vidrios') return c[2] < -1.6 && x < 0.64 ? (n[2] < -0.9 ? ['glass', MAT.glass] : null) : ['body', L.band];
    if (m === 'cromo') return within(box, 0.8, 0.96, 1.2, 1.45, 0.2, 0.4) ? ['body', L.mirror] : box.hi[1] > 1.9 ? ['body', L.steel] : null;
    if (/^WRANGluz/.test(m) || m === 'FrontColor') return null;

    // ---- the inside of the model is a dark box: only what one sees of it from outside the car stays.
    if (m === 'WRANGinter') {
      if (within(box, 0, 0.93, 0.35, 0.73, 1.7, 2.04) || within(box, 0, 0.8, 0.47, 0.71, -1.83, -1.45)) return ['body', L.clad];
      if (within(box, 0.81, 0.83, 1.02, 1.07, -0.41, -0.36) || within(box, 0.44, 0.49, 0.8, 0.84, -1.74, -1.72)) return ['body', L.steel];
      if (within(box, 0, 0.76, 1.03, 1.27, 0.76, 1.78)) return ['body', L.hole]; // (the lining of the bonnet: without it one looks through the gaps at its sides)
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
    smooth(bins.body, 0.94); gaps(bins.body);
    // (The ribs of the roof end a little earlier than on the model: behind them the word of the police car lies flat.)
    ribs = bins.body.filter((t) => t.mat >= RIB).map((t) => ({ ...t, mat: t.mat - RIB, v: t.v.map(([x, y, z]) => [x, y, z < -1.2 ? z + 0.18 : z]) })); small = bins.body.filter((t) => t.mat >= THING && t.mat < RIB).map((t) => ({ ...t, mat: t.mat - THING })); bins.body = bins.body.filter((t) => t.mat < THING);
    model = bins.body; rims = [0, 0.03].map((short) => frames(bins.glass, short)); console.log('rims', rims.map((l) => l.length));
    // (The tool wants to see something in each part; what it makes of it is not used: see `counts`.)
    const all = { cabin: [], shell: [], steering: [] }; inside(craft(all, 2), L); for (const k of Object.keys(all)) bins[k] = all[k];
    stage({ model });
  },
};

/** Dark strips behind the edges of the panes, 5 cm out under the bodywork: on the simple levels the two do not meet everywhere, and the sky would shine through between them. */
function frames(glass, short = 0) {
  const key = (p) => p.map((x) => Math.round(x * 1000)).join(), edges = new Map(), ways = new Map(), out = [], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  // (Not round the rear window, which has a ring of its own: `outside`. Which way a pane looks comes from its normals: its thin triangles tell nothing, and one strip stood out through the hard top like a black shard.)
  for (const t of glass) for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, p = t.v[i], q = t.v[j], k = [key(p), key(q)].sort().join('|'); if (edges.has(k)) edges.set(k, null); else edges.set(k, { p, q, r: t.v[(i + 2) % 3], flat: t.n[i].map((x, a) => x + t.n[j][a]) }); }
  const rims = [...edges.values()].filter((e) => e && Math.max(e.p[2], e.q[2]) > -1.6 && Math.hypot(...e.p.map((x, i) => x - e.q[i])) > 0.002);
  for (const e of rims) {
    const a = unit(e.q.map((x, i) => x - e.p[i])), c = e.r.map((x, i) => x - e.p[i]), f = unit(e.flat), over = [a[1] * f[2] - a[2] * f[1], a[2] * f[0] - a[0] * f[2], a[0] * f[1] - a[1] * f[0]], out = c[0] * over[0] + c[1] * over[1] + c[2] * over[2] > 0 ? -1 : 1; e.away = unit(over.map((x) => x * out));
    const n = unit([a[1] * e.away[2] - a[2] * e.away[1], a[2] * e.away[0] - a[0] * e.away[2], a[0] * e.away[1] - a[1] * e.away[0]]), side = n[0] * e.p[0] + n[1] * (e.p[1] - 1.2) + n[2] * (e.p[2] + 0.6) > 0 ? 1 : -1; e.n = n.map((x) => x * side);
    for (const p of [e.p, e.q]) { const k = key(p); if (!ways.has(k)) ways.set(k, []); ways.get(k).push(e.away); }
  }
  // (`short`: edges under this length are drawn together to one point, for the simple levels.)
  const own = new Map(), at = (p) => { let q = p; while (own.has(key(q))) q = own.get(key(q)); return q; };
  if (short) for (const e of rims) { const [a, b] = [at(e.p), at(e.q)]; if (key(a) !== key(b) && Math.hypot(...a.map((x, i) => x - b[i])) < short) { own.set(key(b), a); ways.get(key(a)).push(...ways.get(key(b))); } }
  for (const e of rims) {
    e.p = at(e.p); e.q = at(e.q); if (key(e.p) === key(e.q)) continue;
    const far = (p) => { const l = ways.get(key(p)), way = unit([0, 1, 2].map((i) => l.reduce((s, w) => s + w[i], 0))); const wide = 0.055 / Math.max(0.6, way[0] * e.away[0] + way[1] * e.away[1] + way[2] * e.away[2]); return p.map((x, i) => x + wide * way[i] - 0.009 * e.n[i]); }, near = (p) => p.map((x, i) => x - 0.013 * e.away[i] - 0.009 * e.n[i]);
    const [a, b, c, d] = [near(e.p), near(e.q), far(e.q), far(e.p)], put = (v) => { const f = v[1].map((x, i) => x - v[0][i]), g = v[2].map((x, i) => x - v[0][i]), s = (f[1] * g[2] - f[2] * g[1]) * e.n[0] + (f[2] * g[0] - f[0] * g[2]) * e.n[1] + (f[0] * g[1] - f[1] * g[0]) * e.n[2]; out.push({ mat: L.seam, v: s > 0 ? v : [v[0], v[2], v[1]], n: [e.n, e.n, e.n] }); };
    put([a, b, c]); put([a, c, d]);
  }
  return out;
}

/** The panels are open shells with a narrow lip turned in along their edges. In the gaps those lips catch the light in broken white lines: they get dark. */
function gaps(list) {
  const paint = list.filter((t) => t.mat === MAT.paint), key = (p) => p.map((x) => Math.round(x * 5000)).join(), of = (t, i) => { const [a, b] = [key(t.v[i]), key(t.v[(i + 1) % 3])]; return a < b ? `${a}|${b}` : `${b}|${a}`; };
  const edges = new Map(), look = new Map();
  for (const t of paint) {
    for (let i = 0; i < 3; i++) { const k = of(t, i); if (!edges.has(k)) edges.set(k, []); edges.get(k).push(t); }
    const [p, q, r] = t.v, e = q.map((x, j) => x - p[j]), f = r.map((x, j) => x - p[j]), c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], area = Math.hypot(...c) || 1, long = Math.max(...[0, 1, 2].map((i) => Math.hypot(...t.v[(i + 1) % 3].map((x, j) => x - t.v[i][j]))));
    look.set(t, { way: c.map((x) => x / area), wide: area / long });
  }
  const bend = (a, b) => { const [m, n] = [look.get(a).way, look.get(b).way]; return m[0] * n[0] + m[1] * n[1] + m[2] * n[2]; }, beside = (t) => [0, 1, 2].flatMap((i) => edges.get(of(t, i)).filter((o) => o !== t));
  // A strip goes along with the neighbours it lies flat with. It is a lip when it has an open edge, is narrow, and is bent away from its panel.
  // (Not the middle of the slotted face, the cowl and the frames of the door windows: their narrow strips are part of the panel.)
  const done = new Set(), part = (t) => t.v.some(([x, y, z]) => Math.abs(x) < 0.42 && z > 1.7 && y < 1.105 || Math.abs(x) < 0.79 && y > 1.17 && z > 0.4 && z < 0.6 || y > 1.28 && z > -0.5 && z < 0.4 && Math.abs(look.get(t).way[0]) > 0.85), lip = (t) => look.get(t).wide <= 0.0175 && !part(t);
  for (const t of paint) {
    if (done.has(t) || !lip(t)) continue;
    const strip = [t]; done.add(t); let open = false, bent = false;
    for (let i = 0; i < strip.length; i++) { const own = strip[i]; if ([0, 1, 2].some((k) => edges.get(of(own, k)).length === 1)) open = true; for (const o of beside(own)) { if (lip(o) && bend(own, o) > 0.9) { if (!done.has(o)) { done.add(o); strip.push(o); } } else if (bend(own, o) < 0.75) bent = true; } }
    if (open && bent && strip.length > 1) for (const o of strip) o.mat = L.seam;
  }
}

// ------------------------------------------------------------------ levels
let model = [], rims = [], ribs = [], small = [], block = null;
/** The face with the seven slots; the arches over the wheels. */
const slots = ([, y, z]) => z > 1.744 && y > 0.68, fogs = ([x, y, z]) => Math.abs(x) < 0.36 && y > 0.53 && y < 0.72 && z > 1.93, arch = ([x, y, z]) => Math.abs(x) > 0.61 && y > 0.53 && y < 1.06 && (z > 0.68 && z < 1.9 || z < -0.41 && z > -1.58 && Math.abs(x) > 0.785);
/** Triangles for each kind of material of the model on High, Medium, Low and from far away, how far a point may move, and below which size a piece goes (m). */
const SHARES = [
  { mats: [MAT.paint], where: slots, counts: [7400, 830, 460, 190], errors: [0.0004, 0.001, 0.004, 0.02], soft: 0.6 },
  { mats: [MAT.paint], counts: [22000, 2620, 1465, 420], errors: [0.0004, 0.003, 0.008, 0.05], small: [0, 0, 0.03, 0.2], soft: 0.6 },
  { mats: [L.seam], counts: [1200, 320, 0, 0], errors: [0.0004, 0.002, 0, 0], dull: true },
  // (The police car's words lie on the roof of Low: it must not sink.)
  { mats: [L.top], counts: [2600, 400, 300, 60], errors: [0.0004, 0.002, 0.003, 0.04], small: [0, 0, 0.03, 0.25] },
  { mats: [L.under, L.hole], counts: [1900, 600, 216, 40], errors: [0.002, 0.006, 0.02, 0.06], small: [0, 0.05, 0.1, 0.5], dull: true },
  // (The printed border of the panes: in steps it looks torn.)
  { mats: [L.band], counts: [700, 170, 110, 20], errors: [0.0004, 0.002, 0.002, 0.04] },
  // (The bumper round the fog lamps, or it comes before them on Low.)
  { mats: [L.clad], where: fogs, counts: [900, 180, 0, 0], errors: [0.0004, 0.002, 0, 0], soft: 0.6 },
  { mats: [L.clad], where: arch, counts: [4000, 760, 390, 0], errors: [0.0004, 0.0015, 0.006, 0], soft: 0.6 },
  { mats: null, counts: [6400, 840, 275, 110], errors: [0.0004, 0.003, 0.01, 0.05], small: [0, 0.012, 0.05, 0.25] },
];
// (On Medium the hooks are bent from two and three bars: made simple they become spikes.)
// (The hooks on the front bumper stand 2.5 cm further in on Low and are that wide: the place of the hazard lights is taken from Low, cabins.ts, which feels for a free one every 2.5 cm.)
const by = (level) => { const bins = { body: [] }, k = craft(bins, level, [1, 0.44, 0.3, 0.17]); outside(k, L); if (level === 1) for (const { box: { lo, hi }, mat } of things.values()) if (mat === L.hook) for (const [a, b] of hi[2] > 0 ? [[[0, 0, 0.3], [1, 1, 0.55]], [[0, 0.8, 0.3], [1, 1, 1]]] : [[[0, 0.3, 0], [1, 0.6, 0.2]], [[0, 0.3, 0], [0.15, 0.6, 1]], [[0.85, 0.3, 0], [1, 0.6, 1]]]) { const at = lo.map((x, i) => mix(x, hi[i], (a[i] + b[i]) / 2)); k.block('body', (u, v, w) => [at[0] + u, at[1] + v, at[2] + w], ...lo.map((x, i) => (hi[i] - x) * (b[i] - a[i])), 0, mat); }
  if (level === 2) for (const { box, mat } of things.values()) { const mid = box.lo.map((x, i) => (x + box.hi[i]) / 2); if (mat === L.hook && mid[2] > 0) { mid[0] = 0.36 * Math.sign(mid[0]); mid[1] -= 0.014; } k.block('body', (u, v, w) => [mid[0] + u, mid[1] + v, mid[2] + w], ...box.lo.map((x, i) => mat === L.hook && mid[2] > 0 && !i ? 0.027 : (box.hi[i] - x) * (mid[2] > 1.6 && mid[2] < 1.7 ? 0.62 : mat === L.hook ? (mid[2] > 0 && i === 1 ? 0.88 : 0.6) : 0.9)), 0, mat); } return bins.body; };
/** Where holes are round, though the model's have corners: lamps and slots in the face, the fog lamps' in the bumper. */
const holes = ([x, y, z]) => z > 1.7 && Math.abs(x) < 0.62 && y > 0.74 && y < 1.108 || z > 2.04 && Math.abs(Math.abs(x) - 0.226) < 0.09 && Math.abs(y - 0.62) < 0.09;
/** The gaps between the panels, on Low: as holes they break into dashes there. `axis`: where one looks along to see them; places on the two others. Of a door, of the bonnet's sides, its front, and before the windscreen. */
const SEAMS = [
  { axis: 0, line: [[-0.446, 1.262], [-0.443, 1.05], [-0.441, 0.85], [-0.424, 0.8], [-0.396, 0.75], [-0.367, 0.7], [-0.336, 0.65], [-0.3, 0.616], [-0.25, 0.594], [-0.19, 0.588], [0.07, 0.588], [0.34, 0.588], [0.4, 0.594], [0.44, 0.612], [0.48, 0.65], [0.494, 0.72], [0.497, 0.8], [0.499, 1.0], [0.499, 1.12], [0.49, 1.22], [0.475, 1.262]] },
  { axis: 0, line: [[0.788, 1.112], [0.9, 1.107], [1.1, 1.098], [1.3, 1.088], [1.5, 1.079], [1.6, 1.073], [1.69, 1.068]] },
  { axis: 2, line: [[-0.575, 1.082], [-0.5, 1.108], [-0.4, 1.117], [-0.3, 1.1235], [-0.15, 1.1285], [0, 1.129], [0.15, 1.1285], [0.3, 1.1235], [0.4, 1.117], [0.5, 1.108], [0.575, 1.082]] },
  { axis: 1, line: [[-0.74, 0.788], [-0.7, 0.788], [-0.6, 0.788], [-0.45, 0.788], [-0.3, 0.788], [-0.15, 0.788], [0, 0.788], [0.15, 0.788], [0.3, 0.788], [0.45, 0.788], [0.6, 0.788], [0.7, 0.788], [0.74, 0.788]] },
];
/** Lays them on the paint of `m` as dark strips, 7 mm wide. */
function seams(m) {
  const paint = []; for (let t = 0; t < m.i.length; t += 3) if (m.mat[m.i[t]] === MAT.paint) paint.push([0, 1, 2].map((k) => [0, 1, 2].map((a) => m.p[m.i[t + k] * 3 + a])));
  const p = [...m.p], n = [...m.n], tri = [...m.i];
  for (const { axis, line } of SEAMS) for (const side of axis ? [1] : [1, -1]) {
    const [a, b] = [[2, 1], [0, 2], [0, 1]][axis], over = (u, v) => { let best = -9; for (const [A, B, C] of paint) { const d = (B[b] - C[b]) * (A[a] - C[a]) + (C[a] - B[a]) * (A[b] - C[b]); if (Math.abs(d) < 1e-10) continue; const s = ((B[b] - C[b]) * (u - C[a]) + (C[a] - B[a]) * (v - C[b])) / d, t = ((C[b] - A[b]) * (u - C[a]) + (A[a] - C[a]) * (v - C[b])) / d; if (s >= 0 && t >= 0 && s + t <= 1) best = Math.max(best, side * (s * A[axis] + t * B[axis] + (1 - s - t) * C[axis])); } return best; };
    const at = line.map((q, i) => { const [e, f] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]], l = Math.hypot(f[0] - e[0], f[1] - e[1]), w = [(e[1] - f[1]) / l, (f[0] - e[0]) / l], near = [1, -1].map((s) => over(q[0] + s * w[0] * 0.011, q[1] + s * w[1] * 0.011)), high = Math.max(...near); return high < -1 ? null : [1, -1].map((s, k) => { const o = [0, 0, 0]; o[a] = q[0] + s * w[0] * 0.0035; o[b] = q[1] + s * w[1] * 0.0035; o[axis] = side * ((near[k] < high - 0.02 ? high : near[k]) + 0.0025); return o; }); }).filter(Boolean);
    const face = [0, 0, 0]; face[axis] = side;
    for (let i = 0; i + 1 < at.length; i++) { const v = [at[i][0], at[i + 1][0], at[i + 1][1], at[i][1]], base = m.mat.length, e = v[1].map((x, k) => x - v[0][k]), f = v[3].map((x, k) => x - v[0][k]), way = (e[1] * f[2] - e[2] * f[1]) * face[0] + (e[2] * f[0] - e[0] * f[2]) * face[1] + (e[0] * f[1] - e[1] * f[0]) * face[2] > 0; for (const q of v) { p.push(...q); n.push(...face); m.mat.push(L.seam); } for (const q of way ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) tri.push(base + q); }
  }
  m.p = Float32Array.from(p); m.n = Float32Array.from(n); m.i = Uint32Array.from(tri);
}

/** The model's bodywork, rounder on High, simpler below, with what is made by hand for this level, and the sky each point sees. */
function body(level) {
  const plainly = (t) => t.mat === L.under || t.mat === L.hole;
  // (On Low the front bumper, the axles and the wipers are made by hand: `outside`.)
  const splinter = (t) => level === 2 && (t.mat === L.clad && t.v.every(([x, y, z]) => z > 1.7 && y < 0.75 || Math.abs(x) < 0.76 && y > 1.225 && z > 0.505 && z < 0.71) || t.mat === L.under && t.v.every(([x, y, z]) => Math.abs(x) < 0.7 && y < 0.6 && Math.abs(z - 0.17) > 0.75));
  // (From far away arches, bumpers and mirrors are made by hand, too: thin black plastic tears to splinters there.)
  // (On Low and from far away nobody sees into the gaps: their lips are paint again.)
  // (Nor under the bonnet, whose lining would come through it there: `outside` has sheets that do.)
  const rod = (t) => t.mat === L.steel && t.v.every(([x, y, z]) => x < -0.73 && y > 1 && z > 0.5), own = level > 1 ? model.filter((t) => !rod(t) && !splinter(t) && !housed(t) && (t.mat !== L.hole || t.v.some(([, y, z]) => y < 1 || z < 0.7))).map((t) => (t.mat === L.seam ? { ...t, mat: MAT.paint } : t)) : level ? model.filter((t) => !rod(t) && !housed(t)) : model, list = level > 2 ? own.filter((t) => [MAT.paint, L.top, L.band].includes(t.mat)) : level ? own : [...model.filter(plainly), ...ribs, ...rounder([...model.filter((t) => !plainly(t)), ...small], { holes })];
  // (The ribs of the roof as they are on Medium, a little higher: made simple with the roof they sink into it in places.)
  const raised = ribs.map((t) => ({ ...t, v: t.v.map(([x, y, z]) => [x, y + 0.0025, z]) }));
  // (So are the handles, latches and hinges: in one pot with the bumpers little is left of them.)
  const trim = level === 1 ? plain(small.filter((t) => t.mat !== L.hook), 380, [0.0008, 0.0015, 0.0025, 0.004, 0.006, 0.009]) : []; if (level === 1) console.log('trim', small.length, trim.length);
  block ??= simplify(weld([...model, ...by(1)]), 16000);
  // (The face with the slots keeps the normals of the model on Medium and Low: worked out anew they smear round its many edges.)
  const seven = level === 1 || level === 2 ? list.filter((t) => t.mat === MAT.paint && slots(t.v[0])) : [], m = made(seven.length ? list.filter((t) => !seven.includes(t)) : list, SHARES, level, { what: 'body', extra: [...by(level), ...(level === 1 || level === 2 ? housings(level) : []), ...(level < 3 ? rims[Math.min(1, level)] : []), ...(level === 2 ? simpler(seven, 0.55, 0.004, 0.2) : seven), ...(level === 1 ? [...raised, ...trim] : [])] }); if (level === 2) seams(m); if (level) foot(m); const s = { ...m, ao: openness(m, [block]) };
  return level ? fewer(s, EDGE[level]) : s;
}
/** The black print round the foot of the inside mirror is flat: made simpler its normals lean, and one spot of it shone white in the windscreen. */
function foot(m) { for (let i = 0; i < m.mat.length; i++) if (m.mat[i] === L.band && Math.abs(m.p[i * 3]) < 0.12 && m.p[i * 3 + 1] > 1.6 && m.p[i * 3 + 2] > 0.25) { m.n[i * 3] = 0; m.n[i * 3 + 1] = 0.55; m.n[i * 3 + 2] = 0.835; } }
/** From the car's space to the steering wheel's: middle of the rim at the origin, facing the driver, 1 = its radius. (As bakeCar.mjs does it with what it sorted itself.) */
const facing = (() => { const { at, tilt, radius } = STEERING, c = Math.cos(tilt), s = Math.sin(tilt), back = ([x, y, z]) => [x, y * c + z * s, z * c - y * s]; return (t) => ({ mat: t.mat, v: t.v.map((p) => back(p.map((x, i) => (x - at[i]) / radius))), n: t.n.map(back) }); })();
/** The housings of the door mirrors: so near to the driver that the picture of the world is cut off before them (its camera's near plane), so the cabin has them, too. */
const housed = (t) => t.mat !== MAT.paint && t.mat !== L.mirror && t.v.every(([x, y, z]) => Math.abs(x) > 0.77 && y > 1.1 && y < 1.46 && z > 0.2 && z < 0.44);
const mirrors = (level) => { const l = model.filter(housed); // (On the simple levels `inward` will move them 1 cm: they start that much further out.)
  const out = level > 1 ? housings(level, true) : plain(l, [560, 330][level], level ? [0.001, 0.003, 0.006, 0.012] : [0.0004, 0.0008]); if (level < 2) for (const s of [1, -1]) out.push(...behindGlass(s)); return level > 1 ? out.map((t) => ({ ...t, v: t.v.map(([x, y, z]) => [x + 0.01 * Math.sign(x), y, z]) })) : out; };
/** The same made by hand, for Medium and Low, and for what one sees of the inside from outside: made simple from the model they fall to splinters. A deep frame round the glass, a front with slanted edges, an arm, and its foot on the door. `seat`: only what the driver sees of it from his place, without the foot: from outside nothing of it comes through the real one. */
function housings(level, seat = false) {
  const bins = { body: [] }, k = craft(bins, level), B = 'body', C = L.clad, bend = level > 1 ? 1 : 2;
  const tri = (a, b, c, na, nb, nc) => k.quad(B, a, b, c, c, na, nb, nc, nc, C); // (the second half of it has no width and is left out)
  for (const s of [1, -1]) {
    // Rings, each on a slanted plane: x0 near the car (at z0) to x1 (at z1), y0 to y1, corners cut by r.
    const ring = (x0, x1, z0, z1, y0, y1, r) => corners([[x1, y0], [x1, y1], [x0, y1], [x0, y0]], r, bend).map(([x, y]) => [s * x, y, mix(z0, z1, (x - x0) / (x1 - x0))]);
    const inner = ring(0.8, 0.966, 0.333, 0.28, 1.249, 1.416, 0.017).map(([x, y, z]) => [x, y, z + 0.044 * (y - 1.333)]), rim = ring(0.797, 0.982, 0.305, 0.255, 1.239, 1.427, 0.022), front = ring(0.797, 0.965, 0.383, 0.338, 1.242, 1.425, 0.026), cap = [[0.905, 1.268], [0.905, 1.392], [0.813, 1.392], [0.813, 1.268]].map(([x, y]) => [s * x, y, mix(0.4, 0.38, (x - 0.813) / 0.092)]);
    const out = (p, w) => { const v = [p[0] - s * 0.885, p[1] - 1.333], l = Math.hypot(...v), n = [v[0] / l, v[1] / l, w], m = Math.hypot(...n); return n.map((x) => x / m); }, flat = (a, b, c) => { const e = b.map((x, q) => x - a[q]), f = c.map((x, q) => x - a[q]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) * s; return n.map((x) => x / l); }, into = (p) => out(p, 0).map((x, q) => (q < 2 ? -0.7 * x : -0.7)), ahead = [s * 0.21, 0, 0.98], back = ahead.map((x) => -x), many = rim.length, per = bend + 1;
    for (let i = 0; i < many; i++) { const j = (i + 1) % many, [c, d] = [into(inner[i]), into(inner[j])]; k.quad(B, rim[i], rim[j], inner[j], inner[i], c, d, d, c, C); k.quad(B, rim[i], rim[j], front[j], front[i], out(rim[i], 0), out(rim[j], 0), out(front[j], 0), out(front[i], 0), C); }
    for (let i = 0; i < 4; i++) { const at = (j) => front[(i * per + j) % many], last = per - 1; for (let j = 0; j < last; j++) { const n = flat(cap[i], at(j), at(j + 1)); tri(cap[i], at(j), at(j + 1), n, n, n); } const n = flat(cap[i], at(last), at(per)); k.quad(B, at(last), at(per), cap[(i + 1) % 4], cap[i], n, n, n, n, C); }
    k.quad(B, ...cap, ahead, ahead, ahead, ahead, C); for (let i = 1; i + 2 < many; i += 2) k.quad(B, inner[0], inner[i], inner[i + 1], inner[i + 2], back, back, back, back, L.dull);
    k.block(B, (u, v, w) => [s * (0.848 + u), 1.222 + v, 0.362 + w], 0.044, 0.05, 0.044, 0, C); if (!seat) { k.lathe(B, (u, v, w) => [s * (0.777 + w), 1.171 + v, 0.386 + u], [[0.054, 0], [0, 0.015]], C, { n: 27 }); k.block(B, (u, v, w) => [s * (0.823 + u), 1.176 + v, 0.362 + w], 0.094, 0.052, 0.05, 0, C); }
  }
  const eye = [0.385, 1.51, -0.13], faces = (t) => { const d = eye.map((e, i) => e - (t.v[0][i] + t.v[1][i] + t.v[2][i]) / 3), n = [0, 1, 2].map((i) => t.n[0][i] + t.n[1][i] + t.n[2][i]); return (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / Math.hypot(...n) / Math.hypot(...d) > -0.1; }; // (a little more, for a driver who leans over)
  return seat ? bins.body.filter(faces) : bins.body;
}
/** Something dark behind the glass of a door mirror (`doorMirror` in src/render/cars/wrangler.ts): between glass and housing one saw the road there. */
function behindGlass(s) {
  const [c, d] = [Math.cos(0.312), Math.sin(0.312) * s], n = [-d, 0, -c], at = ([u, v]) => { const back = 0.0045 + 0.044 * v; return [s * 0.883 - u * c - back * n[0], 1.3325 + v, 0.3 + u * d - back * n[2]]; }, o = [[0.084, -0.066], [0.084, 0.066], [0.066, 0.083], [-0.066, 0.083], [-0.084, 0.066], [-0.084, -0.066], [-0.066, -0.083], [0.066, -0.083]].map(at);
  return [1, 2, 3, 4, 5, 6].map((i) => ({ mat: L.dull, v: [o[0], o[i], o[i + 1]], n: [n, n, n] }));
}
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
