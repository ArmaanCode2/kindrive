// What is special about the Ferrari when it is made from its model (bakeCar.mjs): 2,208,000 triangles in 524 parts, of which more than half are an engine, a boot and
// an underbody nobody sees, and two seats where the game needs four.
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { openness, simplify, weld } from '../mesh.mjs';
import { and, EDGE, face, faces, farBand, fewer, hidden, inward, made, other, outermost, piecesIn, sheet, smooth, solid, thin, wheelLevel, withOwn, written } from '../refine.mjs';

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
  // Wheels: brushed grey (as bright as silver they would be white in the sun), the line round the rim, the ring the brakes grip, its dark middle, bolts.
  alloy: { color: 0x6b7076, surface: [0.45, 0, 0, 0], metal: 0.75, rough: 0.36 },
  line: { color: 0x8b9096, surface: [0.6, 0, 0, 0], metal: 0.85, rough: 0.26 },
  steel: { color: 0x6e7176, surface: [0, 0, 0, 0], metal: 0.65, rough: 0.42 },
  disc: { color: 0x303338, surface: [0, 0, 0, 0], metal: 0.6, rough: 0.5 },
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
  // The lights along the top of the steering wheel while they are off (src/render/cars/ferrari.ts lights them with the revs).
  blue: { color: 0x0a1330, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.35 },
  green: { color: 0x0b2310, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.35 },
  yellow: { color: 0x2b2206, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.35 },
  ember: { color: 0x2b0706, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.35 },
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

/** STAGE=<file>: what is left when the slow steps are done is written there; FROM=<file>: it is read from there (only the signs on the switches come from the model again). */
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
  counts: { wheel: withOwn([5000, 1500, 400, 60], (k, s) => (k < 1 ? and(s, hub(0)) : wheel(k))), body: withOwn([45000, 15000, 6500, 1600], (k) => body(k)), glass: [2400, 1000, 420, 90], cabin: withOwn([60000, 22000, 6500, 1500], (k) => cabin(k)), steering: withOwn([7600, 2700, 900, 100], (k, s) => steer(k, s)), shell: withOwn([6500, 2700, 1350, 260], (k) => shell(k)) },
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
    own(bins); all = bins.body; panes = bins.glass; room = bins.cabin.filter((t) => !t.v.every(TUB)); rims = bins.wheel; frames = loose(bins.shell); signs(); console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

// ------------------------------------------------------------------

/** Only their shape counts when triangles are taken away; their normals are made anew. */
const DULL = [L.clad, L.hole, L.hard, L.dark, L.net, L.belt, L.suede, ...[...FINAL].filter(([, m]) => [L.clad, L.hole, L.belt].includes(m)).map(([n]) => n)];
const soft = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** Where the heads of those in front may be; and whether somebody there sees the front of a triangle. */
const EYES = [[0.315, 0.985, 0], [0.315, 1.0, 0.03], [0.28, 0.97, 0.03], [0.35, 1.0, -0.02], [0.315, 0.95, -0.05], [-0.315, 0.985, 0], [-0.28, 0.96, -0.05]];
const shows = ({ v: [a, b, c] }, eye) => { const [x, y, z] = [b, c, eye].map((p) => p.map((v, k) => v - a[k])); return (x[1] * y[2] - x[2] * y[1]) * z[0] + (x[2] * y[0] - x[0] * y[2]) * z[1] + (x[0] * y[1] - x[1] * y[0]) * z[2] > 0; };

/**
 * A racing driver lies in his seat, ours sit upright: the lower a point of a seat, the further back it goes. And from the shoulders up it gets narrower, in one even curve: whoever
 * looks round sees the friend behind past the headrest. Its normals turn with it, or the light would still fall on the old shape.
 */
function upright(t) {
  if (!SEATS.has(t.mat)) return t;
  const steep = (k) => (k > 0 && k < 1 ? 6 * k * (1 - k) : 0), SLIM = 0.34, LOW = 0.79, OVER = 0.12;
  const moved = t.v.map(([x, y, z], i) => {
    const s = Math.sign(x), a = Math.abs(x) - 0.305, k = (y - LOW) / OVER, narrow = 1 - SLIM * soft(k), back = (0.76 - y) / 0.4, [p, q, r] = t.n[i], across = s * p / narrow, n = [s * across, q + a * across * SLIM * steep(k) / OVER - 0.14 / 0.4 * steep(back) * r, r], l = Math.hypot(...n) || 1;
    return { v: [s * (0.305 + a * narrow), y, z - 0.14 * soft(back)], n: n.map((c) => c / l) };
  });
  return { ...t, v: moved.map((m) => m.v), n: moved.map((m) => m.n) };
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
/** Where the shield was on the nose the skin is smooth. (Those on the doors: `heal`.) */
function badges(bins) {
  seal(bins, GROUPS.nose, ([x, y, z]) => (x / 0.034) ** 2 + (((y - 0.4905) * -0.6 + (z - 2.2455) * 0.8) / 0.05) ** 2 < 1 && y > 0.44, [0, 0.8, 0.6]);
}

// ------------------------------------------------------------------ made by hand

/** The skin over a place, from above: a function of x and z; 0: nothing there. */
function overhead(list, ahead = 0.4) {
  const near = list.filter((t) => t.v.some((p) => p[1] > 0.8 && Math.abs(p[0]) < 0.7 && p[2] < ahead && p[2] > -1.4));
  return (x, z) => { let y = 0; for (const { v: [a, b, c] } of near) { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0002) y = Math.max(y, u * a[1] + w * b[1] + (1 - u - w) * c[1]); } return y; };
}
/** The place for the two behind: its back wall, how far out its sides are, its floor, and where it begins. The doors have a wall of their own behind their panels. */
const BACK = { z: -1.075, side: 0.555, floor: 0.155, from: -0.335, doors: 0.7, panels: 0.745 };
/** How far out the wall behind a door stands: right at its skin, but for the ends. */
const doorAt = (z) => (z < 0.82 && z > BACK.from + 0.01 ? BACK.panels : BACK.doors);
/**
 * One smooth lining right under the skin, from the windscreen to the back wall (over the seats behind the engine cover was open to below; louvres and joints lie deeper
 * than the skin round them), and a dark room under it: walls and a floor.
 */
function behind(bins) {
  const over = overhead(bins.body.filter((t) => [MAT.paint, L.carbon, L.roof].includes(final(t.mat)))), NZ = 15, NX = 16, Z0 = 0.292, high = (x, z) => { let y = 0; for (const [a, b] of [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.03], [0, -0.03]]) y = Math.max(y, over(x + a, z + b)); return y; };
  const z = (k) => Z0 + (BACK.z - Z0) * k / NZ, half = (k) => { if (z(k) < BACK.from - 0.03) return BACK.side; let x = 0.57; while (x > 0.3 && over(x, z(k)) < 1.0) x -= 0.01; return x - 0.004; };
  let rows = Array.from({ length: NZ + 1 }, (_, k) => Array.from({ length: NX + 1 }, (_, i) => { const x = half(k) * (2 * i / NX - 1); return [x, high(x, z(k)), z(k)]; }));
  for (let n = 0; n < 2; n++) rows = rows.map((r, k) => r.map(([x, y, zz], i) => { const a = rows[k - 1]?.[i][1] ?? y, b = rows[k + 1]?.[i][1] ?? y, c = r[i - 1]?.[1] ?? y, d = r[i + 1]?.[1] ?? y; return [x, i === 0 || i === NX ? y : Math.min(y, (a + b + c + d) / 4 + 0.001), zz]; }));
  // (The highest skin near a place is more than there is at the place itself where the shoulders fall away, and between two of its points a lining runs straight over every hollow: both came through the paint as thin black lines. So it goes down until it lies under the skin everywhere.)
  rows = rows.map((r) => r.map(([x, y, zz]) => [x, y - 0.013, zz])); const spots = [];
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) for (let a = 0; a <= 7; a++) for (let b = 0; b <= 7; b++) {
    const u = a / 7, v = b / 7, four = [rows[k][i], rows[k][i + 1], rows[k + 1][i], rows[k + 1][i + 1]], w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], [x, zz] = [0, 2].map((j) => four.reduce((s, p, q) => s + p[j] * w[q], 0)), most = Math.max(...[[0, 0], [0.003, 0], [-0.003, 0], [0, 0.003], [0, -0.003]].map(([c, d]) => over(x + c, zz + d)));
    if (most > 0 && (Math.abs(x) > 0.215 || zz > -0.45)) spots.push( // (beside louvres and engine glass there is a deep slit with a dark sheet of its own)
     { four, most: most - 0.006, ways: [u > v ? [1 - u, u - v, 0, v] : [1 - v, 0, v - u, u], u + v < 1 ? [1 - u - v, u, v, 0] : [0, 1 - v, 1 - u, u + v - 1]] });
  }
  for (let n = 0; n < 60; n++) { let done = true; for (const { four, most, ways } of spots) for (const w of ways) { const by = four.reduce((s, p, q) => s + p[1] * w[q], 0) - most; if (by > 1e-4) { done = false; const all = w.reduce((s, x) => s + x * x, 0); four.forEach((p, q) => { p[1] -= by * w[q] / all; }); } } if (done) break; }
  for (let n = 0; n < 8; n++) rows = rows.map((r, k) => r.map((p, i) => (i === 0 || i === NX || k === 0 || k === NZ ? p : [p[0], Math.min(p[1], (rows[k - 1][i][1] + rows[k + 1][i][1] + r[i - 1][1] + r[i + 1][1]) / 4 + 0.0015), p[2]])));
  const at = (u, v) => rows[Math.round(v * NZ)][Math.round(u * NX)];
  bins.shell.push(...sheet(NX, NZ, at, [0, -1, 0], L.suede));
  const first = rows.findIndex((r) => r[0][2] < BACK.from + 0.03), side = (s, k) => at(s > 0 ? 1 : 0, k / NZ);
  bins.cabin.push(...sheet(NX, 3, (u, v) => { const [x, y, zz] = at(u, 1); return [x, BACK.floor + (y - BACK.floor) * v, zz]; }, [0, 0, 1], L.suede));
  // (The edge of the lining goes on down behind the walls: no light comes in between them.)
  bins.shell.push(...sheet(NX, 1, (u, v) => { const [x, y, zz] = at(u, 1); return [x, y - 0.02 * v, zz - 0.005 * v]; }, [0, 0, 1], L.suede));
  for (const s of [1, -1]) {
    bins.shell.push(...sheet(NZ - first, 1, (u, v) => { const [x, y, zz] = side(s, first + Math.round(u * (NZ - first))); return [x + s * 0.005 * v, y - 0.02 * v, zz]; }, [-s, 0, 0], L.suede));
    bins.cabin.push(...sheet(NZ - first, 3, (u, v) => { const [x, y, zz] = side(s, first + Math.round(u * (NZ - first))); return [s * BACK.side, BACK.floor + (y - BACK.floor) * v, zz]; }, [-s, 0, 0], L.suede));
    bins.cabin.push(...sheet(2, 2, (u, v) => [s * (BACK.side + (BACK.doors - BACK.side) * u), BACK.floor + 0.62 * v, BACK.from], [0, 0, 1], L.suede), ...sheet(5, 2, (u, v) => { const z = BACK.from + 1.42 * u; return [s * doorAt(z), BACK.floor + 0.55 * v, z]; }, [-s, 0, 0], L.suede));
  }
  bins.cabin.push(...sheet(4, 8, (u, v) => { const z = 1.1 + (BACK.z - 1.1) * v; return [doorAt(z) * (2 * u - 1), BACK.floor, z]; }, [0, 1, 0], L.suede), ...sheet(4, 1, (u, v) => [BACK.doors * (2 * u - 1), BACK.floor + 0.42 * v, 1.12], [0, 0, -1], L.suede));
}


/**
 * A bucket seat: a line from the front edge of its cushion up to its top, wider or narrower as `wide` says, with sides that rise by `rise`; quilted in the middle, a shell of
 * carbon behind, a wide headrest, belts. The two small ones behind at every level, and on the simple levels those in front, too. `line`: [z, y] from the hip point.
 */
function bucket({ hip: [hx, hy, hz], line, wide, rise, pad, belts }, s, across, along, seams) {
  const c = new THREE.CatmullRomCurve3(line.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'centripetal'), out = [];
  const at = (a, v, off = 0) => { const p = c.getPoint(v), t = c.getTangent(v), back = soft((p.y + 0.09) / 0.12), up = rise * soft((Math.abs(a) - 0.42) / 0.58), low = 0.03 * soft((Math.abs(a) - 0.4) / 0.6) * soft((v - 0.8) / 0.2); return [s * hx + a * wide(p.y), hy + p.y + (1 - back) * up + off * Math.abs(t.z) - low, hz + p.z + back * up + off * Math.abs(t.y)]; };
  const n = (v) => { const t = c.getTangent(v); return [0, Math.abs(t.z) + 0.05, Math.abs(t.y) + 0.05]; }, part = (a0, a1, nu, mat) => sheet(nu, along, (u, v) => at(a0 + (a1 - a0) * u, v), (u, v) => n(v), mat);
  out.push(...part(-0.46, 0.46, Math.max(2, across - 3), L.quilt), ...part(-1, -0.46, Math.max(1, across >> 1), L.hide), ...part(0.46, 1, Math.max(1, across >> 1), L.hide));
  // Its shell: from edge to edge round the back. And the upper edge between the two.
  const behind = (a, v) => { const p = at(a, v), deep = 1 - a * a; return [p[0], p[1] - (v < 0.42 ? 0.004 + 0.05 * deep : 0.003 + 0.02 * soft((v - 0.75) / 0.25)), p[2] - (v < 0.42 ? 0 : 0.005 + 0.075 * deep)]; };
  out.push(...sheet(Math.max(2, across >> 1), Math.max(4, along >> 1), (u, v) => behind(2 * u - 1, v), (u, v) => { const [, y, z] = n(v); return [0, -y, -z]; }, L.weave), ...(along < 6 ? [] : sheet(across, 1, (u, v) => (v ? behind(2 * u - 1, 1) : at(2 * u - 1, 1)), [0, 1, 0], L.hide)));
  if (pad) { const [py, pz, pw, ph, pd] = pad, ball = new THREE.SphereGeometry(1, along > 14 ? 20 : along > 8 ? 12 : 6, along > 14 ? 14 : along > 8 ? 8 : 4), q = ball.getAttribute('position'); for (let i = 0; i < q.count; i++) { const f = (x) => Math.sign(x) * Math.abs(x) ** 0.62; q.setXYZ(i, f(q.getX(i)), f(q.getY(i)), f(q.getZ(i))); } ball.computeVertexNormals(); out.push(...solid(ball, L.hide, new THREE.Matrix4().makeRotationX(-0.12).multiply(new THREE.Matrix4().makeScale(pw, ph, pd)).setPosition(s * hx, hy + py, hz + pz))); }
  if (pad && along > 5) for (const a of [-0.045, 0.045]) { const from = at(0, 1), [py, pz] = pad, y = hy + py; out.push(...solid(new THREE.BoxGeometry(0.012, y - from[1] + 0.03, 0.012), L.plate, new THREE.Matrix4().setPosition(s * hx + a, (y + from[1] - 0.03) / 2, (from[2] + hz + pz) / 2))); }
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
/**
 * Dark walls that close what is open round the inside, at every level: over the feet, behind the upper edge of the doors, and one even sheet under each small window ahead of the
 * doors, from the edge of the dash to that of the glass (the folded edges of wing and door there are splinters, and one saw the road between them).
 */
function walls(level) {
  const sill = [[0.36, 0.648, 0.77, 0.69, 0.822], [0.44, 0.632, 0.768, 0.685, 0.816], [0.5, 0.614, 0.766, 0.682, 0.812], [0.56, 0.594, 0.762, 0.673, 0.807], [0.62, 0.562, 0.76, 0.661, 0.803], [0.68, 0.534, 0.762, 0.648, 0.798], [0.74, 0.516, 0.769, 0.628, 0.791], [0.8, 0.496, 0.783, 0.606, 0.785]];
  const post = [[0.545, 0.994], [0.58, 0.961], [0.62, 0.914], [0.66, 0.862], [0.7, 0.819], [0.755, 0.8]];
  const out = [...sheet(4, 2, (u, v) => [0.66 * (2 * u - 1), BACK.floor + 0.585 * v, 1.02], [0, 0, -1], L.suede)];
  for (const s of [1, -1]) out.push(
    ...sheet(5, 1, (u, v) => { const [x, y] = post[Math.round(u * 5)]; return [s * x, 0.6 + (y - 0.6) * v, BACK.from]; }, [0, 0, 1], L.suede), // (right up to the skin behind the window of the door: past the seats one saw the sky)
    ...sheet(1, 2, (u, v) => [s * BACK.side, BACK.floor + 0.7 * v, BACK.from + 0.02 - 0.05 * u], [-s, 0, 0], L.suede),
    ...sheet(4, 1, (u, v) => [s * BACK.panels, 0.7 + (u > 0.8 ? 0.075 : 0.095) * v, BACK.from + 0.835 * u], [-s, 0, 0], L.suede),
    ...sheet(2, sill.length - 1, (u, v) => { const [z, x0, y0, x1, y1] = sill[Math.round(v * (sill.length - 1))]; return [s * (x0 + (x1 - x0) * u), y0 + (y1 - y0) * u + (u === 0.5 ? 0.008 : 0), z]; }, [-s * 0.4, 1, 0], s > 0 ? L.suede : L.hole)); // (the one across the car is seen so flat that cloth would shine grey)
  // (On Low the leather of the dash ends a little lower than this sheet begins: down behind it, or the bright edge of the glass shows between them.)
  if (level === 2) for (const s of [1, -1]) out.push(...sheet(1, sill.length - 1, (u, v) => { const [z, x0, y0] = sill[Math.round(v * (sill.length - 1))]; return [s * (x0 + 0.002 * u), y0 + 0.002 - 0.045 * u, z]; }, [-s, 0, 0], s > 0 ? L.suede : L.hole));
  // (The pillar beside the driver, for the people outside: `post` took the model's own, all splinters.)
  if (level === 1 || level === 2) out.push(...before(true));
  return out;
}
/** Changes of our own to what the model gives. */
function own(bins) {
  for (const s of [1, -1]) bins.body = heal(bins.body, GROUPS.door, s);
  // (The mirrors stand a centimetre nearer to the car: none may be wider than its box and 16 cm at each side.)
  for (const t of bins.body) if ([GROUPS.mirrors, GROUPS.stalks, L.mirror].includes(t.mat) || (t.mat === GROUPS.rest && t.v.every(([x, y, z]) => Math.abs(x) > 0.96 && y > 0.74 && z > 0.9))) t.v = t.v.map(([x, y, z]) => [x - Math.sign(x) * 0.011 * soft((Math.abs(x) - 0.93) / 0.08), y, z]);
  // (Locks and hinges for a roof that comes off hang in the side windows and at the header, splinters now; and flaps that looked over the doors.)
  const fitting = ([x, y, z]) => { const a = Math.abs(x); return (a > 0.36 && a < 0.5 && y > 1 && z < -0.16 && z > -0.33) || (a > 0.465 && a < 0.575 && y > 1.005 && y < 1.075 && z > 0.12 && z < 0.27) || (a < 0.026 && y > 1.03 && z > 0.2 && z < 0.262) || (a < 0.56 && y > 0.985 && z < -0.15); };
  bins.shell = bins.shell.filter((t) => t.mat === L.suede || !t.v.every(fitting));
  // (The tray behind its two seats runs through the shoulders of the two we put there.)
  bins.cabin = bins.cabin.filter((t) => t.mat !== L.suede || !t.v.every(([x, y, z]) => Math.abs(x) > 0.36 && Math.abs(x) < 0.725 && y > 0.6 && y < 0.82 && z > -0.99 && z < -0.32) || t.v.every((p) => Math.abs(Math.abs(p[0]) - BACK.side) < 1e-3));
  // (The folded edges of door and wing under the small windows: splinters, and only from inside one sees them.)
  const hem = new Set([GROUPS.wings, GROUPS.door, GROUPS.cowlSides]); bins.body = bins.body.filter((t) => !hem.has(t.mat) || !t.v.every(([x, y, z]) => Math.abs(x) > 0.6 && Math.abs(x) < 0.728 && y > 0.7 && y < 0.81 && z > 0.5 && z < 0.84) || steepness(t) > 0.35);
  // (Needles in the shells of the seats: long, and thinner than a hair.)
  bins.cabin = bins.cabin.filter((t) => { if (t.mat !== GROUPS.seatShell) return true; const far = Math.max(...[0, 1, 2].map((k) => Math.hypot(...t.v[k].map((x, j) => x - t.v[(k + 1) % 3][j])))), [u, w] = [1, 2].map((k) => t.v[k].map((x, j) => x - t.v[0][j])); return far < 0.05 || Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / far > 0.0025; });
  // (The headrests in front are a pad with ears before a bowl of carbon in the model, folded and black for whoever looks back: ours are one whole cushion each with a seam round it, on two posts.)
  bins.cabin = [...bins.cabin.filter((t) => (t.mat !== GROUPS.seatShell && t.mat !== GROUPS.seatHide && t.mat !== GROUPS.seatSeam) || !t.v.every((p) => p[1] > 0.848)), ...[1, -1].flatMap((s) => {
    const rings = [[0.012, 0.006, -0.0165, 0.9], [0.04, 0.019, -0.0155, 0.85], [0.074, 0.038, -0.0115, 0.76], [0.1, 0.054, -0.0045, 0.68], [0.1145, 0.0655, 0.012, 0.62], [0.117, 0.068, 0.034, 0.6], [0.112, 0.063, 0.058, 0.62], [0.092, 0.047, 0.081, 0.68], [0.05, 0.024, 0.0925, 0.8], [0.012, 0.006, 0.0955, 0.9]].map((r) => ring(28, ...r)), to = ([a, b, d]) => [s * 0.3215 + a, 0.936 + b, -0.25 - d];
    return [...skins(rings, to, GROUPS.seatHide, 0.04), ...face(rings[0].map(to), [0, 0, 1], GROUPS.seatHide), ...face(rings.at(-1).map(to), [0, 0, -1], GROUPS.seatHide), ...skins([ring(28, 0.1166, 0.0676, 0.0212, 0.61), ring(28, 0.1192, 0.0702, 0.0228, 0.61), ring(28, 0.1192, 0.0702, 0.0252, 0.61), ring(28, 0.1168, 0.0678, 0.0268, 0.61)], to, L.seam, 0.04),
      ...[-0.032, 0.032].flatMap((a) => solid(new THREE.BoxGeometry(0.014, 0.14, 0.014), L.plate, new THREE.Matrix4().setPosition(s * 0.3215 + a, 0.845, -0.296)))];
  })];
  for (const t of bins.steering) t.v = t.v.map(([x, y, z]) => [x, y + RAISED, z]);
  // (The game has two wipers of its own that move: from inside this one is not there.)
  bins.body = bins.body.filter((t) => t.mat !== GROUPS.wiper || !EYES.some((e) => shows(t, e)));
  belts(bins);
}
/** A belt over each shoulder of the seats in front, down to a round buckle: they lie on the leather (those of the model hang in the air now that the seats stand upright). */
function belts(bins) {
  const seat = bins.cabin.filter((t) => [GROUPS.seatHide, GROUPS.seatQuilt].includes(t.mat) && t.v.every((p) => p[1] < 0.86)), on = outermost(seat, 1), rear = outermost(bins.cabin.filter((t) => [GROUPS.seatHide, GROUPS.seatShell].includes(t.mat) && t.v.every((p) => p[1] < 0.86)), -1), crest = overhead(seat), N = 14;
  for (const s of [1, -1]) {
    for (const side of [1, -1]) {
      const line = Array.from({ length: N + 1 }, (_, i) => { const v = i / N, y = 0.8 - 0.394 * v, x = s * 0.305 + side * (0.078 - 0.058 * soft((v - 0.5) / 0.5)); return [x, y, Math.max(...[-0.026, -0.013, 0, 0.013, 0.026].flatMap((d) => [-0.02, -0.01, 0, 0.01, 0.02].map((e) => on(x + d, y + e) ?? -0.31)))]; });
      const z = line.map((p, i) => Math.max(p[2], (line[Math.max(0, i - 1)][2] + 2 * p[2] + line[Math.min(N, i + 1)][2]) / 4) + 0.012);
      // (They come out of the back of the seat, over its upper edge.)
      const X = line[0][0], wide = [-0.023, 0, 0.023], back = (y) => Math.min(...wide.map((d) => rear(X + d, y) ?? -0.31)), top = (q) => Math.max(...wide.flatMap((d) => [-0.012, 0, 0.012].map((e) => crest(X + d, q + e)))) + 0.005;
      const way = [[0.725, back(0.725) + 0.012, [0, 0, -1]], [0.765, back(0.765) - 0.005, [0, 0, -1]], [0.79, back(0.79) - 0.005, [0, 0.5, -0.8]], [top(-0.303), -0.306, [0, 1, -0.4]], [top(-0.282), -0.282, [0, 1, 0]], [top(-0.264), -0.262, [0, 1, 0.5]], ...line.map(([, y], i) => [y, z[i], [0, 0, 1]])], M = way.length - 1;
      bins.cabin.push(...sheet(2, M, (u, v) => { const i = Math.round(v * M); return [line[Math.max(0, i - 6)][0] + (u - 0.5) * 0.046, way[i][0], way[i][1] + (u === 0.5 && i > 5 ? 0.0015 : 0)]; }, (u, v) => way[Math.round(v * M)][2], L.belt));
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

/** What `list` has of a box from above: for a place across the car and along it the height there; 0: nothing. */
const over = (list, x, z) => { let y = 0; for (const { v: [a, b, c] } of list) { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-10) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= 0 && w >= 0 && u + w <= 1) y = Math.max(y, u * a[1] + w * b[1] + (1 - u - w) * c[1]); } return y; };
/** Dark sheets under the louvres and under the joints beside them: between them one saw the red folds of the panels, the seats and the sky. */
function under() {
  const line = [[-0.46, 1.062], [-0.56, 1.046], [-0.68, 1.03], [-0.8, 0.998], [-0.92, 0.976], [-1.02, 0.94], [-1.12, 0.925]], N = line.length - 1, on = all.filter((t) => t.v.some((p) => Math.abs(p[0]) < 0.32 && p[1] > 0.85 && p[2] < -0.4 && p[2] > -1.8)), out = [];
  out.push(...sheet(1, N, (u, v) => { const [z, y] = line[Math.round(v * N)]; return [0.2 * (2 * u - 1), y, z]; }, [0, 1, 0], L.hole));
  for (const s of [1, -1]) out.push(...sheet(1, 11, (u, v) => { const z = -0.5 - 1.2 * v; return [s * (0.196 + 0.044 * u), Math.min(...[0.18, 0.25].map((x) => over(on, s * x, z) || 9)) - 0.014, z]; }, [0, 1, 0], L.hole));
  // (And right under the slit between the frame of the glass and the paint: the pipes of the engine showed in it like white bars.)
  const slit = [[-1.1, 0.19, 0.925], [-1.25, 0.187, 0.908], [-1.4, 0.173, 0.876], [-1.55, 0.159, 0.846], [-1.66, 0.14, 0.848]];
  for (const s of [1, -1]) out.push(...sheet(1, slit.length - 1, (u, v) => { const [z, x, y] = slit[Math.round(v * (slit.length - 1))]; return [s * (x + 0.012 - 0.05 * u), y, z]; }, [0, 1, 0], L.hole));
  return out;
}
/** The lid over the tank, on the left only: two round plates one on the other and a grip across, dull black (on Medium and Low the real one is a rag). */
const lid = (level) => { if (level < 1 || level > 2) return []; const n = [0.6887, 0.701, -0.1846], out = [], at = new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...n).negate(), new THREE.Vector3(0, 0, 1)), to = (off) => at.clone().setPosition(0.5225 + n[0] * off, 0.939 + n[1] * off, -0.71 + n[2] * off), up = 0.002; for (const [radius, off, mat] of [[0.0785, 0.008, L.dark], [0.066, 0.011, L.hard]]) out.push(...solid(new THREE.CircleGeometry(radius, level === 1 ? 18 : 10), mat, to(off + up))); return [...out, ...solid(new THREE.BoxGeometry(0.017, 0.118, 0.012), L.hard, to(0.015 + up))]; };

// ---- the door mirrors.
/** The place of their glass in the game (src/render/cars/ferrari.ts, doorMirror): `right` along it to the outside, `ahead` out of its back. */
const GLASS = { at: [1.0616, 0.8175, 1.06], turn: 0.303, lean: 0.029 }, inGlass = ([a, b, d]) => { const c = Math.cos(GLASS.turn), s = Math.sin(GLASS.turn), y = b - d * GLASS.lean, z = d + b * GLASS.lean; return [GLASS.at[0] + a * c + z * s, GLASS.at[1] + y, GLASS.at[2] - a * s + z * c]; };
/** A ring of points like a rectangle with round corners: half its width and height, how far ahead. */
const ring = (n, a, b, d, way = 0.45) => Array.from({ length: n }, (_, i) => { const w = (i + 0.5) / n * Math.PI * 2, f = (x) => Math.sign(x) * Math.abs(x) ** way; return [a * f(Math.cos(w)), b * f(Math.sin(w)), d]; });
/** Closed skins from ring to ring, `to`: where their points go; each looks away from the middle (0, 0, `mid`). */
function skins(rings, to, mat, mid) {
  const out = [], n = rings[0].length, far = (p) => { const l = Math.hypot(p[0], p[1] * 1.6, p[2] - mid) || 1; return [p[0] / l, p[1] * 1.6 / l, (p[2] - mid) / l]; }, turn = (v) => { const o = to([0, 0, 0]); return to(v).map((x, k) => x - o[k]); };
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) { const c = [rings[r][i], rings[r][(i + 1) % n], rings[r + 1][(i + 1) % n], rings[r + 1][i]], m = c.reduce((s, p) => s.map((x, k) => x + p[k] / 4), [0, 0, 0]); out.push(...face(c.map(to), turn(far(m)), mat, c.map((p) => turn(far(p))))); }
  return out;
}
/** On Low and from far away they are made by hand: a plain closed housing, its border, the glass, a foot on the wing. */
function mirrors(level) {
  if (level < 2) return [];
  const n = level === 2 ? 12 : 6, back = level === 2 ? [ring(n, 0.107, 0.0585, -0.004), ring(n, 0.1088, 0.0605, 0.012), ring(n, 0.108, 0.052, 0.05, 0.5), ring(n, 0.088, 0.033, 0.084, 0.55), ring(n, 0.04, 0.012, 0.104, 0.7)] : [ring(n, 0.107, 0.0605, -0.004), ring(n, 0.107, 0.06, 0.05), ring(n, 0.03, 0.014, 0.105, 0.8)];
  const flat = (points, mat) => face(points.map(inGlass), inGlass([0, 0, -1]).map((x, k) => x - GLASS.at[k]), mat), out = [...skins(back, inGlass, L.carbon, 0.04), ...face(back.at(-1).map(inGlass), [0.3, 0, 0.95], L.carbon)];
  const inner = ring(n, 0.0985, 0.0535, -0.002); if (level === 2) for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(...flat([back[0][i], back[0][j], inner[j], inner[i]], L.clad)); } out.push(...flat(level === 2 ? ring(n, 0.1, 0.055, 0.002) : back[0], L.mirror));
  // (Its foot: from the wing up under the housing, thin and wide.)
  // (And paint under it: the foot of the model stood in a hole of the wing.)
  if (level === 2) out.push(...face([[0.955, 0.7785, 1.14], [0.955, 0.7725, 1.235], [0.976, 0.7485, 1.23], [0.982, 0.7435, 1.172]], [0.7, 0.7, 0], MAT.paint));
  if (level === 2) { const a = [[0.944, 0.779, 1.17], [0.944, 0.779, 1.108]], b = [[1.045, 0.774, 1.15], [1.05, 0.774, 1.1]], up = (p, h) => [p[0], p[1] + h, p[2]]; out.push(...face([a[0], a[1], b[1], b[0]].map((p) => up(p, 0.016)), [0, 1, 0], L.carbon), ...face([a[0], a[1], b[1], b[0]], [0, -1, 0], L.carbon), ...face([a[0], b[0], up(b[0], 0.016), up(a[0], 0.016)], [0, 0, 1], L.carbon), ...face([a[1], b[1], up(b[1], 0.016), up(a[1], 0.016)], [0, 0, -1], L.carbon)); }
  return [...out, ...out.map(other)];
}
/** What the hand made mirrors take the place of. */
const mirrorParts = (t) => t.mat === GROUPS.mirrors || t.mat === GROUPS.stalks || t.mat === L.mirror || (t.mat === GROUPS.rest && t.v.every(([x, y, z]) => Math.abs(x) > 0.94 && y > 0.74 && z > 0.9));
/** On High and Medium a clear lens in the slot between the two halves of the housing, round it from edge to edge: there was a hole, and crumpled folds showed in it. */
function lens(level) {
  if (level > 1) return [];
  const near = all.filter((t) => (t.mat === GROUPS.mirrors || t.mat === GROUPS.stalks) && t.v.every((p) => p[0] > 0.9)), C = [1.07, 1.11], N = level ? 24 : 48;
  const far = (y, a) => { const d = [Math.cos(a), Math.sin(a)]; let best = 0; for (const t of near) { const h = []; for (let k = 0; k < 3; k++) { const [p, q] = [t.v[k], t.v[(k + 1) % 3]]; if ((p[1] < y) !== (q[1] < y)) { const s = (y - p[1]) / (q[1] - p[1]); h.push([p[0] + (q[0] - p[0]) * s - C[0], p[2] + (q[2] - p[2]) * s - C[1]]); } } if (h.length < 2) continue; const e = [h[1][0] - h[0][0], h[1][1] - h[0][1]], m = d[0] * e[1] - d[1] * e[0]; if (Math.abs(m) < 1e-9) continue; const r = (h[0][0] * e[1] - h[0][1] * e[0]) / m, s = (h[0][0] * d[1] - h[0][1] * d[0]) / m; if (r > 0 && s >= 0 && s <= 1) best = Math.max(best, r); } return best; };
  const rows = Array.from({ length: N + 1 }, (_, i) => { const a = (-43 + 243 * i / N) * Math.PI / 180, low = Math.max(far(0.8175, a), far(0.812, a) - 0.001), high = far(0.835, a); return { a, low, high }; });
  // (Where one of the two is not there: as far out as beside it. And without the small steps of the folds.)
  for (const k of ['low', 'high']) { for (let i = 0; i <= N; i++) if (!rows[i][k]) rows[i][k] = (rows.slice(0, i).reverse().find((r) => r[k]) ?? rows.slice(i).find((r) => r[k]))[k]; const was = rows.map((r) => r[k]); for (let i = 1; i < N; i++) rows[i][k] = (was[i - 1] + 2 * was[i] + was[i + 1]) / 4; }
  // (It begins and ends behind the edges of the housing, or a slit stays open.)
  const out = sheet(N, 3, (u, v) => { const { a, low, high } = rows[Math.round(u * N)], k = Math.round(v * 3), r = [low - 0.004, low + 0.0008, (low + high) / 2 + 0.0012, high - 0.0025][k]; return [C[0] + Math.cos(a) * r, [0.8105, 0.8165, 0.8255, 0.836][k], C[1] + Math.sin(a) * r]; }, (u) => { const { a } = rows[Math.round(u * N)]; return [Math.cos(a), 0, Math.sin(a)]; }, L.smoke);
  return [...out, ...out.map(other)];
}

// ---- for Low and from far away: thin things by hand, where the real ones fall to splinters.

/** The blades across the rear, the first one right under the light: height of their middles in the middle of the car, at |x| 0.8 and at their ends; from which |x| on (the lower ones begin beside the diffuser), and up to which. */
const BLADES = [[0.796, 0.775, 0.77, 0, 0.5], [0.753, 0.7395, 0.7195, 0, 0.962], [0.711, 0.6975, 0.683, 0, 0.953], [0.669, 0.6555, 0.643, 0, 0.943], [0.627, 0.6135, 0.603, 0, 0.934], [0.585, 0.573, 0.564, 0.36, 0.923], [0.544, 0.531, 0.525, 0.56, 0.905], [0.499, 0.4895, 0.4875, 0.62, 0.876]];
const heightOf = ([mid, far, end, , to], x) => (x < 0.8 ? mid + (far - mid) * (x / 0.8) ** 3 : far + (end - far) * (x - 0.8) / (to - 0.8));
/** One half of them; `tail` and the rest are mirrored where they are put together. */
function blades(level) {
  if (level < 2) return [];
  const z = outermost(all.filter((t) => t.mat === GROUPS.blades), -1), out = [], stops = level === 2 ? [0, 0.4, 0.66, 0.8] : [0, 0.72], on = (x, y) => { let best = null; for (const d of [0, 0.006, -0.006, 0.011, -0.011]) for (const e of [0, -0.008]) { const q = z(x + e, y + d); if (q !== null && (best === null || q < best)) best = q; } return best; };
  for (const b of level === 2 ? BLADES : BLADES.filter((_, i) => i % 2 === 1)) {
    const [, , , from, to] = b, list = [from, ...[...stops, ...(level === 2 ? [(0.8 + to) / 2] : []), to].filter((x) => x > from + 0.05 && x <= to)].map((x) => ({ x, y: heightOf(b, x), h: x === to ? 0.005 : level === 2 ? 0.0128 : 0.017, z: on(x, heightOf(b, x)) })); list.forEach((q, i) => { q.z ??= (list[i - 1] ?? list[i + 1]).z; });
    // (Their faces look a little more to the rear than they are: as bright as the sky over them the thin things would be white.)
    for (let i = 0; i + 1 < list.length; i++) { const [a, c] = [list[i], list[i + 1]], n = Math.max(0, (c.z - a.z) / (c.x - a.x)), side = (k) => [[a.x, a.y + k * a.h, a.z + 0.014], [c.x, c.y + k * c.h, c.z + 0.014], [c.x, c.y, c.z], [a.x, a.y, a.z]]; out.push(...face(side(1), [n, 0.3, -1], MAT.paint), ...face(side(-1), [n, -0.4, -1], MAT.paint)); }
  }
  // The dark right behind them, round the corner to the wheel.
  const xs = level === 2 ? [0, 0.4, 0.66, 0.8, 0.88, 0.925] : [0, 0.66, 0.925], [first, fourth] = [BLADES[1], BLADES[4]].map((b) => xs.map((x) => on(x, heightOf(b, x)) ?? -1.9)), rows = [0.785, 0.47];
  out.push(...sheet(xs.length, 1, (u, v) => { const i = Math.round(u * xs.length), y = rows[Math.round(v)]; if (i === xs.length) return [0.935, y, -1.74]; const k = (heightOf(BLADES[1], xs[i]) - y) / (heightOf(BLADES[1], xs[i]) - heightOf(BLADES[4], xs[i])); return [xs[i], y, first[i] + (fourth[i] - first[i]) * k + (xs[i] < 0.85 ? 0.03 : 0.055)]; }, (u) => [u, 0, -1], L.hole));
  return out;
}
/** On the simple levels the inner walls of the wheel arches are gone: past the wheels one saw the sky. */
const wells = (level) => (level === 1 || level === 2 ? [...sheet(2, 1, (u, v) => [0.62, 0.3 + 0.53 * v, -0.98 - 1.02 * u], [1, 0, 0], L.hole), ...sheet(2, 1, (u, v) => [0.54, 0.2 + 0.48 * v, 0.78 + 0.88 * u], [1, 0, 0], L.hole)] : []);
/**
 * The fins under the rear, three to each side, on Low flat plates (as splinters they end in spikes): where each runs, seen from above, and how low it goes. The floor they hang
 * from stays whole: what hangs lower than `floorAt` is pushed up into it.
 */
const FINS = [[[0.255, -1.79, 0.13], [0.27, -1.9, 0.109], [0.29, -2.05, 0.127], [0.318, -2.2, 0.258]], [[0.392, -1.79, 0.125], [0.41, -1.9, 0.109], [0.446, -2.05, 0.127], [0.466, -2.2, 0.258]], [[0.606, -1.87, 0.118], [0.626, -1.96, 0.134], [0.644, -2.06, 0.205]]];
const FLOOR = [[-1.6, 0.13], [-1.72, 0.14], [-1.8, 0.147], [-1.88, 0.161], [-1.95, 0.175], [-2, 0.185], [-2.04, 0.195], [-2.08, 0.208], [-2.15, 0.232], [-2.22, 0.266], [-2.26, 0.285]];
const floorAt = (z) => { const k = Math.max(0, FLOOR.findIndex((f, i) => i + 1 === FLOOR.length - 1 || z > FLOOR[i + 1][0])), [[a, p], [b, q]] = [FLOOR[k], FLOOR[k + 1]]; return p + (q - p) * Math.min(1, Math.max(0, (z - a) / (b - a))); };
const noFins = (list) => list.flatMap((t) => {
  if (t.mat !== GROUPS.diffuser || !t.v.some(([x, y, z]) => z < -1.6 && z > -2.26 && y < floorAt(z))) return [t];
  const v = t.v.map(([x, y, z]) => (z < -1.6 && z > -2.26 ? [x, Math.max(y, floorAt(z)), z] : [x, y, z])), [e, g] = [1, 2].map((k) => v[k].map((q, j) => q - v[0][j])), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], long = Math.hypot(...n);
  return long < 1e-9 || (n[1] > 0 && t.v.every(([, y, z]) => y < floorAt(z))) ? [] : [{ mat: t.mat, v, n: v.map(() => n.map((q) => q / long)) }];
});
const fins = (level) => (level !== 2 ? [] : FINS.flatMap((f) => {
  const out = [], at = ([x, z, y], s, up) => [x + s * (up ? 0.011 : 0.006), up ? Math.max(y + 0.002, floorAt(z) + (z < -2.1 ? 0 : 0.035)) : y, z];
  for (let k = 0; k + 1 < f.length; k++) { const [a, b] = [f[k], f[k + 1]]; for (const s of [1, -1]) out.push(...face([at(a, s, 0), at(a, s, 1), at(b, s, 1), at(b, s, 0)], [s, 0, 0], L.carbon)); out.push(...face([at(a, 1, 0), at(b, 1, 0), at(b, -1, 0), at(a, -1, 0)], [0, -1, k ? -0.6 : 0.2], L.carbon)); }
  const end = f.at(-1); out.push(...face([at(end, 1, 0), at(end, 1, 1), at(end, -1, 1), at(end, -1, 0)], [0, 0, -1], L.carbon));
  return [...out, ...out.map(other)];
}));
/** Paint right under the joint of bonnet and nose, on Low: there it is wide in some places and closed in others, and looks like two strokes of a pen. */
function seam(level) {
  if (level !== 2) return [];
  const [a, b] = ['bonnet', 'nose'].map((k) => all.filter((t) => t.mat === GROUPS[k])), row = Array.from({ length: 13 }, (_, i) => { const x = 0.56 * (i / 6 - 1); let z = 1.7; while (z < 2.25 && !(over(b, x, z) > 0.4 && !over(a, x, z + 0.004))) z += 0.004; return z < 2.25 && over(a, x, z - 0.02) && over(b, x, z + 0.02) ? [x, z] : null; }).filter(Boolean); if (row.length < 3) return [];
  return sheet(row.length - 1, 1, (u, v) => { const [x, z] = row[Math.round(u * (row.length - 1))], at = z + (v ? 0.02 : -0.02); return [x, over(v ? b : a, x, at) - 0.002, at]; }, [0, 1, 0], MAT.paint);
}
/** Paint a little behind the paint of the doors on Medium and Low: where three pieces meet there are holes as fine as a needle, and one saw the dark room through them. */
const DOOR = [[[0.4, 0.435, 0.47], [-0.24, -0.18, -0.12, -0.06], [[0.842, 0.85, 0.856, 0.861], [0.849, 0.856, 0.872, 0.892], [0.859, 0.88, 0.907, 0.94]]], [[0.42, 0.53], [0.5, 0.66, 0.82], [[0.982, 0.984, 0.984], [0.99, 0.992, 0.994]]]];
const lined = (level) => (level !== 1 && level !== 2 ? [] : DOOR.flatMap(([ys, zs, xs]) => sheet(zs.length - 1, ys.length - 1, (u, v) => { const i = Math.round(u * (zs.length - 1)), k = Math.round(v * (ys.length - 1)); return [xs[k][i] - 0.012, ys[k], zs[i]]; }, [1, 0, 0], MAT.paint)));
/** The red strips low at the rear on Low, a little further out: with so few triangles the bumper covers half of them. */
const reds = (level) => { if (level !== 2) return []; const line = [[0.578, -2.192], [0.65, -2.164], [0.73, -2.124], [0.805, -2.066]]; return sheet(3, 1, (u, v) => { const [x, z] = line[Math.round(u * 3)]; return [x, 0.4035 + 0.017 * v, z - 0.008]; }, [0.4, 0, -1], L.reflect); };
/** The dark band the line of light at the rear lies in, from wheel to wheel. */
function tail(level) {
  if (level < 2) return [];
  const line = [[0, -2.235], [0.42, -2.225], [0.58, -2.19], [0.7, -2.13], [0.8, -2.055], [0.88, -1.94], [0.93, -1.72]], at = (l, u) => { const k = Math.min(l.length - 2, Math.floor(u * (l.length - 1))), t = u * (l.length - 1) - k; return l[k].map((v, j) => v + (l[k + 1][j] - v) * t); }, out = [];
  out.push(...sheet(level === 2 ? 6 : 3, 1, (u, v) => { const [x, z] = at(line, u); return [x, 0.765 + 0.08 * v, z + 0.012]; }, (u) => [u, 0, -1], L.gloss));
  return out;
}

// ------------------------------------------------------------------ the levels

/** A rest of the model's own back wall: it would stick through the shoulders of the small seats. */
const TUB = ([x, y, z]) => Math.abs(x) < 0.56 && y > 0.7 && y < 0.82 && z < -0.75 && z > -0.99;
let all = [], room = [], rims = [], frames = [], panes = []; const outside = {}, within = {};
/** A level out of `list` (refine.mjs, made), with the sky each point sees past `block.of`; the panels get their materials back. */
function lit(list, shares, level, o, block, slack) {
  // (The lip of the splitter is a few large flat pieces on the simple levels: lacquered they flash like chrome.
  // And the edge of the arches lies a little under the paint there, or it comes through in flakes.)
  const m = made(list, shares, level, o); if (level > 1) m.mat.forEach((k, i) => { if (k === GROUPS.arch) m.p[i * 3] -= Math.sign(m.p[i * 3]) * 0.006; });
  // (And of the model's wiper again nothing looks at whoever sits here: with fewer triangles some turn round.)
  if (m.mat.includes(GROUPS.wiper)) { const at = (k) => [m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]], left = []; for (let i = 0; i < m.i.length; i += 3) { const k = [m.i[i], m.i[i + 1], m.i[i + 2]]; if (m.mat[k[0]] !== GROUPS.wiper || !EYES.some((e) => shows({ v: k.map(at) }, e))) left.push(...k); } m.i = Uint32Array.from(left); }
  m.mat = m.mat.map((k) => (level > 1 && k === GROUPS.splitter ? L.clad : final(k)));
  const s = { ...m, ao: openness(m, [block.of], undefined, slack) }; return level ? fewer(s, EDGE[level]) : s;
}
/** Triangles for each panel on High, Medium, Low and from far away. */
const G = GROUPS, PANELS = {
  bonnet: [2000, 350, 190, 40], wings: [3200, 920, 560, 170], bumper: [3000, 780, 480, 110], nose: [800, 240, 130, 30], lids: [320, 110, 80, 20], door: [2700, 730, 380, 100], side: [1400, 410, 260, 60], rear: [2500, 710, 380, 130], spoiler: [450, 130, 50, 16], hoop: [450, 160, 90, 24], blades: [2500, 740, 0, 0],
  diffuser: [4200, 1560, 640, 90], sill: [1900, 720, 280, 70], splitter: [800, 320, 170, 40], brow: [600, 310, 150, 30], deck: [1600, 670, 300, 60], cap: [140, 0, 0, 0], arch: [800, 390, 260, 20], fin: [600, 310, 120, 24], scoop: [280, 160, 110, 16], mirrors: [1100, 260, 0, 0], shelf: [250, 90, 0, 0], roof: [500, 170, 80, 30],
  lampBlack: [1900, 670, 220, 40], strip: [260, 100, 40, 12], tailBlack: [900, 390, 0, 0], stalks: [3000, 460, 0, 0], cowl: [420, 180, 80, 24], cowlSides: [500, 200, 60, 0], wiper: [700, 240, 60, 0], frames: [500, 190, 90, 24], ribs: [500, 200, 60, 0], rest: [1900, 420, 110, 0], mouth: [200, 70, 36, 14], behind: [300, 140, 110, 24], arches: [1100, 390, 140, 0], vents: [300, 110, 50, 0],
};
const DARK = new Set(['wiper', 'frames', 'ribs', 'rest', 'mouth', 'behind', 'arches', 'vents']);
// (The panel at the foot of the windscreen by its shape on High, too: at its edge the model's normals look down to the glass, and over a few big triangles that was a pale zigzag of sky.)
const SHARES = [
  ...Object.entries(PANELS).map(([k, counts]) => { const paint = FINAL.get(G[k]) === MAT.paint; return { mats: [G[k]], counts, errors: paint ? [0.0012, 0.003, 0.006, 0.03] : [0.0015, 0.004, 0.008, 0.04], small: paint ? [0, 0, 0, 0.1] : [0, 0.02, 0.08, 0.3], soft: paint ? 0.6 : 0.3, dull: DARK.has(k) || k === 'cowl' }; }),
  { mats: null, counts: [3800, 1050, 420, 110], errors: [0.001, 0.003, 0.006, 0.02] },
];
const body = (level) => { outside.of ??= simplify(weld(all), 45000); return lit(level < 2 ? all : (outside.plain ??= noFins(all.filter((t) => !mirrorParts(t)))), SHARES, level, { what: 'body', extra: [...engine(level), ...net(level), ...lamps(level), ...[...blades(level), ...tail(level), ...wells(level), ...reds(level), ...lined(level)].flatMap((t) => [t, other(t)]), ...holder(), ...scoops(), ...mirrors(level), ...lens(level), ...lid(level), ...fins(level), ...seam(level), ...(level < 3 ? [...joints(), ...under()] : [])] }, outside); };
/**
 * The middle of a wheel, put in when nothing is made simpler any more (else it is a ragged hole): the smooth cap where the sign was, on Medium and Low the ground of the five holes
 * for the bolts and on Low the bolts; the ring the brakes grip, with its holes on High; and a lip in the grey of the rim before the bright one that every wheel gets (tyres.ts).
 */
function hub(level) {
  if (level > 2) return [];
  const [X, Y, Z] = WHEEL.at, packed = new THREE.Matrix4().makeScale(0.6 / WHEEL.width, 1 / WHEEL.radius, 1 / WHEEL.radius), out = [], turned = (l, round, mat, y = 0, z = 0) => out.push(...solid(new THREE.LatheGeometry(l.map(([r, x]) => new THREE.Vector2(r, x - X)).reverse(), round), mat, /* (it looks outward when its line runs from the rim to the middle) */ packed.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, z)).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2))));
  const round = [32, 20, 10][level]; turned([[0.0222, 0.9425], [0.0262, 0.9405], [0.0285, 0.932]], round, L.line); turned([[0, 0.9455], [0.011, 0.945], [0.0185, 0.9435], [0.0222, 0.9415]], round, L.gloss);
  turned([[0.116, 0.8645], [0.198, 0.8645]], [48, 32, 18][level], L.steel); if (level < 2) turned([[0.2645, 0.967], [0.2715, 0.9774], [0.2812, 0.9778], [0.2848, 0.967]], [64, 40][level], L.disc); // (before the bright lip every wheel gets, tyres.ts, well: from behind it flashed white)
  for (let i = 0; i < 5; i++) { const a = i * 0.4 * Math.PI, y = Math.sin(a) * 0.0565, z = Math.cos(a) * 0.0565; if (level) turned([[0, level === 2 ? 0.9505 : 0.925], [level === 2 ? 0.0165 : 0.0195, level === 2 ? 0.9505 : 0.925]], level === 2 ? 8 : 10, L.hole, y, z); if (level === 2) turned([[0, 0.9535], [0.0095, 0.953]], 6, L.bolt, y, z); }
  // The brake's red clamp, behind the axle: an arc with bevelled edges (with so few triangles the real one is a shred).
  if (level) { const n = level === 1 ? 10 : 6, at = (i, k) => { const u = i / n, a = (122 + 108 * u) * Math.PI / 180, thin = 1 - 0.25 * (2 * u - 1) ** 4, [r, x] = [[0.17 - 0.046 * thin, 0.9], [0.17 - 0.036 * thin, 0.926], [0.17 + 0.046 * thin, 0.926], [0.17 + 0.055 * thin, 0.9]][k]; return [(x - X) * 0.6 / WHEEL.width, Math.sin(a) * r / WHEEL.radius, Math.cos(a) * r / WHEEL.radius]; };
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = (122 + 108 * (i + 0.5) / n) * Math.PI / 180, way = [-0.8, 0, 0.8][k]; out.push(...face([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], [k === 1 ? 1 : 0.6, Math.sin(a) * way, Math.cos(a) * way], MAT.caliper)); }
    for (const [i, d] of [[0, 1], [n, -1]]) { const a = (122 + 108 * i / n) * Math.PI / 180; out.push(...face([at(i, 0), at(i, 1), at(i, 2), at(i, 3)], [0.3, -Math.cos(a) * d, Math.sin(a) * d], MAT.caliper)); } }
  // (Small dark dots in rows that run a little round.)
  if (!level) for (let i = 0; i < 24; i++) for (let k = 0; k < 4; k++) { const r = 0.129 + k * 0.0185, a = (i + k * 0.27) / 24 * Math.PI * 2; turned([[0, 0.8652], [0.0032, 0.8652]], 5, L.hole, Math.sin(a) * r, Math.cos(a) * r); }
  return out;
}
/** The wheel on the simple levels: only what looks outward, each kind by itself. */
const wheel = (level) => wheelLevel(rims, WHEEL, level === 1 ? [[[L.alloy], 840, 0.2], [[L.line], 120, 0], [[L.bolt], 190, 0.3], [[L.disc], 70, 0.3]] : level === 2 ? [[[L.alloy], 270, 0.35], [[L.line], 40, 0], [[L.disc], 20, 0.5]] : [[[L.alloy], 44, 0.6]], level < 3 ? hub(level) : farBand(MAT.rubber));
/** The five pieces of the display (src/render/cars/ferrari.ts, SCREENS): how far beside the middle of the steering wheel, height, z, size, turned to the left. */
const DISPLAYS = [[0, 0.7543, 0.7683, 0.0905, 0.1263, 0], [0.0803, 0.7446, 0.7633, 0.0704, 0.1065, 0.071], [-0.0803, 0.7446, 0.7633, 0.0704, 0.1065, -0.071], [0.1505, 0.7246, 0.7513, 0.072, 0.066, 0.21], [-0.1505, 0.7246, 0.7513, 0.072, 0.066, -0.21]];
/** The same for the inside: the dash first (on Low the driver looks at it all the time), then doors, seats, and what lies by the feet. On the simple levels the seats in front are ours. */
const OURS = new Set([G.seatHide, G.seatQuilt, G.seatSeam, G.seatShell, L.belt]), ROOM = [
  { mats: [L.red], where: ([x, y, z]) => x > 0.06 && x < 0.6 && y > 0.66 && z > 0.56, counts: [2900, 1000, 500, 40], errors: [0.0006, 0.0012, 0.002, 0.03] },
  { mats: [L.red], where: ([, , z]) => z > 0.3, counts: [3600, 1300, 500, 90], errors: [0.0007, 0.0014, 0.003, 0.07] },
  { mats: [L.weave, L.gloss, L.hard, L.dark, L.silver, L.suede], where: ([x, y, z]) => z > 0.28 && y > 0.55 && y < 0.92 && Math.abs(x) < 0.66, counts: [9500, 3800, 1450, 140], errors: [0.0008, 0.0014, 0.003, 0.03], small: [0, 0.008, 0.03, 0.25] },
  { mats: [G.seatHide, G.seatQuilt, G.seatSeam, G.seatShell], counts: [10000, 3300, 0, 0], errors: [0.0008, 0.0022, 0, 0] },
  { mats: [G.between, G.betweenShell, L.belt], counts: [1700, 800, 170, 40], errors: [0.001, 0.0025, 0.006, 0.03] },
  { mats: null, where: ([x, y, z]) => Math.abs(x) > 0.4 && y > 0.79 && z > 0.2, counts: [1900, 800, 300, 50], errors: [0.0008, 0.0014, 0.003, 0.02], small: [0, 0.01, 0.05, 0.3] },
  { mats: null, where: ([x, y, z]) => Math.abs(x) > 0.48 && y > 0.3 && z > -0.42 && z < 0.95, counts: [7600, 2900, 900, 130], errors: [0.0009, 0.002, 0.005, 0.03], small: [0, 0.012, 0.06, 0.4] },
  { mats: [L.suede], counts: [900, 500, 260, 130], errors: [0.002, 0.004, 0.01, 0.04], small: [0, 0.02, 0.15, 0.4], dull: true },
  { mats: null, counts: [6500, 1850, 400, 70], errors: [0.001, 0.0025, 0.008, 0.04], small: [0, 0.014, 0.09, 0.4] },
];
/** The trim behind the windows of the doors is flat pieces on the simple levels, and carbon among them shone like a hole with the sky in it: cloth there. */
const cloth = (t) => (t.mat === L.weave && t.v.every(([x, y, z]) => Math.abs(x) > 0.49 && Math.abs(x) < 0.68 && y > 0.6 && y < 0.97 && z < -0.24 && z > -0.34) ? { ...t, mat: L.suede } : t);
function cabin(level) {
  within.of ??= simplify(weld([...room, ...seats(2)]), 16000);
  const m = lit(level < 2 ? room.filter((t) => level === 1 || post(0)(t)) : room.filter((t) => !OURS.has(t.mat) && post(level)(t)).map(cloth), ROOM, level, { what: 'inside', extra: [...seats(level), ...(level < 3 ? walls(level) : [true, false].flatMap((away) => before(away, [0, 2, 4, 6, 9].map((i) => BEFORE[i]))))] }, within, 0.02); if (level < 2) return and(m, letters[level].cabin);
  // (All moves in a little, but for the walls behind the doors. Those look like the panels before them here: with so few triangles there are holes in the panels.)
  const p = m.p.slice(); inward(m, 0.5, 1.0); m.mat.forEach((k, i) => { if (k === L.suede && Math.abs(p[i * 3]) > 0.735) { m.p[i * 3] = p[i * 3]; m.mat[i] = L.weave; m.ao[i] = Math.max(m.ao[i], 0.6); } });
  // (And nothing of what is round the displays lies before them.)
  for (const [off, y, z, wide, high, turn] of DISPLAYS) {
    const n = [-Math.cos(0.165) * Math.sin(turn), Math.sin(0.165), -Math.cos(0.165) * Math.cos(turn)], at = [RIM.at[0] + off, y, z];
    for (let i = 0; i < m.p.length; i += 3) { const d = [0, 1, 2].map((k) => m.p[i + k] - at[k]), out = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (Math.abs(d[0]) < wide / 2 + 0.02 && Math.abs(d[1]) < high / 2 + 0.02 && out > -0.004 && out < 0.015) for (let k = 0; k < 3; k++) m.p[i + k] -= n[k] * (out + 0.004); }
  }
  return m;
}
/** Roof, header and pillars: the header by itself, or it falls to pieces on Low. */
const FRAMES = [
  { mats: [L.suede], where: ([, , z]) => z > 0.2, counts: [2300, 1100, 360, 60], errors: [0.0008, 0.002, 0.004, 0.03] },
  { mats: [L.suede], counts: [560, 420, 190, 70], errors: [0.001, 0.002, 0.005, 0.03] },
  { mats: [L.hard], where: ([, y, z]) => z > 0.2 || y > 0.9, counts: [2700, 1000, 560, 60], errors: [0.0008, 0.002, 0.003, 0.03], small: [0, 0.01, 0.03, 0.6], dull: true },
  { mats: null, counts: [900, 300, 80, 20], errors: [0.0008, 0.002, 0.005, 0.03], small: [0, 0.01, 0.12, 0.6], dull: true },
];
/** The frame without what hangs behind the windscreen by itself: the mirror of the model (as wide as its glass, so that no border showed) and the box of a camera beside it, a big lump from the seat. */
function loose(list) {
  const ids = new Map(), up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, id = (p, m) => { const k = `${m} ${p.map((v) => Math.round(v * 3000)).join()}`; let i = ids.get(k); if (i === undefined) { ids.set(k, (i = up.length)); up.push(i); } return i; };
  const at = list.map((t) => { const i = t.v.map((p) => id(p, t.mat)); up[root(i[1])] = root(i[0]); up[root(i[2])] = root(i[0]); return i[0]; }), free = new Map();
  list.forEach((t, i) => { const r = root(at[i]); free.set(r, (free.get(r) ?? true) && t.mat === L.hard && t.v.every(([x, y, z]) => Math.abs(x) < 0.15 && y < 1.095 && z > 0.295)); });
  return list.filter((_, i) => !free.get(root(at[i])));
}
/** The middle mirror: a thin housing with soft edges round its glass (src/render/cars/ferrari.ts, mirror: it leans the same way), and the arm it hangs on. */
function mirror(level) {
  const n = [36, 24, 14, 6][level], c = Math.cos(-0.069), s = Math.sin(-0.069), to = ([a, b, d]) => [a, 1.0234 + b * c - d * s, 0.3085 + b * s + d * c], back = [ring(n, 0.1262, 0.0322, -0.003, 0.42), ring(n, 0.1312, 0.0372, -0.0025, 0.42), ring(n, 0.1325, 0.0385, 0.004, 0.42), ring(n, 0.128, 0.034, 0.017, 0.46), ring(n, 0.108, 0.02, 0.026, 0.5)];
  const out = [...skins(level < 3 ? back : [back[1], back[3]], to, L.hard, 0.006), ...face(back.at(level < 3 ? -1 : 3).map(to), [0, 0, 1], L.hard), ...face(ring(n, 0.127, 0.033, 0.0012, 0.42).map(to), [0, 0, -1], L.hole)];
  if (level < 3) out.push(...solid(new THREE.BoxGeometry(0.03, 0.016, 0.085), L.hard, new THREE.Matrix4().makeRotationX(-0.62).setPosition(0, 1.052, 0.362)), ...solid(new THREE.BoxGeometry(0.052, 0.012, 0.05), L.hard, new THREE.Matrix4().makeRotationX(0.33).setPosition(0, 1.078, 0.395)));
  return out;
}
/**
 * What of the glass each pillar beside the front seats hides, seen from both of them, height by height: where the strip behind it runs, [x, z] each. The one between the small
 * window and the door, and the one of the windscreen, round the corner between the two panes. Over them they are one.
 */
const POST = [[0.772, [0.7, 0.36], [0.7, 0.415]], [0.796, [0.69, 0.352], [0.688, 0.412]], [0.81, [0.685, 0.34], [0.69, 0.403]], [0.83, [0.676, 0.331], [0.682, 0.396]], [0.85, [0.667, 0.324], [0.672, 0.392]], [0.87, [0.658, 0.319], [0.663, 0.384]], [0.89, [0.647, 0.314], [0.652, 0.381]], [0.91, [0.635, 0.306], [0.64, 0.377]], [0.93, [0.623, 0.303], [0.628, 0.371]], [0.95, [0.61, 0.297], [0.612, 0.367]]];
const PILLAR = [[0.796, [0.652, 0.664], [0.635, 0.708], [0.574, 0.811]], [0.81, [0.648, 0.645], [0.63, 0.688], [0.603, 0.735]], [0.83, [0.64, 0.625], [0.623, 0.66], [0.603, 0.695]], [0.85, [0.632, 0.601], [0.616, 0.632], [0.597, 0.664]], [0.87, [0.626, 0.573], [0.609, 0.603], [0.592, 0.629]], [0.89, [0.622, 0.533], [0.602, 0.574], [0.585, 0.597]], [0.91, [0.616, 0.5], [0.595, 0.54], [0.577, 0.566]], [0.93, [0.609, 0.464], [0.588, 0.507], [0.571, 0.53]], [0.95, [0.6, 0.43], [0.577, 0.477], [0.561, 0.498]]];
const HEAD = [[0.95, [0.61, 0.297], [0.608, 0.375], [0.577, 0.477], [0.561, 0.498]], [0.97, [0.596, 0.291], [0.6, 0.36], [0.567, 0.441], [0.552, 0.461]], [0.99, [0.581, 0.285], [0.578, 0.34], [0.558, 0.404], [0.524, 0.443]], [1.01, [0.566, 0.276], [0.556, 0.335], [0.547, 0.363], [0.498, 0.418]]];
const pillars = () => [POST, PILLAR, HEAD].flatMap((rows) => { const nu = rows[0].length - 2, nv = rows.length - 1, l = sheet(nu, nv, (u, v) => { const r = rows[Math.round(v * nv)], [x, z] = r[1 + Math.round(u * nu)]; return [x - 0.007, r[0], z - 0.004]; }, [-0.7, 0, -0.7], L.hard); return [...l, ...l.map(other)]; });
/** On the simple levels the pillar behind the small window, and more so the place where it meets the header, is all splinters: they go (`post`), and a plain strip takes their place, as wide as it was for the eyes of whoever sits there; at its foot it stands before the edge of the glass. */
const BEFORE = [[0.735, [0.712, 0.36], [0.714, 0.45]], [0.768, [0.7, 0.355], [0.7, 0.438]], [0.8, [0.689, 0.346], [0.688, 0.422]], [0.85, [0.669, 0.321], [0.672, 0.394]], [0.9, [0.643, 0.307], [0.646, 0.381]], [0.95, [0.612, 0.294], [0.612, 0.369]], [0.98, [0.589, 0.285], [0.588, 0.352]], [1.005, [0.57, 0.274], [0.553, 0.338]], [1.022, [0.554, 0.266], [0.52, 0.302]], [1.036, [0.536, 0.258], [0.5, 0.278]]];
const POSTS = ([x, y, z]) => Math.abs(x) > 0.49 && Math.abs(x) < 0.72 && y > 0.752 && y < 1.05 && z > 0.235 && z < (y < 0.93 ? 0.47 : y < 1 ? 0.47 - (y - 0.93) * 1.6 : 0.343 - (y - 1) * 0.8);
const LATCH = ([x, y, z]) => Math.abs(x) > 0.43 && Math.abs(x) < 0.545 && y > 0.995 && y < 1.08 && z > 0.234 && z < 0.326; // (what held the roof: a hundred grains)
const post = (level) => (t) => !((level > 0 && t.v.every(POSTS)) || t.v.every(LATCH));
/** (`away`: where the pillar is, for the people outside. On Low they see the inside of the simplest level.) */
const before = (away = false, rows = BEFORE) => { const e = [0.315, 0.95, 0], l = sheet(1, rows.length - 1, (u, v) => { const [y, ...ends] = rows[Math.round(v * (rows.length - 1))], [x, z] = ends[Math.round(u)], near = away ? 0.985 : y > 0.98 ? 0.945 : y > 0.88 ? 0.955 : y < 0.81 ? 0.9 : 0.94; return [x, y, z].map((q, k) => e[k] + (q - e[k]) * near); }, away ? [0.6, 0, 0.7] : [-0.6, 0, -0.7], L.hard); return [...l, ...l.map(other)]; };
/** The pieces of the frame do not meet everywhere: dark strips right under the skin where the header meets the roof and the front pillars, and behind the pillars. */
function strips(level) {
  const over = overhead([...all.filter((t) => [MAT.paint, L.carbon, L.roof, L.clad, L.gloss].includes(final(t.mat))), ...panes], 0.75), high = (x, z) => Math.max(...[[0, 0], [0.01, 0], [-0.01, 0], [0, 0.012], [0, -0.012]].map(([a, b]) => over(x + a, z + b))), out = [];
  out.push(...sheet(10, 2, (u, v) => { const x = 0.44 * (2 * u - 1), z = 0.06 + 0.24 * v; return [x, high(x, z) - 0.006, z]; }, [0, -1, 0], L.hard));
  const xs = [0.42, 0.46, 0.5, 0.535, 0.565]; if (level < 3) out.push(...pillars()); if (level < 3) out.push(...before(false, level ? BEFORE : BEFORE.slice(6))); // (on High only its head)
  // (And under the joint of lining and header.)
  if (level < 3) for (const s of [1, -1]) out.push(...sheet(4, 1, (u, v) => { const x = 0.33 + 0.205 * u, z = 0.232 + 0.056 * v; return [s * x, high(x, z) - 0.026, z]; }, [0, -1, 0], L.hard));
  for (const s of [1, -1]) {
    out.push(...sheet(4, 4, (u, v) => { const i = Math.round(u * 4), x = xs[i], z0 = [0.12, 0.12, 0.12, 0.15, 0.235][i], z = z0 + (0.33 + (x - 0.42) * 0.62 - z0) * v; return [s * x, high(x, z) - 0.007, z]; }, [0, -1, 0], L.hard));
  }
  return out;
}
function shell(level) {
  const m = made(frames.filter(post(level)), FRAMES, level, { what: 'roof' }); m.mat = m.mat.map(final);
  const s = { ...m, ao: m.mat.map(() => 1) }, f = and(level ? fewer(s, EDGE[level]) : s, strips(level), 0.6);
  return and(level < 2 ? f : inward(f, 0.46, 1.02, 0.008), mirror(level), 0.7);
}

// ---- the steering wheel, in its own space (bakeCar.mjs: its middle, facing -Z, 1 = its radius).
const toRim = (t) => { const c = Math.cos(RIM.tilt), s = Math.sin(RIM.tilt), back = ([x, y, z]) => [x, y * c + z * s, -y * s + z * c]; return { mat: t.mat, v: t.v.map((p) => back(p.map((x, k) => (x - RIM.at[k]) / RIM.radius))), n: t.n.map(back) }; };
/** In its middle a smooth cap in a thin bright ring, where the sign was. */
function boss(level) {
  const round = [32, 20, 12, 6][level], to = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, -0.008 / RIM.radius, (level === 2 ? -0.0172 : -0.0165) / RIM.radius), k = 1 / RIM.radius, turnedShape = (l, mat) => solid(new THREE.LatheGeometry(l.map(([a, b]) => new THREE.Vector2(a * k, b * k)).reverse(), round), mat, to);
  return [...turnedShape([[0, 0.0045], [0.012, 0.0042], [0.0205, 0.0028], [0.0242, 0.001]], L.gloss), ...Array.from({ length: round }, (_, i) => { const at = (r, j) => { const a = j / round * Math.PI * 2; return [Math.cos(a) * r * k, (Math.sin(a) * r - 0.008) * k, (level === 2 ? -0.0205 : -0.0198) * k]; }; return face([at(0.0246, i), at(0.0282, i), at(0.0282, i + 1), at(0.0246, i + 1)], [0, 0, -1], L.silver); }).flat()];
}
/** The lights along the top of its rim that tell when to change up, blue to red, off: at every level put in when nothing is made simpler any more. The game lights them (src/render/cars/ferrari.ts, revLights: the same places). */
function lights(level) {
  const k = 1 / RIM.radius, half = level === 2 ? [0.0024, 0.0018] : [0.0027, 0.002], out = [];
  // (On Medium the hollow they lie in is flakes: a plain strip before it, bent as the rim is.)
  if (level === 1) out.push(...sheet(8, 1, (u, v) => { const i = 7.6 * (2 * u - 1), wide = 0.0066 * (1 - (2 * u - 1) ** 4 * 0.75); return [i * 0.0104 * k, (LIGHTS.y - 0.0012 - 0.00012 * i * i + wide * (2 * v - 1)) * k, (LIGHTS.z + 0.0009 + 0.0022 * (2 * u - 1) ** 2) * k]; }, [0, 0, -1], L.hard));
  [L.blue, L.blue, L.green, L.green, L.yellow, L.yellow, L.ember, L.ember, L.ember].forEach((mat, i) => { const x = (4 - i) * 0.0104, y = LIGHTS.y - 0.00012 * (i - 4) ** 2, c = ring(level === 2 ? 4 : level ? 6 : 10, ...(level === 2 ? half.map((v) => v * 1.3) : half), 0, 1); out.push(...face(c.map(([a, b]) => [(x + a) * k, (y + b) * k, LIGHTS.z * k]), [0, 0, -1], mat)); });
  return out;
}
/** Where they are, from the middle of the wheel (metres; - is toward the driver). */
const LIGHTS = { y: 0.1515, z: -0.0245 };
/** The whole wheel for Low: a rim flat below, its middle, a spoke to each side and one down, the red switch. */
function plainWheel(level) {
  const R = RIM.radius, k = 1 / R, out = [], points = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2, x = Math.cos(a) * 0.178, y = Math.max(-0.148, Math.sin(a) * 0.17); return new THREE.Vector3(x * (y < -0.1 ? 0.94 : 1) * k, y * k, 0); });
  out.push(...solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, 'centripetal'), level === 2 ? 34 : 12, 0.0155 * k, level === 2 ? 6 : 3, true), L.suede)); if (level > 2) return out;
  const plate = (l, z, deep, mat) => { const at = l.map(([x, y]) => [x * k, y * k, z * k]); out.push(...face(at, [0, 0, -1], mat)); at.forEach((a, i) => { const b = at[(i + 1) % at.length], n = [b[1] - a[1], a[0] - b[0], 0]; out.push(...face([a, b, [b[0], b[1], b[2] + deep * k], [a[0], a[1], a[2] + deep * k]], n, mat)); }); };
  plate([[-0.062, -0.075], [0.062, -0.075], [0.1, -0.03], [0.104, 0.024], [0.072, 0.058], [-0.072, 0.058], [-0.104, 0.024], [-0.1, -0.03]].reverse(), -0.0165, 0.045, L.hard);
  for (const s of [1, -1]) plate([[s * 0.095, -0.03], [s * 0.166, -0.022], [s * 0.168, 0.026], [s * 0.098, 0.022]], -0.006, 0.014, L.gloss);
  plate([[-0.02, -0.146], [0.02, -0.146], [0.024, -0.072], [-0.024, -0.072]], -0.004, 0.01, L.silver);
  plate([[-0.056, 0.146], [0.056, 0.146], [0.05, 0.166], [-0.05, 0.166]], LIGHTS.z + 0.0008, 0.014, L.hard); // (what the lights are in)
  plate([[0.052, -0.062], [0.068, -0.056], [0.064, -0.036], [0.052, -0.04]], -0.026, 0.012, L.key);
  return out;
}
const rimLight = (tris) => { const w = weld(tris); return { ...w, ao: openness(w, [w], undefined, 0.05).map((x) => 0.4 + 0.6 * x) }; };
const steer = (level, tool) => (level < 2 ? and(and(tool, [...boss(level), ...lights(level)]), letters[level].steering) : rimLight([...plainWheel(level), ...(level === 2 ? [...boss(2), ...lights(2)] : [])]));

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
