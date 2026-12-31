// What is special about the AMG GT when it is made from its model (bakeCar.mjs, sheets.mjs): a race car in its own colours.
import { MAT } from '../materials.mjs';
import { look, numbers } from '../exact.mjs';
import { board, levels, lining, plainWheel, seats, SKY, visible } from './amgRoom.mjs';

const M = 'MI_Mercedes_AMG_GT3_Evo_', C = 'MI_Carbon_Fiber_Tile_Tow_Normalmap_', W = [1, 1, 1];
const pair = (name, size, base = M) => ({ file: `${base}${name}_baseColor.png`, bumps: `${base}${name}_normal.png`, size: [size, size] });
/** All pictures of the file, each once. */
const pictures = {
  livery: { file: `${M}Livery_baseColor.png` },
  cells: {
    // (In this order they spread evenly over the sheets: none is over 500 kB.)
    outside: pair('Exterior_Details', 1024, C), console: pair('Cockpit_Console', 1024, C), stickers: pair('Interior_Stickers', 1024), chassis: pair('Interior_Chassis_Carbon', 1024, C),
    seat: pair('Seat', 1024, C), parts: { file: `${M}Engine_Components_Inst_baseColor.png`, bumps: `${M}Interior_Details_normal.png`, size: [1024, 1024] }, wheel: { file: `${M}Steering_Wheel_Inst_baseColor.png`, size: [1024, 1024] }, star: pair('Grille_Logo', 1024),
    rim: pair('Rim_Inst', 1024), tyre: pair('Tyre_Inst', 1024), lights: pair('Lights', 1024),
    net: { file: 'Net_Share_baseColor.png', bumps: 'Net_Share_normal.png', part: [0, 0, 0.1875, 1], size: [192, 1024] },
    under: { file: `${M}Suspension_Inst_baseColor.png`, size: [512, 512] }, carbon: { file: `${C}Suspension_baseColor.png`, size: [512, 512] }, disc: pair('Brake_Disc_Inst', 512), caliper: pair('Caliper_Inst', 512), pedals: pair('Pedals', 512, C),
    screw: { file: 'Screws_Share_baseColor.png', bumps: 'Screws_Share_normal.png', size: [128, 128] }, stitch: { file: 'stitches_Share_baseColor.png', bumps: 'stitches_Share_normal.png', size: [128, 128] },
  },
  weaves: { cloth: { file: `${M}Livery_normal.png` } },
};
/** Many of the file's materials say nothing about metal, which means: all of it. */
const M1 = 1;
const looks = {
  livery: look(W, 0.58, 0.285, 1, { picture: 'livery', weave: ['cloth', 128, 0.6], paint: true }),
  outside: look([0.803, 0.803, 0.803], 0.846, 0.34, 1, { picture: 'outside' }), carbon: look(W, M1, 0.279, 0.5, { picture: 'outside' }),
  // The lamps: chrome and black, under a lens one does not see. What burns in them: the three mirrors and the small yellow chips in front, the row of ribs and the red chambers behind, the third light.
  lights: look(W, M1, 0.03, 0.3, { picture: 'lights' }), head: look(W, M1, 0.03, 0.3, { picture: 'lights', lamp: [0.24, 0] }), chip: look(W, M1, 0.03, 0.3, { picture: 'lights', lamp: [1, 0] }),
  ribs: look(W, M1, 0.03, 0.3, { picture: 'lights', lamp: [0, 1] }), red: look(W, M1, 0.03, 0.3, { picture: 'lights', lamp: [0, 0.5] }),
  mesh: look(W, M1, 0.419, 0, { picture: 'star', cut: 2 }), engine: look(W, M1, 0.51, 0, { picture: 'parts', bump: 0 }), under: look(W, M1, 0.3, 0, { picture: 'under' }), underCarbon: look(W, 0.876, 0.8, 0, { picture: 'carbon' }),
  screw: look(W, M1, 0.43, 0, { picture: 'screw', cut: 1 }), mirror: look([0.8, 0.8, 0.8], M1, 0.02, 0),
  rim: look(W, M1, 0.45, 0, { picture: 'rim', tone: 0x343434 }), tyre: look(W, M1, 0.456, 0, { picture: 'tyre', tone: 0x1c1c1c }), disc: look([0.413, 0.413, 0.413], M1, 0.2, 0, { picture: 'disc', tone: 0x2a2a2a }), caliper: look([0.803, 0.803, 0.803], M1, 0.2, 0, { picture: 'caliper', still: true }),
  console: look(W, M1, 0.3, 0, { picture: 'console' }), chassis: look(W, M1, 0.425, 0, { picture: 'chassis' }), chassisCarbon: look(W, M1, 0.181, 0, { picture: 'chassis' }), details: look(W, M1, 0.157, 0, { picture: 'parts' }),
  seat: look(W, 0, 0.8, 0, { picture: 'seat' }), seatShell: look(W, M1, 0.413, 0, { picture: 'seat' }), net: look(W, M1, 0.382, 0, { picture: 'net' }), stitch: look(W, 0, 0.8, 0, { picture: 'stitch' }), pedals: look(W, 0, 0.8, 0, { picture: 'pedals' }),
  sticker: look(W, 0, 0.8, 0, { picture: 'stickers', cut: 1 }), wheel: look(W, M1, 0.309, 0, { picture: 'wheel' }), wheelCarbon: look(W, 0, 0.8, 0, { picture: 'carbon' }),
  display: look([0.002, 0.002, 0.003], 0, 0.1, 0.8), dark: look([0.012, 0.012, 0.013], 0, 0.8, 0),
  // (New ones at the end: src/render/playerModels.ts, COPIED and WIPERS, knows some by their number.)
  grid: look(W, M1, 0.03, 0.3, { picture: 'lights' }), wiper: look(W, M1, 0.157, 0, { picture: 'parts' }), brand: look([0.882, 0.882, 0.882], M1, 0.419, 0, { picture: 'star', cut: 1, still: true }),
  lining: look([0.018, 0.018, 0.02], 0, 0.9, 0),
  lowRim: look(W, 0.4, 0.6, 0, { picture: 'rim', tone: 0x343434 }), // (on Low the few faces of a rim are mirrors: silver, where the model is dark)
  day: look(W, M1, 0.03, 0.3, { picture: 'lights', lamp: [0.9, 0] }),
  // From far away the faces are large and flat: a mirror in them flashes like splinters of glass, so all is dull there. (And a picture's few points on so few corners are anything between black and white: one colour where the livery is not.)
  farRim: look([0.05, 0.05, 0.053], 0.3, 0.55, 0), farTyre: look([0.014, 0.014, 0.014], 0, 0.85, 0), farPaint: look(W, 0.45, 0.42, 0.45, { picture: 'livery', paint: true }), farPart: look([0.9, 0.9, 0.9], 0.25, 0.65, 0, { picture: 'outside' }), farIn: look([0.03, 0.03, 0.032], 0, 0.8, 0),
  sign: look(W, 0, 0.8, 0, { picture: 'stickers', cut: 1 }), // (the maker's name on the dash: see its group)
};
const L = numbers(looks);
const WHEEL = { at: [0.862, 0.342, 1.347], radius: 0.342, width: 0.3, side: 1 }, REAR = { at: [0.862, 0.355, -1.281], radius: 0.355, half: 0.15 };
const nearWheel = (c) => Math.abs(c[0] - WHEEL.at[0]) < 0.17 && Math.hypot(c[1] - WHEEL.at[1], c[2] - WHEEL.at[2]) < 0.35;
const atWheel = (c) => Math.abs(c[0]) > 0.74 && c[1] < 0.45 && (Math.hypot(c[1] - WHEEL.at[1], c[2] - WHEEL.at[2]) < 0.25 || Math.hypot(c[1] - REAR.at[1], c[2] - REAR.at[2]) < 0.25);
/** The outer face of a pane, seen from the middle of the car: the model's are 3 mm thick, and two dark layers would be twice as dark. */
const outward = (c, n) => n[0] * c[0] + n[1] * (c[1] - 0.5) + n[2] * (c[2] + 0.6) > 0.25 * Math.hypot(c[0], c[1] - 0.5, c[2] + 0.6);
const wide = (b) => Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]);

/** The bright bow round the three lenses of a headlamp, along its middle: the light of the day. */
const BOW = [[[0.5916, 0.5463, 2.009], [0.6273, 0.5665, 1.98], [0.6793, 0.5945, 1.93], [0.7345, 0.6211, 1.873], [0.7894, 0.6467, 1.804], [0.831, 0.6641, 1.744]], [[0.5916, 0.5463, 2.009], [0.5888, 0.5238, 2.018], [0.6057, 0.5111, 2.012], [0.6592, 0.5139, 1.975], [0.7155, 0.5252, 1.928], [0.7633, 0.5364, 1.878]]];
/** Its front face: near that line, and it looks ahead and outward, unlike its sides. */
const onBow = ([x0, y, z], n) => { const x = Math.abs(x0); return n[2] > 0.5 && n[1] > -0.12 && n[1] < 0.42 && Math.abs(n[0]) > 0.4 && BOW.some((way) => way.slice(1).some((b, i) => { const a = way[i], d = [b[0] - a[0], b[1] - a[1]], t = Math.min(1, Math.max(0, ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2))); return Math.hypot(x - a[0] - t * d[0], y - a[1] - t * d[1]) < 0.0085 && Math.abs(z - a[2] - t * (b[2] - a[2])) < 0.008; })); };
function lamp(c, n, rgb, box) {
  const [r, g, b] = rgb, bright = Math.max(r, g, b);
  if (c[2] < 0) return c[1] > 0.8 ? (r > 0.35 && b < 0.45 ? L.ribs : L.lights) : wide(box) < 0.07 && c[1] < 0.72 && bright > 0.2 ? L.ribs : r > 0.06 && r > 2.2 * g ? L.red : L.lights;
  if (c[1] < 0.5) return L.grid;
  if (wide(box) > 0.3 && onBow(c, n)) return L.day;
  return r > 0.5 && b < 0.45 ? L.chip : bright > 0.35 && wide(box) < 0.14 && c[1] < 0.63 ? L.head : L.lights;
}
/** What is roof and pillars, and not drawn while the camera flies out of the car. */
const upper = (c) => c[1] > 0.93 && c[2] < 0.62;
function sort({ m, o, c, n, rgb, box }) {
  const name = m.replace(M, '').replace(C, 'C_'), high = upper(c);
  switch (name) {
    case 'Livery': return ['body', L.livery];
    case 'Exterior_Details': return ['body', L.outside];
    case 'C_Exterior_Details': return ['body', L.carbon];
    case 'Lights': return ['body', lamp(c, n, rgb, box)];
    case 'Grille_Logo': return wide(box) < 0.07 && c[1] > 0.6 && c[2] > 2.1 ? ['body', L.brand] : atWheel(c) ? (nearWheel(c) ? ['wheel', L.brand] : null) : ['body', L.mesh]; // (the maker's name on the brakes is on the same picture)
    case 'Engine_Components_Inst': return ['body', L.engine];
    case 'C_Engine_Components': return ['body', L.underCarbon];
    case 'Suspension_Inst': return ['body', L.under];
    case 'C_Suspension': return ['body', L.underCarbon];
    case 'Screws_Share': return [c[2] < 0.1 && c[2] > -0.9 && Math.abs(c[0]) < 0.6 && c[1] < 0.9 ? 'cabin' : 'body', L.screw];
    case 'windows_Glass_Inst': return wide(box) < 0.2 && c[1] < 0.6 || !outward(c, n) ? null : ['glass', box.lo[2] > -0.2 && wide(box) > 1 ? MAT.screen : MAT.glass];
    case 'WorldGridMaterial': return c[1] > 0.76 && c[1] < 0.86 && Math.abs(c[0]) < 0.3 ? ['cabin', L.display] : Math.abs(c[0]) > 0.6 ? [['body', L.mirror], ['cabin', L.mirror]] : ['cabin', L.mirror];
    case 'Rim_Inst': return nearWheel(c) ? ['wheel', L.rim] : null;
    case 'Tyre_Inst': return nearWheel(c) ? ['wheel', L.tyre] : null;
    case 'Brake_Disc_Inst': return nearWheel(c) ? ['wheel', L.disc] : null;
    case 'Caliper_Inst': return nearWheel(c) ? ['wheel', L.caliper] : null;
    case 'C_Cockpit_Console': case 'Cockpit_Console': return ['cabin', L.console];
    case 'C_Interior_Chassis_Carbon': return [high ? 'shell' : 'cabin', L.chassisCarbon];
    case 'Interior_Chassis': return [high ? 'shell' : 'cabin', L.chassis];
    case 'Interior_Details': return o.includes('Object_138') ? ['body', L.wiper] : [upper([0, (box.lo[1] + box.hi[1]) / 2, c[2]]) ? 'shell' : 'cabin', L.details];
    case 'Interior_Pedals': case 'C_Pedals': return ['cabin', L.pedals];
    case 'Interior_Seat': return ['cabin', L.seat];
    case 'C_Seat': return ['cabin', L.seatShell];
    case 'Net_Share': return ['cabin', L.net];
    case 'stitches_Share': return ['cabin', L.stitch];
    case 'Interior_Stickers': return [c[2] < -0.16 && c[2] > -0.23 && c[0] > 0.23 && c[0] < 0.57 && c[1] > 0.62 ? 'steering' : 'cabin', c[0] < -0.3 && c[2] > 0 && c[1] > 0.74 ? L.sign : L.sticker]; // (the words beside the buttons turn with the wheel)
    case 'Cockpit_Screen': return ['cabin', L.display];
    case 'Steering_Wheel_Inst': return ['steering', L.wheel];
    case 'C_Steering_Wheel': return ['steering', L.wheelCarbon];
    default: return null; // (a second dark sheet lies in every window: ours are as dark with one; the lens over the lamps is not seen in the model; the ten small lights over the display are drawn with it: src/render/cars/amg.ts)
  }
}

let bins = null; const of = (part) => () => bins[part], TUB = [L.chassis, L.chassisCarbon], tub = { whole: () => [...bins.cabin, ...bins.shell].filter((t) => TUB.includes(t.mat)) }, OUT = [L.livery, L.outside, L.carbon, L.lights, L.head, L.chip, L.ribs, L.red, L.engine, L.under, L.underCarbon];
const group = (name, mats, counts, more = {}) => ({ name, mats, counts, ...more });
const LAMPS = [L.lights, L.head, L.chip, L.ribs, L.red, L.grid, L.day];
/** With few corners a tyre gets smaller: its tread goes out to the full circle again. */
const round = (s, k) => { if (k < 2) return; let most = 0; const far = (i) => Math.hypot(s.p[i * 3 + 1], s.p[i * 3 + 2]); for (let i = 0; i < s.mat.length; i++) most = Math.max(most, far(i)); for (let i = 0; i < s.mat.length; i++) if (far(i) > most * 0.93) { const by = Math.min(1 / far(i), 1.08); s.p[i * 3 + 1] *= by; s.p[i * 3 + 2] *= by; } };
/** Small things on the outside that would fall to splinters, or be gone, if all of it were made simpler together: where they are (both sides alike). */
const at = (x0, x1, y0, y1, z0, z1) => ({ where: ([x, y, z]) => Math.abs(x) >= x0 && Math.abs(x) <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1 }), OUTER = [L.outside, L.carbon];
export default {
  licence: '"Mercedes-AMG GT3 Red Bull Racing", https://sketchfab.com/3d-models/mercedes-amg-gt3-red-bull-racing-035f061cb6624effbc483d5f9b5ecaba, by VTX, CC BY-NC-SA 4.0; changed.',
  place: { scale: 1, quarter: true, back: true, x: 0, y: 0, z: -0.053 }, pictures, looks, sort, wheel: WHEEL, rim: 0.735,
  tyre: [[0.735, 0x242526], [0.78, 0x303336], [0.86, 0x212426], [0.9, 0x171717], [0.95, 0x121212]],
  lamps: { head: { lo: [0.62, 0.52, 1.75], hi: [0.82, 0.63, 1.97] }, tail: { lo: [0.4, 0.68, -2.2], hi: [0.86, 0.73, -1.75] } },
  steering: { at: [0.4005, 0.7225, -0.205], tilt: 0, radius: 0.162 },
  extra({ bins: b }) {
    bins = b;
    board(b.body, L.dark);
    lining(b, [L.livery, L.outside, L.carbon], L.lining);
    seats(b, L, { seat: [L.seat, L.seatShell], boxes: [L.details, L.sticker, L.screw], deck: [L.chassis, L.chassisCarbon] });
    // (The panels under them move by up to 1.5 mm when they are made simpler.)
    for (const t of [...b.cabin, ...b.steering]) if (t.mat === L.sticker || t.mat === L.sign) t.v = t.v.map((p, i) => p.map((x, k) => x + t.n[i][k] * 0.0016));
    visible(b, [L.mesh, L.wiper], [{ at: WHEEL.at, radius: WHEEL.radius, half: 0.15 }, REAR]);
  },
  counts: {
    body: levels(of('body'), [
      group('star', [L.outside], [3200, 1300, 420, 110], { away: L.farPart, where: (p) => Math.abs(p[0]) < 0.14 && p[2] > 2.05 && p[1] > 0.37 }),
      group('livery', [L.livery], [27000, 9500, 4750, 1500], { away: L.farPaint }),
      group('badges', [L.outside, L.brand], [1100, 500, 180, 0], at(0, 0.06, 0.6, 0.8, -9, 9)), group('struts', OUTER, [3700, 1300, 330, 72], { flat: L.dark, ...at(0.36, 0.52, 0.7, 1.22, -2.3, -1.7) }), group('latches', OUTER, [2400, 850, 190, 0], at(0.2, 0.53, 0.65, 0.79, -9, 9)),
      group('caps', OUTER, [1900, 700, 170, 0], at(0.62, 0.73, 0.9, 1.06, -1.22, -0.97)), group('bars', [L.outside], [2700, 950, 280, 70], { away: L.farPart, ...at(0, 0.5, 0.25, 0.54, 2, 9) }), group('fins', OUTER, [1500, 750, 340, 110], { flat: L.dark, ...at(0, 0.8, 0, 0.34, -2.3, -1.65) }),
      group('outside', OUTER, [7000, 1900, 900, 360], { away: L.farPart }), group('ribs', [L.ribs], [2300, 900, 260, 40]), group('lamps', LAMPS, [8200, 2200, 720, 150]),
      group('mesh', [L.mesh], [760, 460, 220, 70], { flat: L.dark }), group('screws', [L.screw], [1100, 420, 0, 0]), group('mirror', [L.mirror], [126, 90, 36, 12]), group('wipers', [L.wiper], [800, 300, 90, 0]), group('board', [L.dark], [10, 10, 10, 10]), group('under', null, [5000, 1200, 200, 0]),
    ], SKY.body),
    glass: levels(of('glass'), [group('glass', null, [1300, 760, 380, 110])], SKY.none),
    wheel: levels(of('wheel'), [group('tyre', [L.tyre], [1800, 1000, 400, 0], { fix: round, own: (k) => (k === 3 ? plainWheel({ tyre: L.farTyre, rim: L.farRim, dark: L.dark }) : null) }), group('rim', [L.rim], [7800, 2500, 600, 0], { fix: (s, k) => { if (k === 2) s.mat.fill(L.lowRim); } }), group('brake', null, [2600, 800, 160, 0])], SKY.wheel),
    steering: levels(of('steering'), [group('star', [L.wheel], [900, 400, 120, 8], { where: ([x, y, z]) => Math.hypot(x, y) < 0.2 && z < -0.02 }), group('signs', [L.sticker], [420, 320, 60, 0]), group('wheel', null, [9600, 3450, 770, 70], { flat: L.farIn })], SKY.steering),
    shell: levels(of('shell'), [group('tub', TUB, [19500, 7200, 2300, 300], { ...tub, keep: upper, flat: L.farIn }), group('mirror', null, [900, 420, 120, 0], at(0, 0.13, 1, 1.12, -0.01, 0.08)), group('rest', null, [4300, 1700, 420, 60], { flat: L.farIn })], SKY.shell),
    cabin: levels(of('cabin'), [
      group('console', [L.console, L.display], [16000, 5400, 1150, 150], { flat: L.farIn }), group('tub', TUB, [19500, 7200, 2300, 300], { ...tub, keep: (c) => !upper(c), flat: L.farIn }), group('dark', [L.dark], [40, 40, 24, 16]), group('lining', [L.lining], [1200, 260, 70, 0]), group('knob', [L.details], [700, 300, 100, 0], at(0.64, 0.75, 0.76, 0.85, 0.01, 0.1)), group('details', [L.details], [9000, 2800, 560, 0]),
      group('housings', [L.livery], [900, 340, 150, 0], at(0.68, 1.1, 0.78, 1, -0.1, 0.24)), group('mirrors', null, [400, 160, 90, 0], at(0.68, 1.1, 0.78, 1, -0.1, 0.24)), group('out', OUT, [2600, 700, 90, 0]),
      group('pads', [L.seat], [1700, 400, 160, 0], { where: (p) => p[1] > 0.85 && p[2] < 0 }), group('back seats', [L.seat, L.seatShell], [2600, 800, 160, 40], { flat: L.farIn, where: (p) => p[2] < -0.94 }), group('seats', [L.seat, L.seatShell], [8900, 3700, 680, 120], { flat: L.farIn }), group('nets', [L.net], [2700, 1300, 360, 0]), 
      // (The maker's name on the dash: white letters right under the windscreen outshone all else inside. A picture with holes takes no colour from its look, so it gets less light.)
      group('sign', [L.sign], [40, 40, 12, 0], { dim: 0.3 }), group('signs', [L.sticker, L.stitch, L.screw], [1400, 800, 90, 0]), group('rest', null, [1400, 500, 120, 20]),
    ], SKY.cabin),
  },
};
