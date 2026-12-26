// The inside of the Wrangler, made by hand for each level (wranglerCraft.mjs): its model has a dark box with small blurred pictures there. An upright dash with round vents, four dials
// under one hood, a grab handle, a small screen in a rubber frame, two gear levers, a padded cage, seats in black and saddle brown. Metres, in the car's space (+X left, +Y up, +Z ahead).
// No sign or name of any maker is on it. Where the displays lie: DIALS and SCREEN, the numbers in src/render/cars/wrangler.ts are the same.
import { MAT } from '../materials.mjs';
import { circle, clamp, corners, curve, lying, mix, moved, on, smooth } from './wranglerCraft.mjs';

/** The steering wheel: middle of its rim, how far it leans (its top away from the driver), radius. */
export const STEERING = { at: [0.385, 1.2, 0.235], tilt: 0.42, radius: 0.185 };
/** The plate of the dials, and the middle of the dash. The screen stands in the middle of its upper part. */
export const DIALS = on([0.385, 1.262, 0.4], { lean: 0.26 }), STACK = on([0, 1.125, 0.35], { lean: 0.1 }), SCREEN = [0, 0.096];
const MID = [0, 1.1, -0.4], UP = [0, 1, 0], TAU = 2 * Math.PI;
const sub = (a, b) => a.map((x, k) => x - b[k]), plus = (a, b, t = 1) => a.map((x, k) => x + b[k] * t), unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
/** An outline with more points on its long lines, so that a bent face takes it along. */
const bent = (o, step) => o.flatMap((p, i) => { const q = o[(i + 1) % o.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / step)); return Array.from({ length: n }, (_, j) => mix(p, q, j / n)); });
const even = (count) => Array.from({ length: count + 1 }, (_, i) => i / count);

export function inside(k, L) {
  const kk = { ...k, L, /** The head of a bolt with its slot. */ bolt: (part, place, r = 0.006, mat = L.satin) => k.upTo(1, () => { k.lathe(part, place, [[r, 0], [r, r * 0.35], [r * 0.75, r * 0.62], [0, r * 0.7]], mat, { n: 12 }); k.upTo(0, () => k.nub(part, moved(place, 0, 0, r * 0.68), r * 1.1, r * 0.28, 0.0002, L.dull)); }), /** Stitches, from one to the next on High and Medium. */ seam: (path, up, pitch = 0.015) => k.upTo(1, () => k.stitches('cabin', path, up, L.thread, { pitch: pitch * (k.level ? 2.7 : 1.47) })) };
  if (k.level > 2) { afar(kk); return; }
  dash(kk); dials(kk); middle(kk); tunnel(kk); steering(kk); doors(kk); seats(kk); cage(kk); roof(kk); floor(kk);
}

/** A round vent in a ring of silver: slats across, a knob to turn it by. */
function vent({ L, lathe, nub, upTo, level }, place, r) {
  const C = 'cabin';
  lathe(C, place, level > 1 ? [[r + 0.0115, -0.005], [r + 0.006, 0.0125], [r - 0.0015, 0.002]] : [[r + 0.0115, -0.012], [r + 0.0115, 0.006], [r + 0.008, 0.0115], [r + 0.004, 0.0125], [r, 0.0095], [r - 0.0015, 0.002]], (b) => (level > 1 || (b > 0 && b < 4) ? L.satin : L.hard), { n: level > 1 ? 58 : 38 });
  lathe(C, place, level > 1 ? [[r - 0.0015, 0.002], [0, -0.01]] : [[r - 0.0015, 0.004], [r - 0.003, -0.02], [0, -0.022]], L.dull, { n: 32 });
  const rows = level > 1 ? 3 : 5; for (let i = 0; i < rows; i++) { const v = (i - (rows - 1) / 2) * (2 * r / (rows + 0.6)), w = 2 * Math.sqrt(Math.max(0, (r - 0.004) ** 2 - v * v)); nub(C, moved(place, 0, v, -0.008), w, level > 1 ? 0.007 : 0.0055, 0.012, L.hard, 0.35); }
  upTo(1, () => { nub(C, moved(place, 0, 0, -0.008), 0.0055, 2 * r - 0.01, 0.0135, L.hard, 0.6); lathe(C, moved(place, 0, 0, 0.004), [[0.0075, 0], [0.0075, 0.004], [0.006, 0.0055], [0, 0.005]], L.satin, { n: 16 }); });
}

// ------------------------------------------------------------------ dash
/** On the face of the dash: x is the middle, u goes to the right (toward -X). */
const F = (x) => 0.014 * (x / 0.7) ** 2, face = (x, y, z = 0.366) => (u, v, w = 0) => [x - u, y + v, z + F(x - u) - w];
function dash(k) {
  const { L, sheet, plate, frame, block, tube, lathe, signs, box, upTo, n, bolt, nub, seam, level } = k, C = 'cabin', wide = 0.735;
  // The soft top, from the windscreen over its edge; open where the hood of the dials stands.
  const top = curve([[0.565, 1.296], [0.51, 1.304], [0.45, 1.306], [0.4, 1.301], [0.376, 1.289], [0.364, 1.268], [0.361, 1.24], [0.366, 1.218], [0.376, 1.214]]);
  const xs = level > 1 ? [-wide, -0.4, 0, 0.21, 0.56, wide] : [-wide, -0.7, -0.6, -0.45, -0.3, -0.15, 0, 0.1, 0.21, 0.38, 0.56, 0.65, 0.7, wide];
  sheet(C, 1, 1, (u, v) => { const x = mix(-wide, wide, u), [z, y] = top(v); return [x, y - 0.012 * smooth(0.64, wide, Math.abs(x)), z + F(x)]; }, (u, v) => { const x = mix(-wide, wide, u); return x > 0.21 && x < 0.56 && v > 0.36 ? null : L.soft; }, { from: [0, 1.1, 0.6], us: xs.map((x) => (x + wide) / (2 * wide)), vs: even(n(20, 5)) });
  for (const [a, b] of [[-0.715, 0.17], [0.6, 0.715]]) seam((t) => { const x = mix(a, b, t), [z, y] = top(0.36); return [x, y + 0.0004, z + F(x)]; }, UP);
  // What is below it: a groove, a flat face, the lower edge that turns away from the knees.
  sheet(C, 1, 1, (u, v) => { const x = mix(-wide, wide, u), [z, y] = curve([[0.376, 1.214], [0.372, 1.2], [0.37, 1.1], [0.37, 1], [0.372, 0.9], [0.384, 0.85], [0.42, 0.8], [0.5, 0.765], [0.62, 0.75]])(v); return [x, y, z + F(x)]; }, L.hard, { face: [0, 0.95, -0.4], us: level > 1 ? [0, 0.5, 1] : [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1], vs: even(n(14, 5)) });
  // The outer vents, in the ends of the soft edge.
  for (const x of [0.648, -0.648]) vent(k, on([x, 1.243, 0.366 + F(x)], { lean: 0.08 }), 0.04);

  // ---- before the passenger: a light grey panel with the grab handle on it, the glove box under it.
  const P = face(-0.405, 1.128, 0.3695); plate(C, P, bent(box(0.38, 0.125, 0.018), 0.08), L.panel, { d: 0.012, b: 0.004 });
  tube(C, curve([[-0.56, 1.134, 0.362], [-0.553, 1.134, 0.335], [-0.535, 1.134, 0.318], [-0.48, 1.134, 0.314], [-0.405, 1.134, 0.313], [-0.33, 1.134, 0.314], [-0.275, 1.134, 0.318], [-0.257, 1.134, 0.335], [-0.25, 1.134, 0.362]]), (t) => { const g = smooth(0.2, 0.28, t) * smooth(0.8, 0.72, t); return [0.0125 + 0.0025 * g, 0.015 + 0.003 * g]; }, L.rubber, { n: 36, around: 12, up: UP, ends: false });
  upTo(0, () => { for (let i = 0; i < 15; i++) { const x = -0.405 + (i - 7) * 0.014; tube(C, (t) => { const a = t * TAU; return [x, 1.134 + 0.0182 * Math.sin(a), 0.313 - 0.0158 * Math.cos(a)]; }, 0.0011, L.hard, { n: 10, around: 4, up: [1, 0, 0], closed: true }); } });
  for (const x of [-0.553, -0.257]) { block(C, face(x, 1.134, 0.352), 0.042, 0.066, 0.03, 0.008, L.hard); for (const v of [0.021, -0.021]) bolt(C, moved(face(x, 1.134, 0.337), 0, v), 0.0065); }
  const G = face(-0.44, 0.96, 0.3705); plate(C, G, bent(box(0.44, 0.17, 0.02), 0.08), L.soft, { d: 0.014, b: 0.006, n: 3 }); seam((t) => G(mix(-0.205, 0.205, t), 0.07, 0.0142), [0, 0, -1]);
  upTo(1, () => frame(C, moved(G, 0, 0.026, 0.0135), box(0.094, 0.036, 0.01), box(0.08, 0.024, 0.007), L.satin, { d: 0.004, b: 0.0015 })); plate(C, moved(G, 0, 0.026, 0.013), box(0.082, 0.026, 0.007), L.hard, { d: 0.0045, b: 0.002 });
  // A little of the wild: a ridge of mountains in silver under the handle.
  upTo(1, () => signs(C, moved(P, 0, -0.045, 0.0122), [[[-0.05, -0.004], [-0.033, 0.007], [-0.024, 0.001], [-0.008, 0.0125], [0.006, 0.002], [0.016, 0.008], [0.03, -0.001], [0.036, 0.003], [0.05, -0.004]]], L.satin, { wide: 0.0017 }));

  // ---- before the driver: a pad for the knees, the switch of the lamps.
  plate(C, face(0.44, 0.95, 0.37), bent(box(0.5, 0.18, 0.02), 0.08), L.soft, { d: 0.014, b: 0.006, n: 3 }); seam((t) => face(0.44, 0.95, 0.37)(mix(-0.235, 0.235, t), 0.075, 0.0142), [0, 0, -1]);
  const S = face(0.655, 1.128, 0.3695); plate(C, S, box(0.1, 0.125, 0.016), L.panel, { d: 0.012, b: 0.004 }); lathe(C, moved(S, 0, 0.012, 0.012), level > 1 ? [[0.027, 0], [0.0245, 0.0055], [0.0205, 0.0165], [0, 0.0185]] : [[0.027, 0], [0.027, 0.004], [0.0245, 0.0055], [0.0215, 0.004], [0.0205, 0.0165], [0.0185, 0.019], [0, 0.0185]], (b) => (b < (level > 1 ? 1 : 3) ? L.satin : L.hard), { n: 28 }); nub(C, moved(S, 0, 0.012, 0.03), 0.0055, 0.034, 0.0085, L.hard);
  upTo(1, () => { nub(C, moved(S, 0, 0.021, 0.0385), 0.0018, 0.012, 0.0002, L.mark); for (const [a, b] of [[-0.8, 1], [0, 2], [0.8, 3]]) for (let i = 0; i < b; i++) nub(C, moved(S, Math.sin(a) * 0.036 + (i - (b - 1) / 2) * 0.004, 0.012 + Math.cos(a) * 0.036, 0.012), 0.0022, 0.006, 0.0003, L.mark); for (const u of [-0.02, 0.02]) lathe(C, moved(S, u, -0.043, 0.012), [[0.0075, 0], [0.0075, 0.003], [0, 0.0035]], L.hard, { n: 14 }); });
  // A compass before the windscreen: a white ring with black marks and a red one for north, between a black foot and a black cap.
  upTo(1, () => { const B = lying([-0.085, 1.303, 0.468]); lathe(C, B, [[0.027, 0], [0.027, 0.006], [0.0235, 0.0105]], L.hard, { n: 22 }); lathe(C, B, [[0.0235, 0.0105], [0.0235, 0.027]], L.mark, { n: 22 }); lathe(C, B, [[0.0246, 0.027], [0.0235, 0.0315], [0.0175, 0.0385], [0, 0.0415]], L.hard, { n: 22 });
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, big = i % 3 === 0, q = on(B(Math.cos(a) * 0.0236, Math.sin(a) * 0.0236, big ? 0.0185 : 0.0215), { turn: 0 }), out = [Math.cos(a), Math.sin(a)], mid = B(0, 0, 0), way = sub(B(out[0], out[1], 0), mid), side = sub(B(-out[1], out[0], 0), mid), w = big ? 0.0021 : 0.0011, h = big ? 0.0062 : 0.0035, at = (u, v) => q(0, 0, 0).map((x, k) => x + side[k] * u + UP[k] * v + way[k] * 0.0004); k.quad(C, at(-w, -h), at(w, -h), at(w, h), at(-w, h), way, way, way, way, i ? L.dull : L.warn); } });
}

// ------------------------------------------------------------------ the four dials under their hood
/** Middle and radius of each, on DIALS: gear, revs, speed, way. So low and so close together that the rim of the wheel, seen from the driver's eyes, runs round all four. And how far it stands out: the small ones reach down to the edge of the dash. */
export const RINGS = [[-0.124, -0.035, 0.0265, 0.008], [-0.0485, -0.003, 0.0435, 0], [0.0485, -0.003, 0.0435, 0], [0.124, -0.035, 0.0265, 0.008]];
function dials(k) {
  const { L, sheet, plate, tube, lathe, seam, n, level } = k, C = 'cabin', soft = (x, p) => Math.sign(x) * Math.abs(x) ** p;
  const arch = (a, w, h, y0 = 1.19) => [0.385 + w * soft(Math.cos(a), 0.62), y0 + h * Math.max(0, Math.sin(a)) ** 0.62], lip = (a) => 0.33 + 0.03 * (1 - Math.sin(a)) ** 1.4;
  const outer = (u, v) => { const a = u * Math.PI, [x, y] = arch(a, 0.2 + 0.006 * v, 0.158 - 0.052 * smooth(0.15, 1, v)); return [x, y, mix(lip(a), 0.56, v)]; };
  const inner = (u, v) => { const a = u * Math.PI, [x, y] = arch(a, 0.189 - 0.008 * v, 0.146 - 0.01 * v), q = DIALS(0, y - 1.262, 0); return [x, y, mix(lip(a), q[2] + 0.004, v)]; };
  sheet(C, n(36, 10), n(8, 2), outer, L.soft, { from: [0.385, 1.15, 0.5] }); sheet(C, n(36, 10), n(3, 1), inner, L.hard, { face: [0.385, 1.23, 0.36] });
  tube(C, (t) => { const a = t * Math.PI, [x, y] = arch(a, 0.1945, 0.152); return [x, y, lip(a) + 0.0005]; }, 0.0068, L.soft, { n: 40, around: 8, up: [0, 0, 1], ends: false });
  seam((t) => plus(outer(0.12 + 0.76 * t, 0.09), UP, 0.0004), (t) => unit(sub(outer(0.12 + 0.76 * t, 0.09), [0.385, 1.1, 0.4])));
  // The plate: black, with a ring of silver round each dial. The pictures lie on it.
  const count = n(28, 10), line = even(count).map((t) => { const [x, y] = arch(t * Math.PI, 0.186, 0.14); return [0.385 - x, y - 1.262]; }).reverse();
  plate(C, moved(DIALS, 0, 0, -0.006), line, L.dark, { d: 0.007, b: 0.001, n: 1, sides: false });
  for (const [u, v, r, out] of RINGS) lathe(C, moved(DIALS, u, v, out), level > 1 ? [[r + 0.006, -out], [r + 0.002, 0.009], [r - 0.001, 0.001]] : [[r + 0.0065, -out], [r + 0.0065, 0.0065], [r + 0.0045, 0.0092], [r + 0.0015, 0.0092], [r, 0.0068], [r - 0.0012, 0.0014]], (b) => (level < 2 && b === 4 ? L.hard : L.satin), { n: 41 });
}

// ------------------------------------------------------------------ the middle: screen, vents, switches, climate
function middle(k) {
  const { L, plate, frame, block, lathe, signs, box, upTo, nub, bolt, level } = k, C = 'cabin', S = (u, v, w = 0) => moved(STACK, u, v, w);
  plate(C, S(0, 0, -0.05), corners([[0.122, -0.215], [0.132, -0.02], [0.203, 0.045], [0.203, 0.16], [-0.203, 0.16], [-0.203, 0.045], [-0.132, -0.02], [-0.122, -0.215]], [0.012, 0.05, 0.03, 0.03, 0.03, 0.03, 0.05, 0.012], k.n(4)), L.panel, { d: 0.068, b: 0.01, n: 3 });
  const T = (u, v, w = 0) => S(u, v, 0.018 + w);
  for (const s of [1, -1]) vent(k, T(s * 0.15, 0.1, 0.001), 0.0375);
  // The screen: glass in a thick frame of rubber, its corners stand out, four bolts hold it.
  const G = T(SCREEN[0], SCREEN[1]); block(C, moved(G, 0, 0, 0.004), 0.196, 0.118, 0.03, 0.009, L.rubber, { round: 3 });
  for (const s of [1, -1]) for (const t of [1, -1]) { block(C, moved(G, s * 0.0865, t * 0.0475, 0.008), 0.03, 0.03, 0.032, 0.0075, L.hard, { round: 2 }); bolt(C, moved(G, s * 0.0905, t * 0.0515, 0.024), 0.005); }
  plate(C, moved(G, 0, 0, 0.0185), box(0.168, 0.094, 0.004, 2), L.dark, { d: 0.0015, b: 0.0005, n: 1 });
  upTo(1, () => { for (let i = 0; i < 4; i++) nub(C, moved(G, (i - 1.5) * 0.026, -0.0535, 0.0188), 0.016, 0.0055, 0.0022, i === 3 ? L.warn : L.satin); });
  // Six switches in a row: windows, lock, the sign for danger, lamps, light in the cabin.
  const sign = [[[[-0.005, 0.004], [-0.005, -0.004], [0.005, -0.004], [0.005, 0.004]], [[-0.003, 0], [0, 0.0035], [0.003, 0]]], [[[-0.0045, -0.001], [0.0045, -0.001], [0.0045, -0.0055], [-0.0045, -0.0055], [-0.0045, -0.001]], [[-0.003, -0.001], [-0.003, 0.003], [0, 0.005], [0.003, 0.003], [0.003, -0.001]]], [[[-0.0065, -0.0045], [0.0065, -0.0045], [0, 0.0062], [-0.0065, -0.0045]]], [[[-0.003, -0.004], [0.0005, -0.004], [0.0005, 0.004], [-0.003, 0.004], [-0.003, -0.004]], [[0.0028, 0.003], [0.0065, 0.004]], [[0.0028, 0], [0.0065, 0]], [[0.0028, -0.003], [0.0065, -0.004]]], [[[-0.005, 0.001], [0, 0.0055], [0.005, 0.001]], [[-0.0035, 0], [-0.0035, -0.005], [0.0035, -0.005], [0.0035, 0]]], [[[-0.005, 0.004], [-0.005, -0.004], [0.005, -0.004], [0.005, 0.004]], [[-0.003, 0.0005], [0, -0.003], [0.003, 0.0005]]]];
  const row = T(0, 0.013); plate(C, row, box(0.244, 0.033, 0.006, 2), L.dark, { d: 0.004, b: 0.0015 });
  for (let i = 0; i < 6; i++) { const q = moved(row, (i - 2.5) * 0.0395, 0, 0.004); block(C, moved(q, 0, 0, 0.0015), 0.035, 0.025, 0.009, 0.003, L.hard, { round: 1 }); upTo(1, () => signs(C, moved(q, 0, 0.0005, 0.0061), sign[i], i === 2 ? L.warn : L.mark, { wide: 0.0011 })); }
  // The climate: three knobs with a white line, a ring of silver and marks round each.
  for (let i = 0; i < 3; i++) {
    const q = T((i - 1) * 0.079, -0.053), turn = [-0.6, 0.9, -1.4][i];
    lathe(C, q, level > 1 ? [[0.029, 0], [0.0265, 0.0048], [0.0245, 0.003]] : [[0.029, 0], [0.029, 0.003], [0.0265, 0.0048], [0.0245, 0.003]], L.satin, { n: 32 }); lathe(C, q, level > 1 ? [[0.0235, 0], [0.0218, 0.0165], [0, 0.016]] : [[0.0235, 0], [0.0228, 0.0145], [0.0205, 0.0175], [0.0185, 0.0165], [0, 0.016]], (b) => (b === 1 && level < 2 ? L.satin : L.hard), { n: 28 });
    const g = moved(q, 0, 0, 0.016, turn); block(C, moved(g, 0, 0, 0.003), 0.0085, 0.037, 0.0095, 0.003, L.hard, { round: 1 }); nub(C, moved(g, 0, 0.0115, 0.0077), 0.0018, 0.011, 0.0004, L.mark);
    upTo(1, () => { for (let j = 0; j < 9; j++) { const a = (j - 4) * 0.53, u = Math.sin(a) * 0.0345, v = Math.cos(a) * 0.0345; signs(C, q, [[[u, v], [u * 1.09, v * 1.09]]], i === 0 && j > 4 ? L.warn : L.mark, { wide: 0.0013 }); } });
  }
  // Two sockets with caps, a small one between them, and a tray with a rubber floor.
  for (const u of [-0.075, 0.075]) { const q = T(u, -0.117); lathe(C, q, level > 1 ? [[0.0185, 0], [0.0165, 0.0045], [0.0155, 0.0035]] : [[0.0185, 0], [0.0185, 0.003], [0.0165, 0.0045], [0.0155, 0.0035]], L.satin, { n: 24 }); lathe(C, q, level > 1 ? [[0.0155, 0.0035], [0, 0.007]] : [[0.0155, 0.0035], [0.0145, 0.0065], [0, 0.007]], L.rubber, { n: 20 }); nub(C, moved(q, 0, -0.0095, 0.006), 0.014, 0.004, 0.004, L.rubber); }
  upTo(1, () => { const q = T(0, -0.117); frame(C, q, box(0.056, 0.026, 0.005, 2), box(0.048, 0.018, 0.003, 2), L.hard, { d: 0.004, b: 0.0015 }); for (const u of [-0.0115, 0.0115]) { plate(C, moved(q, u, 0), box(0.0145, 0.008, 0.001, 1), L.dull, { d: 0.001, b: 0.0003, n: 1 }); nub(C, moved(q, u, 0.0012, 0.001), 0.011, 0.0022, 0.0006, L.satin); } });
  frame(C, T(0, -0.172), box(0.215, 0.066, 0.014), box(0.195, 0.048, 0.009), L.hard, { d: 0.007, b: 0.003, deep: 0.002 }); plate(C, T(0, -0.172), box(0.2, 0.052, 0.009), L.dull, { d: 0.0006, b: 0.0003, n: 1 });
}

// ------------------------------------------------------------------ between the seats: two levers, handbrake, cups, armrest
function tunnel(k) {
  const { L, sheet, plate, block, tube, lathe, signs, box, upTo, nub, bolt, seam, n, level } = k, C = 'cabin', top = curve([[0.345, 0.93], [0.31, 0.88], [0.27, 0.825], [0.2, 0.802], [0.05, 0.798], [-0.15, 0.796], [-0.3, 0.796]]), rib = [0, 1 / 6, 2 / 6, 0.4999, 0.5001, 4 / 6, 5 / 6, 1];
  sheet(C, 1, 1, (u, v) => { const [z, y] = top(v), line = [[0.122, 0.53], [0.117, y - 0.02], [0.112, y - 0.006], [0.1, y]], i = (u < 0.5 ? u : 1 - u) * 6, j = Math.min(2, Math.floor(i)), [x, h] = mix(line[j], line[j + 1], i - j); return [(u < 0.5 ? 1 : -1) * x, h, z]; }, L.hard, { from: [0, 0.6, 0.05], us: rib, vs: even(n(14, 5)) });
  const Q = (x, z) => lying([x, 0.7985, z]);
  // The plate of the levers, held by four bolts.
  const G = Q(0, 0.135); plate(C, G, box(0.178, 0.205, 0.022), L.panel, { d: 0.007, b: 0.003 }); for (const u of [-0.077, 0.077]) for (const v of [-0.09, 0.09]) bolt(C, moved(G, u, v, 0.007), 0.0055);
  /** A lever in its bag of leather; gives the place of its knob. */
  const lever = (g, r, high, lean, folds) => {
    lathe(C, g, [[r + 0.008, 0], [r + 0.008, 0.003], [r + 0.005, 0.005], [r, 0.003]], L.satin, { n: 28 });
    sheet(C, n(24, 8), n(9, 3), (u, v) => { const a = u * TAU, q = curve([[r], [r * 0.95], [r * 0.76], [r * 0.58], [r * 0.4], [0.013], [0.0105]])(v)[0] * (1 + folds * Math.sin(v * 17) * (1 - v)); return g(q * Math.cos(a), q * Math.sin(a) + lean * v * 0.5, 0.002 + high * 0.55 * v ** 0.9); }, MAT.leather, { from: g(0, 0, 0.02) });
    tube(C, (t) => g(0, lean * mix(0.5, 1, t), mix(high * 0.52, high, t)), 0.0062, L.satin, { n: 1, around: 10, ends: false }); return (u, v, w = 0) => g(u, lean + v, high + w);
  };
  { const ball = lever(moved(G, 0.028, -0.01, 0.006), 0.046, 0.165, -0.012, 0.08); lathe(C, ball, [[0.0085, -0.004], [0.0165, 0.004], [0.0245, 0.016], [0.0265, 0.029], [0.0225, 0.042], [0.0145, 0.0485]], L.hard, { n: 28 }); lathe(C, ball, [[0.0145, 0.0485], [0.012, 0.0505], [0, 0.0515]], L.satin, { n: 24 });
    upTo(1, () => signs(C, moved(ball, 0, 0, 0.0512), [[[-0.006, 0.0055], [-0.006, -0.0055]], [[0, 0.0055], [0, -0.0055]], [[0.006, 0.0055], [0.006, -0.0055]], [[-0.006, 0], [0.006, 0]]], L.dull, { wide: 0.0011 })); }
  { const knob = lever(moved(G, -0.05, 0.03, 0.006), 0.031, 0.115, -0.006, 0.07); block(C, moved(knob, 0, 0, 0.018), 0.031, 0.031, 0.046, 0.012, L.hard, { round: 3 }); plate(C, moved(knob, 0, 0, 0.0405), box(0.018, 0.018, 0.004, 2), L.satin, { d: 0.0015, b: 0.0006 });
    // High, a gap, low: how the second lever goes.
    upTo(1, () => signs(C, moved(G, -0.05, -0.035, 0.0072), [[[0, 0.016], [0, -0.018]], [[-0.005, 0.016], [0.005, 0.016]], [[-0.005, 0.004], [0.005, 0.004]], [[-0.003, -0.007], [0.003, -0.007]], [[-0.005, -0.018], [0.005, -0.018]]], L.mark, { wide: 0.0014 })); }
  // The handbrake lies on the driver's side.
  { block(C, (u, v, w = 0) => [0.058 + u, 0.808 + v, -0.02 + w], 0.04, 0.028, 0.09, 0.008, L.hard); const line = curve([[0.058, 0.815, -0.02], [0.058, 0.83, -0.07], [0.058, 0.846, -0.13], [0.058, 0.858, -0.185]]); tube(C, line, (t) => (t < 0.35 ? 0.0085 : 0.0135), MAT.leather, { n: 12, around: 12 }); tube(C, (t) => plus(line(1), [0, 0.0028, -0.0125], t), 0.0065, L.satin, { n: 1, around: 10 }); }
  // Two cups, one behind the other.
  for (const z of [-0.012, -0.108]) { const q = Q(-0.045, z); lathe(C, q, level > 1 ? [[0.043, 0], [0.0405, 0.0058], [0.0365, 0.001]] : [[0.043, 0], [0.043, 0.004], [0.0405, 0.0058], [0.037, 0.004], [0.0365, 0.001]], L.satin, { n: 28 }); plate(C, q, circle(0.037, n(28, 8)), L.dull, { d: 0.0012, b: 0.0004, n: 1, sides: false }); }
  // A flask in the front one.
  { const q = Q(-0.045, -0.012); lathe(C, q, [[0.0325, 0.001], [0.0335, 0.02], [0.0335, 0.075], [0.031, 0.083]], L.satin, { n: 28 }); lathe(C, q, [[0.0315, 0.081], [0.0325, 0.086], [0.0325, 0.102], [0.0295, 0.108], [0, 0.109]], L.rubber, { n: 24 }); }
  // The box with its padded lid.
  const B = lying([0, 0.86, -0.36]); block(C, moved(B, 0, 0, -0.16), 0.214, 0.31, 0.36, 0.012, L.hard, { round: 1 }); const lid = moved(B, 0, 0.004, 0.056), rise = (u, v) => 0.008 * (1 - (u / 0.109) ** 2) * (1 - (v / 0.156) ** 4);
  block(C, lid, 0.218, 0.312, 0.054, 0.02, L.hide, { nu: level > 1 ? 2 : 5, nv: level > 1 ? 2 : 5, round: 3, warp: ([u, v, w]) => [u, v, w + (w > 0 ? rise(u, v) : 0)] });
  for (const s of [1, -1]) seam((t) => { const v = mix(-0.135, 0.135, t); return lid(s * 0.083, v, 0.0275 + rise(0.083, v)); }, UP, 0.0125); upTo(1, () => nub(C, on([0, 0.888, -0.202], { turn: Math.PI }), 0.05, 0.018, 0.007, L.satin));
}

// ------------------------------------------------------------------ steering wheel and column
function steering(k) {
  const { L, sheet, plate, frame, block, tube, lathe, stitches, signs, upTo, n, level } = k, { at, tilt, radius: R } = STEERING, W = on(at, { lean: tilt }), P = 'steering', ring = (a, r = R, w = 0) => W(r * Math.cos(a), r * Math.sin(a), w), N = sub(ring(0, 0, 1), at);
  tube(P, (t) => ring(t * TAU), (t) => { const h = Math.abs(Math.cos(t * TAU)), g = smooth(0.55, 0.85, h) * (Math.sin(t * TAU) > -0.25 ? 1 : 0.3); return [0.0142 + 0.003 * g, 0.0165 + 0.0022 * g]; }, MAT.leather, { n: 72, around: 12, up: N, closed: true });
  upTo(1, () => stitches(P, (t) => ring(t * TAU, R - 0.0148, 0.0035), (t) => unit(plus(sub(at, ring(t * TAU)), N, 0.06)), L.thread, { pitch: level ? 0.03 : 0.0135 }));
  upTo(0, () => { for (const a of [0.42, Math.PI - 0.42, -0.5, Math.PI + 0.5]) tube(P, (t) => { const b = t * TAU, r = 0.0168; return plus(ring(a, R + r * Math.cos(b)), N, 0.0186 * Math.sin(b)); }, 0.0011, L.hard, { n: 14, around: 4, up: sub(ring(a + Math.PI / 2, 1), at), closed: true }); });
  // The hub: a round smooth cushion in a ring of silver, with a small horn on it and no other sign.
  lathe(P, W, [[0.07, -0.03], [0.07, 0.004], [0.066, 0.0095]], L.hard, { n: 40 }); lathe(P, W, [[0.066, 0.008], [0.066, 0.0125], [0.0635, 0.0145], [0.0605, 0.0125], [0.0598, 0.009]], L.satin, { n: 40 }); lathe(P, W, [[0.0598, 0.0095], [0.054, 0.0175], [0.04, 0.0235], [0.02, 0.026], [0, 0.0266]], L.soft, { n: 40 });
  lathe(P, moved(W, 0, 0, -0.075), [[0.05, 0], [0.054, 0.03], [0.062, 0.05]], L.hard, { n: 28 });
  upTo(1, () => signs(P, moved(W, 0, -0.034, 0.0246), [[[-0.007, 0], [-0.004, 0], [0.003, 0.0045], [0.003, -0.0045], [-0.004, 0]], [[0.0058, 0.003], [0.0068, 0], [0.0058, -0.003]]], L.satin, { wide: 0.0012 }));
  for (const s of [1, -1]) {
    // A flat arm to the side with its keys, in a frame of silver.
    const arm = (t, h) => [s * mix(0.06, R - 0.008, t), mix(0.002, 0.008, t) + h * mix(0.031, 0.022, smooth(0, 0.7, t))];
    sheet(P, n(8, 3), n(10, 4), (a, b) => { const g = b * TAU, [u, v] = arm(a, Math.sign(Math.sin(g)) * Math.abs(Math.sin(g)) ** 0.7); return W(u, v, mix(0.003, 0, a) + 0.0115 * Math.sign(Math.cos(g)) * Math.abs(Math.cos(g)) ** 0.5); }, L.hard, { from: W(s * 0.12, 0.004, 0) });
    const o = corners([[0.079, -0.022], [0.152, -0.0125], [0.152, 0.0245], [0.079, 0.027]], 0.009, n(4)).map(([u, v]) => [s * u, v]), field = s > 0 ? o : [...o].reverse(), small = field.map(([u, v]) => [mix(s * 0.1155, u, 0.89), mix(0.004, v, 0.84)]), K = moved(W, 0, 0, 0.0122);
    frame(P, K, field, small, L.satin, { d: 0.0045, b: 0.0018 }); plate(P, K, small, L.dark, { d: 0.0026, b: 0.0008 });
    for (const [u, v] of [[0.096, 0.0125], [0.096, -0.008], [0.128, 0.0125], [0.128, -0.006]]) { block(P, moved(K, s * u, v, 0.0042), 0.0265, 0.0145, 0.006, 0.0022, L.hard, { round: 1 }); upTo(1, () => signs(P, moved(K, s * u, v, 0.0073), u < 0.1 ? (v > 0 ? [[[-0.0035, 0], [0.0035, 0]], [[0, -0.0035], [0, 0.0035]]] : [[[-0.0035, 0], [0.0035, 0]]]) : v > 0 ? [[[-0.003, -0.002], [0, 0.0025], [0.003, -0.002]]] : [[[-0.003, 0.002], [0, -0.0025], [0.003, 0.002]]], L.mark, { wide: 0.0012 })); }
    // Two arms down, of silver, with a dark line in each.
    const low = curve([[0.03, -0.056, 0.004], [0.041, -0.095, 0.004], [0.05, -0.135, 0.002], [0.056, -0.171, 0]]), q = (t) => { const [u, v, w] = low(t); return W(s * u, v, w); };
    tube(P, q, (t) => [mix(0.0155, 0.0115, t), 0.0088], L.satin, { n: 8, around: 10, up: N, square: 0.8, ends: false }); upTo(1, () => tube(P, (t) => plus(q(0.08 + 0.8 * t), N, 0.0079), [0.0036, 0.0016], L.dark, { n: 6, around: 6, up: N }));
    // The levers of the column; they do not turn with it.
    const lever = curve([W(-s * 0.035, 0.026, -0.085), W(-s * 0.075, 0.032, -0.08), W(-s * 0.12, 0.04, -0.07), W(-s * 0.16, 0.047, -0.062)]); tube('cabin', lever, (t) => [mix(0.006, 0.0095, smooth(0.3, 0.7, t)), mix(0.006, 0.0075, smooth(0.3, 0.7, t))], L.hard, { n: 10, around: 10, up: UP }); tube('cabin', (t) => lever(0.74 + 0.05 * t), [0.0104, 0.0085], L.satin, { n: 1, around: 10, up: UP, ends: false });
  }
  tube('cabin', (t) => W(0, 0, mix(-0.058, -0.24, t)), (t) => [mix(0.05, 0.062, t), mix(0.048, 0.066, t)], L.hard, { n: 4, around: 20, up: UP, square: 0.85, ends: false });
}

// ------------------------------------------------------------------ doors, and the sides behind them
/** The inner side of the door's window over the height, m from the middle. */
const paneX = (y) => curve([[0.757], [0.754], [0.742], [0.727], [0.711], [0.698]])(clamp((y - 1.27) / 0.45))[0];
function doors(k) {
  const { L, sheet, plate, frame, block, tube, lathe, box, upTo, bolt, nub, seam, both, n, level } = k, C = 'cabin';
  both((m, s) => {
    const line = curve([[0.768, 1.274], [0.752, 1.287], [0.735, 1.289], [0.719, 1.279], [0.711, 1.255], [0.71, 1.215], [0.718, 1.196], [0.719, 1.1], [0.719, 0.95], [0.719, 0.75], [0.722, 0.64], [0.73, 0.56], [0.745, 0.515]]);
    sheet(C, n(10, 2), 1, (u, v) => { const [x, y] = line(v); return [s * x, y, mix(-0.435, 0.5, u)]; }, (_, v) => (v < 0.5 ? L.soft : L.hard), { face: MID, vs: even(n(22, 7)) });
    /** On the door: u ahead, v up, w to the inside. */
    const D = (z, y, x = 0.719) => m((u, v, w = 0) => [x - w, y + v, z + u]), to = [-s, 0, 0];
    seam((t) => [s * 0.7105, 1.236, mix(-0.41, 0.36, t)], to);
    // A field of saddle leather with a seam round it, and the armrest that stands out of it.
    const field = D(0, 1.055); plate(C, field, bent(box(0.76, 0.2, 0.03), level > 1 ? 0.4 : 0.12), L.hide, { d: 0.012, b: 0.007, n: 3 }); for (const v of [0.083, -0.083]) seam((t) => field(mix(-0.345, 0.345, t), v, 0.0122), to);
    const rest = m((u, v, w = 0) => [0.682 - w, 1.0 + v, -0.15 + u]); block(C, rest, 0.43, 0.066, 0.085, 0.022, L.soft, { nu: 4, nv: 1, nw: 2, round: 3, warp: ([u, v, w]) => [u, v - (v < 0 && w <= 0 ? 0.014 : 0), w - 0.03 * smooth(0.12, 0.215, u)] }); seam((t) => [s * 0.655, 1.0336, mix(-0.335, 0, t)], UP);
    // A strong handle to pull it shut, bolted at both ends; the lever that opens it; a pin that locks it.
    tube(C, curve([[s * 0.708, 1.0, 0.125], [s * 0.686, 1.004, 0.135], [s * 0.672, 1.022, 0.155], [s * 0.669, 1.06, 0.185], [s * 0.672, 1.1, 0.215], [s * 0.686, 1.117, 0.232], [s * 0.708, 1.12, 0.242]]), [0.0095, 0.013], L.rubber, { n: 20, around: 10, up: [-s, 0.2, 0], ends: false });
    for (const [z, y] of [[0.118, 0.998], [0.25, 1.123]]) { block(C, D(z, y, 0.704), 0.05, 0.034, 0.016, 0.006, L.hard); bolt(C, D(z + (z < 0.2 ? -0.014 : 0.014), y, 0.696), 0.0055); }
    { const O = D(0.345, 1.09, 0.7065); if (level < 2) { frame(C, O, box(0.088, 0.056, 0.014), box(0.074, 0.042, 0.009), L.satin, { d: 0.007, b: 0.0025, deep: 0.004 }); plate(C, O, box(0.076, 0.044, 0.009), L.dull, { d: 0.0008, b: 0.0004, n: 1 }); } else { nub(C, O, 0.088, 0.056, 0.004, L.satin); nub(C, moved(O, 0, 0, 0.004), 0.072, 0.04, 0.0006, L.dull); } block(C, moved(O, -0.006, 0, 0.0075), 0.05, 0.02, 0.008, 0.003, MAT.chrome); }
    upTo(1, () => lathe(C, m((u, v, w = 0) => [0.735 + v, 1.287 + w, -0.33 + u]), [[0.008, 0], [0.008, 0.004], [0.0045, 0.006], [0.0045, 0.018], [0.0055, 0.022], [0, 0.024]], L.hard, { n: 12 }));
    // The net for maps: a frame with cords across.
    const N = D(-0.02, 0.76, 0.7185), w = 0.62, h = 0.2; plate(C, N, box(w, h, 0.03), L.cloth, { d: 0.002, b: 0.001, n: 1 });
    upTo(1, () => {
      const o = corners([[w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]], 0.03, 3); tube(C, (t) => { const i = t * o.length, j = Math.floor(i) % o.length, p = mix(o[j], o[(j + 1) % o.length], i - Math.floor(i)); return N(p[0], p[1], 0.008); }, 0.0045, L.strap, { n: 32, around: 6, up: to, closed: true });
      const step = level ? 0.05 : 0.031; for (let i = -8; i < 22; i++) for (const d of [1, -1]) { const u0 = -w / 2 + i * step, e = [u0, -h / 2 * d], f = [u0 + h, h / 2 * d], t0 = clamp((-w / 2 + 0.004 - u0) / h), t1 = clamp((w / 2 - 0.004 - u0) / h); if (t1 - t0 < 0.05) continue; const p = mix(e, f, t0), q = mix(e, f, t1), x = 0.0009; k.quad(C, N(p[0] - x, p[1], 0.007), N(p[0] + x, p[1], 0.007), N(q[0] + x, q[1], 0.007), N(q[0] - x, q[1], 0.007), to, to, to, to, L.strap); }
    });
    for (const [z, y] of [[-0.395, 1.17], [-0.395, 0.64], [0.43, 1.17], [0.43, 0.64], [0.4, 0.9]]) bolt(C, D(z, y, 0.7175), 0.0055, L.steel);

    // ---- behind the door: the wall beside the back seats, its ledge, the box over the wheel, a panel.
    sheet(C, 1, 3, (u, v) => [s * mix(0.742, 0.735, v), mix(1.3, 0.62, v), mix(-0.43, -1.665, u)], L.hard, { face: MID });
    sheet(C, 1, 3, (u, v) => { const [x, y] = curve([[0.79, 1.3], [0.765, 1.306], [0.742, 1.298], [0.735, 1.27]])(v); return [s * x, y, mix(-0.44, -1.53, u)]; }, L.soft, { face: [0, 2, -1] }); // (it ends under the lining of the corner: further back the hard top is round)
    block(C, (u, v, d = 0) => [s * (0.645 + u), 0.88 + v, -1.06 + d], 0.19, 0.34, 0.98, 0.05, L.carpet, { nw: 4, round: 2, warp: ([u, v, d]) => [u, v - (v > 0 ? 0.22 * smooth(0.25, 0.49, Math.abs(d)) : 0), d] });
    plate(C, D(-0.85, 1.165, 0.7345), box(0.62, 0.14, 0.02), L.panel, { d: 0.006, b: 0.003 }); for (const u of [-0.285, 0.285]) for (const v of [-0.045, 0.045]) bolt(C, moved(D(-0.85, 1.165, 0.7285), u, v), 0.0055);
  });
  // The inside of the tailgate.
  sheet(C, 2, n(6, 2), (u, v) => { const [z, y] = curve([[-1.705, 1.196], [-1.68, 1.2], [-1.664, 1.18], [-1.662, 1.0], [-1.662, 0.72], [-1.66, 0.7]])(v); return [mix(0.73, -0.73, u), y, z]; }, L.hard, { face: MID }); plate(C, on([0, 0.95, -1.662], { turn: Math.PI }), box(0.9, 0.34, 0.03), L.panel, { d: 0.008, b: 0.003 });
}

// ------------------------------------------------------------------ seats
/** A field of saddle leather with quilted lines across, seamed at its sides: hw by hh (half), on `place`. */
function quilt({ L, sheet, seam, n, level }, place, hw, hh, h, rows) {
  const f = (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 7)), 1 / 7), cells = level > 1 ? 0 : rows, steps = level ? 3 : 4;
  const at = (a, b) => { const g = cells ? Math.abs(Math.sin((b + 1) / 2 * Math.PI * cells)) ** 0.35 : 0.8; return place(a * hw, b * hh, h * Math.min(f(a), f(b)) * (0.62 + 0.38 * g)); };
  sheet('cabin', 1, 1, (u, v) => at(2 * u - 1, 2 * v - 1), L.hide, { from: place(0, 0, -1), us: level > 1 ? [0, 0.08, 0.92, 1] : level ? [0, 0.03, 0.12, 0.88, 0.97, 1] : [0, 0.02, 0.08, 0.3, 0.7, 0.92, 0.98, 1], vs: cells ? even(cells * steps) : [0, 0.08, 0.92, 1] });
  const out = unit(sub(place(0, 0, 1), place(0, 0, 0))); for (const s of [1, -1]) seam((t) => place(s * (hw + 0.007), mix(-0.94, 0.94, t) * hh, 0.0005), out, 0.0145);
}
function seats(k) {
  const { L, plate, block, tube, box, upTo, nub, seam, level } = k, C = 'cabin';
  const buckle = (place) => { block(C, place, 0.026, 0.07, 0.016, 0.005, L.hard, { round: 1 }); nub(C, moved(place, 0, 0.016, 0.008), 0.018, 0.022, 0.002, L.warn); };
  for (const x of [0.385, -0.385]) {
    const s = Math.sign(x), P = (u, v, w = 0) => [x + u, 0.752 + v, -0.17 + w], B = on([x, 1.1, -0.535], { turn: Math.PI, lean: 0.2 });
    // The cushion: higher at its sides, its front edge rolled.
    block(C, P, 0.5, 0.13, 0.55, 0.045, L.cloth, { nu: 6, nv: 1, nw: 3, round: 3, warp: ([u, v, w]) => [u, v + (v > 0 ? 0.03 * smooth(0.15, 0.225, Math.abs(u)) - 0.012 * (1 - smooth(0.1, 0.2, Math.abs(u))) + 0.012 * smooth(0.05, 0.22, w) : 0), w] });
    quilt(k, on([x, 0.8125, -0.16], { lean: Math.PI / 2 - 0.045 }), 0.148, 0.19, 0.017, 6);
    block(C, (u, v, w = 0) => [x + u, 0.64 + v, -0.17 + w], 0.42, 0.11, 0.46, 0.02, L.hard, { round: 1 }); upTo(1, () => { for (const u of [-0.17, 0.17]) block(C, (a, b, w = 0) => [x + u + a, 0.555 + b, -0.17 + w], 0.035, 0.05, 0.56, 0.006, L.steel, { round: 1 }); });
    // The backrest: wings at its sides, narrower at the shoulders.
    block(C, B, 0.5, 0.64, 0.12, 0.045, L.cloth, { nu: 6, nv: level > 1 ? 3 : 4, nw: 1, round: 3, warp: ([u, v, w]) => { const g = 1 - 0.16 * smooth(0.12, 0.32, v) - 0.05 * smooth(-0.1, -0.32, v); return [u * g, v, w + (w > 0 ? 0.034 * smooth(0.15, 0.23, Math.abs(u)) * (1 - 0.7 * smooth(0.1, 0.3, v)) : 0) + 0.02 * (v / 0.32) ** 2]; } });
    quilt(k, moved(B, 0, -0.03, 0.057), 0.142, 0.225, 0.02, 7); seam((t) => B(mix(-0.19, 0.19, t), 0.245, 0.0735), unit(sub(B(0, 0, 1), B(0, 0, 0))), 0.0145);
    // Headrest on two rods.
    for (const u of [-0.055, 0.055]) tube(C, (t) => B(u, mix(0.3, 0.375, t), 0.012), 0.0065, L.satin, { n: 1, around: 8, ends: false });
    const H = moved(B, 0, 0.442, 0.022); block(C, H, 0.262, 0.165, 0.1, 0.04, L.cloth, { nu: 3, nv: 2, round: 3, warp: ([u, v, w]) => [u * (1 - 0.12 * smooth(0, 0.08, v)), v, w + 0.012 * (u / 0.13) ** 2] }); quilt(k, moved(H, 0, 0, 0.046), 0.088, 0.055, 0.008, 1);
    // Its back: a pocket held by cords, two loops.
    upTo(1, () => { const back = on([x, 1.02, -0.612], { lean: -0.2 }); plate(C, back, box(0.34, 0.27, 0.03), L.strap, { d: 0.008, b: 0.004 }); for (let i = 0; i < 4; i++) nub(C, moved(back, 0, -0.09 + i * 0.05, 0.008), 0.3, 0.008, 0.004, L.cloth); for (const u of [-0.06, 0.06]) nub(C, moved(back, u, 0.21, -0.004), 0.018, 0.09, 0.012, L.strap); });
    // The lever at its side, the buckle of the belt.
    upTo(1, () => { plate(C, on([x + s * 0.226, 0.72, -0.3], { turn: s * Math.PI / 2 }), box(0.25, 0.09, 0.03), L.hard, { d: 0.02, b: 0.006 }); block(C, (u, v, w = 0) => [x + s * 0.252 + u, 0.745 + v, -0.24 + w], 0.012, 0.018, 0.12, 0.005, L.satin, { round: 1 }); });
    buckle(on([x - s * 0.247, 0.86, -0.38], { lean: Math.PI / 2 - 0.9 }));
  }
  // The bench behind.
  const P = (u, v, w = 0) => [u, 0.8 + v, -0.99 + w], B = on([0, 1.085, -1.27], { turn: Math.PI, lean: 0.17 });
  block(C, P, 1.07, 0.14, 0.44, 0.045, L.cloth, { nu: 8, nw: 2, round: 3, warp: ([u, v, w]) => [u, v + (v > 0 ? 0.012 * smooth(0, 0.2, w) - 0.014 * smooth(0.07, 0.17, Math.abs(u)) * smooth(0.47, 0.38, Math.abs(u)) : 0), w] });
  block(C, (u, v, w = 0) => [u, 0.72 + v, -1.0 + w], 1.0, 0.05, 0.4, 0.005, L.hard, { round: 1 }); block(C, B, 1.07, 0.5, 0.11, 0.04, L.cloth, { nu: 8, nv: 3, round: 3, warp: ([u, v, w]) => [u * (1 - 0.05 * smooth(0.05, 0.25, v)), v, w + 0.01 * (v / 0.25) ** 2] });
  for (const s of [1, -1]) {
    quilt(k, on([s * 0.275, 0.858, -0.985], { lean: Math.PI / 2 - 0.05 }), 0.16, 0.155, 0.016, 5); quilt(k, moved(B, s * 0.275, -0.01, 0.051), 0.155, 0.18, 0.018, 6);
    for (const u of [-0.05, 0.05]) tube(C, (t) => B(s * 0.31 + u, mix(0.23, 0.3, t), 0.01), 0.006, L.satin, { n: 1, around: 8, ends: false }); const H = moved(B, s * 0.31, 0.352, 0.012); block(C, H, 0.23, 0.13, 0.085, 0.034, L.cloth, { nu: 3, nv: 2, round: 3 }); quilt(k, moved(H, 0, 0, 0.039), 0.075, 0.042, 0.007, 1);
    upTo(1, () => buckle(on([s * 0.1, 0.885, -1.15], { lean: 0.9 })));
  }
}

// ------------------------------------------------------------------ the cage, with loudspeakers and a lamp in it
function cage(k) {
  const { L, tube, sheet, block, lathe, plate, frame, box, upTo, nub, both } = k, C = 'cabin', S = 'shell', r = 0.031;
  both((m, s) => {
    // (Closes the slit between the door and the post behind it: from behind one saw the sky through it in a white line.)
    upTo(2, () => sheet(C, 1, 1, (u, v) => [s * mix(0.698, 0.742, u), mix(0.7, 1.272, v), mix(-0.553, -0.5, u)], L.hard, { face: [0, 1.2, -3.9] }));
    // Behind the front seats, from the floor up and over; along the roof to the front and to the back; down to the box over the wheel.
    tube(C, curve([[s * 0.672, 0.55, -0.545], [s * 0.672, 0.8, -0.55], [s * 0.672, 1.1, -0.555], [s * 0.672, 1.3, -0.56]]), r, L.wrap, { n: 4, around: 12, ends: false });
    // (The hoop and what hangs on it belong to the cabin: the roof goes when the camera flies out after a crash, and a loudspeaker must not stay in the air.)
    tube(C, curve([[s * 0.672, 1.29, -0.56], [s * 0.67, 1.42, -0.565], [s * 0.655, 1.58, -0.57], [s * 0.62, 1.675, -0.575], [s * 0.54, 1.712, -0.58], [s * 0.3, 1.716, -0.58], [0, 1.716, -0.58]]), r, L.wrap, { n: 13, around: 10, ends: false });
    tube(S, curve([[s * 0.612, 1.69, -0.575], [s * 0.614, 1.702, -0.4], [s * 0.614, 1.7, -0.1], [s * 0.612, 1.69, 0.1], [s * 0.625, 1.668, 0.21], [s * 0.652, 1.625, 0.3], [s * 0.675, 1.57, 0.345]]), 0.026, L.wrap, { n: 13, around: 10, ends: false });
    tube(S, curve([[s * 0.625, 1.68, -0.575], [s * 0.628, 1.7, -0.8], [s * 0.626, 1.7, -1.1], [s * 0.62, 1.66, -1.36], [s * 0.615, 1.5, -1.48], [s * 0.61, 1.3, -1.52], [s * 0.61, 1.1, -1.545], [s * 0.61, 1.0, -1.55]]), 0.028, L.wrap, { n: 14, around: 9, ends: false });
    // Straps round its padding.
    upTo(1, () => { for (const [x, y, z, up] of [[0.671, 1.36, -0.563, true], [0.614, 1.701, -0.3, false], [0.627, 1.7, -0.95, false], [0.672, 0.98, -0.553, true]]) tube(y < 1.6 ? C : S, (t) => { const a = t * TAU, q = up ? 0.0325 : 0.029; return up ? [s * (x + q * Math.cos(a)), y, z + q * Math.sin(a)] : [s * (x + q * Math.cos(a)), y + q * Math.sin(a), z]; }, [0.0025, 0.014], L.strap, { n: 10, around: 4, up: up ? UP : [0, 0, 1], closed: true }); });
    // A loudspeaker in the bar over the heads.
    const Q = on([s * 0.385, 1.668, -0.51], { lean: -0.62, turn: Math.PI }); block(C, moved(Q, 0, 0, -0.03), 0.2, 0.12, 0.09, 0.03, L.hard, { round: 2 }); lathe(C, moved(Q, 0, 0, 0.0145), [[0.0565, 0], [0.0565, 0.005], [0.0535, 0.0075], [0.05, 0.005]], L.satin, { n: 32 });
    upTo(1, () => { for (let i = 0; i < 4; i++) lathe(C, moved(Q, 0, 0, 0.0145), [[0.0495 - i * 0.0125, 0.001], [0.0455 - i * 0.0125, 0.0045], [0.0415 - i * 0.0125, 0.001]], L.hard, { n: 24 - 3 * i }); });
    // The belt: from its ring on the cage down to the floor.
    block(C, (u, v, w = 0) => [s * 0.648 + u, 1.44 + v, -0.525 + w], 0.016, 0.036, 0.062, 0.006, L.hard, { round: 1 }); const belt = [0.0014, 0.0235], flat = { up: [0, 0, 1], around: 4, ends: false };
    tube(C, curve([[s * 0.64, 1.43, -0.515], [s * 0.652, 1.36, -0.512], [s * 0.66, 1.28, -0.51]]), belt, L.strap, { n: 4, ...flat }); tube(C, curve([[s * 0.66, 1.29, -0.51], [s * 0.668, 1.1, -0.508], [s * 0.67, 0.85, -0.5], [s * 0.67, 0.6, -0.49]]), belt, L.strap, { n: 6, ...flat }); upTo(1, () => block(C, (u, v, w = 0) => [s * 0.6675 + u, 1.0 + v, -0.507 + w], 0.007, 0.05, 0.05, 0.002, L.satin, { round: 1 }));
  });
  tube(S, (t) => [mix(0.62, -0.62, t), 1.655, -1.38], 0.026, L.wrap, { n: 2, around: 10, ends: false });
  // The lamp in the middle of the bar.
  const M = on([0, 1.68, -0.535], { lean: -0.95, turn: Math.PI }), F0 = moved(M, 0, 0, 0.009); block(C, moved(M, 0, 0, -0.016), 0.2, 0.09, 0.05, 0.016, L.hard, { round: 2 }); plate(C, F0, box(0.1, 0.045, 0.01), L.mark, { d: 0.004, b: 0.0015 }); frame(C, F0, box(0.112, 0.057, 0.014), box(0.1, 0.045, 0.01), L.satin, { d: 0.006, b: 0.002 }); upTo(1, () => { for (const u of [-0.075, 0.075]) nub(C, moved(F0, u, 0), 0.024, 0.016, 0.004, L.panel); });
}

// ------------------------------------------------------------------ roof, pillars, windows from inside
/** The lining of the hard top over (x, z). */
const lining = (x, z) => curve([[1.742], [1.758], [1.766], [1.771], [1.776], [1.782], [1.784], [1.78], [1.768]])(clamp((0.29 - z) / 1.95))[0] - 0.045 * (Math.abs(x) / 0.7) ** 4;
function roof(k) {
  const { L, sheet, plate, frame, block, tube, lathe, box, upTo, bolt, nub, both, n, level } = k, S = 'shell';
  sheet(S, 1, 1, (u, v) => { const x = mix(-0.715, 0.715, u), z = mix(0.29, -1.622 + 0.045 * (x / 0.7) ** 4, v); return [x, lining(x, z), z]; }, L.lining, { face: MID, us: level > 1 ? [0, 0.15, 0.5, 0.85, 1] : [0, 0.04, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.96, 1], vs: even(n(11, 4)) });
  const under = (x, z, w = 0) => on([x, lining(x, z) - 0.001 - w, z], { lean: -Math.PI / 2 }); // (u to the right, v behind, w down)
  // Two lids that come off: their edges, the knobs and the clamps that hold them.
  upTo(1, () => {
    for (const [z, a, b] of [[-0.06, 0.018, 0.64], [-0.4, 1.2, 0.022]]) block(S, (u, v, w = 0) => { const Z = z + v; return [u, lining(u, Z) - 0.004 - w, Z]; }, a, b, 0.012, 0.004, L.hard, { nu: a > 1 ? 8 : 1, nv: a > 1 ? 1 : 5, round: 1 });
    both((m, s) => {
      for (const [x, z] of [[0.56, -0.02], [0.08, 0.16], [0.08, -0.3]]) { const q = under(s * x, z, 0.004); lathe(S, q, [[0.026, 0], [0.026, 0.012], [0.022, 0.016], [0, 0.016]], L.hard, { n: 16 }); nub(S, moved(q, 0, 0, 0.015), 0.012, 0.046, 0.012, L.hard); }
      const q = under(s * 0.27, 0.215, 0.002); block(S, q, 0.04, 0.09, 0.02, 0.005, L.hard, { round: 1 }); block(S, moved(q, 0, 0.008, 0.013), 0.026, 0.075, 0.009, 0.003, L.satin, { round: 1 });
    });
  });
  // The beam over the windscreen.
  const glassTop = curve([[-0.665, 1.672, 0.322], [-0.62, 1.688, 0.324], [-0.32, 1.695, 0.336], [0, 1.698, 0.342], [0.32, 1.695, 0.336], [0.62, 1.688, 0.324], [0.665, 1.672, 0.322]]), beam = curve([[-0.004, 0.012], [-0.012, -0.012], [-0.006, -0.032], [0.02, -0.048], [0.05, -0.05]]);
  sheet(S, n(12, 4), n(6, 3), (u, v) => { const [x, y, z] = glassTop(u), p = beam(v); return [x * 1.03, y + p[0], z + p[1]]; }, L.soft, { face: [0, 1.3, -0.3] });
  both((m, s) => {
    // The pillar beside the windscreen, with a handle to climb in by.
    const near = curve([[0.688, 1.285, 0.548], [0.676, 1.35, 0.508], [0.669, 1.42, 0.468], [0.66, 1.52, 0.415], [0.65, 1.62, 0.36], [0.64, 1.69, 0.31]]), far = curve([[0.762, 1.28, 0.35], [0.757, 1.35, 0.338], [0.747, 1.43, 0.318], [0.73, 1.53, 0.28], [0.713, 1.63, 0.22], [0.7, 1.7, 0.15]]), A = (u, v, up = 0) => { const p = mix(near(v), far(v), u), h = Math.sin(Math.PI * u) ** 0.7 * 0.022 + up; return [s * (p[0] - h * 0.8), p[1], p[2] - h * 0.6]; };
    sheet(S, n(7, 3), n(9, 3), (u, v) => A(u, v), L.hard, { face: [0, 1.4, -0.3] });
    tube(S, curve([A(0.55, 0.16, -0.004), A(0.53, 0.19, 0.03), A(0.52, 0.25, 0.037), A(0.52, 0.4, 0.038), A(0.52, 0.55, 0.037), A(0.53, 0.61, 0.03), A(0.55, 0.64, -0.004)]), [0.0105, 0.013], L.rubber, { n: 15, around: 8, up: [-s, 0, -0.6], ends: false }); for (const v of [0.15, 0.65]) bolt(S, on(A(0.5, v, 0.0015), { turn: -s * 0.95 }), 0.0065);
    // Round the window of the door, and round the one behind it: black frames.
    const front = [[1.276, 0.352], [1.35, 0.338], [1.45, 0.312], [1.55, 0.268], [1.64, 0.206], [1.678, 0.15], [1.688, 0.06], [1.692, -0.15], [1.69, -0.31], [1.672, -0.358], [1.55, -0.37], [1.4, -0.366], [1.276, -0.358]].map(([y, z]) => [s * (paneX(y) - 0.002), y, z]); tube(S, curve(front), [0.021, 0.02], L.hard, { n: 22, around: 6, up: [s, 0, 0], ends: false });
    const X = (y) => curve([[0.79], [0.785], [0.772], [0.757], [0.739]])(clamp((y - 1.29) / 0.37))[0], quarter = [[1.3, -0.62], [1.3, -0.9], [1.3, -1.2], [1.305, -1.47], [1.34, -1.505], [1.5, -1.496], [1.63, -1.482], [1.664, -1.45], [1.668, -1.2], [1.668, -0.9], [1.665, -0.63], [1.63, -0.588], [1.5, -0.586], [1.34, -0.588]].map(([y, z]) => [s * (X(y) - 0.006), y, z]); tube(S, curve(quarter, true), [0.026, 0.022], L.hard, { n: 25, around: 6, up: [s, 0, 0], closed: true });
    // The post between them, what is over both windows, the corner behind.
    sheet(S, n(6, 2), n(6, 2), (u, v) => { const y = mix(1.275, 1.72, v), t = Math.sin(Math.PI * u) ** 0.5; return [s * (paneX(y) + 0.006 - 0.022 * t), y, mix(-0.355, -0.605, u)]; }, L.lining, { face: MID });
    sheet(S, n(12, 4), 2, (u, v) => { const z = mix(0.2, -1.6, u); return [s * mix(0.732, 0.69, v), mix(1.655, lining(0.69, z) + 0.012, v), z]; }, L.lining, { face: MID });
    sheet(S, n(6, 2), n(6, 2), (u, v) => { const y = mix(1.19, 1.745, v), a = [X(clamp(y, 1.29, 1.66)) - 0.012, -1.488], b = [0.545, -1.685 + 0.1 * (y - 1.2)], c = [0.72, -1.638], w0 = (1 - u) ** 2, w1 = 2 * u * (1 - u), w2 = u * u; return [s * (a[0] * w0 + c[0] * w1 + b[0] * w2), y, a[1] * w0 + c[1] * w1 + b[1] * w2]; }, L.lining, { face: MID });
    // A visor, folded up under the beam; the loop beside it.
    const V = on([s * 0.35, 1.7235, 0.2], { lean: -Math.PI / 2 + 0.34 }); plate(S, V, box(0.44, 0.13, 0.022), L.wrap, { d: 0.014, b: 0.006, n: 2 }); tube(S, (t) => V(mix(-0.17, 0.17, t), -0.062, 0.006), 0.0055, L.hard, { n: 1, around: 8, ends: false }); upTo(1, () => { frame(S, moved(V, 0, 0, 0.014), box(0.17, 0.066, 0.008), box(0.162, 0.058, 0.006), L.hard, { d: 0.0015, b: 0.0005, n: 1 }); const q = on([s * 0.47, 1.695, 0.29], { lean: -0.6 }); tube(S, (t) => { const a = t * Math.PI; return q(0.017 * Math.cos(a), -0.02 * Math.sin(a), 0.004); }, 0.0028, L.steel, { n: 10, around: 6, up: [0, 0, 1] }); });
  });
  // Over the rear window and beside it.
  sheet(S, 4, n(4, 2), (u, v) => { const x = mix(0.72, -0.72, u); return [x, mix(1.655, lining(x, -1.62) + 0.012, v), mix(-1.648, -1.618, v)]; }, L.lining, { face: MID });
  frame(S, on([0, 1.436, -1.688], { turn: Math.PI, lean: 0.075 }), box(1.18, 0.53, 0.05, 3), box(1.07, 0.445, 0.04, 3), L.hard, { d: 0.014, b: 0.005, sides: false });
  // The mirror, on its foot at the glass.
  const M = on([0, 1.602, 0.262], { turn: 0.24, lean: -0.05 }); if (level < 2) block(S, moved(M, 0, 0, -0.0185), 0.246, 0.072, 0.034, 0.019, L.hard, { round: 2 });
  else { plate(S, on([0, 1.602, 0.262], { turn: 0.24 + Math.PI, lean: 0.05 }), box(0.242, 0.068, 0.026, 7), L.hard, { d: 0.034, b: 0.012 }); plate(S, moved(M, 0, 0, -0.001), box(0.238, 0.064, 0.026, 7), L.dull, { d: 0, b: 0, sides: false }); } // (a box would stand out round the frame)
  frame(S, M, box(0.244, 0.07, 0.028, level > 1 ? 7 : 4), box(0.23, 0.058, 0.023, level > 1 ? 7 : 4), L.rubber, { d: 0.0045, b: 0.002, n: level > 1 ? 1 : 2, sides: level < 2 });
  tube(S, curve([M(0, 0.012, -0.026), M(0, 0.032, -0.046), [0, 1.655, 0.352]]), [0.0105, 0.008], L.hard, { n: 6, around: 8, ends: false }); block(S, (u, v, w = 0) => [u, 1.662 + v, 0.344 - w], 0.062, 0.034, 0.036, 0.01, L.hard, { round: 1 });
}

// ------------------------------------------------------------------ floor and pedals
function floor(k) {
  const { L, sheet, plate, tube, box, upTo, nub, both, n } = k, C = 'cabin', third = [0, 1 / 3, 2 / 3, 1];
  sheet(C, 2, 1, (u, v) => { const [z, y] = curve([[-0.62, 0.532], [0, 0.53], [0.5, 0.53], [0.68, 0.545], [0.86, 0.66], [0.98, 0.83], [1.0, 0.95]])(v); return [mix(-0.75, 0.75, u), y, z]; }, L.carpet, { face: MID, vs: even(n(12, 5)) });
  sheet(C, 1, 1, (u, v) => { const i = Math.min(2, Math.floor(v * 3)), [z, y] = mix([[-0.62, 0.53], [-0.625, 0.69], [-0.64, 0.698], [-1.665, 0.702]][i], [[-0.62, 0.53], [-0.625, 0.69], [-0.64, 0.698], [-1.665, 0.702]][i + 1], v * 3 - i); return [mix(-0.74, 0.74, u), y, z]; }, L.carpet, { face: [0, 1.1, -0.5], us: [0, 1], vs: third });
  both((m, s) => {
    const M = lying([s * 0.42, 0.532, 0.3]); plate(C, M, box(0.46, 0.66, 0.05), L.rubber, { d: 0.009, b: 0.003 }); upTo(1, () => { for (let i = 0; i < 9; i++) nub(C, moved(M, (i - 4) * 0.044, 0, 0.008), 0.012, 0.54, 0.004, L.rubber); for (const v of [-0.3, 0.3]) nub(C, moved(M, 0, v, 0.008), 0.4, 0.01, 0.006, L.rubber); });
    const R = lying([s * 0.36, 0.7, -0.74]); plate(C, R, box(0.4, 0.16, 0.03), L.rubber, { d: 0.007, b: 0.003 }); upTo(1, () => { for (let i = 0; i < 6; i++) nub(C, moved(R, (i - 2.5) * 0.055, 0, 0.007), 0.012, 0.12, 0.003, L.rubber); });
    // The sides of the footwell.
    sheet(C, 2, 2, (u, v) => [s * mix(0.735, 0.7, v), mix(0.9, 0.52, v), mix(0.45, 1.0, u)], L.carpet, { face: MID });
  });
  sheet(C, 1, 1, (u, v) => { const l = [[0.15, 0.53], [0.13, 0.78], [-0.13, 0.78], [-0.15, 0.53]], i = Math.min(2, Math.floor(v * 3)), [x, y] = mix(l[i], l[i + 1], v * 3 - i); return [x, y, mix(0.33, 1, u)]; }, L.carpet, { from: [0, 0.5, 0.6], us: [0, 1], vs: third });
  // Pedals: rubber in a frame of steel.
  for (const [x, y, z, w, h, lean] of [[0.4, 0.69, 0.79, 0.075, 0.07, 0.5], [0.5, 0.69, 0.79, 0.07, 0.07, 0.5], [0.275, 0.65, 0.8, 0.052, 0.15, 0.6]]) { const p = on([x, y, z], { lean }); plate(C, p, box(w, h, 0.01), L.satin, { d: 0.009, b: 0.003 }); upTo(1, () => { const rows = Math.round(h / 0.017); for (let i = 0; i < rows; i++) nub(C, moved(p, 0, (i - (rows - 1) / 2) * 0.0155, 0.009), w * 0.8, 0.008, 0.004, L.rubber); }); tube(C, (t) => mix([x, y + 0.02, z + 0.012], [x, y + 0.17, z + 0.14], t), 0.0085, L.steel, { n: 1, around: 8, ends: false }); }
}

// ------------------------------------------------------------------ all of it from far away, and through the windows on Low
function afar(k) {
  const { L, sheet, block, lathe, tube, both } = k, C = 'cabin', S = 'shell', P = 'steering', W = on(STEERING.at, { lean: STEERING.tilt });
  block(C, (u, v, w = 0) => [u, 1.05 + v, 0.46 + w], 1.44, 0.5, 0.18, 0, L.soft); block(C, (u, v, w = 0) => [0.385 + u, 1.26 + v, 0.42 + w], 0.4, 0.16, 0.16, 0, L.soft); block(C, (u, v, w = 0) => [u, 1.12 + v, 0.35 + w], 0.34, 0.32, 0.06, 0, L.panel); block(C, (u, v, w = 0) => [u, 0.68 + v, -0.05 + w], 0.22, 0.3, 0.8, 0, L.hard);
  for (const x of [0.385, -0.385]) { const B = on([x, 1.1, -0.535], { turn: Math.PI, lean: 0.2 }); block(C, (u, v, w = 0) => [x + u, 0.75 + v, -0.17 + w], 0.5, 0.14, 0.55, 0, L.cloth); block(C, B, 0.46, 0.66, 0.13, 0, L.cloth); block(C, moved(B, 0, -0.03, 0.06), 0.28, 0.46, 0.02, 0, L.hide); block(C, moved(B, 0, 0.442, 0.022), 0.25, 0.165, 0.1, 0, L.cloth); }
  { const B = on([0, 1.085, -1.27], { turn: Math.PI, lean: 0.17 }); block(C, (u, v, w = 0) => [u, 0.79 + v, -0.99 + w], 1.07, 0.15, 0.44, 0, L.cloth); block(C, B, 1.04, 0.5, 0.11, 0, L.cloth); for (const s of [1, -1]) { block(C, moved(B, s * 0.275, 0, 0.05), 0.3, 0.36, 0.02, 0, L.hide); block(C, moved(B, s * 0.31, 0.352, 0.012), 0.23, 0.13, 0.085, 0, L.cloth); } }
  sheet(C, 1, 1, (u, v) => [mix(-0.73, 0.73, u), 0.54, mix(0.9, -0.62, v)], L.carpet, { face: MID }); sheet(C, 1, 1, (u, v) => [mix(-0.73, 0.73, u), 0.7, mix(-0.62, -1.66, v)], L.carpet, { face: MID }); sheet(C, 1, 1, (u, v) => [mix(-0.73, 0.73, u), mix(1.2, 0.54, v), -1.66], L.hard, { face: MID });
  both((m, s) => {
    sheet(C, 1, 1, (u, v) => [s * 0.72, mix(1.285, 0.54, v), mix(0.5, -1.66, u)], L.hard, { face: MID, vs: [0, 0.12, 1] }); block(C, (u, v, w = 0) => [s * (0.69 + u), 1.02 + v, -0.1 + w], 0.06, 0.14, 0.6, 0, L.hide);
    tube(C, curve([[s * 0.672, 0.6, -0.55], [s * 0.672, 1.3, -0.56]]), 0.031, L.wrap, { n: 1 }); tube(S, curve([[s * 0.672, 1.3, -0.56], [s * 0.655, 1.58, -0.57], [s * 0.54, 1.712, -0.58], [0, 1.716, -0.58]]), 0.031, L.wrap, { n: 12 }); tube(S, curve([[s * 0.625, 1.68, -0.575], [s * 0.62, 1.68, -1.3], [s * 0.61, 1.05, -1.55]]), 0.028, L.wrap, { n: 12 });
    sheet(S, 1, 2, (u, v) => { const y = mix(1.275, 1.72, v); return [s * (paneX(y) - 0.01), y, mix(-0.355, -0.6, u)]; }, L.lining, { face: MID });
    block(S, (u, v, w = 0) => [s * 0.385 + u, 1.675 + v, -0.53 + w], 0.2, 0.09, 0.1, 0, L.hard);
  });
  sheet(S, 2, 3, (u, v) => { const x = mix(-0.7, 0.7, u), z = mix(0.29, -1.6, v); return [x, lining(x, z) - 0.01, z]; }, L.lining, { face: MID }); block(S, (u, v, w = 0) => [u, 1.6 + v, 0.27 + w], 0.246, 0.07, 0.03, 0, L.hard);
  lathe(P, W, [[0.205, 0], [0.185, 0.015], [0.165, 0]], MAT.leather, { n: 60 }); lathe(P, W, [[0.07, 0], [0, 0.026]], L.soft, { n: 32 }); block(P, W, 0.35, 0.05, 0.012, 0, L.hard); block(P, moved(W, 0, -0.1), 0.09, 0.15, 0.012, 0, L.satin);
}
