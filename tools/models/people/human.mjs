// A person as fields (sculpt.mjs), sitting with the hands at the wheel, on the joints of src/game/body.ts (seat space: the seat's hip
// point is the origin, +Z ahead, +X left). Every character starts from this head, body and hands and changes the numbers.
import { ball, band, box, both, clamp, curve, cut, disc, egg, facing, flip, grow, join, melt, mix, moved, onto, pair, rod, skinOf, tone, under } from './sculpt.mjs';

/** Joints (game/body.ts), left side. */
export const J = { hip: [0.1, 0.03, 0.02], knee: [0.11, 0.1, 0.46], ankle: [0.11, -0.22, 0.56], shoulder: [0.2, 0.43, 0.07], elbow: [0.22, 0.22, 0.2], wrist: [0.16, 0.15, 0.42], neck: [0, 0.48, 0.1], waist: [0, 0.14, 0.02] };
/** The middle of the left eyeball and its radius. */
export const EYE = [0.031, 0.6315, 0.1692], EYEBALL = 0.0149;

/**
 * Head, neck and ears without hair. Numbers are shares of the usual one: `jaw` and `chin` how wide, `cheek`, `brow` (how much it
 * stands out), `nose`, `male`. `lid`: how far the eye is open; `slant`: its outer corner up.
 */
export function head({ male = false, jaw = 1, chin = 1, cheek = 1, brow = 1, nose = 1, lid = 1, slant = 0.12, neck = 1, ears = true } = {}) {
  const m = male ? 1 : 0, [ex, ey, ez] = EYE;
  const skull = egg([0, 0.655, 0.094], [0.071 + 0.0025 * m, 0.082, 0.0925]);
  let f = melt(0.03, skull, egg([0, 0.597, 0.124], [(0.0495 + 0.005 * m) * jaw, 0.069, 0.06]));
  f = melt(0.03, f, pair(egg([(0.026 + 0.003 * m) * jaw, 0.584, 0.143], [0.0245, 0.035, 0.029], [0, 0, -0.25])));
  f = melt(0.026, f, pair(ball([(0.0315 + 0.0085 * m) * jaw, 0.5685 - 0.005 * m, 0.108], 0.0165 + 0.005 * m)));
  f = melt(0.034, f, egg([0, 0.5385 - 0.005 * m, 0.158], [(0.0145 + 0.007 * m) * chin, 0.0155, 0.0165]));
  f = melt(0.02, f, pair(ball([0.0395, 0.6065, 0.1515], 0.0188 * cheek)), pair(rod([0.011, 0.6545, 0.1828], [0.041, 0.6575, 0.1685], (0.0057 + 0.0022 * m) * brow, 0.0042 * brow)));
  // The hollows the eyes lie in, then the lids: a ball a little larger than the eye, open where one looks out.
  f = cut(f, pair(egg([ex, ey - 0.001, ez + 0.0265], [0.0182, 0.0118, 0.0118])), 0.014);
  const lids = pair(ball([ex, ey, ez], EYEBALL + 0.0017));
  f = melt(0.0045, f, lids);
  f = cut(f, opening(lid, slant), 0.0012);
  // Nose: the ridge, the tip, the wings.
  f = melt(0.009, f, rod([0, 0.6455, 0.1812], [0, 0.6095, 0.1962], (0.0042 + 0.001 * m) * nose, (0.0056 + 0.0012 * m) * nose));
  f = melt(0.007, f, egg([0, 0.605, 0.198], [(0.0064 + 0.0009 * m) * nose, 0.0061, 0.0078]), pair(egg([(0.0076 + 0.0012 * m) * nose, 0.6028, 0.1905], [0.0044, 0.005, 0.0066])));
  f = cut(f, pair(egg([0.0047, 0.5979, 0.1945], [0.0022, 0.0018, 0.0038])), 0.003);
  // The mound of the mouth, with a groove between the lips and the chin.
  f = melt(0.014, f, egg([0, 0.569, 0.168], [0.0235, 0.0165, 0.0165]));
  f = cut(f, rod([-0.012, 0.5525, 0.1925], [0.012, 0.5525, 0.1925], 0.0035), 0.011);
  if (ears) f = melt(0.006, f, pair(cut(egg([0.0765, 0.6215, 0.0945], [0.0085, 0.0275, 0.0165], [0.12, -0.35, 0]), egg([0.0855, 0.6225, 0.0985], [0.0045, 0.0185, 0.0095], [0.12, -0.35, 0]), 0.004)));
  const throat = melt(0.02, rod([0, 0.44, 0.064], [0, 0.575, 0.082], (0.0405 + 0.0125 * m) * neck, (0.0365 + 0.0125 * m) * neck), pair(rod([0.014, 0.452, 0.106], [0.038 + 0.008 * m, 0.57, 0.066], 0.0062 + 0.0012 * m)));
  return { skin: melt(0.022, f, throat), face: f };
}
/** The skull under the hair, and places on it: `a` round from the front to the left, `e` up (radians), `over` it (m). */
export const SKULL = egg([0, 0.655, 0.094], [0.0725, 0.082, 0.0925]);
export const onSkull = (a, e, over = 0.006) => [Math.sin(a) * Math.cos(e) * (0.0725 + over), 0.655 + Math.sin(e) * (0.082 + over), 0.094 + Math.cos(a) * Math.cos(e) * (0.0925 + over)];
/** Points from one place on the skull to another by the shortest way over it: [a, e] each, `over` at the start, the middle and the end. */
export function combed([a0, e0], [a1, e1], over = [0.003, 0.008, 0.006], n = 5) {
  const u = [Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)], v = [Math.sin(a1) * Math.cos(e1), Math.sin(e1), Math.cos(a1) * Math.cos(e1)], w = Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1)) || 1e-6;
  return Array.from({ length: n }, (_, i) => { const t = i / (n - 1), p = Math.sin((1 - t) * w) / Math.sin(w), q = Math.sin(t * w) / Math.sin(w), d = u.map((x, k) => x * p + v[k] * q), o = t < 0.5 ? over[0] + (over[1] - over[0]) * t * 2 : over[1] + (over[2] - over[1]) * (t * 2 - 1); return [d[0] * (0.0725 + o), 0.655 + d[1] * (0.082 + o), 0.094 + d[2] * (0.0925 + o)]; });
}
/** The slit of the eyes, straight ahead: where the lids are cut away. In eye space u runs to the outer corner. */
function opening(lid, slant) {
  const w = 0.0172, [ex, ey, ez] = EYE;
  return pair((x, y, z) => { const u = x - ex, v = y - ey - slant * u, s = 1 - (u / w) ** 2, top = 0.0068 * lid * s + 0.0004, low = -0.0054 * lid * s; return Math.max((v - top) * 0.9, (low - v) * 0.9, (Math.abs(u) - w) * 0.9, ez + 0.002 - z); });
}
/** The edge of the upper (1) or lower (-1) lid of the left eye, from the inner to the outer corner, `over` the eyeball. */
export function lidEdge(which, lid, slant, over = 0.0021, from = -1, to = 1, n = 9) {
  const w = 0.0172, [ex, ey, ez] = EYE;
  return Array.from({ length: n }, (_, i) => { const u = w * (from + ((to - from) * i) / (n - 1)) * 0.985, s = 1 - (u / w) ** 2, v = (which > 0 ? 0.0068 * lid * s + 0.0004 : -0.0054 * lid * s) + slant * u, R = EYEBALL + over; return [ex + u, ey + v, ez + Math.sqrt(Math.max(1e-6, R * R - u * u - v * v))]; });
}

/**
 * Eyes, lashes, brows and lips as thin shapes of their own, so that their edges are sharp: a list of layers.
 * `look`: where the eyes look, up from straight ahead (radians). `brows`: { color, thick, arch, tilt, long }; `mouth`: how full, `wide`: how wide the lips.
 */
export function features(skin, { iris = 0x5b7fa6, ring = 0x1c2a3c, white = 0xe9e6e2, lash = 0x14110f, liner = 1, lid = 1, slant = 0.12, brows = {}, lips = 0xa8625a, mouth = 1, wide = 1.1, lipless = false, wing = 0 } = {}) {
  const out = [], both2 = (name, color, mesh, tris) => { out.push({ name, color, mesh, tris, part: 'head' }, { name, color, mesh: flip(mesh), tris, part: 'head' }); }, [ex, ey, ez] = EYE, dir = [-0.03, -0.02, 1];
  both2('eyeball', white, disc(EYE, EYEBALL, [0.02, 0, 1], 1.42, 20), [1, 0.6, 0.35]);
  both2('iris rim', ring, disc(EYE, EYEBALL + 0.00012, dir, 0.545, 24), [1, 0.6, 0]);
  both2('iris', iris, disc(EYE, EYEBALL + 0.00024, dir, 0.47, 24), [1, 0.6, 0.35]);
  both2('iris glow', mix(iris, 0xffffff, 0.35), disc([ex, ey - 0.0002, ez], EYEBALL + 0.0003, [dir[0], dir[1] - 0.2, 1], 0.22, 14, 0.62), [1, 0.6, 0]);
  both2('pupil', 0x07080a, disc(EYE, EYEBALL + 0.00042, dir, 0.215, 16), [1, 0.6, 0]);
  both2('glint', 0xffffff, disc(EYE, EYEBALL + 0.0006, [dir[0] + 0.16, dir[1] + 0.2, 1], 0.075, 10), [1, 0.6, 0]);
  // Lashes: a dark line on the edge of the upper lid, thicker and longer toward the outside; a thin one below.
  const top = lidEdge(1, lid, slant, 0.0024, -0.96, 1.0, 11), end = top[top.length - 1]; if (wing) top.push([end[0] + 0.004 * wing, end[1] + 0.0028 * wing, end[2] - 0.0035 * wing]);
  both2('lashes', lash, band(top, (t) => (0.0007 + 0.0011 * t) * liner * (t > 0.93 ? 0.5 : 1), 0.0007, [0, 1, 0.4], 6), [1, 0.7, 0.4]);
  both2('lower lashes', mix(lash, 0x7a5548, 0.35), band(lidEdge(-1, lid, slant, 0.0019, -0.6, 0.97, 9), (t) => 0.00035 + 0.0003 * t, 0.0004, [0, 1, 0], 5), [1, 0.6, 0]);
  const b = { color: 0x2a211c, thick: 1, arch: 1, tilt: 0.1, long: 1, up: 0, ...brows };
  const line = curve([0, 0.3, 0.68, 1].map((t) => { const x = 0.0125 + 0.0355 * t * b.long, y = 0.6485 + b.up + 0.005 * b.arch * Math.sin(Math.min(1, t / 0.7) * 1.35) - 0.0068 * b.arch * Math.max(0, t - 0.68) / 0.32 * 0.8 + b.tilt * (x - 0.03); return [x, y, 0.19]; }), 4).map((q) => onto(skin, q, 0.0006));
  both2('brow', b.color, band(line, (t) => 0.0031 * b.thick * (t < 0.12 ? 0.55 + 3.7 * t : 1 - 0.72 * Math.max(0, t - 0.35) / 0.65), 0.0012, (q) => { const n = facing(skin, q); return [n[1] * 0, 1, 0].map((v, k) => v - n[k] * n[1]); }, 7), [1, 0.7, 0.45]);
  if (!lipless) {
    // Rods along the mouth, half sunk in the skin: full in the middle, nothing at the corners.
    const s = wide, on = (x, y, sunk) => onto(skin, [x * s, y, 0.195], -sunk), chain = (q, rr) => melt(0.002, ...q.slice(1).map((b, i) => rod(q[i], b, rr[i] * mouth, rr[i + 1] * mouth)));
    const upper = pair(chain([on(0, 0.5716, 0.0018), on(0.0042, 0.5729, 0.0016), on(0.0115, 0.5719, 0.0014), on(0.0205, 0.57, 0.0008)], [0.0031, 0.0036, 0.0031, 0.0009])), lower = pair(chain([on(0, 0.5655, 0.0022), on(0.0075, 0.566, 0.002), on(0.0145, 0.5678, 0.0015), on(0.02, 0.5696, 0.0008)], [0.0044, 0.0042, 0.003, 0.0009]));
    const line = (x) => 0.5698 + 0.0005 * Math.cos(x * 420) * (Math.abs(x) < 0.009 ? 1 : 0.4), shape = join(cut(upper, (x, y) => y - line(x) - 0.0003, 0.0014), cut(lower, (x, y) => line(x) - 0.0003 - y, 0.0014));
    out.push({ name: 'lips', color: lips, mesh: skinOf(shape, [-0.026, 0.556, 0.155], [0.026, 0.582, 0.198], 0.0008), tris: [560, 240, 140], swell: [0, 0.0009, 0.002], closed: true, part: 'head' });
    out.push({ name: 'mouth line', color: tone(lips, 0.36), mesh: band(Array.from({ length: 11 }, (_, i) => { const u = i / 5 - 1, x = u * 0.0212 * s; return onto(skin, [x, line(x) + 0.0002, 0.195], 0.0011 * (1 - u * u)); }), (u) => 0.00045 + 0.0004 * Math.sin(u * Math.PI), 0.0007, [0, 1, 0], 5), tris: [1, 0.5, 0], swell: [0, 0.0009, 0], part: 'head' });
  }
  return out;
}

/** The body: bare, in parts. `broad`, `chest`, `waist`, `hips`, `arm`, `leg`: shares of the usual width. */
export function body({ male = false, broad = 1, chest = 1, waist = 1, hips = 1, arm = 1, leg = 1 } = {}) {
  const m = male ? 1 : 0, sx = (0.118 + 0.026 * m) * broad, sr = 0.039 + 0.014 * m, w = J.wrist, e = J.elbow, s = [sx + 0.036, 0.424, 0.066];
  const trunk = melt(0.05,
    egg([0, 0.35, 0.05], [(0.126 + 0.03 * m) * chest * broad, 0.115, (0.077 + 0.017 * m) * chest]),
    egg([0, 0.21, 0.028], [(0.103 + 0.032 * m) * waist, 0.13, (0.071 + 0.018 * m) * waist]),
    egg([0, 0.02, 0.008], [(0.149 + 0.006 * m) * hips, 0.11, 0.1 * hips]),
    rod([-sx, 0.424, 0.06], [sx, 0.424, 0.06], sr), pair(rod([0.02, 0.48, 0.055], [sx * 0.9, 0.435, 0.058], 0.026 + 0.006 * m)),
    ...(male ? [pair(egg([0.066, 0.375, 0.11], [0.066, 0.042, 0.032]))] : [pair(egg([0.057, 0.338, 0.106], [0.05, 0.047, 0.04]))]));
  const A = (0.8 + 0.2 * m) * arm, arms = pair(melt(0.022, rod(s, e, 0.052 * A, 0.04 * A), egg([s[0] + 0.004, s[1] - 0.01, s[2] + 0.008], [0.046 * A + 0.004, 0.058 * A, 0.052 * A]), rod(e, [w[0] - 0.003, w[1] - 0.002, w[2]], 0.0405 * A, 0.0265 * (0.86 + 0.14 * m) * Math.sqrt(arm)), rod([0.214, 0.222, 0.225], [0.195, 0.195, 0.31], 0.041 * A, 0.036 * A)));
  const L = (0.92 + 0.12 * m) * leg, legs = pair(melt(0.03, rod([0.09, 0.012, 0.03], J.knee, 0.081 * L, 0.058 * L), rod(J.knee, [J.ankle[0], J.ankle[1] + 0.03, J.ankle[2] - 0.002], 0.058 * L, 0.037 * L), egg([0.113, 0.0, 0.478], [0.054 * L, 0.095, 0.058 * L], [-0.3, 0, 0])));
  return { trunk, arms, legs, all: melt(0.03, trunk, arms, legs) };
}

/** The left hand on the wheel as seen from outside: palm, four bent fingers, the thumb. `s`: its size. */
export function hands(s = 1) {
  const w = J.wrist, d = norm([w[0] - J.elbow[0], w[1] - J.elbow[1], w[2] - J.elbow[2]]), a = norm([d[2], 0, -d[0]]), u = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]]; // along, to its left, and back of the hand
  const q = (along, left, up) => [0, 1, 2].map((k) => w[k] + s * (d[k] * along + a[k] * left - u[k] * -up));
  const palm = melt(0.014, rod(q(0, 0, 0), q(0.02, 0, 0), 0.0255 * s, 0.028 * s), egg(q(0.052, 0.002, 0), [0.017 * s, 0.037 * s, 0.043 * s], [0, 0, 0]));
  const f = [], tips = [];
  for (let i = 0; i < 4; i++) { const h = 0.026 - i * 0.0175, long = [0.9, 1, 0.95, 0.78][i], k1 = q(0.082, -0.004, h), k2 = q(0.082 + 0.03 * long, -0.018, h * 0.96), k3 = q(0.078 + 0.03 * long, -0.04, h * 0.92); f.push(rod(k1, k2, 0.0098 * s, 0.009 * s)); tips.push(rod(k2, k3, 0.0089 * s, 0.0078 * s)); }
  const thumb = [rod(q(0.03, -0.014, 0.03), q(0.062, -0.026, 0.044), 0.0118 * s, 0.0102 * s)], tip = rod(q(0.062, -0.026, 0.044), q(0.09, -0.03, 0.046), 0.01 * s, 0.0085 * s);
  return { palm: pair(melt(0.008, palm, ...f, ...thumb)), tips: pair(join(...tips, tip)), all: pair(melt(0.006, palm, ...f, ...thumb, ...tips, tip)) };
}
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

/** A shoe on the left foot (use pair): { upper, sole }. */
export function shoe({ long = 1, high = 1, thick = 1 } = {}) {
  const [x, y, z] = J.ankle, sole = y - 0.052, form = melt(0.022, egg([x, y - 0.004, z + 0.004], [0.041, 0.05 * high, 0.05]), egg([x, sole + 0.03, z + 0.055 * long], [0.0425, 0.036, 0.085 * long]), egg([x, sole + 0.022, z + 0.115 * long], [0.0415, 0.027, 0.056]));
  const flat = under([0, sole + 0.002, 0], [0, -1, 0]), ground = egg([x, sole, z + 0.05 * long], [0.0475, 0.02 * thick, 0.128 * long]);
  return { upper: pair(cut(form, moved((a, b, c) => -flat(a, b, c), [0, 0, 0]), 0.003)), sole: pair(both(both(ground, under([0, sole + 0.011 * thick, 0], [0, 1, 0]), 0.004), under([0, sole - 0.011 * thick, 0], [0, -1, 0]), 0.004)) };
}
