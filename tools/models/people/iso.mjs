// Iso, as a fan sees him: short dark hair with a pale lock, violet eyes, a plaster on the cheek, a light grey jacket with a wide dark collar lined in
// violet, red cords, straps and buckles, dark gloves without fingers, wide dark trousers, tall boots. Our own shapes only.
import { above, ball, band, below, body, both, box, bumpy, clamp, curve, cut, egg, facing, features, fold, grow, hair, hands, head, join, J, lock, melt, mix, n, noise, onto, onSkull, pair, ring, rod, shoe, SKULL, tone, twice, under } from './kit.mjs';

const SKIN = 0xecc6ae, HAIR = 0x2a2a42, GREY = 0xaeb2be, DARK = 0x23252f, VIOLET = 0x7a4fd8, RED = 0xb5322f;
const H = head({ male: true, jaw: 0.93, chin: 0.86, cheek: 1, brow: 0.95, nose: 1.0, lid: 0.86, slant: 0.13, neck: 0.8 }), B = body({ male: true, broad: 0.94, chest: 0.94, arm: 0.95 }), hand = hands(1.02);
const PALE = new Set();

function locks() {
  const out = [], away = [0, 0.64, 0.09], L = (pts, w, o = {}) => (out.push(lock(pts, w, { flat: 1.9, out: away, tip: 0.05, root: 0.5, ...o })), out.length - 1);
  // From the crown outward in short tufts, row over row, lower ones first.
  const crown = [2.6, 1.05];
  for (const [row, e0, len, w] of [[0, -0.42, 0.55, 0.0105], [1, -0.05, 0.6, 0.0115], [2, 0.3, 0.6, 0.0125], [3, 0.62, 0.55, 0.013]]) for (let i = 0; i < 17; i++) {
    const a = -Math.PI + ((i + 0.5 * (row % 2)) / 17) * 2 * Math.PI + 0.12 * Math.sin(i * 7 + row), front = Math.abs(a) < 1.25; if (front && row < 2) continue; if (Math.abs(a) < 1.9 && row === 0) continue;
    const s = onSkull(a, Math.min(1.35, e0 + len), 0.0035), m = onSkull(a + 0.1, e0 + len * 0.45, 0.0105), t = onSkull(a + 0.2, e0, 0.0085 + 0.004 * Math.sin(i * 3)); L([s, m, t], w);
  }
  for (let i = 0; i < 10; i++) { const a = (i / 10) * 2 * Math.PI; L([onSkull(crown[0], crown[1], 0.004), onSkull(crown[0] + 0.5 * Math.sin(a), crown[1] - 0.2 + 0.25 * Math.cos(a), 0.0115), onSkull(a, 0.85, 0.0095)], 0.0125); }
  // The fringe: over the forehead to his left, in points; the pale lock at his right temple.
  const F = [[-0.03, 0.735, 0.13], [-0.012, 0.739, 0.14], [0.006, 0.74, 0.142], [0.024, 0.737, 0.138], [0.04, 0.73, 0.128]];
  F.forEach(([x, y, z], i) => L([[x, y, z], [x + 0.008, y + 0.003, z + 0.034], [x + 0.021, y - 0.024, z + 0.06 - i * 0.004], [x + 0.033, y - 0.06 - 0.006 * Math.sin(i * 4), z + 0.057 - i * 0.006]], 0.0125, { flat: 2.1 }));
  L([[-0.02, 0.738, 0.138], [-0.014, 0.735, 0.176], [-0.004, 0.707, 0.1955], [0.004, 0.676, 0.196]], 0.0098, { flat: 2 }); L([[0.03, 0.735, 0.135], [0.055, 0.722, 0.165], [0.071, 0.688, 0.168], [0.079, 0.652, 0.156]], 0.0118); L([[0.045, 0.728, 0.12], [0.073, 0.703, 0.137], [0.084, 0.665, 0.132], [0.0855, 0.634, 0.123]], 0.0115);
  for (const [p, w] of [[[[-0.03, 0.734, 0.128], [-0.05, 0.722, 0.158], [-0.062, 0.692, 0.17], [-0.0665, 0.652, 0.166], [-0.063, 0.62, 0.165]], 0.0118], [[[-0.038, 0.732, 0.12], [-0.064, 0.712, 0.143], [-0.0765, 0.675, 0.148], [-0.079, 0.636, 0.139]], 0.0122], [[[-0.024, 0.737, 0.134], [-0.036, 0.73, 0.17], [-0.0455, 0.703, 0.184], [-0.0475, 0.668, 0.1845]], 0.0092]]) PALE.add(L(p, w));
  return out;
}

export default {
  sleeve: [{ to: 0.74, color: GREY, wide: 1.72, cloth: true }, { to: 0.785, color: 0x5a5e6c, wide: 1.7 }, { to: 0.9, color: 0x22232b, wide: 1.16 }, { to: 1, color: 0x2c2d37, wide: 1.1 }],
  hand: [0x2c2d37, 0x2c2d37, SKIN],
  layers() {
    const h = hair(locks(), 0.0014), cap = both(grow(SKULL, 0.0074), under([0, 0.636, 0.104], [0, -1, 1.12]), 0.003), top = melt(0.002, h.f, cap);
    const strand = (x, y, z) => { const { t, id, shade } = h.at(x, y, z); return PALE.has(id) ? mix(0xe9e6f4, 0xb9b0dc, clamp(0.35 + 0.3 * shade - t * 0.3)) : mix(tone(HAIR, 1 + 0.16 * shade), 0x6d62a8, 0.42 * Math.max(0, noise(x * 40, y * 22, z * 40)) + 0.12 * t); };
    const face = (x, y, z) => { const b = clamp(1 - Math.hypot(Math.abs(x) - 0.043, (y - 0.607) * 1.3, (z - 0.168) * 0.6) / 0.026), e = clamp(1 - Math.hypot(Math.abs(x) - 0.033, (y - 0.625) * 1.5, z - 0.183) / 0.017), side = SKULL(x, y, z) < 0.007 && y > 0.6 && z < 0.125 ? clamp((y - 0.59) * 14) * clamp((0.13 - z) * 40) : 0; return mix(mix(mix(SKIN, 0xc9806a, 0.24 * b), 0xa06a5c, 0.34 * e), 0x4a4358, 0.6 * side); };
    // The jacket: wide, gathered at the hips, with a dark flap down the front.
    const jacket0 = both(melt(0.025, grow(B.trunk, 0.021), egg([0, 0.2, 0.036], [0.158, 0.075, 0.121]), egg([0, 0.33, 0.055], [0.16, 0.09, 0.108])), above(0.13), 0.01), s0 = [0.15, 0.43, 0.063], e0 = [0.222, 0.223, 0.197], w0 = [0.178, 0.168, 0.355], dir = n(w0[0] - e0[0], w0[1] - e0[1], w0[2] - e0[2]);
    const sleeve = pair(both(melt(0.035, rod(s0, e0, 0.064, 0.0615), rod(e0, w0.map((q, k) => q + dir[k] * 0.04), 0.0605, 0.0475)), under(w0, dir), 0.004)), wrinkle = (x, y, z) => 0.0036 * noise(x * 20, y * 26, z * 20) + 0.0016 * noise(x * 55, y * 60, z * 55);
    const jacket = bumpy(jacket0, wrinkle), sleeves = bumpy(sleeve, (x, y, z) => wrinkle(x, y, z) + 0.0018 * Math.sin((y + z) * 105) * clamp((0.32 - y) * 12));
    // The collar stands round the neck, open upward: dark outside, violet inside.
    const cone = (by, lo, hi) => (x, y, z) => { const s = clamp((y - 0.44) / 0.115), cz = 0.068 + 0.022 * s, R = 0.083 + 0.034 * s + by, a = Math.hypot(x * 0.94, z - cz) - R; return Math.max(a * 0.95, lo - y, y - hi + 0.012 * Math.cos(Math.atan2(x, z - cz))); };
    const collar = bumpy(cut(cut(cone(0, 0.436, 0.54), cone(-0.0085, 0.3, 0.7), 0.003), both((x) => Math.abs(x) - 0.012, (x, y, z) => 0.12 - z), 0.004), fold(34, 0.0024)), inside = cut(cut(cone(-0.0075, 0.45, 0.5365), cone(-0.0125, 0.3, 0.7), 0.002), both((x) => Math.abs(x) - 0.014, (x, y, z) => 0.12 - z), 0.002), shirt = both(grow(H.skin, 0.0042), both(below(0.505), above(0.42)), 0.003);
    const flap = both(grow(jacket0, 0.0058), (x, y, z) => Math.max(Math.abs(x - 0.004) - 0.032 + Math.max(0, 0.29 - y) * 0.16, 0.215 - y - Math.abs(x) * 0.6 + 0.012, y - 0.455, -z), 0.003), glow = both(grow(jacket0, 0.0042), (x, y, z) => Math.max(Math.abs(x - 0.004) - 0.0435 - (y - 0.3) * 0.1, 0.2 - y - Math.abs(x) * 0.7 + 0.004, y - 0.44, -z), 0.002);
    const side = (f) => (q) => { const d = facing(f, q); return [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]]; }, strap = (pts, w, by = 0.004) => band(curve(pts, 4).map((q) => onto(jacket0, q, by)), w, 0.0026, side(jacket0), 6);
    const slant = [strap([[0.03, 0.395, 0.17], [0.058, 0.345, 0.17], [0.082, 0.29, 0.165], [0.094, 0.235, 0.15]], 0.0088), strap([[0.048, 0.27, 0.17], [0.03, 0.235, 0.17], [0.012, 0.21, 0.17]], 0.0075)];
    const cord = (s) => band(curve([[s * 0.022, 0.472, 0.142], [s * 0.03, 0.44, 0.164], [s * 0.034, 0.4, 0.18], [s * 0.043, 0.35, 0.181], [s * 0.039, 0.305 + s * 0.012, 0.18]], 4).map((q) => onto(jacket0, q, 0.0095)), 0.0031, 0.0031, [1, 0, 0], 6);
    const pants = bumpy(both(melt(0.03, grow(both(B.trunk, below(0.12), 0.02), 0.0125), grow(B.legs, 0.0125), pair(egg([0.111, -0.045, 0.505], [0.074, 0.05, 0.076]))), above(-0.115), 0.006), (x, y, z) => 0.0042 * noise(x * 18, y * 24, z * 15) + 0.0022 * Math.sin((y + z * 0.4) * 88) * clamp((z - 0.33) * 6) * clamp((0.13 - y) * 12));
    const knee = [0, 1].map((k) => band(Array.from({ length: 9 }, (_, i) => { const a = -1.5 + (i / 8) * 3.0, y = 0.062 - k * 0.046 - 0.02 * Math.cos(a * 1.1) * (k ? 1 : 0.4), s = (0.1 - y) / 0.29; return onto(pants, [0.11 + 0.09 * Math.sin(a), y, 0.46 + 0.098 * s + 0.09 * Math.cos(a)], 0.0012); }), 0.0024, 0.0008, [0, 1, 0.3], 4)), tab = pair(box([0.113, 0.128, 0.315], [0.004, 0.0035, 0.014], 0.001, [0.15, 0, 0]));
    const boot = both(grow(B.legs, 0.0095), below(-0.085), 0.003), S = shoe({ high: 1.15, long: 1.05, thick: 1.55 }), w = J.wrist, along = n(-0.06, -0.07, 0.22), at = (d) => w.map((v, k) => v + along[k] * d);
    return [
      { name: 'head', part: 'head', f: H.skin, box: [[-0.095, 0.44, -0.02], [0.095, 0.75, 0.215]], h: 0.0015, tris: [4900, 2050, 700], paint: face },
      ...features(H.skin, { iris: 0x8a62e8, ring: 0x35206e, lash: 0x141218, liner: 0.95, lid: 0.86, slant: 0.13, brows: { color: 0x26243a, thick: 1.12, arch: 0.55, tilt: 0.2, up: -0.0012 }, lips: 0xb57a69, mouth: 0.92, wide: 1.1 }).map((l) => ({ ...l, hide: true })),
      { name: 'plaster', part: 'head', color: 0xf2eef2, mesh: band([[-0.034, 0.6065, 0.19], [-0.041, 0.6045, 0.185], [-0.0485, 0.6025, 0.178]].map((q) => onto(H.skin, q, 0.0008)), 0.0044, 0.0007, [0, 1, 0], 6), tris: [1, 1, 0.5], hide: true },
      { name: 'hair', part: 'head', cover: true, stiff: true, f: top, box: [[-0.105, 0.58, -0.025], [0.105, 0.766, 0.22]], h: 0.0018, tris: [6400, 2600, 900], paint: strand, dim: 0.42 },
      { name: 'ear piece', part: 'head', color: 0xc9cbd4, f: pair(join(ball([0.0815, 0.6165, 0.103], 0.0062), rod([0.0815, 0.6165, 0.103], [0.0755, 0.598, 0.119], 0.0026, 0.0018))), box: [[-0.095, 0.59, 0.085], [0.095, 0.63, 0.13]], h: 0.0011, tris: [240, 100, 0], hide: true },
      { name: 'shirt', move: 'torso', color: 0x8f93a3, f: shirt, box: [[-0.08, 0.41, -0.02], [0.08, 0.52, 0.16]], h: 0.0028, tris: [320, 140, 60] },
      { name: 'collar', move: 'torso', f: collar, box: [[-0.14, 0.42, -0.07], [0.14, 0.572, 0.225]], h: 0.0026, tris: [1700, 700, 230], paint: (x, y, z) => mix(0x2f3242, 0x1b1d28, clamp(0.45 + 0.7 * noise(x * 28, y * 28, z * 28))) },
      { name: 'collar lining', move: 'torso', f: inside, box: [[-0.14, 0.44, -0.07], [0.14, 0.565, 0.225]], h: 0.0024, tris: [900, 380, 130], paint: (x, y, z) => mix(0x8d63ee, 0x5a35a8, clamp(0.35 + 0.8 * noise(x * 40, y * 40, z * 40))) },
      { name: 'jacket', f: jacket, box: [[-0.22, 0.11, -0.12], [0.22, 0.52, 0.21]], h: 0.0036, tris: [2300, 950, 330], paint: (x, y, z) => mix(tone(GREY, 1.12), 0x7d8292, clamp(0.35 + 0.7 * noise(x * 15, y * 15, z * 15) + (0.24 - y) * 1.2)) },
      { name: 'hem', color: 0x4a4d5a, f: both(grow(jacket0, 0.0035), (x, y) => Math.abs(y - 0.147) - 0.0125, 0.004), box: [[-0.22, 0.12, -0.13], [0.22, 0.175, 0.2]], h: 0.0036, tris: [460, 200, 80] },
      { name: 'sleeves', part: 'arms', f: sleeves, box: [[-0.31, 0.09, -0.02], [0.31, 0.52, 0.4]], h: 0.0038, tris: [2100, 880, 300], paint: (x, y, z) => mix(tone(GREY, 1.1), 0x747989, clamp(0.35 + 0.7 * noise(x * 16, y * 16, z * 16) + (0.24 - y) * 1.2)) },
      { name: 'sleeve ends', part: 'arms', color: 0x4d505e, f: pair(ring(w0, dir, 0.0455, 0.0062, 2)), box: [[-0.25, 0.1, 0.3], [0.25, 0.24, 0.41]], h: 0.0028, tris: [420, 180, 70] },
      { name: 'glow', f: glow, box: [[-0.07, 0.17, 0.05], [0.075, 0.46, 0.21]], h: 0.0028, tris: [360, 150, 60], paint: (x, y) => mix(0x6a3fe0, 0xc79bff, clamp(1.3 - (y - 0.2) * 7)) },
      { name: 'flap', f: flap, box: [[-0.06, 0.19, 0.05], [0.065, 0.47, 0.215]], h: 0.0026, tris: [420, 180, 70], paint: (x, y, z) => mix(0x343743, 0x20222b, clamp(0.5 + 0.7 * noise(x * 40, y * 30, z * 40))) },
      { name: 'tab', color: RED, f: box(onto(jacket0, [0.02, 0.33, 0.19], 0.0065), [0.0065, 0.0075, 0.0055], 0.0015), box: [[0.005, 0.315, 0.17], [0.035, 0.345, 0.205]], h: 0.0014, tris: [60, 30, 0] },
      ...slant.flatMap((m) => twice(m, { name: 'straps', color: 0x2a2c36, tris: [1, 0.6, 0.35], hide: true })),
      { name: 'buckles', color: 0xc7cbd6, f: pair(join(...[[0.069, 0.322], [0.031, 0.238]].map(([x, y]) => { const q = onto(jacket0, [x, y, 0.18], 0.0085), f = facing(jacket0, q); return cut(box(q, [0.0125, 0.0105, 0.0032], 0.0015, [-Math.asin(f[1]), Math.atan2(f[0], f[2]), 0.25]), box(q, [0.0068, 0.0052, 0.01], 0.001, [-Math.asin(f[1]), Math.atan2(f[0], f[2]), 0.25]), 0.0006); }))), box: [[-0.095, 0.215, 0.12], [0.095, 0.345, 0.215]], h: 0.0014, tris: [900, 360, 0] },
      ...[1, -1].flatMap((s) => { const m = cord(s), end = [s * 0.039, 0.297 + s * 0.012, 0.18]; const q = onto(jacket0, end, 0.0095); return [{ name: 'cord', color: RED, mesh: m, tris: [1, 0.6, 0.35], hide: true }, { name: 'cord end', color: 0xb9bcc6, mesh: band([q, [q[0], q[1] - 0.007, q[2]], [q[0], q[1] - 0.016, q[2]]], 0.0038, 0.0038, [1, 0, 0], 6), tris: [1, 0.6, 0], hide: true }]; }),
      { name: 'trousers', f: pants, box: [[-0.26, -0.14, -0.16], [0.26, 0.21, 0.62]], h: 0.0052, tris: [2100, 880, 330], paint: (x, y, z) => mix(0x3b342f, 0x1f1a19, clamp(0.45 + 0.7 * noise(x * 16, y * 18, z * 12))) },
      ...knee.flatMap((m) => twice(m, { name: 'knee lines', color: 0x8f88a8, tris: [1, 0.5, 0], hide: true })), { name: 'marks', color: 0xc9c6d8, f: tab, box: [[-0.13, 0.1, 0.29], [0.13, 0.17, 0.34]], h: 0.0018, tris: [90, 40, 0] },
      { name: 'trouser ends', f: both(grow(pants, 0.002), (x, y) => Math.abs(y + 0.099) - 0.0085, 0.003), box: [[-0.21, -0.12, 0.4], [0.21, -0.08, 0.63]], h: 0.0036, tris: [380, 160, 60], paint: (x) => (Math.sin(Math.abs(x) * 160) > 0.2 ? 0x7f6ad0 : 0x2a2836) },
      { name: 'boots', f: boot, box: [[-0.18, -0.26, 0.44], [0.18, -0.07, 0.63]], h: 0.0036, tris: [560, 240, 90], paint: (x, y, z) => mix(0x3a3e63, 0x22243c, clamp(0.45 + 0.8 * noise(x * 30, y * 30, z * 30))) },
      { name: 'boot straps', color: 0x5d5490, f: both(join(grow(boot, 0.0028), grow(S.upper, 0.0028)), join((x, y) => Math.abs(y + 0.135) - 0.0065, (x, y) => Math.abs(y + 0.175) - 0.0065, (x, y, z) => Math.abs((y + 0.212) * 0.8 + (z - 0.6) * 0.8) - 0.0062), 0.001), box: [[-0.18, -0.26, 0.44], [0.18, -0.12, 0.72]], h: 0.003, tris: [620, 260, 0] },
      { name: 'shoes', f: S.upper, box: [[-0.18, -0.29, 0.47], [0.18, -0.14, 0.78]], h: 0.0036, tris: [700, 300, 110], paint: (x, y, z) => mix(0x34375a, 0x1d1f33, clamp(0.45 + 0.8 * noise(x * 34, y * 34, z * 34))) },
      { name: 'soles', color: 0x15162a, f: S.sole, box: [[-0.18, -0.305, 0.46], [0.18, -0.235, 0.79]], h: 0.0038, tris: [320, 140, 60] },
      { name: 'wrists', part: 'arms', color: 0x23242d, f: both(grow(B.arms, 0.005), pair(under(w0.map((q, k) => q - dir[k] * 0.02), dir.map((q) => -q))), 0.002), box: [[-0.24, 0.1, 0.3], [0.24, 0.24, 0.46]], h: 0.0032, tris: [420, 180, 70] },
      { name: 'gloves', part: 'arms', color: 0x2b2c36, f: grow(hand.palm, 0.002), box: [[-0.24, 0.04, 0.35], [0.24, 0.25, 0.6]], h: 0.0027, tris: [1200, 500, 160] },
      { name: 'glove plates', part: 'arms', color: 0x8f93a2, f: pair(box(at(0.045).map((q, k) => q + [0, 0.026, 0.004][k]), [0.0155, 0.0042, 0.0165], 0.002, [0.32, -0.27, 0])), box: [[-0.2, 0.1, 0.42], [0.2, 0.2, 0.52]], h: 0.0019, tris: [160, 70, 0] },
      { name: 'finger tips', part: 'arms', color: SKIN, f: hand.tips, box: [[-0.24, 0.03, 0.42], [0.24, 0.25, 0.6]], h: 0.0024, tris: [600, 240, 80] },
    ];
  },
};
