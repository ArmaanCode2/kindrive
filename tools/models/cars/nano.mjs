// What is special about the Nano when it is made from its model (bakeCar.mjs).
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { simplify, weld } from '../mesh.mjs';
import { and, around, face, farBand, flatten, flipped, hidden, inward, madeLit, other, piecesIn, seen, sheet, simpler, sizeOf, smooth, solid, stage, wheelLevel, within, withOwn } from '../refine.mjs';
import { rounder } from '../rounder.mjs';

/** In the file it is wider than it is high: this makes body (1.496 m) and track (1.31 m) those of the real one. */
const WIDE = 0.88;
const PLACE = { scale: 1.257, quarter: true, wide: WIDE, x: 0.006, y: -0.045, z: -0.2 };
const WHEEL = { at: [0.661, 0.241, 1.057], radius: 0.242, width: 0.15 }, REAR = [0.661, 0.241, -1.21];
/** The steering wheel in the model, and where ours is: larger (the one of the model is as small as a toy), a little nearer, and rounder (what is made narrower is an egg). */
const RIM0 = [0.3505, 1.019, 0.4595], RIM = { at: [0.327, 1.02, 0.445], tilt: 0.395, radius: 0.168 }, RIM_BY = 1.2;
/** Its wheels are 12 inch ones in thick tyres: those of the model are larger. What it has of a rim is made smaller by RIM_IN. */
const RIM_OF = 0.7, RIM_IN = RIM_OF / 0.825;
const nearer = (l) => l.map((t) => ({ ...t, v: t.v.map(([x, y, z]) => [x, WHEEL.at[1] + (y - WHEEL.at[1]) * RIM_IN, WHEEL.at[2] + (z - WHEEL.at[2]) * RIM_IN]) }));
/** The front seats stand this much further back than in the model, or the driver would sit at the dash. */
const BACK = 0.11;
/** And this much higher, or the driver would look at the dash and not over it. Their feet stay on the floor: a seat grows from there. */
const UP = 0.075;
/** And they get narrower toward the head: the car is so narrow that whoever looks round to the back (lookRound.ts) has no other room to put their head. */
const taper = ([x, y, z]) => { const middle = Math.sign(x) * 0.315, t = Math.min(1, Math.max(0, (y - 0.95) / 0.25)); return [middle + (x - middle) * (1 - 0.16 * t * t * (3 - 2 * t)), y, z]; };
/** A point of a front seat, where it is in the car. */
const sit = ([x, y, z]) => { const [a, b, c] = taper([x, y, z - BACK]); return [a, b + UP * Math.min(1, Math.max(0, (b - 0.32) / 0.2)), c]; };

const looks = {
  // Outside: black plastic, rubber, black frames, what is behind gaps, the nets.
  clad: { color: 0x131416, surface: [0.18, 0, 0, 0], metal: 0, rough: 0.58 },
  seal: { color: 0x090a0b, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.78 },
  frame: { color: 0x0a0b0c, surface: [0.45, 0, 0, 0], metal: 0, rough: 0.42 },
  hole: { color: 0x050506, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  net: { color: 0x212327, surface: [0.25, 0, 0, 0], metal: 0, rough: 0.6 },
  mirror: { color: 0x8b979d, surface: [0.6, 0, 0, 0], metal: 0.7, rough: 0.15 },
  pipe: { color: 0xc3c8cc, surface: [0.5, 0, 0, 0], metal: 0.95, rough: 0.16 },
  // Wheels: silver steel with round holes, a black cap with a bright ring.
  steel: { color: 0x74797e, surface: [0.4, 0, 0, 0], metal: 0.6, rough: 0.36 },
  cap: { color: 0x111214, surface: [0.85, 0, 0, 0], metal: 0.1, rough: 0.28 },
  ring: { color: 0xc9ced3, surface: [0.5, 0, 0, 0], metal: 0.95, rough: 0.14 },
  // Headlamps: the housing, its bowl, the ring round the lens, orange.
  /** The lens is clear by day; what shines is a small one in its middle (MAT.head). */
  lens: { color: 0xa9b3ba, surface: [0.95, 0.24, 0, 0], metal: 0.35, rough: 0.1 },
  house: { color: 0x9aa2a8, surface: [0.85, 0.05, 0, 0], metal: 0.85, rough: 0.22 },
  bowl: { color: 0xb4bdc3, surface: [0.9, 0.1, 0, 0], metal: 0.9, rough: 0.16 },
  socket: { color: 0x74797e, surface: [0.6, 0.04, 0, 0], metal: 0.6, rough: 0.3 },
  /** All of the headlamp but its lens and the orange, on Low and from far away: there it has a few large faces, and as polished as above they mirrored the blue sky. */
  calm: { color: 0x868c91, surface: [0.3, 0.05, 0, 0], metal: 0.15, rough: 0.6 },
  honey: { color: 0xf0820c, surface: [0.95, 0, 0, 0], metal: 0.2, rough: 0.24 },
  fog: { color: 0x98a1a7, surface: [0.9, 0.03, 0, 0], metal: 0.92, rough: 0.2 },
  // Tail lamps.
  wine: { color: 0x5e070b, surface: [0.45, 0, 0.09, 0], metal: 0, rough: 0.42 },
  glow: { color: 0x8a0d0c, surface: [0.9, 0, 0.6, 0], metal: 0.1, rough: 0.2 },
  reflect: { color: 0x9a0d10, surface: [0.95, 0, 0.3, 0], metal: 0, rough: 0.2 },
  clear: { color: 0xc4cacd, surface: [0.95, 0, 0, 0], metal: 0.6, rough: 0.2 },
  // The inside: black plastic, its glossy one, limed wood, light door panels, the check (light, both ways, dark), leather, carpet, roof, silver, signs.
  hard: { color: 0x151517, surface: [0.16, 0, 0, 0], metal: 0, rough: 0.6 },
  gloss: { color: 0x08090a, surface: [0.75, 0, 0, 0], metal: 0, rough: 0.28 },
  dark: { color: 0x060607, surface: [0.05, 0, 0, 0], metal: 0, rough: 0.9 },
  birch: { color: 0x7b7466, surface: [0.3, 0, 0, 0], metal: 0, rough: 0.5 },
  panel: { color: 0x777671, surface: [0.18, 0, 0, 0], metal: 0, rough: 0.6 },
  white: { color: 0x8e8b83, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  grey: { color: 0x54534f, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  black: { color: 0x33322f, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  /** What hangs from the roof. */
  lining: { color: 0x59584f, surface: [0.05, 0, 0, 0], metal: 0, rough: 0.8 },
  hide: { color: 0x121214, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.55 },
  /** The rim of the steering wheel: on Low it is a ring made by hand. */
  round: { color: 0x121214, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.55 },
  grip: { color: 0x0c0c0d, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.75 },
  carpet: { color: 0x1c1b1c, surface: [0, 0, 0, 0], metal: 0, rough: 0.98 },
  roof: { color: 0x2a292a, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  silver: { color: 0x85898d, surface: [0.45, 0, 0, 0], metal: 0.6, rough: 0.3 },
  red: { color: 0xb3161a, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  sign: { color: 0xc3c6c9, surface: [0.2, 0, 0, 0], metal: 0, rough: 0.6 },
  belt: { color: 0x101011, surface: [0, 0, 0, 0], metal: 0, rough: 0.85 },
  duck: { color: 0xc48a08, surface: [0.55, 0, 0, 0], metal: 0, rough: 0.4 },
  beak: { color: 0xc4430a, surface: [0.5, 0, 0, 0], metal: 0, rough: 0.4 },
  /** The player's colour inside: painted metal on doors and dash. */
  coat: { color: 0xb4b4b4, surface: [0.7, 0, 0, 1], metal: 0.1, rough: 0.4 },
  // The lines round the doors on Low: a very dark paint, so that the word on the doors of the police car (policePaint.ts) may lie over them.
  line: { color: 0x141414, surface: [0.1, 0, 0, 1], metal: 0, rough: 0.7 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));
/** Marks on a material until `extra` has done its work: it goes back with a front seat; it goes with the steering column; cloth, that only stands in the way of light. TURN: a thin shell that looks the wrong way in the model (it is drawn from both sides there). */
const SEAT = 100, COLUMN = 300, CLOTH = 901, DOOR = 1000, TURN = 2000;
/** Where heads are: seven places in front, three behind. */
const EYES = [[0.315, 1.3, 0.03], [0.315, 1.345, 0.03], [0.27, 1.275, 0.06], [0.35, 1.315, 0], [0.315, 1.22, -0.04], [-0.315, 1.3, 0.03], [-0.28, 1.27, -0.02], [0, 1.15, -0.2], [0.29, 1.28, -0.72], [-0.29, 1.28, -0.72]];
/** Can this triangle be seen from there, if nothing is in the way? */
const shows = ({ v: [a, b, c] }, eye) => { const [x, y, z] = [b, c, eye].map((p) => p.map((v, k) => v - a[k])); return (x[1] * y[2] - x[2] * y[1]) * z[0] + (x[2] * y[0] - x[0] * y[2]) * z[1] + (x[0] * y[1] - x[1] * y[0]) * z[2] > 0; };
/** The wiper of the windscreen lies here. */
const mount = (t) => t.v.every(([x, y, z]) => Math.abs(x) < 0.07 && y < 1.3 && z < -1.3), rearWiper = (t) => t.v.every(([x, y, z]) => z < -1.3 && y > 1.15 && y < 1.3 && Math.abs(x) < 0.45), wiper = (p) => p[1] > 1.12 && p[1] < 1.26 && p[2] > 0.81 && p[2] < 1.05 && Math.abs(p[0]) < 0.56;
const spans = (b, k) => b.hi[k] - b.lo[k];

export default {
  licence: 'Changed from "Tata Nano" by BumpkinCZ, CC BY 4.0.',
  place: PLACE,
  wheel: { ...WHEEL, side: 1 },
  rim: RIM_OF,
  steering: RIM,
  looks,
  counts: { wheel: withOwn([4800, 1500, 400, 60], (k) => wheel(k)), body: withOwn([44000, 15000, 6500, 1600], (k) => body(k)), glass: [2400, 1000, 420, 90], cabin: withOwn([50000, 16000, 4600, 1000], (k) => cabin(k)), steering: withOwn([8000, 3400, 900, 100], (k) => (k === 2 ? steering() : null)), shell: withOwn([6500, 3000, 900, 200], (k, s) => (k < 2 ? null : inward(k > 2 ? s : madeLit(above, ABOVE, 2, { what: 'above' }, {}, 0.02), 0.46, 1.4))) },
  lamps: { head: { lo: [0.33, 0.7, 1.15], hi: [0.6, 0.9, 1.39] }, tail: { lo: [0.5, 0.86, -1.44], hi: [0.625, 1.33, -1.25] } },

  sort(q) { const to = put(q); return to && !Array.isArray(to[0]) && wrongWay(q) ? [to[0], TURN + to[1]] : to; },

  extra({ bins }) {
    // Front seats go back, the steering column goes along with its wheel; that one becomes round and larger.
    const move = (t, f) => { t.v = t.v.map(f); };
    for (const l of Object.values(bins)) for (const t of l) if (t.mat >= TURN) { t.mat -= TURN; Object.assign(t, flipped(t)); }
    for (const t of bins.cabin) { if (t.mat >= COLUMN) { t.mat -= COLUMN; move(t, ([x, y, z]) => [x + RIM.at[0] - RIM0[0], y, z]); } else if (t.mat >= SEAT) { t.mat -= SEAT; move(t, sit); } }
    for (const t of bins.steering) { move(t, ([x, y, z]) => [RIM.at[0] + (x - RIM0[0]) / WIDE * RIM_BY, RIM.at[1] + (y - RIM0[1]) * RIM_BY, RIM.at[2] + (z - RIM0[2]) * RIM_BY]); t.n = t.n.map(([x, y, z]) => { const d = Math.hypot(x * WIDE, y, z) || 1; return [x * WIDE / d, y / d, z / d]; }); }
    // The sign on the steering wheel sat in a hollow of its own shape.
    const co = Math.cos(RIM.tilt), si = Math.sin(RIM.tilt), [rx, ry, rz] = RIM.at;
    flatten(bins.steering.filter((t) => t.mat === L.hide), ([x, y, z]) => [x - rx, (y - ry) * co + (z - rz) * si, (z - rz) * co - (y - ry) * si], ([x, y, z]) => [x + rx, y * co - z * si + ry, y * si + z * co + rz], 0.038, -0.024, 0.036);
    const doors = bins.body.filter((t) => t.mat === DOOR + MAT.paint); for (const t of doors) t.mat = MAT.paint;
    // (The halves of the model have normals of their own that do not meet in the middle, and some corners are far too sharp: the paint gets new ones.)
    anew(bins.body.filter((t) => t.mat === MAT.paint), 0.8);
    cloth = clothOf(); hung(bins); doorBands = [0, 1, 2, 3].map((level) => behindDoors(doors, level)); lines = doorPaths(doors);
    for (const k of Object.keys(bins)) smooth(bins[k]);
    // Arcs where the model has corners: arches, lamps, windows, the hood over the dials.
    bins.body = [...rounder(bins.body.filter((t) => t.mat !== MAT.led), { least: 0.0008 }), ...bins.body.filter((t) => t.mat === MAT.led)]; bins.cabin = rounder(bins.cabin, { least: 0.0009 }); bins.shell = rounder(bins.shell, { least: 0.0009 }); bins.steering = rounder(bins.steering, { least: 0.0009 });
    // (The cloth stands in the way of light and sight, too.)
    const stuff = cloth.flatMap(plainCloth); bins.cabin.push(...stuff);
    hidden(bins, {
      wheels: [WHEEL.at, REAR].map((p) => ({ at: p, radius: WHEEL.radius, half: WHEEL.width / 2 })), eyes: EYES.slice(0, 7), others: EYES.slice(7),
      // (The door mirrors, too: the car is so short that they are nearer than the world is drawn.)
      // (Not the rear wiper, and not what is left of its mount in the rubber: on the edge of the window they looked like holes.)
      frames: (t) => t.mat !== L.mirror && t.mat !== L.reflect && !(t.mat === L.frame && rearWiper(t)) && !(t.mat === L.seal && mount(t)) && (t.v.some((p) => p[2] < 0.64 && p[2] > -1.45 && p[1] > 0.9) && t.v.every((p) => Math.abs(p[0]) < (t.mat === MAT.paint ? 0.69 : 0.725) && p[2] < 0.8) || t.v.every((p) => p[1] > 0.88 && p[1] < 1.21 && p[2] > 0.5 && p[2] < 0.62 && Math.abs(p[0]) > 0.67)),
    });
    bins.cabin = bins.cabin.filter((t) => t.mat !== CLOTH);
    // (The game has wipers of its own that move: from the seat the one of the model is not to be seen.)
    bins.body = bins.body.filter((t) => !(t.mat === MAT.black && EYES.slice(0, 7).some((e) => shows(t, e))));
    for (const t of bins.cabin) if (t.mat === MAT.paint) t.mat = L.coat;
    // (The rubber round the windows is one thin sheet that looks out of the car: here its inner side is wanted. Low does without.)
    simple = bins.cabin; bins.cabin = simple.map((t) => ((t.mat === L.seal || t.mat === L.coat) && !EYES.slice(0, 7).some((e) => shows(t, e)) ? flipped(t) : t)); above = bins.shell;
    all = bins.body; room = bins.cabin; rims = bins.wheel = nearer(bins.wheel); hub = bins.steering.filter((t) => t.mat === L.hide || t.mat === L.birch); block.of = simplify(weld([...room, ...stuff]), 16000);
    stage({ all, room, rims });
    console.log('to the tool:', Object.entries(bins).map(([k, l]) => `${k} ${l.length}`).join(', '));
  },
};

/** Where a triangle goes and what it is made of. */
function put({ m, o, c, n, box }) {
  const x = Math.abs(c[0]);
  switch (m) {
    // ---- paint.
    case 'carpaint':
      if (/Object_12$/.test(o)) return null;
      if (within(box, 0, 0.56, 0.43, 0.57, -1.53, -1.49)) return null; // (the net before the engine: ours is below)
      if (within(box, 0, 0.2, 0.42, 0.56, 1.5, 1.56)) return null; // (round the number plate)
      if (within(box, 0.39, 0.6, 1, 1.12, 0.67, 0.87) || within(box, 0.58, 0.68, 0.32, 1.15, -1.14, 0.7)) return ['cabin', L.coat]; // on the dash, and the doors from inside
      return ['body', (within(box, 0.64, 0.72, 0.32, 1.14, -1.13, 0.7) ? DOOR : 0) + MAT.paint];
    // (The wiper has a material of its own: playerModels.ts leaves it out for whoever sits in the car, where the game has wipers that move.)
    case 'outdoor_plastic': return ['body', wiper(c) ? MAT.black : L.frame];
    // ---- glass: only its outer side. The lamps are open, so that one sees into them.
    case 'Transparent_Glass': {
      if (spans(box, 0) > 0.9) return c[2] > 0 ? (n[1] * 0.5 + n[2] > 0.2 ? ['glass', MAT.screen] : null) : n[1] * 0.3 - n[2] > 0.2 ? ['glass', MAT.glass] : null;
      return n[0] * Math.sign(c[0]) > 0.25 ? ['glass', MAT.glass] : null;
    }
    case 'Architectural_Glass': return within(box, 0.4, 0.5, 0.76, 0.86, 1.2, 1.25) ? ['body', L.lens] : null;
    case 'red_glass': return null;
    case 'chrome_orage': return ['body', L.honey];
    case 'chrome_red':
      if (c[1] < 0.5) return spans(box, 0) > 0.05 ? ['body', L.wine] : null; // (its ribs: see `small`)
      return ['body', sizeOf(box) < 0.03 ? MAT.led : sizeOf(box) > 0.5 ? L.wine : L.glow];
    // ---- what is polished. (Signs on boot, wheels and steering wheel go.)
    case 'chrome':
      if (/Object_(5|7|9)$/.test(o) || within(box, 0, 0.06, 1.07, 1.17, -1.45, -1.39) || x > 0.7 && c[1] < 0.3) return null;
      if (c[2] > 0.9) return ['body', c[1] < 0.5 ? L.fog : sizeOf(box) > 0.2 ? L.house : L.ring];
      if (within(box, 0.68, 0.9, 1.07, 1.2, 0.5, 0.52)) return ['body', L.mirror];
      if (within(box, 0, 0.16, 1.38, 1.47, 0.28, 0.31)) return null; // (the mirror in the middle: ours is below)
      if (c[2] < -0.8) return ['body', c[1] < 0.4 ? L.pipe : L.clear];
      return ['cabin', L.silver];
    case 'plastic_mat':
      if (within(box, 0, 0.62, 0.3, 0.65, -1.02, -0.58)) return [['body', L.clad], ['cabin', L.hard]]; // under the rear seat
      if (within(box, 0, 0.45, 0.27, 0.41, 1.34, 1.47)) return ['body', L.hole]; // behind the grille
      if (within(box, 0, 0.2, 0.42, 0.56, 1.5, 1.56) || within(box, 0, 0.2, 0.42, 0.56, -1.55, -1.5)) return null; // (the plates)
      if (within(box, 0, 0.16, 1.38, 1.55, 0.28, 0.41)) return null; // (the mirror in the middle)
      if (within(box, 0.03, 0.1, 1.02, 1.11, 0.68, 0.83) || within(box, 0.5, 0.57, 0.95, 1.01, 0.57, 0.64)) return ['cabin', L.gloss]; // vents
      if (within(box, 0.03, 0.09, 0.42, 0.64, -0.11, 0.06)) return ['cabin', SEAT + L.hard];
      if (within(box, 0, 0.76, 0.2, 0.54, -1.49, 0.75) && sizeOf(box) > 2) return [['body', L.clad], ['cabin', TURN + L.hard]]; // the floor, from below and from above
      return ['body', c[1] < 0.6 ? L.clad : within(box, 0.67, 0.76, 0.88, 1.06, 0.5, 0.62) ? L.clad : L.seal];
    // ---- the inside. The cloth is cut into its checks below, dials and screens are drawn by the game (src/render/cars/nano.ts).
    case 'lether_polyuretan':
      if (within(box, 0.23, 0.48, 0.88, 1.08, 0.4, 0.545)) return ['steering', L.hide];
      if (within(box, 0.23, 0.48, 0.82, 1.06, 0.48, 0.8)) return ['cabin', COLUMN + L.hard];
      if (within(box, 0.48, 0.65, 0.94, 1.52, 0.26, 0.94)) return ['shell', L.hard];
      return ['cabin', L.hard];
    case 'wood': return x > 0.2 ? ['steering', L.birch] : ['cabin', L.birch];
    case 'kuze_nova': return ['cabin', L.panel];
    case 'speaker': return ['cabin', L.gloss];
    case 'sedacky': return null;
    case 'carpet': return c[1] > 1.4 ? ['shell', L.roof] : within(box, 0, 0.6, 0.3, 0.54, -0.16, 0.27) ? ['cabin', SEAT + L.carpet] : ['cabin', L.carpet];
    case 'centralni_display': case 'radio': case 'klimatizace': return ['cabin', L.gloss];
    case 'plastic_mat_red': return ['cabin', c[1] < 0.7 ? SEAT + L.red : L.red];
    case 'kuze_nova_cerna': return c[2] > 0.38 && x > 0.2 ? ['steering', L.round] : ['cabin', c[2] < 0 && c[2] > -0.4 ? SEAT + L.hide : L.hide];
    case 'perfored_leadher': return c[2] > 0 ? ['steering', L.grip] : ['cabin', L.hide];
    case 'Matal_solid_paint_black': return c[0] > 0 && c[2] > 0 && spans(box, 0) > 0.05 ? ['wheel', L.steel] : null; // (the cap: see `cap`)
    case 'pneu': return null;
    default: throw new Error(m);
  }
}
/** Shells whose normals point into the car. */
function wrongWay({ m, box }) {
  if (m === 'Matal_solid_paint_black') return true;
  if (m === 'outdoor_plastic') return within(box, 0, 0.56, 1.12, 1.25, 0.8, 1.05) && sizeOf(box) > 0.3;
  if (m === 'chrome') return within(box, 0.47, 0.62, 0.3, 0.44, 1.31, 1.39);
  if (m === 'carpaint') return within(box, 0.46, 0.66, 0.42, 1.6, -0.26, -0.14);
  if (m === 'carpet') return within(box, 0.12, 0.49, 0.7, 1.24, -1.17, -1.03);
  return m === 'lether_polyuretan' && (within(box, 0.06, 0.65, 0.3, 0.7, -1.03, 0.62) && sizeOf(box) > 1 || within(box, 0.58, 0.65, 0.3, 0.95, 0.58, 0.76));
}


// ------------------------------------------------------------------

let all = [], room = [], simple = [], above = [], rims = [], cloth = [], doorBands = [], lines = [], hub = []; const outside = {}, block = {};

/** A three.js shape, turned (rad, about x, y, z) and put in its place. */
const put3 = (g, mat, at, turn = [0, 0, 0], size = 1) => solid(g, mat, new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), Array.isArray(size) ? new THREE.Vector3(...size) : new THREE.Vector3(size, size, size)));
/** A rod from a to b. */
const rod = (a, b, thick, mat, sides = 12, end = thick) => { const u = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), l = u.length(); return solid(new THREE.CylinderGeometry(end, thick, l, sides), mat, new THREE.Matrix4().compose(new THREE.Vector3(...a).addScaledVector(u, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), u.normalize()), new THREE.Vector3(1, 1, 1))); };
/** A box with round edges, `fine`: how round. */
const cushion = (w, h, d, round, mat, at, turn, fine = 4) => {
  const s = new THREE.Shape(), a = w / 2 - round, b = h / 2 - round, e = Math.min(0.004, d / 3); s.moveTo(-a, -h / 2); s.lineTo(a, -h / 2); s.absarc(a, -b, round, -Math.PI / 2, 0); s.lineTo(w / 2, b); s.absarc(a, b, round, 0, Math.PI / 2); s.lineTo(-a, h / 2); s.absarc(-a, b, round, Math.PI / 2, Math.PI); s.lineTo(-w / 2, -b); s.absarc(-a, -b, round, Math.PI, Math.PI * 1.5);
  return put3(new THREE.ExtrudeGeometry(s, { depth: d - 2 * e, bevelSize: e * 0.8, bevelThickness: e, bevelSegments: Math.min(2, fine), curveSegments: fine }).translate(0, 0, e - d / 2), mat, at, turn);
};
const pair = (l) => [...l, ...l.map(other)];

/**
 * Things for the inside that the model does not have, for each level: knobs, slats, handbrake, stalks, pedals, belts, and who sits on the dash. On Low only what one makes out.
 */
function handmade(level) {
  const out = [], n = (x) => Math.max(5, Math.round(x * [1, 0.5, 0.3][level])), fine = [4, 2, 1][level];
  // Three knobs under the vents: a silver ring, a black cap with a ridge to hold, a white mark.
  for (const [x, y, z, ny, nz] of [[0, 1.004, 0.509, 0.861, -0.509], [0.0695, 0.983, 0.4795, 0.737, -0.677], [-0.0695, 0.983, 0.4795, 0.737, -0.677]]) {
    const lift = level > 1 ? 0.007 : 0, at = (d, up = 0) => [x, y + ny * (d + lift) - nz * up, z + nz * (d + lift) + ny * up], axis = [Math.atan2(ny, -nz) + Math.PI, 0, 0];
    out.push(...put3(new THREE.TorusGeometry(0.0208, 0.0024, level > 1 ? 3 : n(8), level > 1 ? 12 : n(28)), L.silver, at(0.0035), axis), ...rod(at(-0.006), at(0.009), 0.0185, L.gloss, n(24), 0.0165)); if (level < 2) out.push(...put3(new THREE.BoxGeometry(0.006, 0.031, 0.008), L.hard, at(0.0115), axis));
    out.push(...put3(new THREE.BoxGeometry(0.0024, 0.012, 0.0014), L.sign, at(level < 2 ? 0.0159 : 0.0095, 0.0085), axis));
  }
  // Slats in the two round vents; on Low they are dark ovals before the holes.
  if (level > 1) out.push(...pair(face(Array.from({ length: 10 }, (_, i) => [0.0625 + 0.0265 * Math.cos(i * Math.PI / 5), 1.0755 + 0.0295 * Math.sin(i * Math.PI / 5), 0.7035]), [0, 0, -1], L.gloss)));
  else for (const s of [-1, 1]) for (const k of [-1.5, -0.5, 0.5, 1.5]) out.push(...put3(new THREE.BoxGeometry(0.05 - 0.011 * Math.abs(k), 0.0028, 0.012), L.hard, [s * 0.0625, 1.0755 + k * 0.0125, 0.7085], [0.35, 0, 0]));
  // The handbrake between the seats.
  out.push(...cushion(0.075, 0.075, 0.2, 0.014, L.hard, [0, 0.468, -0.21], [0, 0, 0], fine), ...rod([0, 0.558, -0.135], [0, 0.6, -0.045], 0.0145, L.hide, n(14), 0.0165), ...rod([0, 0.605, -0.034], [0, 0.6105, -0.0225], 0.0065, L.red, n(10)));
  if (level < 2) out.push(...rod([0, 0.5, -0.255], [0, 0.565, -0.12], 0.009, L.silver, n(10)), ...put3(new THREE.SphereGeometry(0.0165, n(14), n(8)), L.hide, [0, 0.6, -0.045]));
  // Two stalks behind the steering wheel, and three pedals.
  for (const s of [-1, 1]) { const x = RIM.at[0]; out.push(...rod([x + s * 0.03, 1.03, 0.505], [x + s * 0.125, 1.052, 0.492], 0.0065, L.hard, n(10), 0.0055), ...rod([x + s * 0.112, 1.049, 0.4938], [x + s * 0.15, 1.0578, 0.4886], 0.0085, L.gloss, n(12), 0.007)); if (level < 2) out.push(...rod([x + s * 0.108, 1.0481, 0.4943], [x + s * 0.112, 1.049, 0.4938], 0.0088, L.silver, n(12))); }
  for (const [x, w, h] of [[0.41, 0.055, 0.05], [0.325, 0.06, 0.05], [0.235, 0.04, 0.095]]) out.push(...(level < 2 ? cushion(w, h, 0.012, 0.008, L.grip, [x, 0.455, 0.685], [0.62, 0, 0], fine) : face([[x - w / 2, 0.455 - h * 0.4, 0.66], [x + w / 2, 0.455 - h * 0.4, 0.66], [x + w / 2, 0.455 + h * 0.4, 0.69], [x - w / 2, 0.455 + h * 0.4, 0.69]], [0, 0.6, -0.8], L.grip)), ...(level < 2 ? rod([x, 0.462, 0.695], [x, 0.62, 0.79], 0.007, L.hard, n(8)) : []));
  // Belts on the pillars, with their loop and the handle to set them.
  const strap = (y) => [(y < 1.06 ? 0.612 : 0.612 - 0.19 * (y - 1.06) - 0.06 * Math.max(0, y - 1.2)) - 0.009, y, -0.235 + 0.02 * Math.max(0, y - 1)];
  out.push(...pair(sheet(1, level < 2 ? 8 : 2, (u, v) => { const [x, y, z] = strap(0.46 + 0.8 * v); return [x, y, z + (u - 0.5) * 0.046]; }, [-1, 0, 0], L.belt)));
  if (level < 2) out.push(...pair([...cushion(0.062, 0.03, 0.012, 0.008, L.hard, [strap(1.27)[0] - 0.004, 1.272, -0.23], [0, -Math.PI / 2, -0.2], fine), ...cushion(0.034, 0.075, 0.014, 0.008, L.hard, [strap(1.3)[0], 1.325, -0.23], [0, -Math.PI / 2, -0.2], fine)]));
  // The walls of the footwells and behind the dash: the model is open there, and one would see the road.
  out.push(...pair(sheet(2, 2, (u, v) => [0.606 - 0.02 * u * v, 0.24 + 0.69 * v, 0.56 + 0.42 * u], [-1, 0, 0], L.carpet)), ...sheet(3, 1, (u, v) => [-0.6 + 1.2 * u, 0.3 + 0.84 * v, 0.955], [0, 0, -1], L.carpet), ...pair(face([[0.638, 0.4, -0.36], [0.638, 0.4, -0.1], [0.638, 1, -0.1], [0.638, 1, -0.36]], [-1, 0, 0], L.hard)));
  if (level > 1) out.push(...sheet(3, 5, (u, v) => [-0.63 + 1.26 * u, 0.305, -1.25 + 2.2 * v], [0, 1, 0], L.carpet), ...pair(sheet(4, 1, (u, v) => [0.655, 0.32 + 0.6 * v, -1.1 + 1.7 * u], [-1, 0, 0], L.hard)));
  // On Low a dark core in the seats: cloth and shell made so simple gape here and there, and one saw through the seat.
  if (level > 1) for (const [rows, x] of [[[[0.58, -0.262, 0.195], [0.9, -0.318, 0.185], [1.15, -0.375, 0.135], [1.35, -0.405, 0.06]].map(([y, z, half]) => [y + UP, z, half]), 0.315], [[[0.74, -0.99, 0.26], [1.12, -1.09, 0.23]], 0.32]]) for (let i = 0; i + 1 < rows.length; i++) { const [[a, b, c], [d, e, g]] = [rows[i], rows[i + 1]], l = face([[x - c, a, b], [x + c, a, b], [x + g, d, e], [x - g, d, e]], [0, 0.2, 1], L.hide); out.push(...pair([...l, ...l.map(flipped)])); }
  // Who sits on the shelf under the windscreen: a small rubber duck, looking at the driver.
  const on = new THREE.Matrix4().makeRotationY(2.6).setPosition(-0.27, 1.158, 0.862), duck = (g, mat, at, size, lean = 0) => out.push(...put3(g, mat, at, [lean, 0, 0], size).map((t) => ({ mat, v: t.v.map((p) => new THREE.Vector3(...p).applyMatrix4(on).toArray()), n: t.n.map((p) => new THREE.Vector3(...p).transformDirection(on).toArray()) }))), ball = (a, b) => new THREE.SphereGeometry(1, n(a), n(b));
  duck(ball(20, 12), L.duck, [0, 0.019, 0], [0.0215, 0.0195, 0.029]); duck(ball(18, 12), L.duck, [0, 0.05, 0.012], 0.0165); duck(new THREE.ConeGeometry(0.0095, 0.022, n(10)), L.duck, [0, 0.032, -0.029], 1, -0.75); duck(ball(12, 6), L.beak, [0, 0.0465, 0.0295], [0.0085, 0.0028, 0.009]);
  for (const s of [-1, 1]) { if (level < 2) duck(ball(12, 8), L.duck, [s * 0.0195, 0.022, -0.004], [0.0055, 0.0105, 0.017]); duck(level > 1 ? new THREE.SphereGeometry(1, 4, 2) : ball(8, 6), L.dark, [s * 0.0082, 0.0545, 0.0258], [0.0031, 0.0037, 0.0022]); }
  return out;
}
/** What hangs on parts of the car: sun visors, a short aerial, the third brake light on the rear window. */
function hung(bins) {
  for (const s of [-1, 1]) bins.shell.push(...cushion(0.3, 0.115, 0.013, 0.02, L.lining, [s * 0.27, 1.528, 0.186], [Math.PI / 2 - 0.34, 0, 0]));
  bins.body.push(...rod([0, 1.592, -0.93], [0, 1.603, -0.945], 0.012, L.frame, 14, 0.008), ...rod([0, 1.6, -0.94], [0, 1.735, -1.075], 0.0036, L.frame, 8, 0.0022), ...cushion(0.24, 0.018, 0.016, 0.006, L.reflect, [0, 1.514, -1.106], [-0.7, 0, 0]));
}
/** Every corner gets the normal of all faces round it that look nearly the same way (`cos`), the large ones first. */
function anew(list, cos) {
  const key = (p) => p.map((x) => Math.round(x * 5000)).join(), round = new Map(), faces = list.map((t) => { const [a, b, c] = t.v, e = b.map((x, j) => x - a[j]), g = c.map((x, j) => x - a[j]), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], d = Math.hypot(...n) || 1; return { n, u: n.map((x) => x / d) }; });
  list.forEach((t, i) => t.v.forEach((p) => { const k = key(p); let l = round.get(k); if (!l) round.set(k, (l = [])); l.push(i); }));
  list.forEach((t, i) => { const u = faces[i].u; t.n = t.v.map((p) => { const s = [0, 0, 0]; for (const k of round.get(key(p))) { const f = faces[k]; if (f.u[0] * u[0] + f.u[1] * u[1] + f.u[2] * u[2] > cos) for (let j = 0; j < 3; j++) s[j] += f.n[j]; } const d = Math.hypot(...s) || 1; return s.map((x) => x / d); }); });
}
/** The lines round the doors are open in the model: one saw through the car. A dark band behind their front, rear and lower edges. */
function behindDoors(doors, level) {
  if (level > 1) return []; const out = [], rows = [20, 14][level], columns = [14, 9][level], deep = [0.016, 0.018][level], half = 0.02;
  const band = (l) => { for (let i = 0; i + 1 < l.length; i++) if (l[i] && l[i + 1]) out.push(...face([l[i][0], l[i + 1][0], l[i + 1][1], l[i][1]], [1, 0, 0], L.hole)); };
  for (const z of [0, 1]) {
    const list = doors.filter(isDoor(z)), x = (p) => p[0] - deep;
    for (const way of [-1, 1]) band(Array.from({ length: rows }, (_, i) => { const y = 0.36 + 0.76 * i / (rows - 1), p = last(list, 2, y, way); return p ? [[x(p), y, p[2] - way * half], [x(p), y, p[2] + way * half]] : null; }));
    band(Array.from({ length: columns }, (_, i) => { const at = (z ? -1.08 : -0.22) + 0.88 * i / (columns - 1), p = last(list, 1, at, -1); return p && p[1] < 0.7 ? [[x(p), p[1] + half, at], [x(p), p[1] - half, at]] : null; }));
  }
  return pair(out);
}
/** The front (0) or the rear door (1) of the left side. */
const isDoor = (z) => (t) => { const m = (t.v[0][2] + t.v[1][2] + t.v[2][2]) / 3; return t.v[0][0] > 0 && (z ? m < -0.21 : m > -0.21); };
/** The last place of a door along `k` (1: down, 2: along the car) where its other place is `at`; `way`: which end. */
const last = (list, k, at, way) => { const o = 3 - k; let best = null; for (const t of list) for (let i = 0; i < 3; i++) { const a = t.v[i], b = t.v[(i + 1) % 3]; if ((a[o] - at) * (b[o] - at) > 0 || a[o] === b[o]) continue; const s = (at - a[o]) / (b[o] - a[o]), p = a.map((x, j) => x + (b[j] - x) * s); if (!best || (p[k] - best[k]) * way > 0) best = p; } return best; };
/** On Low lines that thin would fall to dots: there they are drawn on the paint. Where they run: [y, z, x], one after the other. */
const doorPaths = (doors) => {
  const [a, b] = [0, 1].map((z) => doors.filter(isDoor(z))), rows = (list, way, from, to, n) => Array.from({ length: n }, (_, i) => { const y = from + (to - from) * i / (n - 1); const p = last(list, 2, y, way); return [y, p[2], p[0]]; }), low = (list, from, to, n) => Array.from({ length: n }, (_, i) => { const z = from + (to - from) * i / Math.max(1, n - 1), p = last(list, 1, z, -1); return [p[1], z, p[0]]; });
  return [[...low(b, -0.72, -0.24, 5), ...low(a, -0.18, 0.59, 8), ...rows(a, 1, 0.36, 0.93, 8)], rows(a, -1, 0.345, 1.045, 8), [...low(b, -0.72, -0.72, 1), ...rows(b, -1, 0.37, 1.06, 9)]];
};
/** They follow the paint as it is on this level (`paint`), a hair before it: a point wherever it bends by a millimetre, or its flat faces would cut them to dashes. */
function doorLines(paint) {
  const half = 0.0042, near = paint.filter((t) => t.v.some((p) => p[0] > 0.6)), out = [];
  const on = (y, z, model) => { let x = 0; for (const { v: [a, b, c] } of near) { const d = (b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2]); if (Math.abs(d) < 1e-9) continue; const s = ((y - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (z - a[2])) / d, t = ((b[1] - a[1]) * (z - a[2]) - (y - a[1]) * (b[2] - a[2])) / d; if (s >= -0.02 && t >= -0.02 && s + t <= 1.02) x = Math.max(x, a[0] + (b[0] - a[0]) * s + (c[0] - a[0]) * t); } return x || model; };
  const bends = (l) => { if (l.length < 3) return l; const [a, b] = [l[0], l.at(-1)], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let most = 0, at = 0; l.forEach((p, i) => { const f = Math.hypot(p[0] - a[0], p[1] - a[1]) / long, off = Math.hypot(...p.map((v, k) => v - a[k] - (b[k] - a[k]) * f)); if (off > most) { most = off; at = i; } }); return most < 0.001 ? [a, b] : [...bends(l.slice(0, at + 1)), ...bends(l.slice(at)).slice(1)]; };
  for (const path of lines) {
    const fine = path.flatMap((p, i) => { const q = path[i + 1]; if (!q) return [p]; const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.008)); return Array.from({ length: n }, (_, k) => p.map((v, j) => v + (q[j] - v) * k / n)); }), l = bends(fine.map(([y, z, x]) => [y, z, on(y, z, x)]));
    const at = l.map(([y, z, x], i) => { const [p, q] = [l[Math.max(0, i - 1)], l[Math.min(l.length - 1, i + 1)]], d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u = -(q[1] - p[1]) / d * half, w = (q[0] - p[0]) / d * half; return [[y + u, z + w, 0.0025], [y, z, 0.0065], [y - u, z - w, 0.0025]].map(([a, b, up]) => [Math.max(x, on(a, b, x)) + up, a, b]); });
    // (Its middle stands out: seen from ahead or from behind a flat one is thinner than a pixel, and on Low, where nothing is smoothed, it falls to dashes.)
    for (let i = 0; i + 1 < at.length; i++) for (const k of [0, 1]) out.push(...face([at[i][k], at[i + 1][k], at[i + 1][k + 1], at[i][k + 1]], [1, 0, 0], L.line));
  }
  console.log('door lines', out.length); return pair(out);
}

// ---- the checked cloth. The texture of the model has light and dark bands of the same width both ways; where two dark ones cross it is dark, where one crosses a light one grey.
const PERIOD = 0.25, FROM = 0.0612, DARK = 0.506;
/** Its pieces: { p, n, uv, i }. */
function clothOf() {
  const { parts } = readModel(`${process.argv[3] ?? 'car_models/raw'}/nano`), q = parts.find((k) => k.material === 'sedacky'), out = [];
  const at = (i) => [q.p[i * 3 + 2] * PLACE.scale * WIDE + PLACE.x, q.p[i * 3 + 1] * PLACE.scale + PLACE.y, -q.p[i * 3] * PLACE.scale + PLACE.z], normal = (i) => { const v = [q.n[i * 3 + 2] / WIDE, q.n[i * 3 + 1], -q.n[i * 3]], d = Math.hypot(...v) || 1; return v.map((x) => x / d); };
  for (const piece of piecesIn(q, at)) {
    // (Only the front seats move.)
    const seat = piece.lo[2] > -0.4 && piece.hi[2] < 0.4 && piece.hi[2] - piece.lo[2] > 0.1 && Math.min(Math.abs(piece.lo[0]), Math.abs(piece.hi[0])) < 0.2, ids = new Map(), m = { p: [], a: [], i: [], lo: piece.lo, hi: piece.hi };
    for (const tri of piece.tris) {
      const v = tri.map(at), n = tri.map(normal), e = v[1].map((x, j) => x - v[0][j]), g = v[2].map((x, j) => x - v[0][j]), f = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], order = f.reduce((s, x, j) => s + x * (n[0][j] + n[1][j] + n[2][j]), 0) < 0 ? [2, 1, 0] : [0, 1, 2];
      for (const k of order) {
        const uv = [q.uv[tri[k] * 2], q.uv[tri[k] * 2 + 1]], id = [...v[k].map((x) => Math.round(x * 5000)), ...n[k].map((x) => Math.round(x * 12)), ...uv.map((x) => Math.round(x * 2000))].join(); let j = ids.get(id);
        if (j === undefined) { ids.set(id, (j = m.p.length / 3)); m.p.push(...(seat ? sit(v[k]) : v[k])); m.a.push(...n[k], ...uv); }
        m.i.push(j);
      }
    }
    out.push({ ...m, p: Float32Array.from(m.p), a: Float32Array.from(m.a), i: Uint32Array.from(m.i) });
  }
  console.log('cloth', out.map((m) => m.i.length / 3).join(' ')); return out;
}
const plainCloth = ({ p, a, i }) => Array.from({ length: i.length / 3 }, (_, t) => { const k = [i[t * 3], i[t * 3 + 1], i[t * 3 + 2]]; return { v: k.map((j) => [p[j * 3], p[j * 3 + 1], p[j * 3 + 2]]), n: k.map((j) => [a[j * 5], a[j * 5 + 1], a[j * 5 + 2]]), mat: CLOTH }; });
/** Cut along the edges of its bands. `error`: how far the cloth may move, m; `period`: a wider check has fewer pieces. */
function checks(q, error, period = PERIOD) {
  const [index] = error ? MeshoptSimplifier.simplifyWithAttributes(q.i, q.p, 3, q.a, 5, [0.02, 0.02, 0.02, 0.27, 0.27], null, 0, error, ['ErrorAbsolute']) : [q.i], out = [];
  const lineAt = (k) => FROM + (Math.floor(k / 2) + (k & 1 ? DARK : 0)) * period, bandOf = (t) => { const s = (t - FROM) / period, k = Math.floor(s); return k * 2 + (s - k < DARK ? 0 : 1); };
  /** What of a piece lies between two lines of one of the two ways (3 + 3 + `axis`). */
  const cut = (poly, axis, edge, sign) => { const r = [], d = (v) => (v[6 + axis] - edge) * sign; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], x = d(a), y = d(b); if (x >= 0) r.push(a); if ((x > 1e-7 && y < -1e-7) || (x < -1e-7 && y > 1e-7)) { const s = x / (x - y); r.push(a.map((v, j) => v + (b[j] - v) * s)); } } return r; };
  for (let t = 0; t < index.length; t += 3) {
    const tri = [0, 1, 2].map((k) => { const j = index[t + k]; return [q.p[j * 3], q.p[j * 3 + 1], q.p[j * 3 + 2], ...q.a.subarray(j * 5, j * 5 + 5)]; }), span = (axis) => { const l = tri.map((v) => v[6 + axis]); return [bandOf(Math.min(...l) + 1e-6), bandOf(Math.max(...l) - 1e-6)]; };
    const [u0, u1] = span(0), [v0, v1] = span(1);
    for (let u = u0; u <= u1; u++) {
      let strip = tri; if (u > u0) strip = cut(strip, 0, lineAt(u), 1); if (u < u1) strip = cut(strip, 0, lineAt(u + 1), -1); if (strip.length < 3) continue;
      for (let v = v0; v <= v1; v++) {
        let cell = strip; if (v > v0) cell = cut(cell, 1, lineAt(v), 1); if (v < v1) cell = cut(cell, 1, lineAt(v + 1), -1);
        const mat = [L.white, L.grey, L.black][(u & 1 ? 0 : 1) + (v & 1 ? 0 : 1)];
        for (let k = 1; k + 1 < cell.length; k++) { const c = [cell[0], cell[k], cell[k + 1]]; out.push({ v: c.map((w) => w.slice(0, 3)), n: c.map((w) => { const d = Math.hypot(w[3], w[4], w[5]) || 1; return [w[3] / d, w[4] / d, w[5] / d]; }), mat }); }
      }
    }
  }
  return out;
}
const clothAt = [null, null, null, null];
/** The cloth at a level: what nobody can see of it is left out. On Low the check is twice as wide, and the small fields in the doors are plain; from far away it has a few large fields. */
function checked(level) {
  if (clothAt[level]) return clothAt[level];
  const calm = (q, count, error) => plainCloth({ ...q, i: MeshoptSimplifier.simplifyWithAttributes(q.i, q.p, 3, q.a, 5, [0.05, 0.05, 0.05, 0, 0], null, Math.min(q.i.length, count * 3), error, ['ErrorAbsolute', 'Permissive'])[0] }).map((t) => ({ ...t, mat: L.grey }));
  if (level > 2) { clothAt[3] = cloth.filter((q) => q.i.length > 900).flatMap((q) => checks(q, 0.08, PERIOD * 4)); console.log('cloth 3', clothAt[3].length); return clothAt[3]; }
  const door = (q) => q.hi[0] - q.lo[0] < 0.05, rear = (q) => q.hi[2] < -0.5, list = cloth.flatMap((q) => (level > 1 && (door(q) || rear(q) && q.hi[1] < 0.8) ? calm(q, 20, 0.01) : checks(q, rear(q) ? [0.0015, 0.008, 0.012][level] : [0.0018, 0.022, 0.045][level], level > 1 ? PERIOD * 2 : PERIOD))), sight = seen(list, room, around(level ? 24 : 40, level ? 0 : -0.2), level > 1 ? EYES.slice(0, 2) : EYES, 0.003);
  const l = list.filter((_, i) => sight[i]); console.log('cloth', level, list.length, '->', l.length); return (clothAt[level] = l);
}

// ---- nets: hexagons `A` from their middle to a corner. `opening(y)`: half the width of what they fill at a height, `y0` to `y1`; `z(x)`: where they are; `way`: which way they look; `but(x, y)`: not here.
function hexagons({ A, line, y0, y1, opening, z, way, but }) {
  const out = [], H = A * Math.sqrt(3), most = Math.max(opening(y0), opening((y0 + y1) / 2), opening(y1)), inside = ([x, y]) => y >= y0 && y <= y1 && Math.abs(x) <= opening(y) && !but?.(x, y);
  const edge = (a, b) => {
    // (What reaches beyond the opening is cut off there, not left out.)
    if (!inside(a) && !inside(b)) return; const at = (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]; let from = 0, to = 1; while (from < 1 && !inside(at(from))) from += 0.05; while (to > from && !inside(at(to))) to -= 0.05; if (to - from < 0.06) return; [a, b] = [at(from), at(to)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / d * line, ny = (b[0] - a[0]) / d * line; out.push(...face([[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]].map(([x, y]) => [x, y, z(x)]), [0, 0.12, 0.99 * way], L.net));
  };
  const c1 = Math.ceil(most / A / 1.5) + 1; for (let c = -c1; c <= c1; c++) for (let r = -1; r <= (y1 - y0) / H + 1; r++) { const x = c * A * 1.5, y = y0 + (r + (c & 1 ? 0.5 : 0)) * H; edge([x - A / 2, y + H / 2], [x + A / 2, y + H / 2]); edge([x + A / 2, y + H / 2], [x + A, y]); edge([x + A, y], [x + A / 2, y - H / 2]); }
  return out;
}
/** Before the engine, over the whole width behind the number plate, on a dark sheet; and in the front grille behind its bars. */
function nets(level) {
  const half = (y) => 0.51 - 0.02 * (y - 0.45) / 0.055 - 0.045 * Math.max(0, (y - 0.515) / 0.036) ** 2, z = (x) => -1.5275 + 0.0975 * x * x, out = sheet(level > 2 ? 4 : 10, 1, (u, v) => { const x = (2 * u - 1) * 0.515; return [x, 0.44 + 0.12 * v, z(x) + 0.008]; }, [0, 0, -1], L.hole);
  // (On the simple levels the dark sheet behind the front grille by hand, too: that of the model fell apart, and one saw the floor through the grille.)
  if (level > 1) out.push(...sheet(level > 2 ? 3 : 5, 1, (u, v) => { const x = (2 * u - 1) * 0.475; return [x, 0.262 + 0.155 * v, 1.437 - 0.2 * x * x]; }, [0, 0, 1], L.hole)); if (level > 2) return out;
  out.push(...hexagons({ A: [0.0105, 0.0135, 0.024][level], line: [0.0013, 0.0016, 0.0025][level], y0: 0.444, y1: 0.557, opening: (y) => half(y) + 0.004, z, way: -1, but: (x, y) => Math.abs(x) < 0.21 && y > 0.455 && y < 0.545 }));
  if (level < 2) out.push(...hexagons({ A: [0.014, 0.019][level], line: [0.0014, 0.0018][level], y0: 0.276, y1: 0.41, opening: () => 0.462, z: (x) => 1.44 - 0.2 * x * x, way: 1 }));
  return out;
}

/** The glass of the door mirrors, a hair behind the game's own: made simpler that of the model would come through it. */
const panes = (level) => { const n = [28, 20, 12, 8][level]; return pair(face(Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, soft = (v) => Math.sign(v) * Math.abs(v) ** 0.5; return [0.7897 + 0.0755 * soft(Math.cos(a)), 1.1297 + 0.0515 * soft(Math.sin(a)), 0.5108]; }), [0, 0, -1], L.mirror)); };
/** Triangles for each kind of material on High, Medium, Low and from far away, how far a point may move, and below which size a piece goes (m). */
const SHARES = [
  { mats: [MAT.paint], counts: [21000, 0, 0, 700], errors: [0.0005, 0, 0, 0.05], soft: 0.6 },
  { mats: [L.clad, L.frame, L.seal, MAT.black], counts: [8200, 2400, 1070, 260], errors: [0.0005, 0.0025, 0.008, 0.05], small: [0, 0.02, 0.1, 0.5], dull: true },
  { mats: [MAT.led], counts: [2400, 850, 240, 0], errors: [0.0006, 0.001, 0.003, 0] },
  // (Each lamp has a share of its own: in one pot those with many small faces took it all, and the others tore.)
  { mats: [L.honey], counts: [1100, 420, 120, 40], errors: [0.0005, 0.002, 0.004, 0.02] },
  { mats: [L.clear], counts: [760, 380, 140, 30], errors: [0.0005, 0.002, 0.004, 0.02] },
  { mats: [L.fog], counts: [530, 260, 110, 30], errors: [0.0005, 0.0015, 0.003, 0.02] },
  { mats: [L.calm], counts: [0, 0, 260, 70], errors: [0, 0, 0.003, 0.02] },
  { mats: null, counts: [6200, 1500, 430, 110], errors: [0.0005, 0.002, 0.005, 0.02] },
];
/**
 * The paint on Medium and Low: thinned as on High, by how much it bends and not by its shape alone, and with the normals of the model. By its shape the light ran in waves
 * over the bumpers and the arches.
 */
const smoothPaint = (level) => { const l = all.filter((t) => t.mat === MAT.paint); return level > 1 ? simpler(l, 3130 / l.length, 0.014, 0.6) : simpler(l, 6000 / l.length, 0.006, 0.5); };
/**
 * What the lamps of the model lack: the small amber one on either wing, a drop with its point ahead ([x, y, z] of its edge on the paint), the bright middle of
 * the headlamp's lens, the bar in the tail lamp, and the ribs of the fog lamp behind, which were a tangle of splinters.
 */
const DROP = [[0.6921, 0.829, 0.862], [0.6918, 0.845, 0.84], [0.6922, 0.855, 0.81], [0.6939, 0.853, 0.778], [0.6961, 0.84, 0.762], [0.6978, 0.825, 0.764], [0.6976, 0.816, 0.785], [0.6957, 0.817, 0.82]];
function small(level) {
  // (From far away the lens alone would be too dark at night.)
  if (level > 2) return pair(face(Array.from({ length: 6 }, (_, i) => [0.455 + 0.03 * Math.cos(i * Math.PI / 3), 0.812 + 0.03 * Math.sin(i * Math.PI / 3), 1.244]), [0, 0, 1], MAT.head));
  const out = [], middle = [0, 1, 2].map((k) => DROP.reduce((v, p) => v + p[k], 0) / DROP.length), at = (i, by, x) => { const p = DROP[i % DROP.length]; return [p[0] + x, middle[1] + (p[1] - middle[1]) * by, middle[2] + (p[2] - middle[2]) * by]; };
  const away = (i) => { const p = at(i, 1, 0), q = [0, p[1] - middle[1], p[2] - middle[2]], d = Math.hypot(...q); return q.map((x) => x / d); }, rows = level ? [[1, -0.005], [0.9, 0.0045]] : [[1, -0.004], [0.96, 0.002], [0.72, 0.0052]];
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < DROP.length; i++) { const lean = k ? 1.6 : 0.5, n = [i, i + 1, i + 1, i].map((j) => { const a = away(j), d = Math.hypot(1, lean); return [lean / d, a[1] / d, a[2] / d]; }); out.push(...face([at(i, ...rows[k]), at(i + 1, ...rows[k]), at(i + 1, ...rows[k + 1]), at(i, ...rows[k + 1])], [lean, n[0][1], n[0][2]], MAT.amber, n)); }
  out.push(...face(DROP.map((_, i) => at(i, ...rows.at(-1))), [1, 0, 0], MAT.amber));
  out.push(...put3(new THREE.SphereGeometry(1, [24, 14, 8][level], [6, 4, 2][level], 0, 2 * Math.PI, 0, Math.PI / 2).rotateX(Math.PI / 2), MAT.head, [0.455, 0.812, 1.2372], [0, 0, 0], [0.0165, 0.0165, 0.0065]));
  // The bar between the two chambers of the clear part behind, right across it: the indicator is over it, the reversing light under it.
  const [p, q] = [[0.5475, -1.4095], [0.6185, -1.3775]], flat = (y) => [[p[0], y, p[1]], [q[0], y, q[1]], [q[0], y, q[1] + 0.01], [p[0], y, p[1] + 0.01]];
  out.push(...face(flat(0.9905), [0, 1, 0], L.seal), ...face(flat(0.9865), [0, -1, 0], L.seal), ...face([[p[0], 0.9865, p[1]], [q[0], 0.9865, q[1]], [q[0], 0.9905, q[1]], [p[0], 0.9905, p[1]]], [0, 0, -1], L.seal));
  // Behind the black slat before the rear wheel: at its top one saw through the car.
  out.push(...face([[0.668, 0.3, -0.66], [0.668, 0.28, -0.8], [0.668, 0.62, -1.04], [0.668, 0.7, -1.03], [0.668, 0.66, -0.9], [0.668, 0.45, -0.72]], [1, 0, 0], L.hole));
  const ribs = [16, 10, 1][level], one = [], edge = (i, up) => [(up ? 0.0605 : 0.047) * (2 * i / ribs - 1), up ? 0.4235 : 0.377, -1.5345]; for (let i = 0; i < ribs; i++) one.push(...face([edge(i, 0), edge(i + 1, 0), edge(i + 1, 1), edge(i, 1)], [0, 0, -1], L.reflect, ribs > 1 ? [-0.7, 0.7, 0.7, -0.7].map((x) => [x, 0, -0.71]) : null));
  return [...pair(out), ...one];
}
/** The end of the exhaust: a polished sleeve one can look into, round on every level. */
function exhaust(level) {
  if (level > 2) return []; const n = [28, 18, 12][level];
  const [x, y] = [0.0005, 0.3035], tube = (line, mat, out) => solid(new THREE.LatheGeometry(line.map(([r, z]) => new THREE.Vector2(r, z)), n), mat, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, 0)).map((t) => { const c = [0, 1].map((j) => (t.v[0][j] + t.v[1][j] + t.v[2][j]) / 3 - [x, y][j]), n = [0, 1, 2].map((j) => t.n[0][j] + t.n[1][j] + t.n[2][j]); return (c[0] * n[0] + c[1] * n[1]) * out + n[2] * -0.05 < 0 ? flipped(t) : t; });
  return [...tube([[0.0315, -1.43], [0.0325, -1.535], [0.0315, -1.5385]], L.pipe, 1), ...tube([[0.0315, -1.5385], [0.0285, -1.537], [0.0275, -1.47]], L.pipe, -1), ...face(Array.from({ length: n }, (_, i) => [x + 0.0275 * Math.cos(i / n * 2 * Math.PI), y + 0.0275 * Math.sin(i / n * 2 * Math.PI), -1.475]), [0, 0, -1], L.hole)];
}
/** The aerial for Medium and Low, two crossed blades: a round one so thin falls to dots when it is made simpler. */
const aerial = (t) => t.mat === L.frame && t.v.every(([x, y, z]) => Math.abs(x) < 0.01 && y > 1.598 && z < -0.93 && z > -1.09);
const mast = () => [[[1, 0, 0], [0, 0.7, 0.7]], [[0, 0.7, 0.7], [1, 0, 0]]].flatMap(([w, n]) => { const at = (y, z, by) => [w[0] * by, y + w[1] * by, z + w[2] * by], l = face([at(1.6, -0.94, -0.0042), at(1.6, -0.94, 0.0042), at(1.737, -1.077, 0.003), at(1.737, -1.077, -0.003)], n, L.frame); return [...l, ...l.map(flipped)]; });
const body = (level) => { const paint = level === 1 || level === 2 ? smoothPaint(level) : []; return madeLit(all.map((t) => (level > 1 && [L.house, L.bowl, L.socket, L.ring].includes(t.mat) ? { ...t, mat: L.calm } : t)).filter((t) => t.mat !== L.mirror && !(level && aerial(t)) && !(level > 1 && (t.mat === L.hole || t.mat === L.frame && rearWiper(t) || t.mat === L.seal && mount(t) && t.v.some((p) => p[1] > 1.2)))), SHARES, level, { what: 'body', keep: level < 2 ? [L.hole] : [], extra: [...nets(level), ...panes(level), ...doorBands[level], ...paint, ...(level === 1 || level === 2 ? mast() : []), ...(level === 2 ? doorLines(paint) : []), ...small(level), ...exhaust(level)] }, outside); };
const ROOM = [
  // (The dash first: on Low the driver looks at it all the time.)
  { mats: [L.hard, L.gloss, L.hide, L.seal, L.frame], where: ([x, y, z]) => z > 0.4 && y > 0.6 && y < 1.33 && Math.abs(x) < 0.66, counts: [11500, 2250, 950, 150], errors: [0.0005, 0.0012, 0.0024, 0.03], small: [0, 0.008, 0.03, 0.2], dull: true },
  { mats: [L.birch], counts: [7000, 1550, 520, 110], errors: [0.0005, 0.001, 0.0016, 0.03] },
  { mats: [L.coat, L.clad], where: ([x, y, z]) => Math.abs(x) > 0.67 && y > 0.88 && z > 0.49, counts: [1500, 0, 0, 0], errors: [0.0005, 0, 0, 0] }, // the door mirrors
  { mats: [L.coat], where: ([x, y, z]) => z > 0.6 && y > 0.98 && Math.abs(x) < 0.6, counts: [600, 300, 130, 30], errors: [0.0005, 0.0012, 0.002, 0.02] }, // round the pads on the dash
  { mats: [L.panel, L.coat], counts: [2300, 750, 260, 90], errors: [0.0005, 0.0015, 0.004, 0.03], small: [0, 0, 0.03, 0.2] },
  { mats: [L.silver, L.red, L.mirror], counts: [2000, 600, 130, 0], errors: [0.0005, 0.0015, 0.003, 0], small: [0, 0, 0.018, 0] },
  { mats: null, counts: [9600, 1300, 280, 280], errors: [0.0005, 0.002, 0.005, 0.03], small: [0, 0.01, 0.05, 0.2], dull: true },
];
/**
 * The mirror in the middle, by hand: that of the model hangs beside the driver's head, where one never sees it. This one is glued to the windscreen, turned to
 * the driver, right behind the game's glass (src/render/cars/nano.ts: the same place, turn and lean).
 */
const GLASS = { at: [0, 1.385, 0.45], turn: 0.24, lean: -0.05 };
function middleMirror(level) {
  const way = new THREE.Matrix4().makeRotationY(-GLASS.turn).multiply(new THREE.Matrix4().makeRotationX(GLASS.lean)), e = new THREE.Euler().setFromRotationMatrix(way), to = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(way).add(new THREE.Vector3(...GLASS.at)).toArray(), n = [16, 10, 6][level];
  return [...cushion(0.256, 0.08, 0.034, 0.032, L.hard, to(0, 0, 0.0205), [e.x, e.y, e.z], [6, 4, 2][level]), ...rod(to(0, 0.012, 0.03), [0, 1.451, 0.4885], 0.0075, L.hard, n, 0.0065), ...rod([0, 1.4455, 0.487], [0, 1.4595, 0.4935], 0.021, L.hard, n, 0.023)];
}
/**
 * The housing of a door mirror for Medium and Low, closed all round: made simple, that of the model fell to pieces beside the driver. Behind the game's glass a frame
 * with corners as square as the glass, then the shell (a little smaller than that of the body, which one sees from outside), then its foot down to the door.
 */
function housing(level) {
  const n = [0, 20, 12][level], soft = (v, k) => Math.sign(v) * Math.abs(v) ** k, at = (i, [w, h, z, x = 0.7897, y = 1.1297, k = 0.42]) => { const a = ((i + 0.5) / n) * 2 * Math.PI; return [x + soft(Math.cos(a), k) * w, y + soft(Math.sin(a), k) * h, z]; }, out = [], mid = (l) => [0, 1, 2].map((k) => l.reduce((s, p) => s + p[k], 0) / l.length);
  const ring = (a, b, mat, way) => { for (let i = 0; i < n; i++) { const [p, q, u, v] = [at(i, a), at(i + 1, a), at(i + 1, b), at(i, b)], c = mid([p, q, u, v]), m = way ?? [c[0] - 0.79, (c[1] - 1.122) * 1.4, Math.max(0, c[2] - 0.54)], normal = (r) => (way ? way : [(r[0] - 0.79) / 0.087, (r[1] - 1.122) / 0.066, Math.max(0, r[2] - 0.53) / 0.045]); out.push(...face([p, q, u, v], m, mat, [p, q, u, v].map(normal))); } };
  const inner = [0.073, 0.049, 0.5095], rim = [0.0805, 0.0565, 0.508], edge = [0.082, 0.061, 0.5095, 0.79, 1.126, 0.5], wide = [0.0805, 0.0635, 0.528, 0.79, 1.12, 0.62], back = [0.071, 0.056, 0.553, 0.788, 1.12, 0.7], end = [0.045, 0.034, 0.576, 0.783, 1.122, 0.8];
  ring(inner, rim, L.frame, [0, 0, -1]); ring(rim, edge, L.coat, [0, 0, -1]); ring(edge, wide, L.coat); ring(wide, back, L.coat); ring(back, end, L.coat);
  out.push(...face(Array.from({ length: n }, (_, i) => at(i, end)), [0, 0, 1], L.coat));
  // Its foot: from the door up into the shell, wide along the car and thin across it; where it meets the shell it is painted, too.
  const foot = [[0.895, 0.678, 0.702, 0.526, 0.606], [0.93, 0.682, 0.71, 0.52, 0.605], [0.97, 0.682, 0.722, 0.514, 0.592], [1.0, 0.687, 0.73, 0.512, 0.582], [1.03, 0.697, 0.739, 0.511, 0.573], [1.05, 0.703, 0.747, 0.511, 0.568], [1.105, 0.72, 0.775, 0.514, 0.558]].filter((_, i) => level < 2 || i !== 2 && i !== 4), sides = level < 2 ? 12 : 6;
  const on = ([y, x0, x1, z0, z1], i) => { const a = ((i + 0.5) / sides) * 2 * Math.PI, k = (v) => Math.sign(v) * Math.abs(v) ** 0.6; return [(x0 + x1) / 2 + k(Math.cos(a)) * (x1 - x0) / 2, y, (z0 + z1) / 2 + k(Math.sin(a)) * (z1 - z0) / 2]; }, turn = (i) => { const a = ((i + 0.5) / sides) * 2 * Math.PI; return [Math.cos(a), -0.2, Math.sin(a) * 0.6]; };
  for (let k = 0; k + 1 < foot.length; k++) for (let i = 0; i < sides; i++) { const l = [on(foot[k], i), on(foot[k], i + 1), on(foot[k + 1], i + 1), on(foot[k + 1], i)], m = turn(i + 0.5); out.push(...face(l, m, k + 2 < foot.length ? L.clad : L.coat, [turn(i), turn(i + 1), turn(i + 1), turn(i)])); }
  return pair(out);
}
/** (Of the model: the door mirrors, which these two levels have by hand.) */
const doorMirror = (t) => (t.mat === L.coat || t.mat === L.clad) && t.v.every(([x, y, z]) => Math.abs(x) > 0.67 && y > 0.88 && z > 0.46 && z < 0.7);
/** The lower edge of the rear window from inside: in the model it has a gap in its middle. */
const ledge = () => { const top = (x) => 1.197 + 0.124 * Math.abs(x), z = (x) => -1.368 + 0.25 * x * x, at = (u) => -0.545 + 1.09 * u, n = 8; return [...sheet(n, 1, (u, v) => [at(u), top(at(u)) - 0.026 * (1 - v), z(at(u)) + 0.012 * (1 - v)], [0, 0.2, 1], L.seal), ...sheet(n, 1, (u, v) => { const x = at(u); return [x, (top(x) - 0.024) * (1 - v) + 1.16 * v, (z(x) + 0.011) * (1 - v) - 1.15 * v]; }, [0, 1, 0.1], L.hard)]; };
/** The rubber along the front windows and the frames of the others: so few triangles make splinters of them. Low has them by hand, from the roof down the pillar and back along the door. */
const sill = (p) => Math.abs(p[0]) > 0.63 && p[2] > 0.3 && p[1] < 1.3, between = (t) => t.v.every(([x, y, z]) => Math.abs(x) > 0.46 && y > 0.86 && z > -0.345 && z < -0.17) || t.mat === L.coat && t.v.every(([x, y, z]) => Math.abs(x) > 0.42 && y > 1.3 && z > -0.75 && z < -0.17);
const rubber = () => {
  const out = [], down = [[1.52, 0.082, 0.519], [1.44, 0.286, 0.547], [1.36, 0.365, 0.569], [1.28, 0.414, 0.587], [1.2, 0.463, 0.605], [1.12, 0.512, 0.618], [1.0, 0.587, 0.645]];
  for (let i = 0; i + 1 < down.length; i++) { const [a, b] = [down[i], down[i + 1]], at = ([y, z, x], over, back) => [x + over, y, z + back]; out.push(...face([at(a, 0, 0), at(a, 0.026, 0), at(b, 0.026, 0), at(b, 0, 0)], [-0.2, 0, -1], L.seal), ...face([at(a, 0, 0), at(a, 0, 0.032), at(b, 0, 0.032), at(b, 0, 0)], [-1, 0, 0], L.seal)); }
  const along = (y, x) => [[x - 0.014, y - 0.044, 0.63], [x, y, -0.02], [x + 0.002, y + 0.017, -0.23]];
  // (A little higher than in the model: the painted metal under it came through in dots.)
  for (const [p, q, n] of [[along(1.074, 0.661), along(0.995, 0.659), [-1, 0, 0]], [along(1.074, 0.661), along(1.077, 0.686), [0, 1, 0]]]) for (const i of [0, 1]) out.push(...face([p[i], p[i + 1], q[i + 1], q[i]], n, L.seal));
  // The pillar between the doors, black with an edge in the colour of the car on either side.
  const post = [[0.86, 0.618], [1.06, 0.612], [1.2, 0.592], [1.36, 0.546], [1.57, 0.482]], [front, rear] = [(y) => -0.19 - 0.08 * (y - 1.06), (y) => -0.305 - 0.08 * (y - 1.06)];
  for (let i = 0; i + 1 < post.length; i++) { const [[a, u], [b, w]] = [post[i], post[i + 1]]; out.push(...face([[u, a, rear(a)], [u, a, front(a)], [w, b, front(b)], [w, b, rear(b)]], [-1, 0, 0], L.seal)); for (const [z, n] of [[front, 1], [rear, -1]]) out.push(...face([[u, a, z(a)], [u + 0.045, a, z(a)], [w + 0.045, b, z(b)], [w, b, z(b)]], [0, 0, n], L.coat)); }
  // The edge of the roof over the side windows.
  const rail = [[0.21, 1.483, 0.546], [0.12, 1.512, 0.531], [0, 1.548, 0.518], [-0.25, 1.575, 0.505], [-0.5, 1.56, 0.515], [-0.68, 1.525, 0.53], [-0.88, 1.475, 0.516]], over = ([z, y, x]) => [x - 0.05, y + 0.045, z], under = ([z, y, x]) => [x, y, z];
  for (let i = 0; i + 1 < rail.length; i++) out.push(...face([under(rail[i]), over(rail[i]), over(rail[i + 1]), under(rail[i + 1])], [-0.65, -0.75, 0], L.seal));
  // (And a patch over the crack where pillar and roof meet.)
  return pair([...out, ...face([[0.478, 1.495, 0.22], [0.478, 1.487, 0.3], [0.565, 1.45, 0.325], [0.572, 1.474, 0.22]], [-0.3, -1, -0.1], L.hard)]);
};
/** The two round vents, which Low has by hand. */
const vent = (p) => Math.abs(p[0]) < 0.1 && p[1] > 1.02 && p[1] < 1.115 && p[2] > 0.67;
/** Roof and pillars for Low. */
const ABOVE = [{ mats: [L.hard], counts: [0, 0, 560], errors: [0, 0, 0.0025], dull: true }, { mats: null, counts: [0, 0, 300], errors: [0, 0, 0.004] }];
/** Behind the doors, under the floor and before the feet: there were slits under the windows and by the driver's left foot where one saw the road. */
const behind = () => [...pair([...face([[0.67, 0.225, -0.3], [0.67, 0.225, 0.95], [0.67, 0.964, 0.95], [0.67, 1.07, -0.3]], [-1, 0, 0], L.hole), ...face([[0.67, 0.225, -1.22], [0.67, 0.225, -0.3], [0.67, 1.07, -0.3], [0.67, 1.095, -1.22]], [-1, 0, 0], L.hole)]),
  // (Beside the footwells, up to the corners of the windscreen.)
  ...pair(face([[0.59, 0.55, 0.956], [0.662, 0.55, 0.956], [0.656, 0.9, 0.956], [0.647, 0.95, 0.956], [0.636, 1, 0.956], [0.59, 1, 0.956]], [0, 0, -1], L.hole)),
  ...face([[-0.67, 0.226, -1.22], [0.67, 0.226, -1.22], [0.67, 0.226, 0.96], [-0.67, 0.226, 0.96]], [0, 1, 0], L.hole), ...face([[-0.67, 0.225, 0.96], [0.67, 0.225, 0.96], [0.67, 0.6, 0.96], [-0.67, 0.6, 0.96]], [0, 0, -1], L.hole), ...face([[-0.67, 0.225, -1.2], [0.67, 0.225, -1.2], [0.67, 0.8, -1.2], [-0.67, 0.8, -1.2]], [0, 0, 1], L.hole)];
function cabin(level) {
  const list = level < 2 ? room : simple.filter((t) => !(t.mat === L.gloss && vent(t.v[0])) && !(t.mat === L.seal && sill(t.v[0])) && !((t.mat === L.seal || t.mat === L.coat) && between(t))), m = madeLit(level ? list.filter((t) => !doorMirror(t)) : list, ROOM, level, { what: 'inside', extra: [...checked(level), ...(level < 3 ? handmade(level) : [])] }, block, 0.02);
  if (level > 2) return inward(m, 0.46, 1.4);
  const own = [...middleMirror(level), ...ledge(), ...(level ? housing(level) : []), ...(level > 1 ? rubber() : [])]; return and(and(level > 1 ? inward(m, 0.46, 1.4) : m, behind(), 0.45), own, 0.75);
}
/** The cap of the wheel, turned on a lathe: a dome with a dent in its middle, and a bright ring where it meets the steel. */
const cap = (level) => {
  const n = [44, 24, 12, 8][level], line = [[0, 0.7395], [0.026, 0.7395], [0.031, 0.743], [0.055, 0.7427], [0.074, 0.74], [0.0835, 0.7355], [0.0865, 0.727]], pick = level < 2 ? line : level === 2 ? [line[0], line[2], line[4], line[6]] : [line[0], line[5]], g = new THREE.LatheGeometry(pick.map(([r, x]) => new THREE.Vector2(r, x)), n), turn = new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, WHEEL.at[1], WHEEL.at[2]);
  const l = solid(g, L.cap, turn).map((t) => (t.n[0][0] + t.n[1][0] + t.n[2][0] < 0 ? flipped(t) : t)); return level > 2 ? l : [...l, ...put3(new THREE.TorusGeometry(0.0885, 0.0034, [8, 5, 3][level], n), L.ring, [0.7362, WHEEL.at[1], WHEEL.at[2]], [0, Math.PI / 2, 0])];
};
/** (In the space of a packed wheel. From far away its inner side is one dark plate: one saw through it.) */
const packed = (l) => nearer(l).map((t) => { const { at, radius, width } = WHEEL; return { mat: t.mat, v: t.v.map((p) => [(p[0] - at[0]) / width * 0.6, (p[1] - at[1]) / radius, (p[2] - at[2]) / radius]), n: t.n }; });
/** For Medium and Low the steel is turned on a lathe, too, its sixteen holes are dark discs: taken from the model its many small edges glitter. */
const DISH = [[0.0865, 0.7325], [0.095, 0.736], [0.105, 0.733], [0.1135, 0.7265], [0.1355, 0.7105], [0.1395, 0.7], [0.16, 0.712], [0.165, 0.709], [0.175, 0.719], [0.1825, 0.7215], [0.1965, 0.722], [0.199, 0.714]], [, WY, WZ] = WHEEL.at;
function steel(level) {
  const turned = (line, n) => solid(new THREE.LatheGeometry(line.map(([r, x]) => new THREE.Vector2(r, x)), n), L.steel, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, WY, WZ)), facing = (l, way) => l.map((t) => ((t.n[0][0] + t.n[1][0] + t.n[2][0]) * way < 0 ? flipped(t) : t)), out = facing(turned(level < 2 ? DISH : [0, 2, 4, 5, 8, 11].map((k) => DISH[k]), level < 2 ? 32 : 18), 1);
  const sides = level < 2 ? 8 : 5; for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, c = Math.cos(a), h = Math.sin(a), l = Math.hypot(1, 0.73), p = Array.from({ length: sides }, (_, k) => { const b = k / sides * 2 * Math.PI, u = 0.0095 * Math.cos(b), v = 0.0095 * Math.sin(b), rad = 0.1275 + u / l, x = 0.7178 - 0.73 * u / l; return [x, WY + rad * c - v * h, WZ + rad * h + v * c]; }); out.push(...face(p, [1 / l, 0.73 * c / l, 0.73 * h / l], L.hole)); }
  // Its inner side, seen under the car from behind the other wheels.
  if (level < 2) out.push(...turned([[0.186, 0.592], [0.172, 0.64], [0.172, 0.7], [0.08, 0.7]], 24).map((t) => { const y = (t.v[0][1] + t.v[1][1] + t.v[2][1]) / 3 - WY, z = (t.v[0][2] + t.v[1][2] + t.v[2][2]) / 3 - WZ, n = [0, 1, 2].map((j) => t.n[0][j] + t.n[1][j] + t.n[2][j]); return n[1] * y + n[2] * z + n[0] * 0.1 > 0 ? flipped(t) : t; }));
  return out;
}
const wheel = (level) => wheelLevel(rims, WHEEL, [[[[L.steel], 3400]], [], [], [[[L.steel], 30, 0.6]]][level], [...packed(cap(level)), ...packed(trim(level)), ...(level === 1 || level === 2 ? packed(steel(level)) : []), ...(level > 2 ? [...farBand(MAT.rubber), ...face(Array.from({ length: 6 }, (_, i) => [-0.2, 0.93 * Math.cos(i * Math.PI / 3), 0.93 * Math.sin(i * Math.PI / 3)]), [-1, 0, 0], MAT.rubber)] : [])]);
/**
 * A dark ring before the bright lip the game gives every rim: this one is a plain steel wheel, and with the lip it looked like a tyre with a white
 * wall. And on High a dark disc behind the holes of the model's steel, through which one saw the grass. (In shares of the model's rim: see `nearer`.)
 */
function trim(level) {
  if (level > 2) return []; const n = [48, 25, 18][level], full = WHEEL.radius * 0.825, ring = (line, mat) => solid(new THREE.LatheGeometry(line.map(([a, x]) => new THREE.Vector2(a, WHEEL.at[0] + x)), n), mat, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, WHEEL.at[1], WHEEL.at[2])).map((t) => (t.n[0][0] + t.n[1][0] + t.n[2][0] < 0 ? flipped(t) : t));
  return [...ring(level ? [[0.945 * full, 0.0732], [1.012 * full, 0.0743]] : [[0.945 * full, 0.0715], [0.972 * full, 0.0745], [1.012 * full, 0.0738]], L.clad), ...(level ? [] : ring([[0.1095, 0.0565], [0.1375, 0.0385]], L.hole))];
}
/** The steering wheel for Low: hub and spokes of the model, and a ring round them. In its own space (bakeCar.mjs: its rim has the radius 1, and it looks to -Z). */
function steering() {
  const { at, tilt, radius } = RIM, c = Math.cos(tilt), h = Math.sin(tilt), back = ([x, y, z]) => [x, y * c + z * h, z * c - y * h], own = hub.map((t) => ({ mat: t.mat, v: t.v.map((q) => back(q.map((x, k) => (x - at[k]) / radius))), n: t.n.map(back) }));
  const m = madeLit(own, [{ mats: [L.birch], counts: [0, 0, 240], errors: [0, 0, 0.02] }, { mats: null, counts: [0, 0, 240], errors: [0, 0, 0.02] }], 2, { what: 'steering', extra: solid(new THREE.TorusGeometry(0.915, 0.078, 7, 26), L.round) }, {}, 0.05); return { ...m, ao: m.ao.map((x) => 0.4 + 0.6 * x) };
}
