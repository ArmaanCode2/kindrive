// What is special about the Ferrari when it is made from its model (bakeCar.mjs): 2,208,000 triangles in 524 parts, of which more than half are an engine, a boot and
// an underbody nobody sees, and two seats where the game needs four.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { simplify, weld } from '../mesh.mjs';
import { and, face, faces, farBand, flatten, flipped, hidden, inward, madeLit, other, outermost, piecesIn, probe, sheet, simpler, smooth, solid, thin, wheelLevel, withOwn, written } from '../refine.mjs';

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
  net: { color: 0x1a1c1f, surface: [0.3, 0, 0, 0], metal: 0.2, rough: 0.45 },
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
  pipe: { color: 0xb88a3a, surface: [0.3, 0, 0, 0], metal: 0.95, rough: 0.24 },
  // The inside: the red leather of the dash, the darker one of seats and doors, quilted leather, its seams; carbon, black suede, plastic, metal.
  red: { color: 0x9e1a16, surface: [0.16, 0, 0, 0], metal: 0, rough: 0.6 },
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
put('body', MAT.paint, '601 147 1442 1596 1513 1279 2025 2061 1422 139 223 1504');
put('body', L.carbon, '83 95 335 455 496 536 572 588 597 1409 564 1450 1454 1584 1588 1600 1604 2013 2057 1612');
put('body', L.roof, '1637');
put('body', L.gloss, '51 399 471 1438 31 391');
put('body', L.clad, '135 1934 1446 1560 1544 1572 435 431 1417 351 439 1225 211 295 423 1462 443 151 307 267');
put('body', L.hole, '319 255 1426 247 504 359');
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
// ---- the inside.
put('cabin', L.red, '643 667 919');
put('cabin', L.hide, '835 819 823 939 2046 2154 2005 2125');
put('cabin', L.quilt, '923');
put('cabin', L.seam, '915 891');
put('cabin', L.weave, '759 763 695 771 951 955 1941 2121 2017 2137 723 799 795 618 787 719 711 1063 947 995 735 731 935 1949 2069 651 727 1136 107');
put('shell', L.weave, '131');
put('cabin', L.suede, '911 1083 2033 2133');
put('cabin', L.gloss, '647 871 703 1969 2089 1989 2113 1067 967 803');
put('cabin', L.hard, '755 747 1953 2097 751 743 739 659 679 663 855 859 903 963 959 1961 2101 127 2009 2065 1957 2085 691 675');
put('cabin', L.dark, '2001 2077 1973 2081 427 707');
put('cabin', L.plate, '639 831');
put('cabin', L.silver, '843 867');
put('cabin', L.belt, '887'); put('cabin', L.key, '851');
put('shell', L.weave, '1625 1629'); put('shell', L.suede, '983 979 987'); put('shell', L.hard, '1633 143 63 1233 807 111 35 263 1641 622 634 1985 2105 71 1271 375');
put('steering', L.gloss, '1092 1132'); put('steering', L.suede, '1096 1104'); put('steering', L.weave, '1108'); put('steering', L.hard, '1116 1120'); put('steering', L.silver, '1140'); put('steering', L.key, '1128'); put('steering', L.sign, '1088');
/** These lie back with the seats (see `upright`), and get this added to their material until that is done. */
const SEATS = new Set([951, 955, 939, 923, 915, 891, 887, 851, 618, 835, 823, 935]), SEAT = 200;
/** What changes sides: the model has its steering wheel on the right; the wiper lies the other way then, too. */
const numberOf = new Map(), of = (o) => { let n = numberOf.get(o); if (n === undefined) numberOf.set(o, (n = Number(o.slice(o.lastIndexOf('_') + 1)))); return n; };
const turned = (n) => n === 1934 || ['cabin', 'steering', 'shell'].includes(WHERE.get(n)?.[0]);

/** STAGE=<file>: what is left when the slow steps are done is written there; FROM=<file>: it is read from there, and the model is not. */
const { STAGE, FROM } = process.env;

export default {
  licence: 'Changed from "Ferrari Daytona SP3 | www.vecarz.com" by vecarz, CC BY 4.0.',
  place: PLACE,
  pieces: false,
  only: (path) => !FROM && WHERE.has(of(path)),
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
    return [part, SEATS.has(of(o)) ? mat + SEAT : mat];
  },

  extra({ bins }) {
    if (FROM) Object.assign(bins, JSON.parse(readFileSync(FROM, 'utf8'))); else {
      const t0 = Date.now(), said = (what) => console.log(what, ((Date.now() - t0) / 1000).toFixed(1), 's', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
      said('sorted');
      bins.cabin = bins.cabin.map(upright); badges(bins); behind(bins);
      for (const k of Object.keys(bins)) if (k !== 'wheel') { smooth(bins[k]); bins[k] = thin(bins[k], DULL); }
      said('thin');
      hidden(bins, {
        wheels: [WHEEL.at, REAR].map((p) => ({ at: p, radius: 0.34, half: 0.13 })), eyes: [[0.315, 0.985, 0], [0.315, 1.0, 0.03], [0.28, 0.97, 0.03], [0.35, 1.0, -0.02], [0.315, 0.95, -0.05], [-0.315, 0.985, 0], [-0.28, 0.96, -0.05]], others: [[0.1, 0.96, -0.2], [0.09, 0.98, -0.58], [-0.09, 0.98, -0.58]],
        frames: (t) => t.v.some((p) => p[2] < 0.5 && p[2] > -0.6 && p[1] > 0.75) && t.v.every((p) => Math.abs(p[0]) < 0.8 && p[2] < 0.75),
      });
      for (const t of bins.cabin) if (t.mat === MAT.paint) t.mat = L.gloss; // (painted edges round the doors: the cabin's light knows no paint)
      said('seen');
      if (STAGE) { writeFileSync(STAGE, JSON.stringify(bins, (k, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v))); said('written'); }
    }
    own(bins); all = bins.body; room = bins.cabin; console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

// ------------------------------------------------------------------

/** Only their shape counts when triangles are taken away; their normals are made anew. */
const DULL = [L.clad, L.hole, L.hard, L.dark, L.net, L.belt, L.suede];
const soft = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** A racing driver lies in his seat, ours sit upright: the lower a point of a seat, the further back it goes. And narrower headrests: whoever looks round sees the friend behind past them. */
function upright(t) {
  if (t.mat < SEAT) return t;
  const move = ([x, y, z]) => { const s = Math.sign(x), wide = y > 0.862 ? s * (0.305 + (Math.abs(x) - 0.305) * 0.8) : x; return [wide, y, z - 0.14 * soft((0.76 - y) / 0.4)]; };
  return { ...t, v: t.v.map(move), mat: t.mat - SEAT };
}

/** Where shields and signs were the skin is smooth: the hollows on the wings are pressed flat, that on the nose is closed. */
function badges(bins) {
  for (const s of [1, -1]) flatten(bins.body.filter((t) => t.mat === MAT.paint && t.v.every((p) => p[0] * s > 0.9 && p[2] > 0.55 && p[2] < 0.88 && p[1] > 0.4 && p[1] < 0.74)), ([x, y, z]) => [z - 0.7145, y, -s * x], ([a, b, c]) => [-s * c, b, a + 0.7145], 0.052, 0.505, 0.633);
  const [x, top, low] = [0.0208, [0.5088, 2.2172], [0.4722, 2.2738]], hollow = (p) => Math.abs(p[0]) < x + 0.001 && p[1] > low[0] - 0.001 && p[1] < top[0] + 0.001 && p[2] > top[1] - 0.001 && p[2] < low[1] + 0.001;
  bins.body = bins.body.filter((t) => t.mat !== MAT.paint || !t.v.every(hollow));
  bins.body.push(...face([[-x, ...top], [x, ...top], [x, ...low], [-x, ...low]].map(([a, b, c]) => [a, b + 0.0003, c + 0.0003]), [0, 0.8, 0.6], MAT.paint, [[0, 0.83, 0.55], [0, 0.83, 0.55], [0, 0.8, 0.6], [0, 0.8, 0.6]]));
}

// ------------------------------------------------------------------ made by hand

/** The skin over a place, from above: a function of x and z. */
function overhead(list) {
  const near = list.filter((t) => t.v.some((p) => p[1] > 0.8 && Math.abs(p[0]) < 0.7 && p[2] < 0.1 && p[2] > -1.4));
  return (x, z) => { let y = 0; for (const { v: [a, b, c] } of near) { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0002) y = Math.max(y, u * a[1] + w * b[1] + (1 - u - w) * c[1]); } return y; };
}
/** The back wall, the sides and the floor of the place for the two behind. */
const BACK = { z: -1.075, side: 0.555, floor: 0.155, from: -0.335 };
/** A lining right under the skin where the engine cover was open to below, and a dark room for two people. */
function behind(bins) {
  const over = overhead(bins.body.filter((t) => t.mat === MAT.paint || t.mat === L.carbon || t.mat === L.roof)), NZ = 9, NX = 14, rows = [];
  for (let k = 0; k <= NZ; k++) { const z = BACK.from + (BACK.z - BACK.from) * k / NZ; rows.push(Array.from({ length: NX + 1 }, (_, i) => { const x = BACK.side * (2 * i / NX - 1); return [x, Math.min(over(x, z), over(x * 0.97, z) || 9) - 0.013, z]; })); }
  // (The louvres lie deeper than the frame round them: one smooth sheet under all of it.)
  for (let k = 1; k < NZ; k++) for (let i = 1; i < NX; i++) rows[k][i][1] = Math.min(rows[k][i][1], (rows[k - 1][i][1] + rows[k + 1][i][1] + rows[k][i - 1][1] + rows[k][i + 1][1]) / 4 + 0.004);
  const at = (u, v) => rows[Math.round(v * NZ)][Math.round(u * NX)]; roofBack = rows;
  bins.shell.push(...sheet(NX, NZ, at, [0, -1, 0], L.suede));
  const wall = (x) => at((x / BACK.side + 1) / 2, 1)[1];
  bins.cabin.push(...sheet(NX, 3, (u, v) => { const [x, y, z] = at(u, 1); return [x, BACK.floor + (y - BACK.floor) * v, z]; }, [0, 0, 1], L.suede));
  for (const s of [1, -1]) bins.cabin.push(...sheet(NZ, 3, (u, v) => { const [, y, z] = at(s > 0 ? 1 : 0, u); return [s * BACK.side, BACK.floor + (y - BACK.floor) * v, z]; }, [-s, 0, 0], L.suede));
  bins.cabin.push(...sheet(4, 4, (u, v) => [BACK.side * (2 * u - 1), BACK.floor, 0.02 + (BACK.z - 0.02) * v], [0, 1, 0], L.suede)); void wall;
}
let roofBack = null;

/** One of the two small seats behind: a bucket of carbon, quilted in the middle, with a belt over each shoulder. `fine`: rows across and along. */
function smallSeat(s, across, along, seams) {
  const [hx, hy, hz] = [0.28, 0.33, -0.82], line = new THREE.CatmullRomCurve3([[0.35, -0.2], [0.385, -0.135], [0.35, -0.085], [0.15, -0.105], [0, -0.13], [-0.085, -0.105], [-0.125, -0.02], [-0.145, 0.12], [-0.155, 0.28], [-0.165, 0.42], [-0.185, 0.485], [-0.215, 0.49]].map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'centripetal');
  const at = (a, v, out = 0) => { const p = line.getPoint(v), t = line.getTangent(v), back = soft((p.y + 0.09) / 0.1), rise = 0.05 * soft((Math.abs(a) - 0.45) / 0.55), wide = 0.205 - 0.03 * soft((p.y - 0.2) / 0.25); return [s * hx + a * wide, hy + p.y + (1 - back) * rise + out * Math.abs(t.z), hz + p.z + back * rise + out * Math.abs(t.y)]; };
  const n = (v) => { const t = line.getTangent(v); return [0, Math.abs(t.z) + 0.05, Math.abs(t.y) + 0.05]; }, part = (a0, a1, nu, mat) => sheet(nu, along, (u, v) => at(a0 + (a1 - a0) * u, v), (u, v) => n(v), mat), out = [];
  out.push(...part(-0.5, 0.5, Math.max(2, across - 2), L.quilt), ...part(-1, -0.5, Math.max(1, across >> 1), L.hide), ...part(0.5, 1, Math.max(1, across >> 1), L.hide));
  out.push(...sheet(2, Math.max(4, along >> 1), (u, v) => { const p = at((2 * u - 1) * 1.02, v); return [p[0], p[1] - (v < 0.45 ? 0.045 : 0.01), p[2] - (v < 0.45 ? 0 : 0.05)]; }, (u, v) => { const [, y, z] = n(v); return [0, -y, -z]; }, L.weave));
  // Its headrest.
  const pad = new THREE.SphereGeometry(1, along > 14 ? 14 : 8, along > 14 ? 10 : 6); out.push(...solid(pad, L.hide, new THREE.Matrix4().makeScale(0.105, 0.05, 0.028).setPosition(s * hx, hy + 0.545, hz - 0.165)));
  if (!seams) return out;
  for (const v of [0.24, 0.32, 0.4, 0.52, 0.6, 0.68, 0.76, 0.84]) out.push(...sheet(4, 1, (u, w) => at((2 * u - 1) * 0.5, v + (w - 0.5) * 0.006, 0.0012), () => n(v), L.seam));
  for (const a of [-0.5, 0, 0.5]) out.push(...sheet(1, along, (u, v) => at(a + (u - 0.5) * 0.018, v, 0.0012), (u, v) => n(v), L.seam));
  for (const a of [-0.3, 0.3]) out.push(...sheet(1, along, (u, v) => { const w = 0.36 + 0.6 * v; return at(a * (0.35 + 0.65 * soft((w - 0.36) / 0.25)) + (u - 0.5) * 0.17, w, 0.012); }, (u, v) => n(0.36 + 0.6 * v), L.belt));
  out.push(...solid(new THREE.CylinderGeometry(0.02, 0.02, 0.014, along > 14 ? 14 : 8), L.key, new THREE.Matrix4().makeRotationX(0.75).setPosition(...at(0, 0.375, 0.022))));
  return out;
}
const smallSeats = (level) => [1, -1].flatMap((s) => (level === 0 ? smallSeat(s, 8, 26, true) : level === 1 ? smallSeat(s, 5, 16, true) : level === 2 ? smallSeat(s, 4, 9, false) : smallSeat(s, 2, 5, false)));

/** The twelve cylinders as they show under the glass behind the seats: two red lids with ribs, six pipes to each side, carbon between them. */
function engine(level) {
  const out = [], z0 = -1.13, z1 = -1.63, slope = (z) => 0.845 - 0.15 * (z0 - z) / (z0 - z1), box = (w, h, d, x, y, z, mat, tilt = 0) => out.push(...solid(new THREE.BoxGeometry(w, h, d), mat, new THREE.Matrix4().makeRotationX(tilt).setPosition(x, y, z)));
  out.push(...sheet(2, 1, (u, v) => [-0.24 + 0.48 * u, slope(z0 + (z1 - z0) * v) - 0.13, z0 + (z1 - z0) * v], [0, 1, 0], L.hole));
  const tilt = -Math.atan2(0.15, z0 - z1), mid = (z0 + z1) / 2, long = 0.46;
  for (const s of [1, -1]) {
    // A lid: a long half round of red lacquer, with bright ribs along it.
    const lid = new THREE.CylinderGeometry(0.047, 0.047, long, level > 1 ? 8 : 20, 1, false).rotateX(Math.PI / 2).scale(1, 0.72, 1); out.push(...solid(lid, L.lid, new THREE.Matrix4().makeRotationX(tilt).setPosition(s * 0.068, slope(mid) - 0.045, mid)));
    if (level < 2) for (let i = -2; i <= 2; i++) { const a = i * 0.36; box(0.0035, 0.004, long * 0.86, s * 0.068 + Math.sin(a) * 0.047, slope(mid) - 0.045 + Math.cos(a) * 0.0345, mid, L.polished, tilt); }
    if (level < 3) for (let i = 0; i < 6; i++) { const z = z0 - 0.045 - i * 0.08, y = slope(z), c = new THREE.CatmullRomCurve3([[0.095, -0.05], [0.13, -0.03], [0.165, -0.055], [0.185, -0.12]].map(([a, b]) => new THREE.Vector3(s * a, y + b, z))); out.push(...solid(new THREE.TubeGeometry(c, level ? 4 : 9, 0.016, level ? 6 : 10), L.polished)); }
  }
  box(0.03, 0.02, long, 0, slope(mid) - 0.03, mid, L.carbon, tilt); if (level < 2) for (let i = 0; i < 5; i++) { const z = z0 - 0.06 - i * 0.095; out.push(...solid(new THREE.CylinderGeometry(0.007, 0.007, 0.008, 8), L.polished, new THREE.Matrix4().setPosition(0, slope(z) - 0.017, z))); }
  return out;
}

/** A fine net of hexagons before the dark of the mouth; `edge`: length of a side, m. From far away there is only the dark. */
function net(level) {
  if (level > 2) return [];
  const z = outermost(all.filter((t) => t.mat === L.hole && t.v[0][2] > 1.9), 1), A = [0.0155, 0.021, 0.042][level], H = A * Math.sqrt(3), line = [0.0011, 0.0016, 0.0032][level], out = [], at = (x, y) => { const far = z(x, y); return far === null ? null : [x, y, far + 0.012]; };
  const edge = (a, b) => { const p = [a, b].map(([x, y]) => at(x, y)); if (p.some((q) => !q)) return; const d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / d * line, ny = (b[0] - a[0]) / d * line; out.push(...face([[p[0][0] - nx, p[0][1] - ny, p[0][2]], [p[1][0] - nx, p[1][1] - ny, p[1][2]], [p[1][0] + nx, p[1][1] + ny, p[1][2]], [p[0][0] + nx, p[0][1] + ny, p[0][2]]], [0, 0.15, 0.99], L.net)); };
  const wide = Math.ceil(0.64 / (A * 1.5)), rows = Math.ceil(0.24 / H);
  for (let c = -wide; c <= wide; c++) for (let r = 0; r <= rows; r++) { const x = c * A * 1.5, y = 0.17 + (r + (c & 1 ? 0.5 : 0)) * H; edge([x - A / 2, y + H / 2], [x + A / 2, y + H / 2]); edge([x + A / 2, y + H / 2], [x + A, y]); edge([x + A, y], [x + A / 2, y - H / 2]); }
  return out;
}

/** What stands still at every level, and is taken away like the rest: the smooth cap in the middle of the wheel, the lights on the steering wheel. */
function own(bins) {
  const cap = new THREE.LatheGeometry([[0, 0.0065], [0.011, 0.0058], [0.019, 0.0035], [0.0245, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 28); bins.wheel.push(...solid(cap, L.gloss, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0.9365, WHEEL.at[1], WHEEL.at[2])));
}

// ------------------------------------------------------------------ the levels

let all = [], room = []; const outside = {}, within = {};
/** Triangles for each kind of material on High, Medium, Low and from far away, how far a point may move, and below which size a piece goes (m). */
const SHARES = [
  { mats: [MAT.paint], counts: [18500, 6400, 2900, 740], errors: [0.0015, 0.004, 0.01, 0.05], soft: 0.6 },
  { mats: [L.carbon, L.roof, L.gloss], counts: [12000, 4200, 1700, 400], errors: [0.0015, 0.004, 0.012, 0.05], small: [0, 0.02, 0.1, 0.4] },
  { mats: [L.clad, L.hole, L.net], counts: [5000, 1700, 800, 180], errors: [0.002, 0.005, 0.012, 0.06], small: [0, 0.03, 0.12, 0.5], dull: true },
  { mats: null, counts: [4200, 1300, 500, 150], errors: [0.001, 0.003, 0.006, 0.02] },
];
const body = (level) => madeLit(all, SHARES, level, { what: 'body', extra: [...engine(level), ...net(level)] }, outside);
/** The same for the inside. */
const ROOM = [
  { mats: [L.hide, L.quilt, L.red], counts: [15000, 6500, 2100, 460], errors: [0.0008, 0.0025, 0.006, 0.03] },
  { mats: [L.weave, L.silver, L.gloss], counts: [15000, 6500, 1700, 300], errors: [0.001, 0.0025, 0.006, 0.03], small: [0, 0.015, 0.05, 0.25] },
  { mats: [L.hard, L.dark, L.suede, L.belt, L.clad, L.hole], counts: [9500, 4200, 1300, 260], errors: [0.001, 0.003, 0.007, 0.04], small: [0.006, 0.015, 0.05, 0.25], dull: true },
  { mats: null, counts: [3500, 1500, 300, 60], errors: [0.001, 0.003, 0.006, 0.03], small: [0, 0.01, 0.04, 0.2] },
];
function cabin(level) {
  within.of ??= simplify(weld([...room, ...smallSeats(2)]), 16000);
  const m = madeLit(room, ROOM, level, { what: 'inside', extra: smallSeats(level) }, within, 0.02); return level < 2 ? m : inward(m, 0.5, 1.0);
}
void [existsSync, readModel, and, faces, farBand, flipped, other, piecesIn, probe, simpler, wheelLevel, written];
