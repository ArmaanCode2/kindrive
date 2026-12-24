// Jett, as a fan sees her: silver hair in a short ponytail, a long lock over one side of the face, a dark blue scarf, a teal top with
// grey shoulders, bare arms, black gloves without fingers. Made of our own shapes only; no signs or emblems.
import { above, band, below, body, both, box, bumpy, clamp, combed, curve, egg, facing, features, fold, grow, hair, hands, head, J, join, lock, melt, mix, n, noise, onto, pair, ring, rod, shoe, SKULL, tone, under } from './kit.mjs';

const SKIN = 0xf0cbb2, HAIR = 0xe6e8f0, DARK = 0x171a24;
const H = head({ jaw: 0.97, chin: 0.95, slant: 0.17 }), B = body({ waist: 0.96, arm: 1.02 }), hand = hands(0.93);

function locks() {
  const out = [], tie = [0, 0.712, 0.004], away = [0, 0.64, 0.09];
  // Combed back to where it is tied: from the forehead and the temples, from over the ears, and up from the neck.
  const TIE = [Math.PI, 0.72], back = (a, e, w, o = {}) => out.push(lock([...combed([a, e], TIE, [-0.0012, 0.0085, 0.0055]), tie], w, { flat: 1.7, out: away, root: 0.16, tip: 0.45, ...o }));
  for (let i = 0; i < 17; i++) { const a = -1.12 + (i / 16) * 2.24; back(a, 0.52 - 0.14 * (a / 1.12) ** 2 + 0.05 * Math.sin(i * 5), 0.0088 + 0.0016 * Math.sin(i * 3)); }
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const a = s * (1.22 + i * 0.2), e = [0.34, 0.12, -0.08, -0.16, -0.2, -0.36, -0.5][i]; back(a, e, 0.0105); }
  for (let i = 0; i < 9; i++) { const a = Math.PI + (i - 4) * 0.17; back(a, -0.62 - 0.05 * Math.cos(i * 2), 0.0105); }
  // The long side: from the parting over her left temple to the chin; the short side, behind the brow.
  const L = (pts, w, o = {}) => out.push(lock(pts, w, { flat: 2.1, out: away, tip: 0.05, ...o }));
  L([[-0.012, 0.738, 0.142], [0.03, 0.738, 0.176], [0.0655, 0.7, 0.182], [0.0805, 0.645, 0.171], [0.079, 0.595, 0.163], [0.0665, 0.545, 0.17]], 0.0165);
  L([[-0.008, 0.741, 0.132], [0.036, 0.735, 0.164], [0.0735, 0.692, 0.165], [0.0865, 0.635, 0.15], [0.083, 0.582, 0.142], [0.075, 0.548, 0.15]], 0.0155);
  L([[-0.014, 0.735, 0.15], [0.018, 0.735, 0.186], [0.0495, 0.706, 0.1935], [0.066, 0.664, 0.187], [0.0715, 0.622, 0.179], [0.069, 0.59, 0.181]], 0.0125);
  L([[0.0, 0.742, 0.118], [0.045, 0.731, 0.14], [0.079, 0.685, 0.138], [0.0885, 0.63, 0.124], [0.085, 0.59, 0.117]], 0.0145);
  L([[-0.014, 0.737, 0.146], [0.006, 0.7415, 0.181], [0.031, 0.723, 0.2], [0.05, 0.69, 0.2025], [0.0565, 0.662, 0.1985]], 0.0095);
  L([[-0.01, 0.738, 0.145], [-0.036, 0.736, 0.169], [-0.0605, 0.708, 0.1755], [-0.0755, 0.665, 0.162], [-0.0775, 0.628, 0.152], [-0.0705, 0.598, 0.156]], 0.012);
  L([[-0.01, 0.74, 0.136], [-0.043, 0.732, 0.152], [-0.0725, 0.696, 0.15], [-0.0835, 0.652, 0.134], [-0.0835, 0.615, 0.126]], 0.0125);
  L([[-0.012, 0.739, 0.15], [-0.022, 0.7405, 0.182], [-0.0405, 0.722, 0.1965], [-0.0535, 0.695, 0.1945]], 0.0085);
  // The tuft at the parting.
  L([[-0.008, 0.733, 0.155], [0.004, 0.7485, 0.182], [0.022, 0.749, 0.2045], [0.036, 0.737, 0.214]], 0.0085, { tip: 0.04 });
  // The tail: tied high, short, in spikes.
  for (let i = 0; i < 13; i++) { const a = (i / 13) * 2 * Math.PI, r = 0.6 + 0.4 * Math.sin(i * 2.3), x = Math.cos(a), y = Math.sin(a); out.push(lock([[0, 0.712, 0.003], [x * 0.012, 0.7215 + y * 0.009, -0.016], [x * (0.027 + 0.008 * r), 0.7235 + y * 0.017 - 0.004, -0.041], [x * (0.036 + 0.012 * r), 0.703 + y * 0.022 - 0.012 * r, -0.064 - 0.012 * r]], 0.0125, { flat: 1.5, out: [0, 0.715, -0.03], root: 0.55, tip: 0.05 })); }
  return out;
}

export default {
  sleeve: [{ to: 0.2, color: 0x9a9ba3, wide: 1.25 }, { to: 0.235, color: DARK, wide: 1.2 }, { to: 0.81, color: SKIN, wide: 0.86 }, { to: 0.83, color: 0x36a3b6, wide: 1.12 }, { to: 0.86, color: 0x1f3356, wide: 1.16 }, { to: 0.88, color: 0x36a3b6, wide: 1.12 }, { to: 1, color: 0x30333d, wide: 1 }],
  hand: [0x30333d, 0x262932, SKIN],
  layers() {
    const h = hair(locks(), 0.0012), cap = both(grow(SKULL, 0.0024), under([0, 0.632, 0.104], [0, -1, 1.1]), 0.003), all = melt(0.002, h.f, cap);
    const strand = (x, y, z) => { const { t, shade } = h.at(x, y, z), tail = z < -0.012; return tone(mix(HAIR, tail ? 0xb7b4e0 : 0xc3cbe4, clamp((t - 0.35) * 1.25)), 0.94 + 0.07 * shade); };
    const face = (x, y, z) => { const b = clamp(1 - Math.hypot(Math.abs(x) - 0.043, (y - 0.607) * 1.3, (z - 0.168) * 0.6) / 0.026), n = clamp(1 - Math.hypot(x, y - 0.604, z - 0.205) / 0.014), e = clamp(1 - Math.hypot(Math.abs(x) - 0.041, (y - 0.6405) * 1.5, z - 0.181) / 0.017); return mix(mix(mix(SKIN, 0xd9826c, 0.36 * b), 0xd98c78, 0.25 * n), 0xc9756a, 0.4 * e); };
    // Clothes.
    const end = [0.2, 0.349, 0.109], down = n(0.05, -0.2, 0.125), sleeves = pair(both(rod([0.138, 0.428, 0.063], [0.206, 0.32, 0.128], 0.049, 0.053), under(end, down), 0.004)), top = bumpy(both(melt(0.018, grow(B.trunk, 0.0095), sleeves, egg([0, 0.24, 0.045], [0.127, 0.05, 0.091])), join(above(0.205)), 0.006), fold(26, 0.0016));
    const caps = pair(both(both(rod([0.136, 0.43, 0.063], [0.204, 0.33, 0.121], 0.0525, 0.0565), under([end[0], end[1] + 0.008, end[2] - 0.005], down), 0.003), (x, y) => 0.145 - x + (y - 0.4) * 0.3, 0.004));
    const scarf = bumpy(melt(0.008, ring([0, 0.4735, 0.0755], n(0, 1, 0.24), 0.0785, 0.0215, 1.15), ring([0.004, 0.5005, 0.0745], n(0.1, 1, 0.3), 0.0725, 0.0185, 1.1), ring([-0.004, 0.4545, 0.077], n(-0.12, 1, 0.2), 0.0875, 0.0205, 1.1), egg([0.012, 0.437, 0.1475], [0.05, 0.032, 0.02], [0.35, 0.1, -0.25]), rod([0.02, 0.425, 0.157], [0.052, 0.368, 0.158], 0.019, 0.005)), fold(38, 0.0032));
    const suit = both(grow(B.trunk, 0.0045), below(0.23), 0.003), pants = bumpy(both(melt(0.025, grow(both(B.trunk, below(0.1), 0.02), 0.0075), grow(B.legs, 0.009), pair(egg([0.111, -0.062, 0.507], [0.064, 0.045, 0.067]))), above(-0.105), 0.006), (x, y, z) => 0.0032 * noise(x * 24, y * 30, z * 20) + 0.0024 * Math.sin((y + z * 0.4) * 95) * clamp((z - 0.33) * 6) * clamp((0.15 - y) * 12));
    const calf = both(grow(B.legs, 0.003), below(-0.07), 0.002), S = shoe({ high: 1.05 }), glove = grow(hand.palm, 0.0016), arm = J.wrist, along = n(-0.06, -0.07, 0.22);
    const cuffAt = (d) => arm.map((v, k) => v + along[k] * d), cuffs = (d, r, t, w) => pair(ring(cuffAt(d), along, r, t, w));
    const belt = (y, by, w) => both(grow(B.trunk, by), (x, yy, z) => Math.abs(yy - y - z * 0.1 + x * 0.12) - w, 0.003);
    const ink = (pts, w) => ({ name: 'ink', part: 'arms', color: 0xf5f4f6, mesh: band(curve(pts, 5).map((q) => onto(B.arms, q, 0.0002)), (t) => w * (0.25 + Math.sin(Math.min(1, t * 1.15) * Math.PI)), 0.0006, (q) => [0.3, -0.6, 0.7].map((v, k) => v * (k + 1) * 0.5 + q[k] * 0), 5), tris: [1, 0.5, 0], hide: true });
    return [
      { name: 'head', part: 'head', f: H.skin, box: [[-0.095, 0.44, -0.02], [0.095, 0.75, 0.215]], h: 0.0015, tris: [4800, 2000, 620], paint: face },
      ...features(H.skin, { iris: 0x6f9fc8, ring: 0x20344e, lash: 0x121016, liner: 1.25, lid: 0.96, slant: 0.17, wing: 1, brows: { color: 0x5d5e6c, thick: 1, arch: 0.8, tilt: 0.19 }, lips: 0xc07a70 }).map((l) => ({ ...l, hide: true })),
      { name: 'hair', part: 'head', cover: true, stiff: true, f: all, box: [[-0.11, 0.53, -0.095], [0.11, 0.765, 0.225]], h: 0.0019, tris: [5000, 2100, 900], paint: strand, dim: 0.35 },
      { name: 'hair tie', part: 'head', color: 0x232a45, f: ring([0, 0.7125, 0.0005], n(0, 0.25, -1), 0.0125, 0.0062, 1.4), box: [[-0.03, 0.685, -0.02], [0.03, 0.74, 0.02]], h: 0.0015, tris: [220, 90, 0] },
      { name: 'scarf', move: 'torso', f: scarf, box: [[-0.135, 0.34, -0.045], [0.135, 0.54, 0.205]], h: 0.0026, tris: [1500, 640, 220], paint: (x, y, z) => mix(0x262d40, 0x4a5878, clamp(0.3 + 0.5 * noise(x * 30, y * 60, z * 30) + (y - 0.47) * 4)) },
      { name: 'top', f: top, box: [[-0.28, 0.19, -0.075], [0.28, 0.5, 0.185]], h: 0.0036, tris: [1600, 700, 240], paint: (x, y, z) => mix(0x4a8f92, 0x9accc6, clamp((y - 0.22) * 4 + 0.3 * noise(x * 14, y * 14, z * 14))) },
      { name: 'shoulders', color: 0xa7a9b2, f: caps, box: [[-0.28, 0.29, -0.01], [0.28, 0.51, 0.18]], h: 0.0032, tris: [900, 380, 120] },
      { name: 'arm holes', color: DARK, f: pair(ring([end[0] + 0.001, end[1] + 0.001, end[2]], down, 0.0508, 0.0052, 1.4)), box: [[-0.29, 0.27, 0.03], [0.29, 0.42, 0.18]], h: 0.0028, tris: [460, 180, 0] },
      { name: 'seam', color: 0xe4eeec, mesh: band([0.405, 0.38, 0.35, 0.32, 0.29, 0.26, 0.235, 0.215].map((y) => onto(top, [-0.012 - (y - 0.3) * 0.22, y, 0.19], 0.0006)), 0.0052, 0.0016, (q) => { const f = facing(top, q); return [1 - f[0] * f[0], -f[0] * f[1], -f[0] * f[2]]; }, 6), tris: [1, 0.6, 0.4], hide: true },
      { name: 'hem', color: 0x2f6a76, f: both(grow(top, 0.0022), (x, y, z) => Math.abs(y - 0.2095) - 0.0058, 0.002), box: [[-0.2, 0.19, -0.09], [0.2, 0.23, 0.18]], h: 0.0028, tris: [420, 180, 60] },
      { name: 'suit', color: 0x161a2c, f: suit, box: [[-0.2, 0.06, -0.11], [0.2, 0.245, 0.16]], h: 0.005, tris: [420, 180, 90] },
      { name: 'pants', f: pants, box: [[-0.24, -0.13, -0.15], [0.24, 0.2, 0.6]], h: 0.0055, tris: [1900, 800, 300], paint: (x, y, z) => mix(0x232838, 0x3a435c, clamp(0.4 + 0.7 * noise(x * 16, y * 20, z * 12))) },
      { name: 'belts', color: 0x15161d, f: join(belt(0.118, 0.0125, 0.0165), belt(0.086, 0.0145, 0.011)), box: [[-0.2, 0.04, -0.14], [0.2, 0.175, 0.17]], h: 0.0036, tris: [620, 240, 90] },
      { name: 'buckles', color: 0xb9bcc6, f: box([0.0, 0.1235, 0.1185], [0.017, 0.013, 0.0065], 0.0025, [-0.12, 0, 0]), box: [[-0.12, 0.07, 0.08], [0.12, 0.15, 0.145]], h: 0.0017, tris: [360, 140, 0] },
      { name: 'sash', color: 0xd5d6dc, f: bumpy(melt(0.012, egg([0.142, 0.102, 0.062], [0.024, 0.021, 0.026]), rod([0.156, 0.092, 0.075], [0.182, 0.035, 0.16], 0.0165, 0.02), rod([0.182, 0.035, 0.16], [0.176, -0.03, 0.2], 0.02, 0.006)), fold(40, 0.0035)), box: [[0.09, -0.05, 0.0], [0.22, 0.14, 0.23]], h: 0.0032, tris: [420, 180, 0] },
      { name: 'knives', color: 0xaab0bd, f: join(...[0, 1, 2].map((i) => { const c = [0.158 + i * 0.004, 0.075 - i * 0.004, 0.115 + i * 0.03]; return join(egg([c[0], c[1] - 0.042, c[2] + 0.006], [0.0032, 0.03, 0.0105]), rod([c[0], c[1] - 0.018, c[2] + 0.003], [c[0], c[1] + 0.004, c[2]], 0.0042, 0.0036), ring([c[0], c[1] + 0.011, c[2]], [1, 0, 0], 0.0068, 0.0021)); })), box: [[0.14, -0.02, 0.09], [0.19, 0.1, 0.2]], h: 0.0015, tris: [660, 240, 0] },
      { name: 'calves', color: 0x1b1d27, f: calf, box: [[-0.17, -0.26, 0.45], [0.17, -0.06, 0.62]], h: 0.004, tris: [380, 160, 80] },
      { name: 'shoes', color: 0x232733, f: S.upper, box: [[-0.18, -0.29, 0.48], [0.18, -0.15, 0.76]], h: 0.0036, tris: [900, 360, 130] },
      { name: 'straps', color: 0x3a5590, f: both(grow(S.upper, 0.0035), join((x, y, z) => Math.abs((y + 0.21) * 0.8 + (z - 0.6) * 0.9) - 0.011, (x, y, z) => Math.abs(y + 0.196) - 0.008), 0.002), box: [[-0.18, -0.29, 0.48], [0.18, -0.16, 0.76]], h: 0.0034, tris: [360, 150, 0] },
      { name: 'soles', color: 0x3fdcc6, f: S.sole, box: [[-0.18, -0.3, 0.47], [0.18, -0.25, 0.77]], h: 0.0036, tris: [320, 140, 60] },
      { name: 'arms', part: 'arms', color: SKIN, f: both(B.arms, pair(under([end[0], end[1] + 0.03, end[2] - 0.018], down.map((v) => -v))), 0.002), box: [[-0.29, 0.1, 0.0], [0.29, 0.47, 0.46]], h: 0.0036, tris: [1000, 440, 180] },
      ink([[0.258, 0.31, 0.15], [0.25, 0.27, 0.185], [0.246, 0.235, 0.215], [0.238, 0.22, 0.25], [0.222, 0.222, 0.275]], 0.0042), ink([[0.24, 0.25, 0.23], [0.228, 0.236, 0.27], [0.21, 0.225, 0.3], [0.196, 0.206, 0.33]], 0.0032),
      { name: 'gloves', part: 'arms', color: 0x1c1e25, f: glove, box: [[-0.23, 0.05, 0.36], [0.23, 0.24, 0.58]], h: 0.0026, tris: [1300, 520, 160] },
      { name: 'finger tips', part: 'arms', color: SKIN, f: hand.tips, box: [[-0.23, 0.04, 0.42], [0.23, 0.24, 0.58]], h: 0.0024, tris: [620, 240, 80] },
      { name: 'cuffs', part: 'arms', color: 0x203257, f: cuffs(-0.012, 0.0265, 0.0068, 2.1), box: [[-0.23, 0.08, 0.34], [0.23, 0.22, 0.47]], h: 0.0026, tris: [420, 180, 80] },
      { name: 'cuff edges', part: 'arms', color: 0x3fb4c4, f: join(cuffs(-0.0265, 0.0285, 0.0046, 1), cuffs(0.0025, 0.0275, 0.0046, 1)), box: [[-0.23, 0.08, 0.34], [0.23, 0.22, 0.47]], h: 0.0021, tris: [520, 200, 0] },
    ];
  },
};
