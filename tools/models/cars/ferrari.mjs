// What is special about the Ferrari when it is made from its model (bakeCar.mjs): 2,208,000 triangles in 524 parts, of which more than half are an engine, a boot and
// an underbody nobody sees, and two seats where the game needs four.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { openness, simplify, weld } from '../mesh.mjs';
import { and, EDGE, face, faces, farBand, fewer, flatten, flipped, hidden, inward, made, other, outermost, piecesIn, plain, probe, sheet, simpler, smooth, solid, thin, wheelLevel, withOwn, written } from '../refine.mjs';

const PLACE = { scale: 1, back: false, x: 0, y: -0.007, z: 0.121 }, RIM = { at: [0.3258, 0.7421, 0.3572], tilt: 0.29, radius: 0.178 };
/** The steering wheel stands this much higher than in the model: whoever drives sees the whole dial under its rim. */
const RAISED = 0.012;
const WHEEL = { at: [0.845, 0.344, 1.196], radius: 0.344, width: 0.269 }, REAR = [0.851, 0.362, -1.451];
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  // Outside: lacquered carbon, the black glass of the roof, dull black plastic, what is behind gaps, the nets.
  carbon: { color: 0x121417, surface: [0.55, 0, 0, 0], metal: 0.1, rough: 0.4 },
  roof: { color: 0x07080a, surface: [1, 0, 0, 0], metal: 0.1, rough: 0.16 },
  clad: { color: 0x101113, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.55 },
  gloss: { color: 0x08090a, surface: [0.95, 0, 0, 0], metal: 0, rough: 0.2 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  net: { color: 0x2c2f33, surface: [0.3, 0, 0, 0], metal: 0.2, rough: 0.42 },
  mirror: { color: 0x8b979d, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.15 },
  // Wheels: brushed silver, the bright line round the rim, the dark of discs and hubs, bolts.
  alloy: { color: 0x8f949a, surface: [0.5, 0, 0, 0], metal: 0.75, rough: 0.3 },
  line: { color: 0xc6cacf, surface: [0.7, 0, 0, 0], metal: 0.9, rough: 0.16 },
  disc: { color: 0x43464b, surface: [0, 0, 0, 0], metal: 0.6, rough: 0.5 },
  bolt: { color: 0x1a1b1e, surface: [0.4, 0, 0, 0], metal: 0.4, rough: 0.4 },
  // Lamps: the mirrors in front, what shines dimly round the bulb, the red ones, the ends of the exhaust.
  bowl: { color: 0x9aa3aa, surface: [0.9, 0.08, 0, 0], metal: 0.85, rough: 0.2 },
  smoke: { color: 0x23262a, surface: [0.9, 0, 0, 0], metal: 0.5, rough: 0.25 },
  wine: { color: 0x5e070b, surface: [0.95, 0, 0.12, 0], metal: 0, rough: 0.25 },
  reflect: { color: 0x7d0a0d, surface: [0.95, 0, 0.12, 0], metal: 0, rough: 0.2 },
  // The engine under the glass: red lids with a rough lacquer, polished pipes.
  lid: { color: 0x9c0f0e, surface: [0.15, 0, 0, 0], metal: 0.1, rough: 0.62 },
  polished: { color: 0xa7abb0, surface: [0.4, 0, 0, 0], metal: 0.9, rough: 0.22 },
  soot: { color: 0x1b1815, surface: [0, 0, 0, 0], metal: 0.4, rough: 0.6 },
  pipe: { color: 0xb88a3a, surface: [0.3, 0, 0, 0], metal: 0.95, rough: 0.24 },
  // The inside: the red leather of the dash, the darker one of seats and doors, quilted leather, its seams; carbon, black suede, plastic, metal.
  red: { color: 0x5c0c0b, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.6 },
  hide: { color: 0x4e0b0e, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.72 },
  quilt: { color: 0x35100f, surface: [0.18, 0, 0, 0], metal: 0, rough: 0.55 },
  seam: { color: 0x170506, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  weave: { color: 0x141518, surface: [0.7, 0, 0, 0], metal: 0.3, rough: 0.36 },
  suede: { color: 0x111113, surface: [0, 0, 0, 0], metal: 0, rough: 0.96 },
  hard: { color: 0x131416, surface: [0.15, 0, 0, 0], metal: 0, rough: 0.6 },
  dark: { color: 0x060607, surface: [0.05, 0, 0, 0], metal: 0, rough: 0.9 },
  plate: { color: 0x3a3c40, surface: [0.2, 0, 0, 0], metal: 0.3, rough: 0.5 },
  silver: { color: 0x808489, surface: [0.4, 0, 0, 0], metal: 0.7, rough: 0.3 },
  belt: { color: 0x2c2e32, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  key: { color: 0xc01512, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.4 },
  sign: { color: 0xc3c6c9, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
  green: { color: 0x2fa044, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  blue: { color: 0x2452c0, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  yellow: { color: 0xd8b018, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));

/** Where every part of the model goes: its number in the file. What is not here is left out: engine, boot, underbody, hinges, badges and names. */
const WHERE = new Map(), put = (part, mat, list) => { for (const n of list.split(' ')) WHERE.set(Number(n), [part, mat]); };
/**
 * Panels are made simpler one by one (in one pot the thin blades take all triangles, and the doors fall to pieces): until that is done each has a number of its own
 * instead of its material. `GROUPS`: name -> number; `FINAL`: number -> material.
 */
const GROUPS = {}, FINAL = new Map(), group = (name, part, mat, list) => { const n = 100 + FINAL.size; GROUPS[name] = n; FINAL.set(n, mat); put(part, n, list); }, final = (mat) => FINAL.get(mat) ?? mat;
group('bonnet', 'body', MAT.paint, '1513'); group('wings', 'body', MAT.paint, '147'); group('bumper', 'body', MAT.paint, '1442'); group('nose', 'body', MAT.paint, '1422'); group('lids', 'body', MAT.paint, '1504');
group('door', 'body', MAT.paint, '2025 2061'); group('side', 'body', MAT.paint, '1279'); group('rear', 'body', MAT.paint, '601'); group('spoiler', 'body', MAT.paint, '139'); group('hoop', 'body', MAT.paint, '223'); group('blades', 'body', MAT.paint, '1596');
group('diffuser', 'body', L.carbon, '1584 1588 1600 1604'); group('sill', 'body', L.carbon, '496 2013 2057'); group('splitter', 'body', L.carbon, '1454'); group('brow', 'body', L.carbon, '1450'); group('deck', 'body', L.carbon, '335 597 1409'); group('cap', 'body', L.carbon, '564');
group('arch', 'body', L.carbon, '572 588'); group('fin', 'body', L.carbon, '83'); group('scoop', 'body', L.carbon, '536 455 15'); group('mirrors', 'body', L.carbon, '95'); group('shelf', 'body', L.carbon, '1612'); group('roof', 'body', L.roof, '1637');
group('lampBlack', 'body', L.gloss, '51 399'); group('strip', 'body', L.gloss, '1438'); group('tailBlack', 'body', L.gloss, '31'); group('stalks', 'body', L.carbon, '471 391');
group('cowl', 'body', L.gloss, '135 1525'); group('cowlSides', 'body', L.carbon, '343 275 175'); group('wiper', 'body', L.clad, '1934'); group('frames', 'body', L.clad, '435 431 1417 351 439 1225'); group('ribs', 'body', L.clad, '1462'); group('rest', 'body', L.clad, '1446 1560 1544 1572 211 295 423 443 151 307 267');
group('mouth', 'body', L.hole, '1426'); group('behind', 'body', L.hole, '319'); group('arches', 'body', L.hole, '255 359'); group('vents', 'body', L.hole, '247 504');
put('body', L.mirror, '311 315');
put('body', L.bowl, '155 159');
put('body', L.smoke, '163 395 207');
put('body', MAT.head, '43 47');
put('body', MAT.led, '227 231 235');
put('body', L.wine, '179 1592');
put('body', L.reflect, '1556');
put('body', L.pipe, '463');
put('glass', MAT.screen, '243');
put('glass', MAT.glass, '614 2029 2141 552');
put('wheel', L.alloy, '1812'); put('wheel', L.line, '1808'); put('wheel', L.bolt, '1791 1803'); put('wheel', L.disc, '1238'); put('wheel', MAT.caliper, '1658');
// ---- the inside. The seats have numbers of their own as well: they are set upright, and on the simple levels ours take their place.
group('seatHide', 'cabin', L.hide, '939'); group('seatQuilt', 'cabin', L.quilt, '923'); group('seatSeam', 'cabin', L.seam, '915 891'); group('seatShell', 'cabin', L.weave, '951 955 618'); group('between', 'cabin', L.hide, '835 823'); group('betweenShell', 'cabin', L.weave, '935');
put('cabin', L.red, '643 667 919');
put('cabin', L.hide, '819 2046 2154 2005 2125');
put('cabin', L.weave, '759 763 695 771 1941 2121 2017 2137 723 799 795 787 719 711 1063 947 995 735 731 1949 2069 651 727 1136');
put('cabin', L.suede, '911 1083 2033 2133');
put('cabin', L.gloss, '647 871 703 1969 2089 1989 2113 1067 967 803');
put('cabin', L.hard, '755 747 1953 2097 751 743 739 659 679 663 855 859 903 963 959 1961 2101 127 2009 2065 1957 2085 691 675');
put('cabin', L.dark, '2001 2077 1973 2081 427 707');
put('cabin', L.plate, '639 831');
put('cabin', L.silver, '843 867');
put('shell', L.suede, '983 979 987'); put('shell', L.hard, '1633 143 63 1233 807 111 35 263 622 634 1985 2105 71 1271');
put('steering', L.gloss, '1092 1132'); put('steering', L.suede, '1096 1104'); put('steering', L.weave, '1108'); put('steering', L.hard, '1116 1120'); put('steering', L.silver, '1140'); put('steering', L.key, '1128'); put('steering', L.plate, '1088');
/** These lie back in the model (see `upright`). */
const SEATS = new Set(['seatHide', 'seatQuilt', 'seatSeam', 'seatShell', 'between', 'betweenShell'].map((k) => GROUPS[k]));
/** What changes sides: the model has its steering wheel on the right; the wiper lies the other way then, too. */
const numberOf = new Map(), of = (o) => { let n = numberOf.get(o); if (n === undefined) numberOf.set(o, (n = Number(o.slice(o.lastIndexOf('_') + 1)))); return n; };
const turned = (n) => n === 1934 || ['cabin', 'steering', 'shell'].includes(WHERE.get(n)?.[0]);

/**
 * Most of its triangles are finer than anyone can see: they go before anything else is worked out (no point moves more than 0.3 mm). Its points stand there once for each
 * triangle, with normals that differ by a hair: first those of one place that look nearly the same way become one.
 */
function early(q) {
  if (q.i.length < 600) return;
  const n = q.p.length / 3, at = new Map(), to = new Uint32Array(n), first = [], next = [], sum = Float64Array.from(q.n);
  for (let i = 0; i < n; i++) {
    const o = i * 3, k = Math.round(q.p[o] * 8000) * 1e10 + Math.round(q.p[o + 1] * 8000) * 1e5 + Math.round(q.p[o + 2] * 8000); let j = at.get(k), last = -1;
    while (j !== undefined && j >= 0) { const a = first[j] * 3; if (q.n[a] * q.n[o] + q.n[a + 1] * q.n[o + 1] + q.n[a + 2] * q.n[o + 2] > 0.85) break; last = j; j = next[j]; }
    if (j === undefined || j < 0) { const mine = first.length; first.push(i); next.push(-1); if (last >= 0) next[last] = mine; else at.set(k, mine); to[i] = i; } else { const a = first[j]; to[i] = a; for (let m = 0; m < 3; m++) sum[a * 3 + m] += q.n[o + m]; }
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2]) || 1; for (let m = 0; m < 3; m++) q.n[i * 3 + m] = sum[i * 3 + m] / l; }
  const joined = Uint32Array.from(q.i, (i) => to[i]);
  [q.i] = MeshoptSimplifier.simplifyWithAttributes(joined, q.p, 3, q.n, 3, [0.3, 0.3, 0.3], null, Math.floor(q.i.length / 3 * 0.1) * 3, 0.0003, ['ErrorAbsolute']);
}

/** STAGE=<file>: what is left when the slow steps are done is written there; FROM=<file>: it is read from there, and the model is not. */
const { STAGE, FROM } = process.env;

export { FINAL, GROUPS };
export default {
  licence: 'Changed from "Ferrari Daytona SP3 | www.vecarz.com" by vecarz, CC BY 4.0.',
  place: PLACE,
  pieces: false,
  only: (path, q) => { if (FROM || !WHERE.has(of(path))) return false; early(q); return true; },
  mirror: ({ o }) => turned(of(o)),
  wheel: { ...WHEEL, side: 1 },
  rim: 0.815,
  steering: RIM,
  looks,
  counts: { wheel: withOwn([5000, 1500, 400, 60], (k) => (k < 1 ? null : wheel(k))), body: withOwn([45000, 15000, 6500, 1600], (k) => body(k)), glass: [2400, 1000, 420, 90], cabin: withOwn([60000, 22000, 6500, 1500], (k) => cabin(k)), steering: withOwn([7600, 2700, 900, 100], (k, s) => steer(k, s)), shell: withOwn([6500, 2700, 1350, 260], (k) => shell(k)) },
  lamps: { head: { lo: [0.54, 0.46, 1.6], hi: [0.9, 0.62, 2.15] }, tail: { lo: [0.4, 0.77, -2.25], hi: [0.93, 0.82, -1.73] } },

  sort({ o, c, n }) {
    const [part, mat] = WHERE.get(of(o));
    if (part === 'glass') return (mat === MAT.screen ? n[1] * 0.5 + n[2] : of(o) === 552 ? n[1] : n[0] * Math.sign(c[0])) > 0.15 ? [part, mat] : null; // (its outer side)
    if (mat === GROUPS.bonnet && n[1] < 0.25 && n[2] < 0.4) return null; // (its folded edge: hundreds of slivers in a dark gap)
    if (mat === L.pipe) return [part, n[0] * (c[0] - Math.sign(c[0]) * 0.125) + n[1] * (c[1] - 0.565) < 0 ? L.soot : mat]; // (it is black inside)
    return [part, mat];
  },

  extra({ bins }) {
    if (FROM) Object.assign(bins, JSON.parse(readFileSync(FROM, 'utf8'))); else {
      const t0 = Date.now(), said = (what) => console.log(what, ((Date.now() - t0) / 1000).toFixed(1), 's', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
      said('sorted');
      bins.cabin = bins.cabin.map(upright); badges(bins); behind(bins);
      for (const k of Object.keys(bins)) if (k !== 'wheel') { const r = agree(bins[k]); console.log(k, 'turned', r.turned, 'of', bins[k].length); bins[k] = r.list; smooth(bins[k]); bins[k] = thin(bins[k], DULL); }
      said('thin');
      hidden(bins, {
        wheels: [WHEEL.at, REAR].map((p) => ({ at: p, radius: 0.34, half: 0.13 })), eyes: EYES, others: [[0.1, 0.96, -0.2], [0.09, 0.98, -0.58], [-0.09, 0.98, -0.58]],
        frames: (t) => t.mat !== L.mirror && t.v.some((p) => p[2] < 0.5 && p[2] > -0.3 && p[1] > 0.75) && t.v.every((p) => Math.abs(p[0]) < 0.8 && p[2] < 0.75),
      });
      for (const t of bins.cabin) if (!SEATS.has(t.mat)) t.mat = final(t.mat) === MAT.paint ? L.gloss : final(t.mat); // (painted edges round the doors: the cabin's light knows no paint)
      said('seen');
      if (STAGE) { writeFileSync(STAGE, JSON.stringify(bins, (k, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v))); said('written'); }
    }
    own(bins); all = bins.body; panes = bins.glass; room = bins.cabin; rims = bins.wheel; frames = bins.shell; signs(); console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

// ------------------------------------------------------------------

/** Only their shape counts when triangles are taken away; their normals are made anew. */
const DULL = [L.clad, L.hole, L.hard, L.dark, L.net, L.belt, L.suede, ...[...FINAL].filter(([, m]) => [L.clad, L.hole, L.belt].includes(m)).map(([n]) => n)];
const soft = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** Where the heads of those in front may be; and whether somebody there sees the front of a triangle. */
const EYES = [[0.315, 0.985, 0], [0.315, 1.0, 0.03], [0.28, 0.97, 0.03], [0.35, 1.0, -0.02], [0.315, 0.95, -0.05], [-0.315, 0.985, 0], [-0.28, 0.96, -0.05]];
const shows = ({ v: [a, b, c] }, eye) => { const [x, y, z] = [b, c, eye].map((p) => p.map((v, k) => v - a[k])); return (x[1] * y[2] - x[2] * y[1]) * z[0] + (x[2] * y[0] - x[0] * y[2]) * z[1] + (x[0] * y[1] - x[1] * y[0]) * z[2] > 0; };

/** A racing driver lies in his seat, ours sit upright: the lower a point of a seat, the further back it goes. And narrower headrests: whoever looks round sees the friend behind past them. */
function upright(t) {
  if (!SEATS.has(t.mat)) return t;
  const move = ([x, y, z]) => { const s = Math.sign(x), wide = y > 0.862 ? s * (0.305 + (Math.abs(x) - 0.305) * 0.8) : x; return [wide, y, z - 0.14 * soft((0.76 - y) / 0.4)]; };
  return { ...t, v: t.v.map(move) };
}

/**
 * Triangles in a fold often look the wrong way (their normals in the file are any), and where two neighbours run round the same way nothing can be made simpler any more:
 * the smaller one of the two is turned.
 */
function agree(list) {
  const ids = new Map(), id = (p) => { const k = Math.round(p[0] * 5000) * 1e10 + Math.round(p[1] * 5000) * 1e5 + Math.round(p[2] * 5000); let i = ids.get(k); if (i === undefined) ids.set(k, (i = ids.size)); return i; }, at = list.map((t) => t.v.map(id)), edges = new Map(), M = 4194304;
  const add = (i, by) => { const c = at[i]; for (let k = 0; k < 3; k++) { const e = c[k] * M + c[(k + 1) % 3]; edges.set(e, (edges.get(e) ?? 0) + by); } };
  const area = list.map((t) => { const [x, y] = [1, 2].map((k) => t.v[k].map((v, j) => v - t.v[0][j])); return Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]); }), order = list.map((_, i) => i).sort((a, b) => area[a] - area[b]); list.forEach((_, i) => add(i, 1)); let turned = 0;
  for (let pass = 0; pass < 3; pass++) for (const i of order) { const c = at[i]; let same = 0, other = 0; for (let k = 0; k < 3; k++) { const [a, b] = [c[k], c[(k + 1) % 3]]; same += (edges.get(a * M + b) ?? 0) - 1; other += edges.get(b * M + a) ?? 0; } if (same <= other) continue; add(i, -1); c.reverse(); add(i, 1); const t = list[i]; t.v = [...t.v].reverse(); t.n = t.n.map((n) => n.map((x) => -x)).reverse(); turned++; }
  // (What is thinner than a hair goes.)
  return { turned, list: list.filter((t, i) => area[i] > 1e-9 && at[i][0] !== at[i][1] && at[i][1] !== at[i][2] && at[i][0] !== at[i][2]) };
}

/**
 * Closes the skin where a sign was: what of the panel `mat` has a corner within (`inside`) goes, and along the edge that is left a new piece grows in rings toward the
 * middle. It bulges as much as the skin round it bends, so there is nothing to be seen of it. `out`: which way the skin looks there.
 */
function seal(bins, mat, inside, out) {
  const key = (p) => p.map((x) => Math.round(x * 5000)).join(), gone = [], left = []; for (const t of bins.body) (t.mat === mat && t.v.some(inside) ? gone : left).push(t);
  const edges = new Set(), normals = new Map(), places = new Map(); for (const t of gone) for (let k = 0; k < 3; k++) edges.add(`${key(t.v[k])} ${key(t.v[(k + 1) % 3])}`);
  for (const t of left) if (t.mat === mat) for (let k = 0; k < 3; k++) { const a = t.v[k], b = t.v[(k + 1) % 3]; if (!edges.has(`${key(b)} ${key(a)}`)) continue; for (const [p, n] of [[a, t.n[k]], [b, t.n[(k + 1) % 3]]]) { const i = key(p), good = n[0] * out[0] + n[1] * out[1] + n[2] * out[2]; places.set(i, p); if (!normals.has(i) || normals.get(i)[1] < good) normals.set(i, [n, good]); } }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, rim = [...places].map(([k, p]) => ({ p, n: normals.get(k)[0] })), mid = [0, 1, 2].map((k) => rim.reduce((q, r) => q + r.p[k], 0) / rim.length);
  const w = unit(out), e = unit(Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [w[2], 0, -w[0]]), g = [w[1] * e[2] - w[2] * e[1], w[2] * e[0] - w[0] * e[2], w[0] * e[1] - w[1] * e[0]];
  for (const q of rim) { const d = q.p.map((x, k) => x - mid[k]); q.a = dot(d, e); q.b = dot(d, g); q.h = dot(d, w); q.r = Math.hypot(q.a, q.b); q.turn = Math.atan2(q.b, q.a); } rim.sort((a, b) => a.turn - b.turn);
  const bulge = rim.reduce((q, r) => q + r.r * Math.max(-0.4, Math.min(0.4, (dot(r.n, e) * r.a + dot(r.n, g) * r.b) / r.r / Math.max(0.3, dot(r.n, w)))) / 2, 0) / rim.length, RINGS = 3;
  const at = (i, k) => { const q = rim[i % rim.length], t = 1 - k / RINGS, h = q.h * t * t + bulge * (1 - t * t); return { p: mid.map((x, j) => x + (e[j] * q.a + g[j] * q.b) * t + w[j] * h), n: unit(w.map((x, j) => x * (1 - t) + q.n[j] * t)) }; }, fresh = [];
  for (let i = 0; i < rim.length; i++) for (let k = 0; k < RINGS; k++) { const [a, b, c, d] = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)]; for (const l of k < RINGS - 1 ? [[a, b, c], [a, c, d]] : [[a, b, c]]) fresh.push({ v: l.map((q) => q.p), n: l.map((q) => q.n), mat }); }
  for (const t of fresh) { const [x, y] = [1, 2].map((k) => t.v[k].map((v, j) => v - t.v[0][j])); if (dot([x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], w) < 0) { t.v.reverse(); t.n.reverse(); } }
  bins.body = [...left, ...fresh]; console.log('sealed', gone.length, 'triangles, an edge of', rim.length, 'points, bulge', (bulge * 1000).toFixed(1), 'mm');
}
/** Fills the small holes in a panel whose edge lies all in one place (`inside`): shields are held by pins. */
function plug(list, mat, inside) {
  const key = (p) => p.map((x) => Math.round(x * 5000)).join(), open = new Map(); for (const t of list) if (t.mat === mat && t.v.some(inside)) for (let k = 0; k < 3; k++) { const a = key(t.v[k]), b = key(t.v[(k + 1) % 3]); if (a === b) continue; if (open.has(`${b} ${a}`)) open.delete(`${b} ${a}`); else open.set(`${a} ${b}`, [a, b, t.v[k], t.n[k]]); }
  const next = new Map(); for (const e of open.values()) next.set(e[1], [e[0], e[2], e[3]]); let holes = 0; // (seen from the hole its edge runs the other way round)
  while (next.size) {
    const first = next.keys().next().value, loop = []; let k = first; while (next.has(k)) { const e = next.get(k); next.delete(k); loop.push(e); k = e[0]; } if (k !== first || loop.length < 3 || !loop.every((e) => inside(e[1]))) continue;
    const mean = (j) => [0, 1, 2].map((i) => loop.reduce((q, e) => q + e[j][i], 0) / loop.length), p = mean(1), n = mean(2); for (let i = 0; i < loop.length; i++) { const [a, b] = [loop[i], loop[(i + 1) % loop.length]]; list.push({ v: [a[1], b[1], p], n: [a[2], b[2], n], mat }); } holes++;
  }
  console.log('plugged', holes, 'holes');
}
/** Where shields and signs were the skin is smooth. */
function badges(bins) {
  for (const s of [1, -1]) {
    flatten(bins.body.filter((t) => t.mat === GROUPS.door && t.v.every((p) => p[0] * s > 0.9 && p[2] > 0.55 && p[2] < 0.88 && p[1] > 0.4 && p[1] < 0.74)), ([x, y, z]) => [z - 0.7145, y, -s * x], ([a, b, c]) => [-s * c, b, a + 0.7145], 0.052, 0.505, 0.633);
    plug(bins.body, GROUPS.door, ([x, y, z]) => x * s > 0.9 && Math.abs(z - 0.7145) < 0.06 && Math.abs(y - 0.569) < 0.07);
  }
  seal(bins, GROUPS.nose, ([x, y, z]) => (x / 0.034) ** 2 + (((y - 0.4905) * -0.6 + (z - 2.2455) * 0.8) / 0.05) ** 2 < 1 && y > 0.44, [0, 0.8, 0.6]);
}

// ------------------------------------------------------------------ made by hand

/** The skin over a place, from above: a function of x and z; 0: nothing there. */
function overhead(list, ahead = 0.4) {
  const near = list.filter((t) => t.v.some((p) => p[1] > 0.8 && Math.abs(p[0]) < 0.7 && p[2] < ahead && p[2] > -1.4));
  return (x, z) => { let y = 0; for (const { v: [a, b, c] } of near) { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0002) y = Math.max(y, u * a[1] + w * b[1] + (1 - u - w) * c[1]); } return y; };
}
/** The place for the two behind: its back wall, how far out its sides are, its floor, and where it begins. The doors have a wall of their own behind their panels. */
const BACK = { z: -1.075, side: 0.555, floor: 0.155, from: -0.335, doors: 0.7 };
/**
 * One smooth lining right under the skin, from the windscreen to the back wall (over the seats behind the engine cover was open to below; louvres and joints lie deeper
 * than the skin round them), and a dark room under it: walls and a floor.
 */
function behind(bins) {
  const over = overhead(bins.body.filter((t) => [MAT.paint, L.carbon, L.roof].includes(final(t.mat)))), NZ = 15, NX = 16, Z0 = 0.292, high = (x, z) => { let y = 0; for (const [a, b] of [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.03], [0, -0.03]]) y = Math.max(y, over(x + a, z + b)); return y; };
  const z = (k) => Z0 + (BACK.z - Z0) * k / NZ, half = (k) => { if (z(k) < BACK.from - 0.03) return BACK.side; let x = 0.57; while (x > 0.3 && over(x, z(k)) < 1.0) x -= 0.01; return x - 0.004; };
  let rows = Array.from({ length: NZ + 1 }, (_, k) => Array.from({ length: NX + 1 }, (_, i) => { const x = half(k) * (2 * i / NX - 1); return [x, high(x, z(k)), z(k)]; }));
  for (let n = 0; n < 2; n++) rows = rows.map((r, k) => r.map(([x, y, zz], i) => { const a = rows[k - 1]?.[i][1] ?? y, b = rows[k + 1]?.[i][1] ?? y, c = r[i - 1]?.[1] ?? y, d = r[i + 1]?.[1] ?? y; return [x, i === 0 || i === NX ? y : Math.min(y, (a + b + c + d) / 4 + 0.001), zz]; }));
  const at = (u, v) => { const [x, y, zz] = rows[Math.round(v * NZ)][Math.round(u * NX)]; return [x, y - 0.013, zz]; };
  bins.shell.push(...sheet(NX, NZ, at, [0, -1, 0], L.suede));
  const first = rows.findIndex((r) => r[0][2] < BACK.from + 0.03), side = (s, k) => at(s > 0 ? 1 : 0, k / NZ);
  bins.cabin.push(...sheet(NX, 3, (u, v) => { const [x, y, zz] = at(u, 1); return [x, BACK.floor + (y - BACK.floor) * v, zz]; }, [0, 0, 1], L.suede));
  for (const s of [1, -1]) {
    bins.cabin.push(...sheet(NZ - first, 3, (u, v) => { const [x, y, zz] = side(s, first + Math.round(u * (NZ - first))); return [s * BACK.side, BACK.floor + (y - BACK.floor) * v, zz]; }, [-s, 0, 0], L.suede));
    // (Under the small windows ahead of the doors, or one looks through them onto the road.)
    bins.cabin.push(...sheet(2, 3, (u, v) => [s * (0.58 + 0.26 * u), 0.712, 0.2 + 0.66 * v], [0, 1, 0], L.suede));
    bins.cabin.push(...sheet(2, 2, (u, v) => [s * (BACK.side + (BACK.doors - BACK.side) * u), BACK.floor + 0.62 * v, BACK.from], [0, 0, 1], L.suede), ...sheet(5, 2, (u, v) => [s * BACK.doors, BACK.floor + 0.55 * v, BACK.from + 1.42 * u], [-s, 0, 0], L.suede));
  }
  bins.cabin.push(...sheet(4, 8, (u, v) => [BACK.doors * (2 * u - 1), BACK.floor, 1.1 + (BACK.z - 1.1) * v], [0, 1, 0], L.suede), ...sheet(4, 1, (u, v) => [BACK.doors * (2 * u - 1), BACK.floor + 0.42 * v, 1.12], [0, 0, -1], L.suede));
}


/**
 * A bucket seat: a line from the front edge of its cushion up to its top, wider or narrower as `wide` says, with sides that rise by `rise`; quilted in the middle, a shell of
 * carbon behind, a wide headrest, belts. The two small ones behind at every level, and on the simple levels those in front, too. `line`: [z, y] from the hip point.
 */
function bucket({ hip: [hx, hy, hz], line, wide, rise, pad, belts }, s, across, along, seams) {
  const c = new THREE.CatmullRomCurve3(line.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'centripetal'), out = [];
  const at = (a, v, off = 0) => { const p = c.getPoint(v), t = c.getTangent(v), back = soft((p.y + 0.09) / 0.12), up = rise * soft((Math.abs(a) - 0.42) / 0.58), low = Math.abs(a) > 0.8 && v > 0.9 ? 0.03 * (v - 0.9) / 0.1 : 0; return [s * hx + a * wide(p.y), hy + p.y + (1 - back) * up + off * Math.abs(t.z) - low, hz + p.z + back * up + off * Math.abs(t.y)]; };
  const n = (v) => { const t = c.getTangent(v); return [0, Math.abs(t.z) + 0.05, Math.abs(t.y) + 0.05]; }, part = (a0, a1, nu, mat) => sheet(nu, along, (u, v) => at(a0 + (a1 - a0) * u, v), (u, v) => n(v), mat);
  out.push(...part(-0.46, 0.46, Math.max(2, across - 3), L.quilt), ...part(-1, -0.46, Math.max(1, across >> 1), L.hide), ...part(0.46, 1, Math.max(1, across >> 1), L.hide));
  // Its shell: from edge to edge round the back.
  out.push(...sheet(Math.max(2, across >> 1), Math.max(4, along >> 1), (u, v) => { const a = 2 * u - 1, p = at(a, v), deep = 1 - a * a; return [p[0], p[1] - (v < 0.42 ? 0.004 + 0.05 * deep : 0.003), p[2] - (v < 0.42 ? 0 : 0.005 + 0.075 * deep)]; }, (u, v) => { const [, y, z] = n(v); return [0, -y, -z]; }, L.weave));
  if (pad) { const [py, pz, pw, ph, pd] = pad, ball = new THREE.SphereGeometry(1, along > 14 ? 20 : along > 8 ? 12 : 8, along > 14 ? 14 : along > 8 ? 8 : 6), q = ball.getAttribute('position'); for (let i = 0; i < q.count; i++) { const f = (x) => Math.sign(x) * Math.abs(x) ** 0.62; q.setXYZ(i, f(q.getX(i)), f(q.getY(i)), f(q.getZ(i))); } ball.computeVertexNormals(); out.push(...solid(ball, L.hide, new THREE.Matrix4().makeRotationX(-0.12).multiply(new THREE.Matrix4().makeScale(pw, ph, pd)).setPosition(s * hx, hy + py, hz + pz))); }
  if (!seams) return out;
  for (const v of [0.22, 0.3, 0.38, 0.5, 0.58, 0.66, 0.74, 0.82, 0.9]) out.push(...sheet(4, 1, (u, w) => at((2 * u - 1) * 0.46, v + (w - 0.5) * 0.007, 0.0012), () => n(v), L.seam));
  for (const a of [-0.46, 0, 0.46]) out.push(...sheet(1, along, (u, v) => at(a + (u - 0.5) * 0.02, v, 0.0012), (u, v) => n(v), L.seam));
  if (belts) {
    for (const a of [-0.36, 0.36]) out.push(...sheet(1, along, (u, v) => { const w = 0.4 + 0.59 * v; return at(a * (0.3 + 0.7 * soft((w - 0.38) / 0.3)) + (u - 0.5) * 0.2, w, 0.014); }, (u, v) => n(0.4 + 0.59 * v), L.belt));
    out.push(...solid(new THREE.CylinderGeometry(0.021, 0.021, 0.016, along > 14 ? 14 : 8), L.key, new THREE.Matrix4().makeRotationX(0.75).setPosition(...at(0, 0.4, 0.026))));
  }
  return out;
}
const SMALL = { hip: [0.28, 0.33, -0.82], rise: 0.062, belts: true, pad: [0.555, -0.17, 0.125, 0.052, 0.034], wide: (y) => 0.2 - 0.022 * soft((0.1 - Math.abs(y - 0.08)) / 0.1) + 0.012 * soft((y - 0.25) / 0.12), line: [[0.35, -0.2], [0.385, -0.135], [0.35, -0.085], [0.15, -0.105], [0, -0.13], [-0.085, -0.105], [-0.125, -0.02], [-0.145, 0.12], [-0.155, 0.28], [-0.165, 0.42], [-0.185, 0.485], [-0.215, 0.49]] };
/** The model's own seats, for the simple levels. */
const FRONT = { hip: [0.305, 0.355, -0.24], rise: 0.1, belts: true, pad: [0.585, -0.045, 0.14, 0.068, 0.045], wide: (y) => 0.235 + 0.045 * soft((y - 0.28) / 0.12), line: [[0.52, -0.21], [0.555, -0.12], [0.5, -0.09], [0.3, -0.125], [0.13, -0.15], [0.03, -0.12], [-0.02, -0.02], [-0.05, 0.12], [-0.055, 0.28], [-0.06, 0.41], [-0.075, 0.465], [-0.11, 0.475]] };
const seats = (level) => [1, -1].flatMap((s) => [...bucket(SMALL, s, ...[[8, 26, true], [6, 16, true], [4, 9, false], [2, 5, false]][level]), ...(level < 2 ? [] : bucket(FRONT, s, ...[[4, 10, false], [2, 5, false]][level - 2]))]);

/** The twelve cylinders as they show under the glass behind the seats: two red lids with ribs, six pipes to each side, carbon between them. */
function engine(level) {
  const out = [], z0 = -1.13, z1 = -1.63, slope = (z) => 0.845 - 0.15 * (z0 - z) / (z0 - z1), box = (w, h, d, x, y, z, mat, tilt = 0) => out.push(...solid(new THREE.BoxGeometry(w, h, d), mat, new THREE.Matrix4().makeRotationX(tilt).setPosition(x, y, z)));
  out.push(...sheet(2, 1, (u, v) => [-0.24 + 0.48 * u, slope(z0 + (z1 - z0) * v) - 0.13, z0 + (z1 - z0) * v], [0, 1, 0], L.hole));
  // (The back wall of the cabin, seen from here: through the glass one saw the backs of the two behind.)
  out.push(...sheet(2, 1, (u, v) => [-0.31 + 0.62 * u, 0.5 + 0.43 * v, -1.09], [0, 0, -1], L.hole));
  const tilt = -Math.atan2(0.15, z0 - z1), mid = (z0 + z1) / 2, long = 0.46;
  for (const s of [1, -1]) {
    const lid = new THREE.CylinderGeometry(0.047, 0.047, long, level > 1 ? 8 : 20, 1, false).rotateX(Math.PI / 2).scale(1, 0.72, 1); out.push(...solid(lid, L.lid, new THREE.Matrix4().makeRotationX(tilt).setPosition(s * 0.068, slope(mid) - 0.045, mid)));
    if (level < 2) for (let i = -2; i <= 2; i++) { const a = i * 0.36; box(0.0035, 0.004, long * 0.86, s * 0.068 + Math.sin(a) * 0.047, slope(mid) - 0.045 + Math.cos(a) * 0.0345, mid, L.polished, tilt); }
    if (level < 3) for (let i = 0; i < 6; i++) { const z = z0 - 0.045 - i * 0.08, y = slope(z), c = new THREE.CatmullRomCurve3([[0.095, -0.05], [0.13, -0.03], [0.165, -0.055], [0.185, -0.12]].map(([a, b]) => new THREE.Vector3(s * a, y + b, z))); out.push(...solid(new THREE.TubeGeometry(c, level ? 4 - level : 9, 0.016, [10, 6, 4][level]), L.polished)); }
  }
  box(0.03, 0.02, long, 0, slope(mid) - 0.03, mid, L.carbon, tilt); if (level < 2) for (let i = 0; i < 5; i++) { const z = z0 - 0.06 - i * 0.095; out.push(...solid(new THREE.CylinderGeometry(0.007, 0.007, 0.008, 8), L.polished, new THREE.Matrix4().setPosition(0, slope(z) - 0.017, z))); }
  return out;
}

/** A fine net of hexagons before the dark of the mouth. From far away there is only the dark. */
function net(level) {
  if (level > 2) return [];
  const z = outermost(all.filter((t) => t.mat === GROUPS.mouth), 1), A = [0.0155, 0.021, 0.042][level], H = A * Math.sqrt(3), line = [0.0011, 0.0015, 0.0026][level], out = [], at = (x, y) => { const far = z(x, y); return far === null ? null : [x, y, far + 0.012]; };
  const edge = (a, b) => { const p = [a, b].map(([x, y]) => at(x, y)); if (p.some((q) => !q)) return; const d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / d * line, ny = (b[0] - a[0]) / d * line; out.push(...face([[p[0][0] - nx, p[0][1] - ny, p[0][2]], [p[1][0] - nx, p[1][1] - ny, p[1][2]], [p[1][0] + nx, p[1][1] + ny, p[1][2]], [p[0][0] + nx, p[0][1] + ny, p[0][2]]], [0, 0.15, 0.99], L.net)); };
  const wide = Math.ceil(0.64 / (A * 1.5)), rows = Math.ceil(0.24 / H);
  for (let c = -wide; c <= wide; c++) for (let r = 0; r <= rows; r++) { const x = c * A * 1.5, y = 0.17 + (r + (c & 1 ? 0.5 : 0)) * H; edge([x - A / 2, y + H / 2], [x + A / 2, y + H / 2]); edge([x + A / 2, y + H / 2], [x + A, y]); edge([x + A, y], [x + A / 2, y - H / 2]); }
  return out;
}

/** A round plate that bulges a little, `to`: where its middle is and which way it looks. */
const dome = (radius, high, round, to) => solid(new THREE.LatheGeometry([[0, high], [radius * 0.45, high * 0.88], [radius * 0.8, high * 0.5], [radius, 0]].map(([a, b]) => new THREE.Vector2(a, b)), round), L.gloss, to);
/**
 * A smooth piece of the skin of the doors where the shields were: the skin is cut out along an octagon round each of them, with the walls of the recess, and a new piece
 * grows from that edge to the surface that the skin round it says.
 */
function heal(list, mat, s) {
  const [z0, y0, w, h, c] = [0.6855, 0.5715, 0.0825, 0.066, 0.016], P = [[w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c], [-w + c, -h], [w - c, -h]].map(([a, b]) => [z0 + a, y0 + b]);
  const skin = list.filter((t) => t.mat === mat && t.v.some((p) => p[0] * s > 0.9 && Math.abs(p[2] - z0) < 0.25 && Math.abs(p[1] - y0) < 0.2)).map((t) => ({ ...t, v: t.v.map(([x, y, z]) => [-z * s, y, x * s]) })), on = outermost(skin, 1), samples = [];
  for (const k of [1.12, 1.3, 1.5]) for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, z = z0 + Math.cos(a) * w * k, y = y0 + Math.sin(a) * h * k; if (y > 0.642 || z > 0.79) continue; const x = on(-z * s, y); if (x !== null) samples.push([z - z0, y - y0, x]); }
  const row = (a, b) => [1, a, b, a * a, a * b, b * b];
  const fit = (points) => {
    const M = Array.from({ length: 6 }, () => Array(7).fill(0)); for (const [a, b, x] of points) { const q = row(a, b); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) M[i][j] += q[i] * q[j]; M[i][6] += q[i] * x; } }
    for (let i = 0; i < 6; i++) { let p = i; for (let k = i; k < 6; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]]; for (let k = 0; k < 6; k++) if (k !== i) { const m = M[k][i] / M[i][i]; for (let j = i; j < 7; j++) M[k][j] -= m * M[i][j]; } }
    return M.map((m, i) => m[6] / m[i]);
  };
  let k = fit(samples); const deep = (z, y) => row(z - z0, y - y0).reduce((q, v, i) => q + v * k[i], 0); k = fit(samples.filter(([a, b, x]) => Math.abs(deep(a + z0, b + y0) - x) < 0.003)); // (without what lies beside the skin)
  const look = (z, y) => { const e = 0.002, dz = (deep(z + e, y) - deep(z - e, y)) / (2 * e), dy = (deep(z, y + e) - deep(z, y - e)) / (2 * e), l = Math.hypot(1, dz, dy); return [s / l, -dy / l, -dz / l]; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), beside = (e, q) => { const [a, b] = [P[e], P[(e + 1) % 8]]; return (b[0] - a[0]) * (q.p[1] - a[1]) - (b[1] - a[1]) * (q.p[2] - a[0]); }, out = [], rim = new Map(); let gone = 0;
  for (const t of list) {
    const near = t.mat === mat && t.v.every((p) => p[0] * s > 0.88) && t.v.some((p) => p[0] * s > deep(p[2], p[1]) - 0.012) && t.v.every((p) => p[0] * s > deep(p[2], p[1]) - 0.03 || Math.hypot(p[2] - z0, p[1] - y0) > 0.12);
    // (The walls of the recess that go deep: all of them lie behind the new piece.)
    if (!near) { const c = { p: [0, 1, 2].map((i) => (t.v[0][i] + t.v[1][i] + t.v[2][i]) / 3) }; if (t.mat !== mat || c.p[0] * s < 0.8 || !P.every((_, e) => beside(e, c) > 0)) out.push(t); continue; }
    // What lies outside one edge after the other stays; the rest is within.
    let left = t.v.map((p, i) => ({ p, n: t.n[i] })); const kept = [];
    for (let e = 0; e < 8 && left.length > 2; e++) {
      const inner = [], outer = []; left.forEach((q, i) => { const o = left[(i + 1) % left.length], [u, v] = [beside(e, q), beside(e, o)]; if (u >= -1e-9) inner.push(q); if (u <= 1e-9) outer.push(q); if ((u > 1e-9 && v < -1e-9) || (u < -1e-9 && v > 1e-9)) { const m = u / (u - v), cut = { p: mix(q.p, o.p, m), n: mix(q.n, o.n, m) }; inner.push(cut); outer.push(cut); } });
      if (outer.length > 2 && outer.some((q) => beside(e, q) < -1e-9)) kept.push(outer); left = inner;
    }
    if (left.length < 3) { out.push(t); continue; } gone++;
    for (const l of kept) for (let i = 1; i + 1 < l.length; i++) out.push({ ...t, v: [l[0].p, l[i].p, l[i + 1].p], n: [l[0].n, l[i].n, l[i + 1].n] });
    for (const q of kept.flat()) if (P.every((_, e) => beside(e, q) > -1e-7) && Math.abs(q.p[0] * s - deep(q.p[2], q.p[1])) < 0.004) rim.set(q.p.map((x) => Math.round(x * 20000)).join(), q);
  }
  // (Round the shield the light of the recess's walls was mixed into that of the skin: it is made anew.)
  for (const t of out) if (t.mat === mat) t.n = t.n.map((n, i) => { const [x, y, z] = t.v[i]; return x * s > 0.88 && y < 0.64 && Math.hypot((z - z0) / (w * 1.5), (y - y0) / (h * 1.5)) < 1 && Math.abs(x * s - deep(z, y)) < 0.003 ? look(z, y) : n; });
  const ring = [...rim.values()].map((q) => ({ ...q, turn: Math.atan2(q.p[1] - y0, q.p[2] - z0) })).sort((a, b) => a.turn - b.turn).filter((q, i, l) => i === 0 || q.turn - l[i - 1].turn > 1e-4), T = [1, 0.72, 0.38, 0];
  const at = (i, t) => { const q = ring[i % ring.length], z = z0 + (q.p[2] - z0) * t, y = y0 + (q.p[1] - y0) * t; return { p: [s * deep(z, y) + (q.p[0] - s * deep(q.p[2], q.p[1])) * t * t, y, z], n: look(z, y) }; };
  for (let i = 0; i < ring.length; i++) for (let j = 0; j < 3; j++) { const [a, b, c2, d] = [at(i, T[j]), at(i + 1, T[j]), at(i + 1, T[j + 1]), at(i, T[j + 1])]; for (const l of j < 2 ? [[a, b, c2], [a, c2, d]] : [[a, b, c2]]) out.push({ mat, v: (s > 0 ? l.slice().reverse() : l).map((q) => q.p), n: (s > 0 ? l.slice().reverse() : l).map((q) => q.n) }); }
  console.log('healed: cut', gone, 'triangles, an edge of', ring.length, 'points of', rim.size, 'samples', samples.length); return out;
}
/** How much a triangle looks up: 1 flat, 0 upright, less than 0 from below. */
const steepness = ({ v: [a, b, c] }) => { const [u, w] = [b, c].map((p) => p.map((x, k) => x - a[k])), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; return n[1] / (Math.hypot(...n) || 1); };
/** Dark walls that close what is open round the inside, at every level: behind the doors, over the feet, and a sill along the small windows ahead of the doors. */
function walls() {
  const sill = [[0.668, 0.5, 0.812], [0.652, 0.6, 0.806], [0.642, 0.66, 0.798], [0.628, 0.73, 0.784], [0.612, 0.8, 0.758]], out = [...sheet(4, 2, (u, v) => [0.66 * (2 * u - 1), BACK.floor + 0.585 * v, 1.02], [0, 0, -1], L.suede)];
  for (const s of [1, -1]) out.push(
    ...sheet(2, 1, (u, v) => [s * (BACK.side + 0.125 * u), 0.75 + 0.11 * v, BACK.from], [0, 0, 1], L.suede), ...sheet(1, 2, (u, v) => [s * BACK.side, BACK.floor + 0.7 * v, BACK.from + 0.02 - 0.05 * u], [-s, 0, 0], L.suede),
    ...sheet(4, 1, (u, v) => [s * 0.745, 0.45 + (u > 0.8 ? 0.325 : 0.345) * v, BACK.from + 0.835 * u], [-s, 0, 0], L.suede), ...sheet(4, 1, (u, v) => { const [x, z, y] = sill[Math.round(u * 4)]; return [s * x, 0.69 + (y - 0.69) * v, z]; }, [-s, 0, 0], L.suede));
  return out;
}
/** A smooth cap where the sign was in the middle of the wheels. And the lights along the top of its rim that tell when to change up: blue to red, as they are when they are off. */
function own(bins) {
  for (const s of [1, -1]) bins.body = heal(bins.body, GROUPS.door, s);
  // (The mirrors stand a centimetre nearer to the car: none may be wider than its box and 16 cm at each side.)
  for (const t of bins.body) if ([GROUPS.mirrors, GROUPS.stalks, L.mirror].includes(t.mat) || (t.mat === GROUPS.rest && t.v.every(([x, y, z]) => Math.abs(x) > 0.96 && y > 0.74 && z > 0.9))) t.v = t.v.map(([x, y, z]) => [x - Math.sign(x) * 0.011 * soft((Math.abs(x) - 0.93) / 0.08), y, z]);
  // (Locks and hinges for a roof that comes off hang in the side windows and at the header, splinters now; and flaps that looked over the doors.)
  const fitting = ([x, y, z]) => { const a = Math.abs(x); return (a > 0.36 && a < 0.5 && y > 1 && z < -0.16 && z > -0.33) || (a > 0.465 && a < 0.575 && y > 1.005 && y < 1.075 && z > 0.12 && z < 0.27) || (a < 0.026 && y > 1.03 && z > 0.2 && z < 0.262) || (a < 0.56 && y > 0.985 && z < -0.15); };
  bins.shell = bins.shell.filter((t) => t.mat === L.suede || !t.v.every(fitting)); bins.cabin = bins.cabin.filter((t) => t.mat !== L.suede || !t.v.every((p) => Math.abs(p[1] - 0.712) < 1e-4));
  // (The wall behind the panels of the doors stands right at their skin.)
  for (const t of bins.cabin) if (t.mat === L.suede) t.v = t.v.map(([x, y, z]) => [Math.abs(Math.abs(x) - BACK.doors) < 1e-4 && z < 0.82 && z > BACK.from + 0.01 ? Math.sign(x) * 0.745 : x, y, z]);
  // (The folded edges of door and wing under the small windows: splinters, and only from inside one sees them.)
  const hem = new Set([GROUPS.wings, GROUPS.door, GROUPS.cowlSides]); bins.body = bins.body.filter((t) => !hem.has(t.mat) || !t.v.every(([x, y, z]) => Math.abs(x) > 0.6 && Math.abs(x) < 0.728 && y > 0.7 && y < 0.81 && z > 0.5 && z < 0.84) || steepness(t) > 0.35);
  // (Needles in the shells of the seats: long, and thinner than a hair.)
  bins.cabin = bins.cabin.filter((t) => { if (t.mat !== GROUPS.seatShell) return true; const far = Math.max(...[0, 1, 2].map((k) => Math.hypot(...t.v[k].map((x, j) => x - t.v[(k + 1) % 3][j])))), [u, w] = [1, 2].map((k) => t.v[k].map((x, j) => x - t.v[0][j])); return far < 0.05 || Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / far > 0.0025; });
  // (The headrests are a little narrower than they were: from behind one sees past them.)
  for (const t of bins.cabin) if (SEATS.has(t.mat)) t.v = t.v.map(([x, y, z]) => [x - Math.sign(x) * (Math.abs(x) - 0.305) * 0.17 * soft((y - 0.855) / 0.03), y, z]);
  for (const t of bins.steering) t.v = t.v.map(([x, y, z]) => [x, y + RAISED, z]);
  bins.wheel.push(...dome(0.0245, 0.0065, 28, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0.9365, WHEEL.at[1], WHEEL.at[2])));
  const lit = [L.blue, L.blue, L.green, L.green, L.yellow, L.yellow, L.key, L.key, L.key];
  lit.forEach((mat, i) => bins.steering.push(...solid(new THREE.SphereGeometry(0.0026, 6, 4), mat, new THREE.Matrix4().setPosition(0.3258 + (4 - i) * 0.0104, 0.8812 + RAISED - 0.00012 * (i - 4) ** 2, 0.3806))));
  // (The game has two wipers of its own that move: from inside this one is not there.)
  bins.body = bins.body.filter((t) => t.mat !== GROUPS.wiper || !EYES.some((e) => shows(t, e)));
  belts(bins);
}
/** A belt over each shoulder of the seats in front, down to a round buckle: they lie on the leather (those of the model hang in the air now that the seats stand upright). */
function belts(bins) {
  const on = outermost(bins.cabin.filter((t) => [GROUPS.seatHide, GROUPS.seatQuilt].includes(t.mat)), 1), N = 14;
  for (const s of [1, -1]) {
    for (const side of [1, -1]) {
      const line = Array.from({ length: N + 1 }, (_, i) => { const v = i / N, y = 0.806 - 0.4 * v, x = s * 0.305 + side * (0.078 - 0.058 * soft((v - 0.5) / 0.5)); return [x, y, Math.max(...[-0.024, -0.012, 0, 0.012, 0.024].flatMap((d) => [-0.014, 0, 0.014].map((e) => on(x + d, y + e) ?? -0.31)))]; });
      const z = line.map((p, i) => Math.max(p[2], (line[Math.max(0, i - 1)][2] + 2 * p[2] + line[Math.min(N, i + 1)][2]) / 4) + 0.009); bins.cabin.push(...sheet(2, N, (u, v) => { const i = Math.round(v * N); return [line[i][0] + (u - 0.5) * 0.046, line[i][1], z[i] + (u === 0.5 ? 0.0015 : 0)]; }, [0, 0, 1], L.belt));
    }
    const y = 0.4, z = (on(s * 0.305, y) ?? -0.28) + 0.014; for (const [radius, deep, mat] of [[0.026, 0.012, L.silver], [0.014, 0.016, L.key]]) bins.cabin.push(...solid(new THREE.CylinderGeometry(radius * 0.92, radius, deep, 18), mat, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(s * 0.305, y, z)));
  }
}

/** Four small lamps in each opening under the lids: a frame, a mirror that goes in, and the light at its bottom. */
function lamps(level) {
  if (level > 2) return [];
  const out = [], quad = (c, n, mat) => out.push(...faces(c, n, mat));
  for (let i = 0; i < 4; i++) {
    const x = 0.7585 + i * 0.0425, y = 0.5615, z = 1.742 - 0.0075 * i, front = z + 0.013, ring = (w, h, at) => [[x - w, y - h, at], [x + w, y - h, at], [x + w, y + h, at], [x - w, y + h, at]], [a, b, c] = [ring(0.0195, 0.0155, front), ring(0.0165, 0.0125, front + 0.001), ring(0.0085, 0.0055, z)];
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4, side = [[0, -1], [1, 0], [0, 1], [-1, 0]][k]; quad([a[k], a[j], b[j], b[k]], [0, 0, 1], L.gloss); quad([b[k], b[j], c[j], c[k]], [-side[0] * 0.75, -side[1] * 0.75, 0.66], L.bowl); }
    quad(c.map(([p, q, w]) => [p, q, w + 0.0005]), [0, 0, 1], MAT.head);
  }
  return out;
}

/** The dark inside the scoops of the doors: they were open, and one saw the road through them. */
const scoops = () => [1, -1].flatMap((s) => [...face([[s * 0.75, 0.6, 0.335], [s * 0.92, 0.6, 0.335], [s * 0.872, 0.735, 0.335], [s * 0.75, 0.765, 0.335]], [0, 0, 1], L.hole), ...face([[s * 0.75, 0.6, 0.33], [s * 0.92, 0.6, 0.33], [s * 0.92, 0.585, 0.375], [s * 0.75, 0.585, 0.375]], [0, 1, 0], L.hole)]);
/** Dark strips under two joints of the skin: that of wing, bonnet and door (from above one saw the floor through it, and the band of a police car ran along it), and that of the blades in the middle of the car. */
const joints = () => { const line = [[0.53, 1.08], [0.555, 1.01], [0.575, 0.95], [0.6, 0.89], [0.625, 0.82], [0.645, 0.77], [0.67, 0.72]]; return [...[1, -1].flatMap((s) => sheet(1, 6, (u, v) => { const [x, z] = line[Math.round(v * 6)]; return [s * (x + (u - 0.5) * 0.06), 0.748, z]; }, [0, 1, 0], L.hole)), ...sheet(1, 1, (u, v) => [0.03 * (2 * u - 1), 0.6 + 0.175 * v, -2.16 - 0.066 * v], [0, 0, -1], L.hole)]; };
/** What the number plate in front is held by: a dark block in the middle of the mouth, the same at every level. */
const holder = () => { const [w, y0, y1, z0, z1] = [0.242, 0.232, 0.338, 2.1, 2.236], q = (c, n) => face(c, n, L.clad); return [...q([[-w, y0, z1], [w, y0, z1], [w, y1, z1], [-w, y1, z1]], [0, 0, 1]), ...q([[-w, y1, z1], [w, y1, z1], [w, y1, z0], [-w, y1, z0]], [0, 1, 0]), ...q([[-w, y0, z1], [w, y0, z1], [w, y0, z0], [-w, y0, z0]], [0, -1, 0]), ...[1, -1].flatMap((s) => q([[s * w, y0, z1], [s * w, y1, z1], [s * w, y1, z0], [s * w, y0, z0]], [s, 0, 0]))]; };

// ---- for Low and from far away: thin things by hand, where the real ones fall to splinters.

/** The seven blades across the rear: height of their middles in the middle of the car, at |x| 0.8 and at their ends; from which |x| on (the lower ones begin beside the diffuser), and up to which. */
const BLADES = [[0.753, 0.7395, 0.7195, 0, 0.962], [0.711, 0.6975, 0.683, 0, 0.953], [0.669, 0.6555, 0.643, 0, 0.943], [0.627, 0.6135, 0.603, 0, 0.934], [0.585, 0.573, 0.564, 0.36, 0.923], [0.544, 0.531, 0.525, 0.56, 0.905], [0.499, 0.4895, 0.4875, 0.62, 0.876]];
const heightOf = ([mid, far, end, , to], x) => (x < 0.8 ? mid + (far - mid) * (x / 0.8) ** 3 : far + (end - far) * (x - 0.8) / (to - 0.8));
/** One half of them; `tail` and the rest are mirrored where they are put together. */
function blades(level) {
  if (level < 2) return [];
  const z = outermost(all.filter((t) => t.mat === GROUPS.blades), -1), out = [], stops = level === 2 ? [0, 0.4, 0.66, 0.8] : [0, 0.72], on = (x, y) => { let best = null; for (const d of [0, 0.006, -0.006, 0.011, -0.011]) for (const e of [0, -0.008]) { const q = z(x + e, y + d); if (q !== null && (best === null || q < best)) best = q; } return best; };
  for (const b of level === 2 ? BLADES : BLADES.filter((_, i) => i % 2 === 0)) {
    const [, , , from, to] = b, list = [from, ...[...stops, ...(level === 2 ? [(0.8 + to) / 2] : []), to].filter((x) => x > from + 0.05)].map((x) => ({ x, y: heightOf(b, x), h: x === to ? 0.005 : level === 2 ? 0.0128 : 0.017, z: on(x, heightOf(b, x)) })); list.forEach((q, i) => { q.z ??= (list[i - 1] ?? list[i + 1]).z; });
    // (Their faces look a little more to the rear than they are: as bright as the sky over them the thin things would be white.)
    for (let i = 0; i + 1 < list.length; i++) { const [a, c] = [list[i], list[i + 1]], n = Math.max(0, (c.z - a.z) / (c.x - a.x)), side = (k) => [[a.x, a.y + k * a.h, a.z + 0.014], [c.x, c.y + k * c.h, c.z + 0.014], [c.x, c.y, c.z], [a.x, a.y, a.z]]; out.push(...face(side(1), [n, 0.3, -1], MAT.paint), ...face(side(-1), [n, -0.4, -1], MAT.paint)); }
  }
  // The dark right behind them, round the corner to the wheel.
  const xs = level === 2 ? [0, 0.4, 0.66, 0.8, 0.88, 0.925] : [0, 0.66, 0.925], [first, fourth] = [BLADES[0], BLADES[3]].map((b) => xs.map((x) => on(x, heightOf(b, x)) ?? -1.9)), rows = [0.785, 0.47];
  out.push(...sheet(xs.length, 1, (u, v) => { const i = Math.round(u * xs.length), y = rows[Math.round(v)]; if (i === xs.length) return [0.935, y, -1.74]; const k = (heightOf(BLADES[0], xs[i]) - y) / (heightOf(BLADES[0], xs[i]) - heightOf(BLADES[3], xs[i])); return [xs[i], y, first[i] + (fourth[i] - first[i]) * k + (xs[i] < 0.85 ? 0.03 : 0.055)]; }, (u) => [u, 0, -1], L.hole));
  return out;
}
/** On the simple levels the inner walls of the wheel arches are gone: past the wheels one saw the sky. */
const wells = (level) => (level === 1 || level === 2 ? [...sheet(2, 1, (u, v) => [0.62, 0.3 + 0.53 * v, -0.98 - 1.02 * u], [1, 0, 0], L.hole), ...sheet(2, 1, (u, v) => [0.54, 0.2 + 0.48 * v, 0.78 + 0.88 * u], [1, 0, 0], L.hole)] : []);
/** The dark band the line of light at the rear lies in, from wheel to wheel. */
function tail(level) {
  if (level < 2) return [];
  const line = [[0, -2.235], [0.42, -2.225], [0.58, -2.19], [0.7, -2.13], [0.8, -2.055], [0.88, -1.94], [0.93, -1.72]], at = (l, u) => { const k = Math.min(l.length - 2, Math.floor(u * (l.length - 1))), t = u * (l.length - 1) - k; return l[k].map((v, j) => v + (l[k + 1][j] - v) * t); }, out = [];
  out.push(...sheet(level === 2 ? 6 : 3, 1, (u, v) => { const [x, z] = at(line, u); return [x, 0.765 + 0.08 * v, z + 0.012]; }, (u) => [u, 0, -1], L.gloss));
  return out;
}

// ------------------------------------------------------------------ the levels

let all = [], room = [], rims = [], frames = [], panes = []; const outside = {}, within = {};
/** A level out of `list` (refine.mjs, made), with the sky each point sees past `block.of`; the panels get their materials back. */
function lit(list, shares, level, o, block, slack) {
  // (The lip of the splitter is a few large flat pieces on the simple levels: lacquered they flash like chrome.
  // And the edge of the arches lies a little under the paint there, or it comes through in flakes.)
  const m = made(list, shares, level, o); if (level > 1) m.mat.forEach((k, i) => { if (k === GROUPS.arch) m.p[i * 3] -= Math.sign(m.p[i * 3]) * 0.006; }); m.mat = m.mat.map((k) => (level > 1 && k === GROUPS.splitter ? L.clad : final(k)));
  const s = { ...m, ao: openness(m, [block.of], undefined, slack) }; return level ? fewer(s, EDGE[level]) : s;
}
/** Triangles for each panel on High, Medium, Low and from far away. */
const G = GROUPS, PANELS = {
  bonnet: [2000, 350, 190, 40], wings: [3200, 920, 560, 170], bumper: [3000, 780, 480, 110], nose: [800, 240, 130, 30], lids: [320, 110, 80, 20], door: [2700, 730, 380, 100], side: [1400, 410, 260, 60], rear: [2500, 710, 380, 130], spoiler: [450, 130, 50, 16], hoop: [450, 160, 90, 24], blades: [2500, 740, 0, 0],
  diffuser: [4200, 1600, 620, 90], sill: [1900, 720, 280, 70], splitter: [800, 320, 170, 40], brow: [600, 310, 150, 30], deck: [1600, 670, 300, 60], cap: [140, 50, 20, 0], arch: [800, 390, 260, 20], fin: [600, 310, 120, 24], scoop: [280, 160, 110, 16], mirrors: [500, 200, 100, 30], shelf: [250, 90, 0, 0], roof: [500, 170, 80, 30],
  lampBlack: [1900, 670, 220, 40], strip: [260, 100, 40, 12], tailBlack: [900, 390, 0, 0], stalks: [1500, 420, 150, 20], cowl: [420, 180, 80, 24], cowlSides: [500, 200, 60, 0], wiper: [700, 240, 60, 0], frames: [500, 190, 90, 24], ribs: [500, 200, 60, 0], rest: [1900, 420, 110, 0], mouth: [200, 70, 36, 14], behind: [300, 140, 110, 24], arches: [1100, 390, 140, 0], vents: [300, 110, 50, 0],
};
const DARK = new Set(['wiper', 'frames', 'ribs', 'rest', 'mouth', 'behind', 'arches', 'vents']);
const SHARES = [
  ...Object.entries(PANELS).map(([k, counts]) => { const paint = FINAL.get(G[k]) === MAT.paint; return { mats: [G[k]], counts, errors: paint ? [0.0012, 0.003, 0.006, 0.03] : [0.0015, 0.004, 0.008, 0.04], small: paint ? [0, 0, 0, 0.1] : [0, 0.02, 0.08, 0.3], soft: paint ? 0.6 : 0.3, dull: DARK.has(k) }; }),
  { mats: null, counts: [3800, 1050, 420, 130], errors: [0.001, 0.003, 0.006, 0.02] },
];
const body = (level) => { outside.of ??= simplify(weld(all), 45000); return lit(all, SHARES, level, { what: 'body', extra: [...engine(level), ...net(level), ...lamps(level), ...[...blades(level), ...tail(level), ...wells(level)].flatMap((t) => [t, other(t)]), ...holder(), ...scoops(), ...(level < 3 ? joints() : [])] }, outside); };
/** The wheel on the simple levels: only what looks outward, each kind by itself. */
const wheel = (level) => wheelLevel(rims, WHEEL, level === 1 ? [[[L.alloy], 840, 0.2], [[L.line], 120, 0], [[L.bolt], 190, 0.3], [[L.disc], 90, 0.3], [[MAT.caliper], 90, 0], [[L.gloss], 56, 1]] : level === 2 ? [[[L.alloy], 270, 0.35], [[L.line], 40, 0], [[L.disc], 24, 0.5], [[MAT.caliper], 24, 0], [[L.gloss], 6, 1]] : [[[L.alloy], 44, 0.6]], level < 3 ? [] : farBand(MAT.rubber));
/** The same for the inside: the dash first (on Low the driver looks at it all the time), then doors, seats, and what lies by the feet. On the simple levels the seats in front are ours. */
const OURS = new Set([G.seatHide, G.seatQuilt, G.seatSeam, G.seatShell, L.belt]), ROOM = [
  { mats: [L.red], where: ([, , z]) => z > 0.3, counts: [6500, 2300, 860, 130], errors: [0.0007, 0.0014, 0.003, 0.03] },
  { mats: [L.weave, L.gloss, L.hard, L.dark, L.silver, L.suede], where: ([x, y, z]) => z > 0.28 && y > 0.55 && y < 0.92 && Math.abs(x) < 0.66, counts: [9500, 3800, 1450, 140], errors: [0.0008, 0.0014, 0.003, 0.03], small: [0, 0.008, 0.03, 0.25] },
  { mats: [G.seatHide, G.seatQuilt, G.seatSeam, G.seatShell], counts: [10000, 3300, 0, 0], errors: [0.0008, 0.0022, 0, 0] },
  { mats: [G.between, G.betweenShell, L.belt], counts: [1700, 800, 170, 40], errors: [0.001, 0.0025, 0.006, 0.03] },
  { mats: null, where: ([x, y, z]) => Math.abs(x) > 0.4 && y > 0.79 && z > 0.2, counts: [1900, 800, 300, 50], errors: [0.0008, 0.0014, 0.003, 0.02], small: [0, 0.01, 0.05, 0.3] },
  { mats: null, where: ([x, y, z]) => Math.abs(x) > 0.48 && y > 0.3 && z > -0.42 && z < 0.95, counts: [7600, 2900, 900, 130], errors: [0.0009, 0.002, 0.005, 0.03], small: [0, 0.012, 0.06, 0.4] },
  { mats: [L.suede], counts: [900, 500, 260, 130], errors: [0.002, 0.004, 0.01, 0.04], small: [0, 0.02, 0.15, 0.4], dull: true },
  { mats: null, counts: [6500, 1850, 400, 70], errors: [0.001, 0.0025, 0.008, 0.04], small: [0, 0.014, 0.09, 0.4] },
];
function cabin(level) {
  within.of ??= simplify(weld([...room, ...seats(2)]), 16000);
  const m = lit(level < 2 ? room : room.filter((t) => !OURS.has(t.mat)), ROOM, level, { what: 'inside', extra: [...seats(level), ...(level < 3 ? walls() : [])] }, within, 0.02); return level < 2 ? and(m, letters[level].cabin) : inward(m, 0.5, 1.0);
}
/** Roof, header and pillars: the header by itself, or it falls to pieces on Low; and there the housing of the mirror is a plain box. */
const FRAMES = [
  { mats: [L.suede], where: ([, , z]) => z > 0.2, counts: [2300, 1100, 360, 60], errors: [0.0008, 0.002, 0.004, 0.03] },
  { mats: [L.suede], counts: [560, 420, 190, 70], errors: [0.001, 0.002, 0.005, 0.03] },
  { mats: [L.hard], where: ([, y, z]) => z > 0.2 || y > 0.9, counts: [2700, 1000, 560, 60], errors: [0.0008, 0.002, 0.003, 0.03], small: [0, 0.01, 0.03, 0.6], dull: true },
  { mats: null, counts: [900, 300, 80, 20], errors: [0.0008, 0.002, 0.005, 0.03], small: [0, 0.01, 0.12, 0.6], dull: true },
];
/** The pieces of the frame do not meet everywhere: dark strips right under the skin where the header meets the roof and the front pillars, and on Low along the pillars, as the black edge of a window. */
function strips(level) {
  const over = overhead([...all.filter((t) => [MAT.paint, L.carbon, L.roof, L.clad, L.gloss].includes(final(t.mat))), ...panes], 0.75), high = (x, z) => Math.max(...[[0, 0], [0.01, 0], [-0.01, 0], [0, 0.012], [0, -0.012]].map(([a, b]) => over(x + a, z + b))), out = [];
  out.push(...sheet(10, 2, (u, v) => { const x = 0.44 * (2 * u - 1), z = 0.06 + 0.24 * v; return [x, high(x, z) - 0.006, z]; }, [0, -1, 0], L.hard));
  const xs = [0.42, 0.46, 0.5, 0.535, 0.565], line = [[0.5, 0.55, 0.37], [0.506, 0.55, 0.42], [0.521, 0.566, 0.5], [0.541, 0.581, 0.58], [0.563, 0.6, 0.66], [0.579, 0.612, 0.72]];
  for (const s of [1, -1]) {
    out.push(...sheet(4, 4, (u, v) => { const i = Math.round(u * 4), x = xs[i], z0 = [0.12, 0.12, 0.12, 0.15, 0.235][i], z = z0 + (0.33 + (x - 0.42) * 0.62 - z0) * v; return [s * x, high(x, z) - 0.007, z]; }, [0, -1, 0], L.hard));
    if (level === 2) out.push(...sheet(1, 5, (u, v) => { const [a, b, z] = line[Math.round(v * 5)], x = a + (b - a) * u; return [s * x, high(x, z) - 0.009, z]; }, [0, -1, 0], L.hard), ...face([[s * 0.659, 0.808, 0.602], [s * 0.621, 0.808, 0.624], [s * 0.621, 0.838, 0.624], [s * 0.659, 0.838, 0.602]], [-s * 0.5, 0, -0.87], L.hard));
  }
  return out;
}
function shell(level) {
  const list = level < 2 ? frames : frames.filter((t) => !t.v.every((p) => Math.abs(p[0]) < 0.16 && p[1] < 1.075 && p[2] > 0.28)), m = made(list, FRAMES, level, { what: 'roof' }); m.mat = m.mat.map(final);
  const s = { ...m, ao: m.mat.map(() => 1) }, f = and(level ? fewer(s, EDGE[level]) : s, strips(level), 0.6); if (level < 2) return f;
  return and(inward(f, 0.46, 1.02, 0.008), solid(new THREE.BoxGeometry(0.262, 0.072, 0.034), L.hard, new THREE.Matrix4().makeRotationX(0.069).setPosition(0, 1.0234, 0.3285)), 0.7);
}

// ---- the steering wheel, in its own space (bakeCar.mjs: its middle, facing -Z, 1 = its radius).
const toRim = (t) => { const c = Math.cos(RIM.tilt), s = Math.sin(RIM.tilt), back = ([x, y, z]) => [x, y * c + z * s, -y * s + z * c]; return { mat: t.mat, v: t.v.map((p) => back(p.map((x, k) => (x - RIM.at[k]) / RIM.radius))), n: t.n.map(back) }; };
/** In its middle a smooth cap in a thin bright ring, where the sign was. */
function boss(level) {
  const round = [32, 20, 12, 6][level], to = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, -0.008 / RIM.radius, (level === 2 ? -0.0172 : -0.0165) / RIM.radius), k = 1 / RIM.radius, turnedShape = (l, mat) => solid(new THREE.LatheGeometry(l.map(([a, b]) => new THREE.Vector2(a * k, b * k)), round), mat, to);
  return [...turnedShape([[0, 0.0045], [0.012, 0.0042], [0.0205, 0.0028], [0.0242, 0.001]], L.gloss), ...Array.from({ length: round }, (_, i) => { const at = (r, j) => { const a = j / round * Math.PI * 2; return [Math.cos(a) * r * k, (Math.sin(a) * r - 0.008) * k, (level === 2 ? -0.0205 : -0.0198) * k]; }; return face([at(0.0246, i), at(0.0282, i), at(0.0282, i + 1), at(0.0246, i + 1)], [0, 0, -1], L.silver); }).flat()];
}
/** The whole wheel for Low: a rim flat below, its middle, a spoke to each side and one down, the red switch. */
function plainWheel(level) {
  const R = RIM.radius, k = 1 / R, out = [], points = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2, x = Math.cos(a) * 0.178, y = Math.max(-0.148, Math.sin(a) * 0.17); return new THREE.Vector3(x * (y < -0.1 ? 0.94 : 1) * k, y * k, 0); });
  out.push(...solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, 'centripetal'), level === 2 ? 34 : 12, 0.0155 * k, level === 2 ? 6 : 3, true), L.suede)); if (level > 2) return out;
  const plate = (l, z, deep, mat) => { const at = l.map(([x, y]) => [x * k, y * k, z * k]); out.push(...face(at, [0, 0, -1], mat)); at.forEach((a, i) => { const b = at[(i + 1) % at.length], n = [b[1] - a[1], a[0] - b[0], 0]; out.push(...face([a, b, [b[0], b[1], b[2] + deep * k], [a[0], a[1], a[2] + deep * k]], n, mat)); }); };
  plate([[-0.062, -0.075], [0.062, -0.075], [0.1, -0.03], [0.104, 0.024], [0.072, 0.058], [-0.072, 0.058], [-0.104, 0.024], [-0.1, -0.03]].reverse(), -0.0165, 0.045, L.hard);
  for (const s of [1, -1]) plate([[s * 0.095, -0.03], [s * 0.166, -0.022], [s * 0.168, 0.026], [s * 0.098, 0.022]], -0.006, 0.014, L.gloss);
  plate([[-0.02, -0.146], [0.02, -0.146], [0.024, -0.072], [-0.024, -0.072]], -0.004, 0.01, L.silver);
  [L.blue, L.blue, L.green, L.green, L.yellow, L.yellow, L.key, L.key, L.key].forEach((mat, i) => { const x = (4 - i) * 0.0104, y = 0.157 - 0.00012 * (i - 4) ** 2; out.push(...face([[x - 0.0032, y - 0.0026], [x + 0.0032, y - 0.0026], [x + 0.0032, y + 0.0026], [x - 0.0032, y + 0.0026]].map(([a, b]) => [a * k, b * k, -0.0163 * k]), [0, 0, -1], mat)); });
  plate([[0.052, -0.062], [0.068, -0.056], [0.064, -0.036], [0.052, -0.04]], -0.026, 0.012, L.key);
  return out;
}
const rimLight = (tris) => { const w = weld(tris); return { ...w, ao: openness(w, [w], undefined, 0.05).map((x) => 0.4 + 0.6 * x) }; };
const steer = (level, tool) => (level < 2 ? and(and(tool, boss(level)), letters[level].steering) : rimLight([...plainWheel(level), ...(level === 2 ? boss(2) : [])]));

/** What is written on the switches of steering wheel and console, for High and for Medium: small sheets. The writing of the maker is not among them. */
const letters = [{ cabin: [], steering: [] }, { cabin: [], steering: [] }];
function signs() {
  const { parts, colorAt } = readModel(`${process.argv[3] ?? 'car_models/raw'}/ferrari`), lists = { cabin: [], steering: [] }, on = new Map([[1148, 'steering'], [863, 'cabin'], [671, 'cabin'], [883, 'cabin'], [1217, 'cabin']]);
  for (const q of parts) {
    const where = on.get(of(q.path)); if (!where) continue;
    const at = (i) => [q.p[i * 3], q.p[i * 3 + 1] + PLACE.y + (where === 'steering' ? RAISED : 0), q.p[i * 3 + 2] + PLACE.z], normal = (k) => [0, 1, 2].map((j) => k.reduce((s, i) => s + q.n[i * 3 + j], 0));
    for (const p of piecesIn(q, at)) lists[where].push({ q, tris: p.tris, at, normal, mirror: true });
  }
  const look = ([r, g]) => (r > 0.5 && g < 0.35 ? L.key : L.sign);
  [0.0006, 0.002].forEach((high, k) => { for (const w of ['cabin', 'steering']) { const l = written(lists[w], colorAt, look, high); letters[k][w] = w === 'steering' ? l.map(toRim) : l; } });
  console.log('signs', letters.map((l) => `${l.cabin.length} ${l.steering.length}`).join(', '));
}
void [existsSync, flipped, plain, probe, simpler];
