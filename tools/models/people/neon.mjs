// Neon, as a fan sees her: blue hair with two tufts whose tips glow yellow, green and violet, a plaster over the nose, a short dark top with blue panels,
// long gloves without fingers, brass rings at the wrists, dark leggings with blue stripes. Our own shapes only.
import { above, ball, band, below, body, both, box, bumpy, clamp, combed, curve, facing, features, fold, grow, hair, hands, head, join, J, lock, melt, mix, n, noise, onto, pair, ring, shoe, SKULL, tone, twice, under } from './kit.mjs';

const SKIN = 0xb67c5b, BLUE = 0x24569f, NAVY = 0x1f2538, PANEL = 0x2f7fd8, BRASS = 0xa98d5e;
const H = head({ jaw: 0.96, chin: 0.94, nose: 1.02, cheek: 1.04, lid: 0.95, slant: 0.17 }), B = body({ waist: 0.94, arm: 1.0 }), hand = hands(0.94);

function locks() {
  const out = [], away = [0, 0.64, 0.09];
  // Parted in the middle and combed to the two tufts, high behind the ears.
  for (const s of [-1, 1]) {
    const T = [s * 2.05, 0.78], tie = [s * 0.05, 0.7135, 0.034];
    const back = (a, e, w) => out.push(lock([...combed([a, e], T, [-0.0012, 0.0078, 0.005]), tie], w, { flat: 1.9, out: away, root: 0.18, tip: 0.5 }));
    for (let i = 0; i < 9; i++) back(s * (0.05 + i * 0.13), 0.55 - 0.012 * i * i / 2 + 0.03 * Math.sin(i * 5), 0.0096);
    for (let i = 0; i < 9; i++) back(s * (1.28 + i * 0.22), [0.32, 0.1, -0.1, -0.2, -0.32, -0.45, -0.55, -0.6, -0.62][i], 0.0112);
    // The tufts: short spikes up, out and back.
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI, r = 0.62 + 0.38 * Math.sin(i * 2.7 + s), x = Math.cos(a), y = Math.sin(a); out.push(lock([[s * 0.05, 0.7135, 0.034], [s * (0.0605 + 0.006 * x), 0.725 + 0.009 * y, 0.026 - 0.009 * x], [s * (0.079 + 0.013 * r), 0.7375 + 0.011 * y, 0.006 - 0.024 * x], [s * (0.094 + 0.024 * r), 0.7385 + 0.016 * y * r, -0.016 - 0.034 * x - 0.014 * r]], 0.0125, { flat: 1.45, out: [s * 0.07, 0.72, 0.01], root: 0.6, tip: 0.03 })); }
    // Beside the face: long pointed locks, swept outward at the ends.
    const L = (pts, w, o = {}) => out.push(lock(pts.map(([x, y, z]) => [s * x, y, z]), w, { flat: 2.2, out: away, tip: 0.04, ...o }));
    L([[0.004, 0.7395, 0.142], [0.034, 0.734, 0.173], [0.0625, 0.7, 0.18], [0.079, 0.65, 0.167], [0.083, 0.6, 0.157], [0.094, 0.55, 0.16]], 0.0158);
    L([[0.003, 0.7415, 0.13], [0.041, 0.732, 0.157], [0.0745, 0.69, 0.156], [0.087, 0.635, 0.141], [0.0885, 0.585, 0.133], [0.103, 0.54, 0.137]], 0.0148);
    L([[0.004, 0.739, 0.148], [0.02, 0.7385, 0.181], [0.0445, 0.715, 0.1935], [0.0615, 0.677, 0.19], [0.069, 0.638, 0.182], [0.0745, 0.61, 0.183]], 0.0108);
    L([[0.002, 0.742, 0.118], [0.045, 0.7315, 0.134], [0.0785, 0.685, 0.132], [0.0885, 0.63, 0.117], [0.092, 0.58, 0.107], [0.106, 0.545, 0.108]], 0.0135);
    // At the neck: bright ends over the collar.
    for (let i = 0; i < 4; i++) L([[0.048 + i * 0.003, 0.642, 0.034 - i * 0.012], [0.0625 + i * 0.002, 0.6, 0.018 - i * 0.012], [0.078 - i * 0.004, 0.555, 0.008 - i * 0.014], [0.097 - i * 0.012, 0.522 + i * 0.004, 0.016 - i * 0.02]], 0.0125, { out: [0, 0.6, 0.06], root: 0.4 });
  }
  for (let i = 0; i < 3; i++) out.push(lock([[(i - 1) * 0.026, 0.636, 0.012], [(i - 1) * 0.034, 0.588, -0.003], [(i - 1) * 0.045, 0.535, -0.006]], 0.0125, { flat: 2, out: [0, 0.6, 0.06], root: 0.4, tip: 0.04 }));
  return out;
}

export default {
  sleeve: [{ to: 0.2, color: SKIN, wide: 0.95 }, { to: 0.225, color: 0x39476c, wide: 1.08 }, { to: 0.84, color: 0x28304a, wide: 0.98, cloth: true }, { to: 0.89, color: BRASS, wide: 1.32 }, { to: 1, color: 0x2b3350, wide: 1.02 }],
  hand: [0x2b3350, 0x2b3350, SKIN],
  layers() {
    const list = locks(), h = hair(list, 0.0014), cap = both(grow(SKULL, 0.0072), under([0, 0.632, 0.103], [0, -1, 1.1]), 0.003), top = melt(0.002, h.f, cap);
    // Blue at the root; the ends run through green to yellow, some to violet.
    const strand = (x, y, z) => {
      const { t, id, shade } = h.at(x, y, z), tuft = Math.abs(x) > 0.052 && y > 0.7 && z < 0.06, nape = z < 0.05 && y < 0.6, base = mix(tone(BLUE, 1 + 0.16 * shade), 0x58a6ec, 0.35 * Math.max(0, noise(x * 34, y * 16, z * 34)));
      const g = tuft ? clamp((t - 0.42) * 2.6) : nape ? clamp((t - 0.45) * 2) : clamp((t - 0.86) * 3); if (!g) return base;
      const tip = id % 4 === 1 ? 0x6b58e6 : id % 4 === 3 ? 0x9be8d8 : 0xd9ec74; return g < 0.5 ? mix(base, id % 4 === 1 ? 0x4a55d8 : 0x6fce9a, g * 2) : mix(id % 4 === 1 ? 0x4a55d8 : 0x6fce9a, tip, g * 2 - 1);
    };
    const face = (x, y, z) => { const b = clamp(1 - Math.hypot(Math.abs(x) - 0.043, (y - 0.607) * 1.3, (z - 0.168) * 0.6) / 0.026), e = clamp(1 - Math.hypot(Math.abs(x) - 0.038, (y - 0.641) * 1.5, z - 0.181) / 0.018); return mix(mix(SKIN, 0xb05a45, 0.32 * b), 0x7e4a3a, 0.35 * e); };
    // (Head and body slide under each other at the neck: no edge to be seen.)
    const skin = both(melt(0.016, B.trunk, (x, y, z) => H.skin(x, y, z) + 0.0035 * clamp((y - 0.482) / 0.02)), both(above(0.3), below(0.515))), topF = both(grow(B.trunk, 0.0075), both((x, y, z) => y - 0.398 - 0.03 * clamp((Math.abs(x) - 0.03) * 12) + (z < 0.03 ? 0.015 : 0), above(0.2)), 0.003);
    const strap = (x0) => curve([[x0, 0.405, 0.13], [x0 * 1.08, 0.44, 0.105], [x0 * 1.1, 0.4705, 0.06], [x0 * 1.02, 0.455, 0.012], [x0 * 0.9, 0.405, -0.025]], 4).map((q) => onto(B.trunk, q, 0.003)), side = (f) => (q) => { const d = facing(f, q); return [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]]; };
    const panel = pair(both(grow(topF, 0.0026), (x, y, z) => Math.max(Math.abs(y - 0.262) - 0.034, Math.abs(x - 0.072 - (y - 0.26) * 0.2) - 0.0335, -z), 0.003)), seams = [0.283, 0.262, 0.241].map((y) => band([0.04, 0.058, 0.076, 0.094, 0.108].map((x) => onto(topF, [x + (y - 0.26) * 0.2, y + 0.004 * Math.sin(x * 60), 0.14], 0.0036)), 0.0013, 0.0009, [0, 1, 0], 4));
    const bodice = both(grow(topF, 0.004), (x, y, z) => Math.max(Math.abs(y - 0.372) - 0.0135, Math.abs(x) - 0.052, -z), 0.003);
    const belly = both(grow(B.trunk, 0.004), below(0.215), 0.002), pants = both(melt(0.025, grow(both(B.trunk, below(0.095), 0.02), 0.0065), grow(B.legs, 0.0062)), above(-0.168), 0.004);
    const belt = (y, by, w, tilt) => both(grow(B.trunk, by), (x, yy, z) => Math.abs(yy - y - z * 0.12 - x * tilt) - w, 0.003);
    const inner = pair(both(grow(pants, 0.0022), (x, y, z) => Math.max(x - 0.068 - (z - 0.2) * 0.1, 0.13 - z, z - 0.33, y - 0.075 - z * 0.12), 0.003));
    // Slanting stripes over the shins, wider toward the ankle.
    const stripes = [0.018, -0.018, -0.054, -0.09].map((y0, i) => band(Array.from({ length: 10 }, (_, k) => { const a = -1.75 + (k / 9) * 3.3, y = y0 - 0.0135 * a, s = (0.1 - y) / 0.29; return onto(pants, [0.11 + 0.075 * Math.sin(a), y, 0.46 + 0.098 * s + 0.075 * Math.cos(a)], 0.0011); }), (u) => (0.0048 + 0.0011 * i) * (0.35 + 0.65 * Math.sin(Math.min(1, u * 1.25) * Math.PI / 2)), 0.001, [0, 1, 0.3], 4));
    const ends = both(grow(pants, 0.003), (x, y) => Math.max(y + 0.128, -y - 0.167), 0.002);
    const w = J.wrist, along = n(-0.06, -0.07, 0.22), at = (d) => w.map((v, k) => v + along[k] * d), cuff = (d, r, t, f) => pair(ring(at(d), along, r, t, f)), S = shoe({ high: 1.05, thick: 1.25 });
    const up = n(0.05, -0.2, 0.125), glove0 = [0.1845, 0.33, 0.1277], glove = bumpy(both(grow(B.arms, 0.0038), pair(under(glove0, up.map((v) => -v))), 0.002), fold(38, 0.0012));
    return [
      { name: 'head', part: 'head', f: both((x, y, z) => H.skin(x, y, z) + 0.0035 * clamp((0.502 - y) / 0.02), above(0.472)), box: [[-0.095, 0.46, -0.02], [0.095, 0.75, 0.215]], h: 0.0015, tris: [4800, 2000, 720], paint: face },
      ...features(H.skin, { iris: 0x4f9bf0, ring: 0x173a78, lash: 0x120f12, liner: 1.2, lid: 0.95, slant: 0.17, wing: 0.8, brows: { color: 0x1e2338, thick: 1.12, arch: 0.75, tilt: 0.2 }, lips: 0x9c5448, mouth: 1.12, wide: 1.12 }).map((l) => ({ ...l, hide: true })),
      { name: 'plaster', part: 'head', color: 0xdfeefb, mesh: band([-1, -0.72, -0.42, -0.18, 0, 0.18, 0.42, 0.72, 1].map((u) => onto(H.skin, [u * 0.0225, 0.6195 + 0.001 * u * u, 0.205 - 0.012 * u * u], 0.0009)), 0.0044, 0.0007, [0, 1, 0.15], 6), tris: [1, 0.7, 0.4], hide: true },
      ...[-1, 1].map((s) => ({ name: 'plaster ends', part: 'head', color: 0x4c9be8, mesh: band([0.62, 0.8, 1.02].map((u) => onto(H.skin, [s * u * 0.0225, 0.6195 + 0.001 * u * u, 0.205 - 0.012 * u * u], 0.0013)), 0.0047, 0.0007, [0, 1, 0.15], 6), tris: [1, 0.6, 0], hide: true })),
      ...twice(band([[0.0135, 0.6665, 0.19], [0.0195, 0.6735, 0.19]].map((q) => onto(H.skin, q, 0.0006)), 0.0011, 0.0006, [1, 0, 0], 5), { name: 'marks', part: 'head', color: 0xe6f3ff, tris: [1, 1, 0], hide: true }), ...twice(band([[0.0195, 0.6735, 0.19], [0.0255, 0.6755, 0.188]].map((q) => onto(H.skin, q, 0.0006)), 0.0011, 0.0006, [0, 1, 0], 5), { name: 'marks', part: 'head', color: 0xe6f3ff, tris: [1, 1, 0], hide: true }),
      { name: 'hair', part: 'head', cover: true, stiff: true, f: top, box: [[-0.135, 0.505, -0.085], [0.135, 0.768, 0.215]], h: 0.0019, tris: [6000, 2500, 960], paint: strand, dim: 0.42 },
      { name: 'hair ties', part: 'head', color: 0x26305a, f: pair(ring([0.0505, 0.7155, 0.0335], n(0.75, 0.45, -0.45), 0.0125, 0.0055, 1.5)), box: [[-0.08, 0.69, 0.01], [0.08, 0.745, 0.06]], h: 0.0015, tris: [300, 120, 0] },
      { name: 'skin', color: SKIN, f: melt(0.012, skin, both(B.arms, pair(under([glove0[0], glove0[1] - 0.012, glove0[2] + 0.008], up)), 0.002)), box: [[-0.29, 0.27, -0.07], [0.29, 0.51, 0.17]], h: 0.0036, tris: [1500, 620, 230] },
      { name: 'top', f: topF, box: [[-0.17, 0.18, -0.07], [0.17, 0.45, 0.17]], h: 0.003, tris: [1300, 540, 200], paint: (x, y, z) => mix(0x2a3048, 0x1a1f30, clamp(0.5 + 0.7 * noise(x * 24, y * 24, z * 24))) },
      ...[0.078].flatMap((x) => twice(band(strap(x), 0.0105, 0.0032, side(B.trunk), 7), { name: 'straps', color: 0x232a42, tris: [1, 0.7, 0.6], hide: true })),
      { name: 'panels', f: panel, box: [[-0.15, 0.21, 0.0], [0.15, 0.31, 0.17]], h: 0.0026, tris: [620, 260, 90], paint: (x, y) => mix(0x1f5fc0, 0x55c4f2, clamp((y - 0.23) * 14)) },
      ...seams.flatMap((m) => twice(m, { name: 'seams', color: 0x16356e, tris: [1, 0.5, 0], hide: true })),
      { name: 'plate', color: 0x8f7a58, f: bodice, box: [[-0.065, 0.35, 0.03], [0.065, 0.395, 0.17]], h: 0.0024, tris: [320, 140, 50] },
      { name: 'belly', f: belly, box: [[-0.17, 0.05, -0.1], [0.17, 0.225, 0.14]], h: 0.0045, tris: [520, 220, 90], paint: (x, y, z) => mix(0x7a5f8c, 0x55406a, clamp(0.45 + 0.6 * noise(x * 26, y * 14, z * 26))) },
      { name: 'belt', f: join(belt(0.112, 0.0125, 0.0135, 0.1), belt(0.088, 0.0145, 0.0085, -0.16)), box: [[-0.2, 0.045, -0.13], [0.2, 0.17, 0.16]], h: 0.0034, tris: [620, 260, 100], paint: (x, y, z) => (x > 0.012 && x < 0.075 && z > 0 ? 0x9a9ca6 : 0x2a3150) },
      { name: 'buckles', color: BRASS, f: join(box([0.0, 0.1235, 0.119], [0.0155, 0.0125, 0.0068], 0.0025, [-0.12, 0, 0]), pair(box([0.058, 0.2085, 0.105], [0.009, 0.0125, 0.0055], 0.002, [0, 0.5, 0]))), box: [[-0.08, 0.1, 0.07], [0.08, 0.23, 0.135]], h: 0.0017, tris: [300, 130, 0] },
      { name: 'leggings', f: pants, box: [[-0.23, -0.18, -0.14], [0.23, 0.19, 0.61]], h: 0.0048, tris: [1800, 760, 330], paint: (x, y, z) => mix(0x2a3047, 0x181c2c, clamp(0.5 + 0.6 * noise(x * 20, y * 20, z * 16))) },
      { name: 'inner panels', f: inner, box: [[-0.13, -0.03, 0.08], [0.13, 0.19, 0.37]], h: 0.0034, tris: [820, 340, 120], paint: (x, y, z) => mix(0x23539e, 0x2f6fc0, 0.5 + 0.5 * Math.sin(z * 190)) },
      ...stripes.flatMap((m, i) => twice(m, { name: 'stripes', color: [0x3a6fe0, 0x3f8ae6, 0x46a8ea, 0x52c6ea][i], tris: [1, 0.6, 0.3], hide: true })),
      { name: 'ankle bands', f: ends, box: [[-0.17, -0.175, 0.44], [0.17, -0.12, 0.62]], h: 0.0034, tris: [320, 140, 60], paint: (x, y) => mix(0x9fe8c8, 0x4fa8f0, clamp((y + 0.165) * 26)) },
      { name: 'ankles', color: SKIN, f: both(B.legs, below(-0.15), 0.001), box: [[-0.16, -0.25, 0.48], [0.16, -0.14, 0.62]], h: 0.0036, tris: [220, 100, 40] },
      { name: 'arms', part: 'arms', f: glove, box: [[-0.29, 0.1, 0.06], [0.29, 0.36, 0.46]], h: 0.0036, tris: [1100, 460, 190], paint: (x, y, z) => mix(0x2f3856, 0x1c2234, clamp(0.45 + 0.7 * noise(x * 26, y * 26, z * 26))) },
      { name: 'glove tops', part: 'arms', color: 0x3c4a74, f: pair(ring([glove0[0] + 0.0005, glove0[1], glove0[2]], up, 0.0388, 0.0048, 1.9)), box: [[-0.28, 0.27, 0.05], [0.28, 0.39, 0.2]], h: 0.0026, tris: [420, 180, 70] },
      { name: 'gloves', part: 'arms', color: 0x262e48, f: grow(hand.palm, 0.0018), box: [[-0.23, 0.05, 0.36], [0.23, 0.24, 0.58]], h: 0.0026, tris: [1200, 500, 160] },
      { name: 'finger tips', part: 'arms', color: SKIN, f: hand.tips, box: [[-0.23, 0.04, 0.42], [0.23, 0.24, 0.58]], h: 0.0024, tris: [600, 240, 80] },
      { name: 'wrist rings', part: 'arms', color: BRASS, f: join(cuff(-0.012, 0.0285, 0.0062, 2.2), cuff(0.004, 0.0275, 0.0044, 1.2), pair(join(...[-1, 0, 1].map((i) => ball([w[0] + along[0] * 0.074 + i * 0.0175, w[1] + along[1] * 0.074 + 0.0205 - Math.abs(i) * 0.003, w[2] + along[2] * 0.074], 0.0056))))), box: [[-0.23, 0.07, 0.34], [0.23, 0.24, 0.55]], h: 0.0023, tris: [820, 340, 110] },
      { name: 'shoes', f: S.upper, box: [[-0.18, -0.29, 0.47], [0.18, -0.15, 0.77]], h: 0.0035, tris: [820, 340, 120], paint: (x, y, z) => (Math.abs(Math.abs(x) - 0.11) < 0.017 && z > 0.57 && y > -0.262 ? 0x55416a : mix(0x23283a, 0x15182a, clamp(0.5 + 0.5 * noise(x * 40, y * 40, z * 40)))) },
      { name: 'soles', color: 0x9aa3ad, f: S.sole, box: [[-0.18, -0.305, 0.46], [0.18, -0.24, 0.78]], h: 0.0036, tris: [320, 140, 60] },
    ];
  },
};
