// What is special about the Alto when it is made from its model (bakeCar.mjs).
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { and, face, farBand, flatten, flipped, hidden, inward, madeLit, nodeOf, other, outermost, piecesIn, probe, sheet, stage, sizeOf, smooth, thin, wheelLevel, within, withOwn, written } from '../refine.mjs';

const RIM = { at: [0.289, 0.9055, 0.289], tilt: 0.47, radius: 0.182 };
const WHEEL = { at: [0.647, 0.256, 1.101], radius: 0.256, width: 0.152 }, REAR = [0.647, 0.256, -1.261], PLACE = { scale: 0.791, back: true, x: 0, y: 0, z: -0.213 };
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  // Outside: dull black plastic, the net under the number plate, black frames, what is behind gaps, the grey bar of the grille.
  clad: { color: 0x121315, surface: [0.15, 0, 0, 0], metal: 0, rough: 0.6 },
  net: { color: 0x26282c, surface: [0.45, 0, 0, 0], metal: 0, rough: 0.42 },
  frame: { color: 0x0a0b0c, surface: [0.45, 0, 0, 0], metal: 0, rough: 0.42 },
  seal: { color: 0x08090a, surface: [0.08, 0, 0, 0], metal: 0, rough: 0.8 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  bar: { color: 0x55565b, surface: [0.5, 0, 0, 0], metal: 0.45, rough: 0.36 },
  mirror: { color: 0x8b979d, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.15 },
  // Wheels: a silver cover over a dark steel wheel.
  cover: { color: 0xa9adb1, surface: [0.35, 0, 0, 0], metal: 0.35, rough: 0.34 },
  steel: { color: 0x0a0b0c, surface: [0, 0, 0, 0], metal: 0.1, rough: 0.8 },
  // Headlamps: the housing, its black rim, bowls that mirror, their bulbs, the orange one.
  house: { color: 0x4c4e53, surface: [0.75, 0, 0, 0], metal: 0.3, rough: 0.34 },
  rim: { color: 0x0b0c0d, surface: [0.35, 0, 0, 0], metal: 0, rough: 0.45 },
  bowl: { color: 0x828b91, surface: [0.9, 0.1, 0, 0], metal: 0.9, rough: 0.16 },
  socket: { color: 0x74797e, surface: [0.6, 0.04, 0, 0], metal: 0.6, rough: 0.3 },
  honey: { color: 0xd58a12, surface: [0.9, 0, 0, 0], metal: 0.35, rough: 0.24 },
  // Tail lamps: housing and bowls as they look through their cover, the bulbs in them.
  wine: { color: 0x74090e, surface: [0.2, 0, 0.12, 0], metal: 0, rough: 0.5 },
  glow: { color: 0xc81410, surface: [0.9, 0, 0.95, 0], metal: 0.1, rough: 0.2 },
  orange: { color: 0xc0660c, surface: [0.95, 0, 0, 0], metal: 0.25, rough: 0.22 },
  clear: { color: 0xb3adae, surface: [0.95, 0, 0, 0], metal: 0.55, rough: 0.2 },
  reflect: { color: 0x7d0a0d, surface: [0.95, 0, 0.12, 0], metal: 0, rough: 0.2 },
  // The inside: black plastic, its glossy one, cream plastic, cream and black cloth, the roof, carpet, belts, grey metal, signs.
  hard: { color: 0x151517, surface: [0.16, 0, 0, 0], metal: 0, rough: 0.6 },
  gloss: { color: 0x08090a, surface: [0.75, 0, 0, 0], metal: 0, rough: 0.28 },
  dark: { color: 0x060607, surface: [0.05, 0, 0, 0], metal: 0, rough: 0.9 },
  cream: { color: 0xb5a98b, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.62 },
  linen: { color: 0xb9ab90, surface: [0, 0, 0, 0], metal: 0, rough: 0.96 },
  cloth: { color: 0x19191b, surface: [0, 0, 0, 0], metal: 0, rough: 0.94 },
  roof: { color: 0x968b73, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  carpet: { color: 0x141414, surface: [0, 0, 0, 0], metal: 0, rough: 0.98 },
  belt: { color: 0x0f0f10, surface: [0, 0, 0, 0], metal: 0, rough: 0.85 },
  hide: { color: 0x121214, surface: [0.14, 0, 0, 0], metal: 0, rough: 0.62 },
  silver: { color: 0x6f7276, surface: [0.4, 0, 0, 0], metal: 0.5, rough: 0.36 },
  lamp: { color: 0xbcb9ad, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.4 },
  red: { color: 0xb3161a, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  sign: { color: 0xc3c6c9, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
  sky: { color: 0x2b86c8, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));
/** Only their shape counts when triangles are taken away; their normals are made anew. */
const DULL = [L.clad, L.net, L.frame, L.seal, L.hard, L.dark, L.carpet, L.cloth, L.belt, L.steel, L.house, L.rim];

/** What changes sides: the model has its steering wheel on the right, and with it the wipers lie the other way. */
const INSIDE = /^(dash|mate|dore|steering)$/;
/** Where people look from: the driver, who may be a little taller or smaller, and the one beside them. */
const EYES = [[0.295, 1.17, -0.12], [0.295, 1.2, -0.16], [0.26, 1.15, -0.08], [0.33, 1.18, -0.13], [0.295, 1.13, -0.18], [-0.295, 1.17, -0.12], [-0.27, 1.15, -0.18]];
const shows = ({ v: [a, b, c] }, eye) => { const [x, y, z] = [b, c, eye].map((p) => p.map((v, k) => v - a[k])); return (x[1] * y[2] - x[2] * y[1]) * z[0] + (x[2] * y[0] - x[0] * y[2]) * z[1] + (x[0] * y[1] - x[1] * y[0]) * z[2] > 0; };
/** The door handles: small on a big smooth face, which gets dents round them when it is made simple. */
const handle = ([x, y, z]) => Math.abs(x) > 0.6 && (z > -0.18 && z < 0.075 && y > 0.742 && y < 0.838 || z > -1.23 && z < -0.87 && y > 0.75 && y < 0.89);
const wiper = (c) => c[1] > 0.925 && c[1] < 1.06 && c[2] > 0.75 && c[2] < 0.965;
/** The rain guards over the side windows are thin shells that only look outward: this mark asks for their inner side. */
const GUARD = 100;
/** Bulbs stand here: |x|, y, z from and to; what they are. */
const BULBS = [[0.476, 0.522, 0.69, 0.737, 1.43, 1.46, L.socket], [0.45, 0.476, 0.66, 0.69, 1.455, 1.48, L.socket], [0.485, 0.512, 0.7, 0.728, 1.44, 1.5, MAT.head], [0.455, 0.476, 0.664, 0.688, 1.45, 1.49, MAT.head], [0.6, 0.64, 0.74, 0.778, 1.4, 1.45, L.lamp], [0.56, 0.625, 0.95, 1, -1.62, -1.5, MAT.led], [0.565, 0.63, 0.85, 0.91, -1.62, -1.5, L.lamp], [0.55, 0.605, 0.775, 0.83, -1.64, -1.5, L.lamp]];

export default {
  licence: 'Changed from "2020 Maruti Suzuki Alto 800" by BHP3D, CC BY 4.0.',
  /** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
  place: PLACE,
  mirror: ({ m, o, c }) => INSIDE.test(nodeOf(o)) && c[2] < 1.2 || nodeOf(o) === 'chassis' && (m === 'third' || m === 'dash.4' && Math.abs(c[2]) < 1 || m === 'chassis.3' && wiper(c)),
  wheel: { ...WHEEL, side: 1 },
  rim: 0.665,
  steering: RIM,
  looks,
  counts: { wheel: withOwn([4600, 1500, 400, 60], (k) => (k < 2 ? null : wheel(k))), body: withOwn([44000, 15000, 6500, 1600], (k) => body(k)), glass: [2400, 1000, 420, 90], cabin: withOwn([52000, 20000, 5600, 1100], (k, s) => cabin(k, s)), steering: [8000, 3400, 900, 100], shell: withOwn([6500, 3000, 900, 200], (k, s) => (k < 2 ? null : inward(s, 0.46, 1.3))) },
  lamps: { head: { lo: [0.4, 0.64, 1.44], hi: [0.588, 0.79, 1.56] }, tail: { lo: [0.5, 0.85, -1.67], hi: [0.656, 1.034, -1.55] } },

  sort({ m, o, c, n, box }) {
    const what = nodeOf(o), x = Math.abs(c[0]);
    // ---- the front left wheel stands for all, without its tyre (tyres.ts has it) and the sign on its cover.
    if (/^wheel/.test(what)) return what !== 'wheel.003' || /^wheel\.[45]$/.test(m) || m === 'steering.2' || m === 'steering.1' ? null : ['wheel', m === 'wheel.2' ? L.cover : L.steel];

    // ---- the inside. Dials, needle and screen are drawn by the game (src/render/cars/alto.ts), what is written is read below.
    if (what === 'steering') return m === 'steering.3' || m === 'steering.1' && sizeOf(box) < 0.06 ? null : ['steering', m === 'steering.1' ? L.silver : L.hide];
    if (what === 'dash') {
      if (c[2] > 1.2) return ['body', L.bar]; // (the grey face of the grille is filed under the dash)
      if (m === 'dash.4') return null;
      return ['cabin', m === 'dash.3' ? L.cream : m === 'dash.5' ? L.dark : m === 'chassis.3' ? (c[1] > 0.74 && c[1] < 0.89 && x < 0.27 && c[2] < 0.482 ? L.gloss : L.hard) : L.silver];
    }
    if (what === 'mate') {
      if (m === 'mate.8' || m === 'mate.2') return null;
      if (m === 'dash.4') return c[1] < 1 ? ['cabin', L.red] : c[2] > 0.15 && x < 0.06 ? ['cabin', L.lamp] : null;
      if (m === 'dash.3') return ['shell', L.cream];
      return ['cabin', m === 'mate.4' ? L.carpet : m === 'mate.9' ? L.belt : m === 'chassis.3' || m === 'dash.5' ? L.hard : L.silver];
    }
    if (what === 'dore') {
      if (m === 'primary') return ['body', MAT.paint];
      if (m === 'dash.4' || m === 'chassis.2' || m === 'dore2.1' || m === 'chassis.3' && within(box, 0.26, 0.31, 0.87, 0.92, 0.57, 0.6)) return null;
      return ['cabin', m === 'dash.2' ? L.silver : L.hard];
    }

    // ---- glass: only its outer side. The lamps are left open, so that one sees into them.
    if (/^glass(\.00[12])?$/.test(m)) {
      if (what === 'chassis') return m === 'glass.001' && box.hi[0] - box.lo[0] > 1 && n[1] * 0.5 + n[2] > 0.2 ? ['glass', MAT.screen] : null;
      return (what === 'glass' ? -n[2] + 0.3 * n[1] : n[0] * Math.sign(c[0])) > 0.25 ? ['glass', MAT.glass] : null;
    }

    // ---- the doors: black plastic shows on both sides of them.
    if (/^door/.test(what)) {
      if (m === 'primary') return ['body', MAT.paint];
      if (m === 'mate.8') return ['body', L.mirror];
      if (m === 'dore2.1') return null;
      if (m === 'dash.3' || m === 'dash.5' || m === 'seat.0') return ['cabin', m === 'dash.3' ? L.cream : m === 'seat.0' ? L.silver : L.hard];
      const out = n[0] * Math.sign(c[0]); if (within(box, 0.5, 0.69, 1.06, 1.41, -1.17, 0.52) && box.hi[1] > 1.385 && box.hi[2] - box.lo[2] > 0.7) return [['body', L.frame], ['cabin', GUARD + L.frame]]; return c[2] > 0.45 && x > 0.655 ? ['body', L.frame] : out > 0.25 ? ['body', L.frame] : out < -0.25 ? ['cabin', L.hard] : [['body', L.frame], ['cabin', L.hard]];
    }

    // ---- the lamps.
    if (what === 'LIGHT' || what === 'light') {
      if (what === 'light') return ['body', MAT.led];
      if (c[2] > 0) return ['body', c[2] < 1 ? MAT.amber : x > 0.592 || x > 0.56 && within(box, 0.56, 0.66, 0.69, 0.81, 1.4, 1.47) ? L.honey : L.bowl];
      return ['body', within(box, 0.52, 0.67, 0.83, 0.95, -1.7, -1.5) ? L.orange : within(box, 0.52, 0.66, 0.74, 0.86, -1.7, -1.5) ? (sizeOf(box) < 0.03 ? L.reflect : L.clear) : L.glow];
    }
    if (what === 'EXT') return ['body', m === 'primary' ? MAT.paint : L.seal];
    if (what === 'glass') {
      if (m === 'primary') return ['body', MAT.paint];
      if (m === 'glass.3') return null;
      if (m === 'steering.1') return within(box, 0, 0.03, 0.78, 0.82, -1.72, -1.69) ? ['body', L.bar] : null; // (the lock stays, sign and name go)
      return m === 'dash.5' ? ['cabin', L.hard] : ['body', L.frame];
    }

    // ---- the rest of the car: `chassis`.
    if (m === 'primary') return ['body', MAT.paint];
    if (m === 'dash.4') return x > 0.1 && c[2] < 1 && c[2] > 0 && sizeOf(box) < 0.03 ? ['cabin', L.silver] : null; // (number plates, the screen)
    if (m === 'chass.1') return null;
    if (m === 'third') return ['cabin', L.silver];
    if (m === 'mate.2') return ['body', L.rim];
    if (m === 'dash.2') return ['body', sizeOf(box) < 0.045 ? L.socket : L.house];
    if (m === 'seat1.1') return ['cabin', L.linen];
    if (m === 'seat1.2') return ['shell', L.roof];
    if (m === 'seat.0') return c[2] > 1.5 ? (within(box, 0, 0.06, 0.64, 0.76, 1.64, 1.69) ? null : ['body', L.bar]) : ['body', L.frame];
    if (m === 'chassis.2') return ['body', c[2] > 0 ? MAT.paint : sizeOf(box) < 0.05 ? L.reflect : L.wine];
    for (const [x0, x1, y0, y1, z0, z1, mat] of BULBS) if (within(box, x0, x1, y0, y1, z0, z1)) return ['body', mat];
    if (within(box, 0.47, 0.54, 0.74, 0.85, -1.69, -1.66)) return ['body', L.reflect];
    if (c[2] < -1.45 && x > 0.5 && c[1] > 0.7) return ['body', L.wine];
    if (within(box, 0, 0.07, 0.62, 0.76, 1.59, 1.69)) return null; // (what held the sign in the grille)
    if (c[2] > 1.62 && c[1] < 0.57) return ['body', L.net];
    if (c[2] > 1.2 && x > 0.31 && c[1] > 0.6 && sizeOf(box) < 0.8) return ['body', L.rim];
    if (within(box, 0, 0.04, 1.35, 1.4, 0.05, 0.12)) return ['cabin', L.hard];
    if (wiper(c)) return ['body', sizeOf(box) > 1 ? L.clad : L.frame];
    if (c[2] < 0.6 && x < 0.56 && c[1] < 1.3 && sizeOf(box) < 1.3) return ['cabin', c[1] > 0.93 && box.hi[0] - box.lo[0] > 0.9 ? L.hard : L.cloth];
    return ['body', c[1] > 0.9 ? L.frame : L.clad];
  },

  extra({ bins }) {
    const body = bins.body;
    // Bowls, lenses and bulbs all face out of the car: some are open at the back and look that way.
    for (const t of body) if ([L.bowl, L.honey, L.glow, L.orange, L.clear].includes(t.mat)) { const ahead = t.v[0][2] > 0 ? 1 : -1; if ((t.n[0][2] + t.n[1][2] + t.n[2][2]) * ahead < -0.3) Object.assign(t, flipped(t)); }
    // (The inner side of the rain guards is the one the driver sees, on both sides of the car; the normals of their thin edges point anywhere.)
    bins.cabin = bins.cabin.map((t) => { if (t.mat < GUARD + OWN) return t; const g = { ...t, mat: t.mat - GUARD }, s = shows(g, EYES[0]) ? g : flipped(g), [a, b, c] = s.v, n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])], d = Math.hypot(...n) || 1; return { ...s, n: s.n.map((m) => (m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0 ? n.map((x) => x / d) : m)) }; });
    // (The red field that throws light back lies so near before its frame that a simpler one stands before it.)
    for (const t of body) if (t.mat === L.reflect && t.v[0][2] < -1.66) t.v = t.v.map(([x, y, z]) => [x, y, z - 0.0025]);
    // The grey bar of the grille was open behind its sign: it runs through.
    const front = [0, 0, 0]; for (const t of body) if (t.mat === L.bar && t.v.every((p) => p[2] > 1.6 && Math.abs(p[0]) < 0.3)) { const [a, b, c] = t.v, wide = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])); for (const n of t.n) if (n[2] > 0.8) { front[1] += n[1] * wide; front[2] += n[2] * wide; } }
    body.push(...face([[-0.038, 0.7468, 1.6508], [0.038, 0.7468, 1.6508], [0.058, 0.7256, 1.661], [-0.058, 0.7256, 1.661]], front, L.bar));
    // Behind the rear number plate there were holes for its lamps and screws: a smooth piece of paint before them.
    flatten(body.filter((t) => t.mat === MAT.paint && t.v[0][2] < -1.55 && t.v[0][1] < 0.6), (p) => p, (p) => p, 0.175, 0.352, 0.468, { list: body, mat: MAT.paint });
    // The sign on the steering wheel sat in a hollow of its own shape.
    const c = Math.cos(RIM.tilt), s = Math.sin(RIM.tilt), [rx, ry, rz] = RIM.at;
    flatten(bins.steering.filter((t) => t.mat === L.hide), ([x, y, z]) => [x - rx, (y - ry) * c + (z - rz) * s, (z - rz) * c - (y - ry) * s], ([x, y, z]) => [x + rx, y * c - z * s + ry, y * s + z * c + rz], 0.03, -0.022, 0.032);
    signs();
    for (const k of Object.keys(bins)) { smooth(bins[k]); bins[k] = thin(bins[k], DULL, { keep: [L.steel] }); }
    hidden(bins, {
      wheels: [WHEEL.at, REAR].map((p) => ({ at: p, radius: WHEEL.radius, half: WHEEL.width / 2 })), eyes: EYES, others: [[0, 1.12, -0.35], [0.26, 1.2, -0.78], [-0.26, 1.2, -0.78]],
      frames: (t) => t.mat !== L.mirror && t.v.some((p) => p[2] < 0.56 && p[2] > -1.5 && p[1] > 0.86) && t.v.every((p) => Math.abs(p[0]) < (t.mat === MAT.paint ? 0.7 : 0.8) && p[2] < 0.75),
    });
    // (Painted edges round the doors, seen from the seat: the cabin's light knows no paint.)
    for (const t of bins.cabin) if (t.mat === MAT.paint) t.mat = L.frame;
    // Nobody inside sees the wipers of the model: the ones that move are the game's, and there would be two pairs.
    bins.body = bins.body.filter((t) => !(t.mat === L.frame && wiper(t.v[0]) && EYES.some((e) => shows(t, e))));
    all = bins.body; room = bins.cabin; rims = bins.wheel; stage({ all, room, rims });
    // The game gives every rim a bright lip; this one is a plain steel wheel under a cover: a dark ring lies before it.
    const lip = (r, x) => Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return [WHEEL.at[0] + x, WHEEL.at[1] + Math.sin(a) * r, WHEEL.at[2] + Math.cos(a) * r]; }), [r0, r1, r2] = [lip(0.1615, 0.0728), lip(0.1665, 0.0748), lip(0.1722, 0.0742)];
    bins.wheel = [...rims]; for (let i = 0; i < 48; i++) { const k = (i + 1) % 48; bins.wheel.push(...face([r0[i], r0[k], r1[k], r1[i]], [1, 0, 0], L.steel), ...face([r1[i], r1[k], r2[k], r2[i]], [1, 0, 0], L.steel)); }
    console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

// ------------------------------------------------------------------

let all = [], room = [], rims = []; const outside = {}, within_ = {};

/** What is written on dash, stalks and gear knob, for High and for Medium. */
const letters = [[], []];
/** What is not taken over, by its place in the picture (left, top, right, bottom, 0..1): plates, screen, dial, the airbag's name, stickers. */
const UNWANTED = [[0, 0, 0.26, 1], [0.26, 0, 0.52, 0.8], [0.6, 0.45, 1, 1]];
function signs() {
  const { parts, colorAt } = readModel(`${process.argv[3] ?? 'car_models/raw'}/alto`), lists = [];
  for (const q of parts) {
    const what = nodeOf(q.path); if (q.material !== 'dash.4' || !/^(dash|dore)$/.test(what)) continue;
    const at = (i) => [-q.p[i * 3] * PLACE.scale, q.p[i * 3 + 1] * PLACE.scale, -q.p[i * 3 + 2] * PLACE.scale + PLACE.z], normal = (k) => [0, 1, 2].map((j) => (j === 1 ? 1 : -1) * k.reduce((s, i) => s + q.n[i * 3 + j], 0));
    for (const p of piecesIn(q, at)) { const u = (p.uv[0] + p.uv[2]) / 2, v = (p.uv[1] + p.uv[3]) / 2; if (UNWANTED.some(([a, b, c, d]) => u > a && v > b && u < c && v < d)) continue; lists.push({ q, tris: p.tris, at, normal, mirror: true }); }
  }
  const look = ([r, g, b]) => (r > 0.5 && g < 0.35 ? L.red : b > r + 0.2 ? L.sky : r + g + b < 0.6 ? null : L.sign);
  [0.0005, 0.001].forEach((high, k) => { letters[k] = written(lists, colorAt, look, high); });
  console.log('signs', letters.map((l) => l.length).join(', '));
}

/** Triangles for each kind of material on High, Medium, Low and from far away, how far a point may move, and below which size a piece goes (m). */
const SHARES = [
  { mats: [MAT.paint], counts: [19000, 6400, 3300, 700], errors: [0.002, 0.004, 0.01, 0.05], soft: 0.6, hold: { where: handle, counts: [0, 1150, 480, 0], errors: [0, 0.0012, 0.0022, 0] } },
  { mats: [L.frame], where: wiper, counts: [1500, 500, 130, 0], errors: [0.0012, 0.002, 0.0025, 0], small: [0, 0, 0.25, 0], dull: true },
  { mats: [L.frame], where: ([x, y, z]) => Math.abs(x) > 0.5 && y > 1 && y < 1.37 && z < -0.69 && z > -1.17, counts: [700, 320, 140, 20], errors: [0.0012, 0.002, 0.0025, 0.02], small: [0, 0, 0.1, 0.3], dull: true }, // the bars in the rear side windows
  { mats: [L.clad, L.frame, L.seal, L.rim], counts: [6900, 2050, 1080, 240], errors: [0.0015, 0.004, 0.01, 0.05], small: [0, 0.02, 0.12, 0.5], dull: true },
  { mats: [L.net], counts: [5200, 2100, 0, 0], errors: [0.0012, 0.002, 0, 0], dull: true }, // (then: see net)
  { mats: [L.bar, L.mirror, L.house], counts: [2900, 1000, 420, 90], errors: [0.002, 0.004, 0.008, 0.03] },
  { mats: null, counts: [8200, 2700, 1100, 260], errors: [0.0015, 0.003, 0.006, 0.02] },
];
/** The honeycomb for Low: thin lines on a dark sheet, where the real one falls to splinters; from far away the sheet alone. */
function net(level) {
  const near = all.filter((t) => t.mat === L.net), z = outermost(near, 1), out = [], half = (y) => 0.375 + 0.055 * Math.min(1, Math.max(0, (0.52 - y) / 0.15)), at = (x, y, over) => [x, y, (z(Math.max(-0.43, Math.min(0.43, x)), Math.max(0.32, Math.min(0.545, y))) ?? 1.69 - 0.24 * x * x) + over];
  out.push(...sheet(level > 2 ? 4 : 8, level > 2 ? 1 : 3, (u, v) => { const y = 0.306 + 0.252 * v; return at((2 * u - 1) * half(y), y, -0.004); }, [0, 0, 1], L.hole));
  if (level > 2) return out;
  // Hexagons as wide as `A` from their middle to a corner, in columns, every other one half a step higher.
  const A = 0.057, H = 0.0595, line = 0.0036, edge = (a, b) => { if (![a, b].every(([x, y]) => Math.abs(x) < half(y) - 0.004 && y > 0.314 && y < 0.55)) return; const d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / d * line, ny = (b[0] - a[0]) / d * line; out.push(...face([[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]].map(([x, y]) => at(x, y, y > 0.5 && Math.abs(x) < 0.27 ? -0.0015 : 0.003)), [0, 0.12, 0.99], L.net)); /* (behind the number plate they lie deeper) */ };
  for (let c = -5; c <= 5; c++) for (let r = -1; r < 5; r++) { const x = c * A * 1.5, y = 0.345 + (r + (c & 1 ? 0.5 : 0)) * H; edge([x - A / 2, y + H / 2], [x + A / 2, y + H / 2]); edge([x + A / 2, y + H / 2], [x + A, y]); edge([x + A, y], [x + A / 2, y - H / 2]); }
  return out;
}
/** The glass of the door mirrors for Low, a little behind the game's own: a simpler one of the model comes through it. */
const panes = () => { const out = [], at = (u, v) => [0.792 + 0.966 * u + 0.013 * v, 0.9852 + 0.9987 * v, 0.4905 - 0.257 * u + 0.049 * v]; out.push(...face([[-0.06, -0.058], [0.05, -0.058], [0.07, -0.03], [0.07, 0.035], [0.05, 0.057], [-0.055, 0.057], [-0.071, 0.03], [-0.071, -0.035]].map(([u, v]) => at(u, v)), [-0.257, 0.051, -0.965], L.mirror)); return [...out, ...out.map(other)]; };
/** The aerial for Medium and Low, and for Low a wall of paint behind the fields in the corners of the bumper, which have cracks round them when they are that simple. */
const mast = () => { const stick = [[-0.508, 1.42, 0.04], [-0.504, 1.42, 0.034], [-0.502, 1.514, -0.092], [-0.505, 1.514, -0.087]]; return [...face(stick, [1, 0, 0], L.frame), ...face(stick, [-1, 0, 0], L.frame)]; };
const small = () => {
  const corner = sheet(3, 1, (u, v) => { const x = 0.455 + 0.2 * u, y = 0.44 + 0.105 * v; return [x, y, 1.625 - 0.9 * (x - 0.455) * (x - 0.36)]; }, [0.3, 0, 0.95], MAT.paint);
  return [...mast(), ...corner, ...corner.map(other), ...sheet(4, 1, (u, v) => [-0.52 + 1.04 * u, 0.235 + 0.06 * v, 1.5], [0, 0, 1], L.clad)]; // (and a dark strip under the bumper)
};
/** The lock of the boot: not on Low, whose shape says where the police car's word goes, and that is right there (police.test.ts looks after it). */
const lock = (t) => t.mat === L.bar && t.v.every(([x, y, z]) => Math.abs(x) < 0.04 && y > 0.76 && y < 0.84 && z < -1.6);
const back = (level) => (level > 1 ? all.filter((t) => t.mat !== L.mirror && !lock(t)) : level ? all.map((t) => (t.mat === L.mirror ? { ...t, v: t.v.map(([x, y, z]) => [x, y, z + 0.004]) } : t)) : all);
const body = (level) => madeLit(back(level), SHARES, level, { what: 'body', keep: [L.hole], extra: level > 1 ? [...net(level), ...panes(), ...(level === 2 ? small() : [])] : level ? mast() : [] }, outside);
/** The same for the inside; High is made by the tool. */
const ROOM = [
  // (The dash first: on Low the driver looks at it all the time, and in one pot with floor and doors its hood fell over the dials.)
  { mats: [L.hard, L.dark, L.gloss, L.frame], where: ([x, y, z]) => z > 0.32 && y > 0.6 && y < 1.1 && Math.abs(x) < 0.66, counts: [0, 4700, 1850, 170], errors: [0, 0.0012, 0.0022, 0.03], small: [0, 0.008, 0.028, 0.2], dull: true },
  { mats: [L.hard, L.lamp], where: ([x, y, z]) => y > 1.2 && z > 0.12 && Math.abs(x) < 0.13, counts: [0, 700, 0, 0], errors: [0, 0.0012, 0, 0], dull: true }, // the mirror and the lamp over it (then: middleMirror)
  { mats: [L.cloth, L.linen], counts: [0, 4100, 1050, 330], errors: [0, 0.0025, 0.006, 0.03] },
  { mats: [L.cream], where: ([x, y, z]) => z > 0.2 && y < 0.8 && Math.abs(x) < 0.598, counts: [0, 2000, 440, 110], errors: [0, 0.002, 0.003, 0.03], small: [0, 0, 0.03, 0.2] }, // under the dash
  { mats: [L.cream], counts: [0, 1300, 420, 110], errors: [0, 0.002, 0.003, 0.03], small: [0, 0, 0.04, 0.2] },
  { mats: [L.frame, L.seal], where: ([x, y]) => Math.abs(x) > 0.36 && y > 0.98, counts: [0, 1100, 420, 60], errors: [0, 0.0015, 0.003, 0.03], small: [0, 0.01, 0.08, 0.3], dull: true }, // round the side windows
  { mats: [L.silver, L.gloss], counts: [0, 2200, 680, 100], errors: [0, 0.0015, 0.003, 0.02], small: [0, 0, 0.012, 0.15] },
  { mats: [L.hard, L.frame], where: ([x, y, z]) => Math.abs(x) > 0.5 && y > 0.45 && y < 1.02 && z > -0.42 && z < 0.66, counts: [0, 1500, 620, 60], errors: [0, 0.0015, 0.003, 0.03], small: [0, 0.014, 0.07, 0.45], dull: true }, // the doors in front
  { mats: [L.hard, L.dark, L.frame, L.clad, L.seal], counts: [0, 1000, 300, 130], errors: [0, 0.002, 0.008, 0.04], small: [0, 0.014, 0.2, 0.45], dull: true },
  { mats: null, counts: [0, 1500, 360, 100], errors: [0, 0.002, 0.006, 0.03], small: [0, 0, 0.04, 0.2] },
];
/** The mirror in the middle for Low, its arm, and the lamp over it: a plate a little bigger than the game's glass, right behind it, is its frame. */
function middleMirror() {
  const out = [], ring = [[-0.11, -0.02], [-0.098, -0.034], [0.098, -0.034], [0.11, -0.02], [0.11, 0.02], [0.098, 0.034], [-0.098, 0.034], [-0.11, 0.02]], at = ([x, y], z, by = 1) => [x * by, 1.2674 + y * by, z + 0.02 * y], front = ring.map((q) => at(q, 0.244)), rear = ring.map((q) => at(q, 0.268, 0.9));
  out.push(...face(front, [0, 0, -1], L.hard), ...face(rear, [0, 0, 1], L.hard)); for (let i = 0; i < 8; i++) { const k = (i + 1) % 8, [x, y] = [ring[i][0] + ring[k][0], ring[i][1] + ring[k][1]]; out.push(...face([front[i], front[k], rear[k], rear[i]], [x * 0.3, y, 0], L.hard)); }
  const bar = (a, b, w, mat) => { for (const [i, k] of [[0, 1], [1, 2], [2, 3], [3, 0]]) { const c = [[-w, -w], [w, -w], [w, w], [-w, w]], p = (e, q) => [e[0] + q[0], e[1], e[2] + q[1]]; out.push(...face([p(a, c[i]), p(a, c[k]), p(b, c[k]), p(b, c[i])], [c[i][0] + c[k][0], 0, c[i][1] + c[k][1]], mat)); } };
  bar([0, 1.293, 0.258], [0, 1.347, 0.205], 0.012, L.hard);
  const box = (w, y0, y1, z0, z1, mat) => { const c = [[-w, z0], [w, z0], [w, z1], [-w, z1]], s = 0.8; out.push(...face(c.map(([x, z]) => [x * s, y0, z]), [0, -1, 0], mat)); for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; out.push(...face([[a[0] * s, y0, a[1]], [b[0] * s, y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [a[0] + b[0], -0.02, a[1] + b[1] - z0 - z1], mat)); } };
  box(0.048, 1.338, 1.372, 0.158, 0.22, L.hard); box(0.041, 1.322, 1.339, 0.166, 0.21, L.lamp); return out;
}
function cabin(level, tool) {
  // Between the doors, and by the passenger's feet, one looked past the trim at the road: dark sheets behind it, under the floor and before the feet.
  const behind = [1, -1].flatMap((s) => sheet(1, 1, (u, v) => [s * (0.69 - 0.02 * v), 0.24 + 0.68 * v, -0.66 + 1.4 * u], [-s, 0, 0], L.hard)); behind.push(...sheet(2, 2, (u, v) => [-0.69 + 1.38 * u, 0.242, -1.2 + 1.94 * v], [0, 1, 0], L.carpet), ...sheet(2, 1, (u, v) => [-0.69 + 1.38 * u, 0.242 + 0.4 * v, 0.76], [0, 0, -1], L.hard));
  if (!level) return and(and(tool, letters[0]), behind, 0.4);
  // Walls behind doors and dash, and a floor: what is made that simple has gaps, and one would see the road through them. And the button of the hazard lights.
  const walls = level !== 2 ? [] : [...face([[-0.0275, 0.922, 0.4895], [-0.0055, 0.922, 0.4895], [-0.0165, 0.94, 0.4965]], [0, 0.35, -0.94], L.red), ...[1, -1].flatMap((s) => sheet(5, 2, (u, v) => [s * (0.632 - 0.012 * v), 0.32 + 0.6 * v, -1.15 + 1.78 * u], [-s, 0, 0], L.hard))];
  const list = level < 2 ? room : room.filter((t) => t.mat === L.carpet || t.v[0][1] > (t.v[0][2] < -0.45 ? 0.55 : t.v[0][2] > 0.2 && t.mat !== L.cream ? 0.6 : 0.42)); // (what lies by the feet nobody makes out)
  const m = madeLit(list, ROOM, level, { what: 'inside', extra: level === 2 ? [...walls, ...sheet(2, 4, (u, v) => { const y = 0.45 + 0.46 * v; return [-0.55 + 1.1 * u, y, -0.985 - 0.33 * (y - 0.45) - 0.35 * (y - 0.45) ** 2]; }, [0, 0, -1], L.cloth), ...sheet(3, 6, (u, v) => [-0.63 + 1.26 * u, 0.29, -1.3 + 2.1 * v], [0, 1, 0], L.carpet), ...sheet(3, 1, (u, v) => [-0.63 + 1.26 * u, 0.29 + 0.4 * v, 0.8], [0, 0, -1], L.hard)] : [] }, within_, 0.02); return level < 2 ? and(and(m, letters[1]), behind, 0.4) : level < 3 ? and(inward(m, 0.46, 1.25), middleMirror()) : inward(m, 0.46, 1.25);
}
const wheel = (level) => wheelLevel(rims, WHEEL, level === 2 ? [[[L.cover], 300], [[L.steel], 90, -0.6]] : [[[L.cover], 44, 0.6]], level === 2 ? [] : farBand(MAT.rubber));
