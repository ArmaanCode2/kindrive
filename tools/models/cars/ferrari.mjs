// What is special about the Ferrari when it is made from its model (bakeCar.mjs): 2,208,000 triangles in 524 parts, of which more than half are an engine, a boot and
// an underbody nobody sees, and two seats where the game needs four.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { openness, simplify, weld } from '../mesh.mjs';
import { and, EDGE, face, faces, farBand, fewer, flatten, flipped, hidden, inward, made, other, outermost, piecesIn, plain, probe, sheet, simpler, smooth, solid, thin, wheelLevel, withOwn, written } from '../refine.mjs';

const PLACE = { scale: 1, back: false, x: 0, y: -0.007, z: 0.121 }, RIM = { at: [0.3258, 0.7301, 0.3572], tilt: 0.29, radius: 0.178 };
const WHEEL = { at: [0.845, 0.344, 1.196], radius: 0.344, width: 0.269 }, REAR = [0.851, 0.362, -1.451];
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  // Outside: lacquered carbon, the black glass of the roof, dull black plastic, what is behind gaps, the nets.
  carbon: { color: 0x121417, surface: [0.55, 0, 0, 0], metal: 0.1, rough: 0.4 },
  roof: { color: 0x07080a, surface: [1, 0, 0, 0], metal: 0.1, rough: 0.16 },
  clad: { color: 0x101113, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.55 },
  gloss: { color: 0x08090a, surface: [0.95, 0, 0, 0], metal: 0, rough: 0.2 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  net: { color: 0x141518, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.55 },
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
  red: { color: 0x82120f, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.6 },
  hide: { color: 0x6d0f13, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.72 },
  quilt: { color: 0x4d1a1a, surface: [0.18, 0, 0, 0], metal: 0, rough: 0.55 },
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
group('lampBlack', 'body', L.gloss, '51 399'); group('strip', 'body', L.gloss, '1438'); group('tailBlack', 'body', L.gloss, '31'); group('stalks', 'body', L.gloss, '471 391');
group('cowl', 'body', L.clad, '135'); group('wiper', 'body', L.clad, '1934'); group('frames', 'body', L.clad, '435 431 1417 351 439 1225'); group('ribs', 'body', L.clad, '1462'); group('rest', 'body', L.clad, '1446 1560 1544 1572 211 295 423 443 151 307 267');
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
group('seatHide', 'cabin', L.hide, '939'); group('seatQuilt', 'cabin', L.quilt, '923'); group('seatSeam', 'cabin', L.seam, '915 891'); group('seatShell', 'cabin', L.weave, '951 955 618'); group('seatBelt', 'cabin', L.belt, '887'); group('seatKey', 'cabin', L.key, '851');
group('between', 'cabin', L.hide, '835 823'); group('betweenShell', 'cabin', L.weave, '935');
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
put('steering', L.gloss, '1092 1132'); put('steering', L.suede, '1096 1104'); put('steering', L.weave, '1108'); put('steering', L.hard, '1116 1120'); put('steering', L.silver, '1140 1112'); put('steering', L.key, '1128'); put('steering', L.sign, '1088');
/** These lie back in the model (see `upright`). */
const SEATS = new Set(['seatHide', 'seatQuilt', 'seatSeam', 'seatShell', 'seatBelt', 'seatKey', 'between', 'betweenShell'].map((k) => GROUPS[k]));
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
  counts: { wheel: [5000, 1500, 400, 60], body: withOwn([45000, 15000, 6500, 1600], (k) => body(k)), glass: [2400, 1000, 420, 90], cabin: withOwn([60000, 22000, 6500, 1500], (k) => cabin(k)), steering: [7600, 3400, 880, 100], shell: withOwn([6500, 2800, 900, 240], (k, s) => (k < 2 ? null : inward(s, 0.46, 1.02))) },
  lamps: { head: { lo: [0.54, 0.46, 1.6], hi: [0.9, 0.62, 2.15] }, tail: { lo: [0.4, 0.77, -2.25], hi: [0.93, 0.82, -1.73] } },

  sort({ o, c, n }) {
    const [part, mat] = WHERE.get(of(o));
    if (part === 'glass') return (mat === MAT.screen ? n[1] * 0.5 + n[2] : of(o) === 552 ? n[1] : n[0] * Math.sign(c[0])) > 0.15 ? [part, mat] : null; // (its outer side)
    if (mat === L.pipe) return [part, n[0] * (c[0] - Math.sign(c[0]) * 0.125) + n[1] * (c[1] - 0.565) < 0 ? L.soot : mat]; // (it is black inside)
    return [part, mat];
  },

  extra({ bins }) {
    if (FROM) Object.assign(bins, JSON.parse(readFileSync(FROM, 'utf8'))); else {
      const t0 = Date.now(), said = (what) => console.log(what, ((Date.now() - t0) / 1000).toFixed(1), 's', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
      said('sorted');
      bins.cabin = bins.cabin.filter((t) => t.mat !== GROUPS.seatBelt || t.v[0][2] > -0.335).map(upright); badges(bins); behind(bins);
      for (const k of Object.keys(bins)) if (k !== 'wheel') { const r = agree(bins[k]); console.log(k, 'turned', r.turned, 'of', bins[k].length); bins[k] = r.list; smooth(bins[k]); bins[k] = thin(bins[k], DULL); }
      said('thin');
      hidden(bins, {
        wheels: [WHEEL.at, REAR].map((p) => ({ at: p, radius: 0.34, half: 0.13 })), eyes: [[0.315, 0.985, 0], [0.315, 1.0, 0.03], [0.28, 0.97, 0.03], [0.35, 1.0, -0.02], [0.315, 0.95, -0.05], [-0.315, 0.985, 0], [-0.28, 0.96, -0.05]], others: [[0.1, 0.96, -0.2], [0.09, 0.98, -0.58], [-0.09, 0.98, -0.58]],
        frames: (t) => t.mat !== L.mirror && t.v.some((p) => p[2] < 0.5 && p[2] > -0.6 && p[1] > 0.75) && t.v.every((p) => Math.abs(p[0]) < 0.8 && p[2] < 0.75),
      });
      for (const t of bins.cabin) if (!SEATS.has(t.mat)) t.mat = final(t.mat) === MAT.paint ? L.gloss : final(t.mat); // (painted edges round the doors: the cabin's light knows no paint)
      said('seen');
      if (STAGE) { writeFileSync(STAGE, JSON.stringify(bins, (k, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v))); said('written'); }
    }
    own(bins); all = bins.body; room = bins.cabin; console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

// ------------------------------------------------------------------

/** Only their shape counts when triangles are taken away; their normals are made anew. */
const DULL = [L.clad, L.hole, L.hard, L.dark, L.net, L.belt, L.suede, ...[...FINAL].filter(([, m]) => [L.clad, L.hole, L.belt].includes(m)).map(([n]) => n)];
const soft = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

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

/** Where shields and signs were the skin is smooth: the hollows on the wings are pressed flat, that on the nose is closed. */
function badges(bins) {
  for (const s of [1, -1]) flatten(bins.body.filter((t) => final(t.mat) === MAT.paint && t.v.every((p) => p[0] * s > 0.9 && p[2] > 0.55 && p[2] < 0.88 && p[1] > 0.4 && p[1] < 0.74)), ([x, y, z]) => [z - 0.7145, y, -s * x], ([a, b, c]) => [-s * c, b, a + 0.7145], 0.052, 0.505, 0.633, { list: bins.body, mat: GROUPS.door });
  const [x, top, low] = [0.0208, [0.5088, 2.2172], [0.4722, 2.2738]], hollow = (p) => Math.abs(p[0]) < x + 0.001 && p[1] > low[0] - 0.001 && p[1] < top[0] + 0.001 && p[2] > top[1] - 0.001 && p[2] < low[1] + 0.001;
  bins.body = bins.body.filter((t) => t.mat !== GROUPS.nose || !t.v.every(hollow));
  // (Its corners look the way the skin does right beside them.)
  const skin = bins.body.filter((t) => t.mat === GROUPS.nose), beside = (p) => { let best = [9, [0, 0.8, 0.6]]; for (const t of skin) t.v.forEach((q, k) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) + (t.n[k][1] < 0.6 || Math.abs(t.n[k][0]) > 0.2 ? 1 : 0); if (d < best[0]) best = [d, t.n[k]]; }); return best[1]; };
  const corners = [[-x, ...top], [x, ...top], [x, ...low], [-x, ...low]]; bins.body.push(...face(corners.map(([a, b, c]) => [a, b + 0.0003, c + 0.0003]), [0, 0.8, 0.6], GROUPS.nose, corners.map(beside)));
}

// ------------------------------------------------------------------ made by hand

/** The skin over a place, from above: a function of x and z; 0: nothing there. */
function overhead(list) {
  const near = list.filter((t) => t.v.some((p) => p[1] > 0.8 && Math.abs(p[0]) < 0.7 && p[2] < 0.4 && p[2] > -1.4));
  return (x, z) => { let y = 0; for (const { v: [a, b, c] } of near) { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0002) y = Math.max(y, u * a[1] + w * b[1] + (1 - u - w) * c[1]); } return y; };
}
/** The place for the two behind: its back wall, how far out its sides are, its floor, and where it begins. The doors have a wall of their own behind their panels. */
const BACK = { z: -1.075, side: 0.555, floor: 0.155, from: -0.335, doors: 0.7 };
/**
 * One smooth lining right under the skin, from the windscreen to the back wall (over the seats behind the engine cover was open to below; louvres and joints lie deeper
 * than the skin round them), and a dark room under it: walls and a floor.
 */
function behind(bins) {
  const over = overhead(bins.body.filter((t) => [MAT.paint, L.carbon, L.roof].includes(final(t.mat)))), NZ = 15, NX = 16, Z0 = 0.262, high = (x, z) => { let y = 0; for (const [a, b] of [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.03], [0, -0.03]]) y = Math.max(y, over(x + a, z + b)); return y; };
  const z = (k) => Z0 + (BACK.z - Z0) * k / NZ, half = (k) => { if (z(k) < BACK.from - 0.03) return BACK.side; let x = 0.57; while (x > 0.3 && over(x, z(k)) < 1.02) x -= 0.01; return x - 0.01; };
  let rows = Array.from({ length: NZ + 1 }, (_, k) => Array.from({ length: NX + 1 }, (_, i) => { const x = half(k) * (2 * i / NX - 1); return [x, high(x, z(k)), z(k)]; }));
  for (let n = 0; n < 2; n++) rows = rows.map((r, k) => r.map(([x, y, zz], i) => { const a = rows[k - 1]?.[i][1] ?? y, b = rows[k + 1]?.[i][1] ?? y, c = r[i - 1]?.[1] ?? y, d = r[i + 1]?.[1] ?? y; return [x, i === 0 || i === NX ? y : Math.min(y, (a + b + c + d) / 4 + 0.001), zz]; }));
  const at = (u, v) => { const [x, y, zz] = rows[Math.round(v * NZ)][Math.round(u * NX)]; return [x, y - 0.013, zz]; };
  bins.shell.push(...sheet(NX, NZ, at, [0, -1, 0], L.suede));
  const first = rows.findIndex((r) => r[0][2] < BACK.from + 0.03), side = (s, k) => at(s > 0 ? 1 : 0, k / NZ);
  bins.cabin.push(...sheet(NX, 3, (u, v) => { const [x, y, zz] = at(u, 1); return [x, BACK.floor + (y - BACK.floor) * v, zz]; }, [0, 0, 1], L.suede));
  for (const s of [1, -1]) {
    bins.cabin.push(...sheet(NZ - first, 3, (u, v) => { const [x, y, zz] = side(s, first + Math.round(u * (NZ - first))); return [s * BACK.side, BACK.floor + (y - BACK.floor) * v, zz]; }, [-s, 0, 0], L.suede));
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
  out.push(...sheet(Math.max(2, across >> 1), Math.max(4, along >> 1), (u, v) => { const a = 2 * u - 1, p = at(a, v), deep = 1 - a * a; return [p[0] * 1, p[1] - (v < 0.42 ? 0.05 * deep : 0), p[2] - (v < 0.42 ? 0 : 0.075 * deep)]; }, (u, v) => { const [, y, z] = n(v); return [0, -y, -z]; }, L.weave));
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
/** Smooth caps where the signs were: in the middle of the wheels and of the steering wheel. And the lights along the top of its rim that tell when to change up: blue to red, as they are when they are off. */
function own(bins) {
  bins.wheel.push(...dome(0.0245, 0.0065, 28, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0.9365, WHEEL.at[1], WHEEL.at[2])));
  bins.steering.push(...dome(0.0245, 0.004, 28, new THREE.Matrix4().makeRotationX(-(Math.PI / 2 - RIM.tilt)).setPosition(0.3257, 0.7263, 0.3412)));
  const lit = [L.blue, L.blue, L.green, L.green, L.yellow, L.yellow, L.key, L.key, L.key];
  lit.forEach((mat, i) => bins.steering.push(...solid(new THREE.SphereGeometry(0.0026, 6, 4), mat, new THREE.Matrix4().setPosition(0.3258 + (4 - i) * 0.0104, 0.8812 - 0.00012 * (i - 4) ** 2, 0.3806))));
}

// ------------------------------------------------------------------ the levels

let all = [], room = []; const outside = {}, within = {};
/** A level out of `list` (refine.mjs, made), with the sky each point sees past `block.of`; the panels get their materials back. */
function lit(list, shares, level, o, block, slack) {
  const m = made(list, shares, level, o); m.mat = m.mat.map(final);
  const s = { ...m, ao: openness(m, [block.of], undefined, slack) }; return level ? fewer(s, EDGE[level]) : s;
}
/** Triangles for each panel on High, Medium, Low and from far away. */
const G = GROUPS, PANELS = {
  bonnet: [2000, 380, 110, 40], wings: [3200, 1050, 620, 170], bumper: [3000, 900, 480, 110], nose: [800, 260, 130, 30], lids: [320, 120, 80, 20], door: [2700, 780, 380, 100], side: [1400, 440, 260, 60], rear: [2500, 760, 380, 130], spoiler: [450, 140, 50, 16], hoop: [450, 170, 90, 24], blades: [2500, 850, 0, 0],
  diffuser: [4200, 1900, 720, 90], sill: [1900, 850, 330, 70], splitter: [800, 340, 170, 40], brow: [600, 330, 150, 30], deck: [1600, 800, 340, 60], cap: [140, 50, 20, 0], arch: [800, 420, 160, 20], fin: [600, 330, 120, 24], scoop: [280, 180, 80, 16], mirrors: [500, 220, 100, 30], shelf: [250, 100, 0, 0], roof: [500, 180, 80, 30],
  lampBlack: [1900, 800, 260, 40], strip: [260, 110, 40, 12], tailBlack: [900, 420, 90, 20], stalks: [700, 300, 110, 20], cowl: [160, 90, 40, 16], wiper: [700, 260, 60, 0], frames: [500, 200, 90, 24], ribs: [500, 220, 60, 0], rest: [1900, 650, 150, 0], mouth: [200, 80, 36, 14], behind: [300, 130, 70, 20], arches: [1100, 420, 140, 0], vents: [300, 120, 50, 0],
};
const DARK = new Set(['cowl', 'wiper', 'frames', 'ribs', 'rest', 'mouth', 'behind', 'arches', 'vents']);
const SHARES = [
  ...Object.entries(PANELS).map(([k, counts]) => { const paint = FINAL.get(G[k]) === MAT.paint; return { mats: [G[k]], counts, errors: paint ? [0.0012, 0.003, 0.006, 0.03] : [0.0015, 0.004, 0.008, 0.04], small: paint ? [0, 0, 0, 0.1] : [0, 0.02, 0.08, 0.3], soft: paint ? 0.6 : 0.3, dull: DARK.has(k) }; }),
  { mats: null, counts: [3800, 1200, 420, 130], errors: [0.001, 0.003, 0.006, 0.02] },
];
const body = (level) => { outside.of ??= simplify(weld(all), 16000); return lit(all, SHARES, level, { what: 'body', extra: [...engine(level), ...net(level)] }, outside); };
/** The same for the inside. On the simple levels its seats are ours. */
const OURS = new Set([G.seatHide, G.seatQuilt, G.seatSeam, G.seatShell, G.seatBelt, G.seatKey]), ROOM = [
  { mats: [L.red, G.seatHide, G.seatQuilt, G.between, L.hide], counts: [15000, 6500, 2100, 460], errors: [0.0008, 0.0025, 0.006, 0.03] },
  { mats: [L.weave, L.silver, L.gloss, G.seatShell, G.betweenShell], counts: [15000, 6500, 1700, 300], errors: [0.001, 0.0025, 0.006, 0.03], small: [0, 0.015, 0.05, 0.25] },
  { mats: [L.hard, L.dark, L.suede, G.seatBelt, L.clad, L.hole], counts: [9500, 4200, 1300, 260], errors: [0.001, 0.003, 0.007, 0.04], small: [0.006, 0.015, 0.05, 0.25], dull: true },
  { mats: null, counts: [3500, 1500, 300, 60], errors: [0.001, 0.003, 0.006, 0.03], small: [0, 0.01, 0.04, 0.2] },
];
function cabin(level) {
  within.of ??= simplify(weld([...room, ...seats(2)]), 16000);
  const m = lit(level < 2 ? room : room.filter((t) => !OURS.has(t.mat)), ROOM, level, { what: 'inside', extra: seats(level) }, within, 0.02); return level < 2 ? m : inward(m, 0.5, 1.0);
}
void [existsSync, readModel, and, faces, farBand, flipped, other, piecesIn, plain, probe, simpler, wheelLevel, written];
