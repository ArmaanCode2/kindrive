// Gekko, as a fan sees him: short bright green hair, tattoos, a knitted green vest with a hood lined in violet and orange over a dark shirt, checked
// brown trousers, heavy white shoes, and a green little friend in a glass at his side. Our own shapes only; the tattoos are waves and rings.
import { above, ball, band, below, body, both, box, bumpy, clamp, curve, cut, egg, facing, features, flip, fold, grow, hands, head, J, join, melt, mix, n, noise, onto, pair, ring, rod, shoe, SKULL, tone, under } from './kit.mjs';

const SKIN = 0xb98460, HAIR = 0xc3ee3c, VEST = 0x55702c, SHIRT = 0x2b2f42, INK = 0x2a2730;
const H = head({ male: true, jaw: 0.96, chin: 0.94, cheek: 1.02, brow: 1.05, nose: 1.12, lid: 0.86, slant: 0.06, neck: 0.84 }), B = body({ male: true, broad: 0.95, chest: 0.93, waist: 0.92, arm: 0.9, leg: 0.95 }), hand = hands(1.03);

export default {
  sleeve: [{ to: 0.27, color: SHIRT, wide: 1.55, cloth: true }, { to: 0.79, color: SKIN, wide: 0.98 }, { to: 0.87, color: 0x4b5a78, wide: 1.22 }, { to: 0.885, color: 0x9a9b6a, wide: 1.26 }, { to: 1, color: 0x3a3450, wide: 1.1 }],
  hand: [0x3a3450, 0x3a3450, SKIN],
  layers() {
    // Short all over, a little longer on top; the sides are shaved and show the skin.
    const edge = (x, y, z) => -(y - 0.668) * 0.9 + (z - 0.1) * 0.62 + Math.abs(x) * 0.12, nap = (x, y, z) => 0.0013 * noise(x * 190, y * 190, z * 190) + 0.0011 * noise(x * 90 + 5, y * 90, z * 90);
    const top = bumpy(both(grow(SKULL, 0.0046), edge, 0.005), nap);
    const face = (x, y, z) => {
      const b = clamp(1 - Math.hypot(Math.abs(x) - 0.041, (y - 0.606) * 1.3, (z - 0.166) * 0.6) / 0.026), m = clamp(1 - Math.hypot(x, y - 0.604, z - 0.203) / 0.014), e = clamp(1 - Math.hypot(Math.abs(x) - 0.031, (y - 0.624) * 1.6, z - 0.184) / 0.016);
      // The shaved side: hair a millimetre long, brighter toward the top.
      const d = SKULL(x, y, z), side = y > 0.6 && z < 0.135 - Math.max(0, 0.66 - y) * 0.9 && Math.abs(d) < 0.006 ? clamp((y - 0.585) * 11) * clamp((0.14 - z) * 40) : 0;
      return mix(mix(mix(mix(SKIN, 0xa85f45, 0.28 * b), 0xa45c45, 0.25 * m), 0x7d5038, 0.3 * e), 0x9db43f, 0.62 * side);
    };
    const knit = (x, y, z) => 0.0014 * Math.sin(y * 330) + 0.0018 * noise(x * 24, y * 30, z * 24), gap = (y) => Math.max(0, (y - 0.3) * 0.37); // (rows of the knitting; the V at the neck)
    const whole = both(melt(0.02, grow(B.trunk, 0.0155), egg([0, 0.17, 0.03], [0.152, 0.06, 0.112])), above(0.125), 0.006), vest = bumpy(cut(whole, (x, y, z) => Math.max((Math.abs(x) - gap(y)) * 0.9, 0.06 - z), 0.004), knit);
    const armhole = pair(under([0.15, 0.4, 0.06], n(1, 0.02, 0.1)));
    const end = [0.212, 0.306, 0.137], down = n(0.05, -0.2, 0.125), shirt = bumpy(join(both(grow(B.trunk, 0.006), above(0.13)), pair(both(rod([0.142, 0.428, 0.063], [0.216, 0.28, 0.155], 0.0585, 0.0605), under(end, down), 0.004)), both(ring([0, 0.4685, 0.0715], n(0, 1, 0.32), 0.0655, 0.011, 1.4), above(0.42))), fold(24, 0.0028));
    const hood = bumpy(melt(0.012, pair(rod([0.05, 0.488, 0.012], [0.066, 0.478, 0.05], 0.0215, 0.0165)), rod([-0.05, 0.488, 0.012], [0.05, 0.488, 0.012], 0.0235), egg([0, 0.452, -0.034], [0.09, 0.052, 0.03])), fold(36, 0.0024));
    // Its lining comes down along the V, violet with an orange edge.
    const v = [0.302, 0.335, 0.37, 0.405, 0.435, 0.46].map((y) => onto(whole, [gap(y) + 0.004, y, 0.2], 0.0042)), collar = curve([...v, [0.0685, 0.484, 0.062], [0.069, 0.496, 0.03]], 4), out = (q) => { const f = facing(whole, q); return [1 - f[0] * f[0], -f[0] * f[1], -f[0] * f[2]]; }, edge2 = collar.map((q) => { const s = out(q), f = facing(whole, q); return q.map((v2, k) => v2 + s[k] * 0.0128 + f[k] * 0.001); });
    const pants = bumpy(both(melt(0.025, grow(both(B.trunk, below(0.1), 0.02), 0.0085), grow(B.legs, 0.0135)), above(-0.1), 0.005), (x, y, z) => 0.0032 * noise(x * 22, y * 28, z * 20)), S = shoe({ high: 1.15, long: 1.06, thick: 1.7 });
    // The checks of the trousers: thin bands along each leg and round it.
    const J2 = [[0.096, 0.03, 0.06], [0.106, 0.085, 0.36], [0.111, 0.045, 0.478], [0.111, -0.055, 0.505]], checks = [];
    for (let c = 0; c < 5; c++) { const a = 0.35 + (c / 5) * 2 * Math.PI, side = [Math.cos(a), Math.sin(a)]; checks.push(band(curve(J2, 5).map((q, i) => { const s = Math.min(1, Math.max(0, (i - 5) / 5)); return onto(pants, [q[0] + side[0] * 0.09, q[1] + side[1] * 0.09 * (1 - s) + 0, q[2] + side[1] * 0.09 * s], 0.0011); }), 0.0017, 0.0006, (q) => { const f = facing(pants, q); return [f[1] + 0.2, -f[0], 0.1]; }, 3)); }
    for (let c = 0; c < 8; c++) { const s = c / 8, mid = curve(J2, 8)[Math.round(1 + s * 21)], next = curve(J2, 8)[Math.round(2 + s * 21)], d = n(next[0] - mid[0], next[1] - mid[1], next[2] - mid[2]), u = n(0, d[2], -d[1]); checks.push(band(Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * 2 * Math.PI; return onto(pants, [mid[0] + 0.095 * Math.cos(a), mid[1] + 0.095 * Math.sin(a) * u[1], mid[2] + 0.095 * Math.sin(a) * u[2]], 0.0011); }), 0.0017, 0.0006, d, 3)); }
    const lines = checks.flatMap((mesh) => [mesh, flip(mesh)]).map((mesh) => ({ name: 'checks', color: 0x8d7355, mesh, tris: [1, 0.5, 0], hide: true }));
    const wave = (pts, w, color = INK) => ({ name: 'ink', part: 'arms', color, mesh: band(curve(pts, 4).map((q) => onto(B.arms, q, 0.0002)), (t) => w * (0.35 + Math.sin(Math.min(1, t * 1.1) * Math.PI)), 0.0005, (q) => { const f = facing(B.arms, q); return [f[1], -f[0], 0.2]; }, 3), tris: [1, 0.4, 0], hide: true });
    const loop = (c, r, w, color = INK) => wave(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * 2 * Math.PI; return [c[0], c[1] + r * Math.sin(a), c[2] + r * Math.cos(a)]; }), w, color);
    const w = J.wrist, along = n(-0.06, -0.07, 0.22), at = (d) => w.map((v, k) => v + along[k] * d), cuff = (d, r, t, f) => pair(ring(at(d), along, r, t, f));
    const friend = [0.152, 0.178, 0.088];
    return [
      { name: 'head', part: 'head', f: H.skin, box: [[-0.1, 0.43, -0.02], [0.1, 0.75, 0.215]], h: 0.0015, tris: [4900, 2100, 760], paint: face },
      ...features(H.skin, { iris: 0x6a4a2c, ring: 0x24160e, white: 0xe4ddd4, lash: 0x1a1210, liner: 0.75, lid: 0.86, slant: 0.06, brows: { color: 0x2e2019, thick: 1.25, arch: 0.55, tilt: 0.12, long: 1.05, up: -0.001 }, lips: 0x9a5f4c, mouth: 1.05, wide: 1.18 }).map((l) => ({ ...l, hide: true })),
      { name: 'hair', part: 'head', cover: true, stiff: true, f: top, box: [[-0.085, 0.585, -0.012], [0.085, 0.752, 0.2]], h: 0.0017, tris: [3200, 1200, 420], paint: (x, y, z) => mix(tone(HAIR, 0.94 + 0.1 * noise(x * 260, y * 260, z * 260)), 0x86a52c, clamp(1.15 - (y - 0.66) * 22 - (0.18 - z) * 1.5)), dim: 0.7 },
      { name: 'ear rings', part: 'head', color: 0xd45fd0, f: pair(join(ring([0.0815, 0.5985, 0.1005], n(0.35, 0, 1), 0.0062, 0.0019), ball([0.0855, 0.612, 0.106], 0.0024))), box: [[-0.095, 0.585, 0.085], [0.095, 0.62, 0.115]], h: 0.0009, tris: [240, 90, 0], hide: true },
      { name: 'neck ink', part: 'head', color: INK, mesh: band(curve([[0.052, 0.535, 0.06], [0.057, 0.52, 0.076], [0.052, 0.505, 0.094], [0.056, 0.49, 0.08], [0.05, 0.475, 0.1]], 7).map((q) => onto(H.skin, q, 0.0003)), (t) => 0.0042 * (0.3 + Math.sin(t * Math.PI)), 0.0005, [0, 1, 0.3], 5), tris: [1, 0.6, 0], hide: true },
      { name: 'shirt', f: shirt, box: [[-0.31, 0.12, -0.09], [0.31, 0.54, 0.22]], h: 0.0036, tris: [1500, 640, 260], paint: (x, y, z) => mix(0x343a52, 0x1f2232, clamp(0.45 + 0.6 * noise(x * 26, y * 26, z * 26))) },
      { name: 'vest', f: both(vest, armhole, 0.012), box: [[-0.22, 0.09, -0.11], [0.22, 0.54, 0.2]], h: 0.0027, tris: [2700, 1050, 380], paint: (x, y, z) => mix(tone(VEST, 1.2), tone(VEST, 0.72), clamp(0.4 + 0.35 * noise(x * 16, y * 22, z * 16) - 0.3 * Math.sin(y * 330))), dim: 0.55 },
      { name: 'vest hem', f: both(grow(whole, 0.0045), (x, y) => Math.abs(y - 0.139) - 0.0125, 0.004), box: [[-0.22, 0.11, -0.12], [0.22, 0.165, 0.19]], h: 0.0027, tris: [420, 180, 90], color: 0x6f8f3a },
      { name: 'hood', f: hood, box: [[-0.12, 0.33, -0.08], [0.12, 0.52, 0.18]], h: 0.0026, tris: [800, 320, 140], paint: (x, y, z) => mix(0x8b5fb4, 0x5e3f86, clamp(0.4 + 0.7 * noise(x * 50, y * 50, z * 50))) },
      ...[band(collar, 0.0118, 0.0036, out, 7)].flatMap((m) => [m, flip(m)]).map((mesh) => ({ name: 'lining', color: 0x7b51a4, mesh, tris: [1, 0.6, 0.35], hide: true })),
      ...[band(edge2, 0.0036, 0.0042, out, 6)].flatMap((m) => [m, flip(m)]).map((mesh) => ({ name: 'lining edge', color: 0xe07a35, mesh, tris: [1, 0.6, 0.35], hide: true })),
      { name: 'arms', part: 'arms', color: SKIN, f: both(B.arms, pair(under([end[0], end[1] + 0.03, end[2] - 0.018], down.map((v) => -v))), 0.002), box: [[-0.29, 0.1, 0.05], [0.29, 0.42, 0.46]], h: 0.0036, tris: [1000, 440, 180] },
      loop([0.27, 0.262, 0.182], 0.0165, 0.0021), loop([0.27, 0.262, 0.182], 0.0095, 0.0018), wave([[0.262, 0.236, 0.2], [0.262, 0.222, 0.222], [0.255, 0.236, 0.236], [0.25, 0.216, 0.252]], 0.0026),
      wave([[0.246, 0.205, 0.258], [0.232, 0.222, 0.276], [0.232, 0.194, 0.296], [0.218, 0.209, 0.316], [0.212, 0.182, 0.336], [0.2, 0.19, 0.356]], 0.0026, 0x8d6bc0), wave([[0.226, 0.236, 0.27], [0.214, 0.222, 0.3], [0.202, 0.21, 0.325], [0.19, 0.194, 0.35]], 0.0018, 0x8fae55),
      loop([-0.27, 0.262, 0.182], 0.013, 0.0022), wave([[-0.262, 0.238, 0.2], [-0.255, 0.215, 0.23], [-0.24, 0.225, 0.256], [-0.228, 0.198, 0.29], [-0.212, 0.206, 0.32]], 0.0028),
      { name: 'gloves', part: 'arms', color: 0x3b3552, f: grow(hand.palm, 0.0018), box: [[-0.24, 0.04, 0.35], [0.24, 0.25, 0.6]], h: 0.0027, tris: [1300, 520, 180] },
      { name: 'finger tips', part: 'arms', color: SKIN, f: hand.tips, box: [[-0.24, 0.03, 0.42], [0.24, 0.25, 0.6]], h: 0.0024, tris: [620, 240, 90] },
      { name: 'cuffs', part: 'arms', color: 0x55658a, f: cuff(-0.014, 0.0315, 0.0075, 2.4), box: [[-0.24, 0.07, 0.33], [0.24, 0.23, 0.48]], h: 0.0027, tris: [420, 180, 90] },
      { name: 'studs', part: 'arms', color: 0xb8bd95, f: join(cuff(0.0075, 0.031, 0.0042, 1), pair(join(...[-1, 0, 1].map((i) => ball([w[0] + along[0] * 0.075 + i * 0.0185, w[1] + along[1] * 0.075 + 0.0215 - Math.abs(i) * 0.003, w[2] + along[2] * 0.075], 0.0052))))), box: [[-0.24, 0.07, 0.36], [0.24, 0.24, 0.55]], h: 0.0019, tris: [520, 200, 0] },
      { name: 'belt', color: 0x1b1b20, f: join(both(grow(whole, 0.0045), (x, y) => Math.abs(y - 0.182 - x * 0.35) - 0.0125, 0.003), ring(friend, n(0.88, 0.1, 0.42), 0.0415, 0.0105, 1.3), box([friend[0] - 0.006, friend[1] - 0.052, friend[2] - 0.002], [0.012, 0.012, 0.016], 0.004)), box: [[-0.22, 0.1, -0.13], [0.22, 0.27, 0.2]], h: 0.0029, tris: [900, 360, 150] },
      { name: 'friend', f: melt(0.004, ball([friend[0] + 0.004, friend[1], friend[2] + 0.002], 0.0345), pair((x, y, z) => ball([friend[0] + 0.0235, friend[1] + 0.014, friend[2] + 0.026], 0.0085)(x, y, z))), box: [[0.1, 0.13, 0.04], [0.21, 0.225, 0.14]], h: 0.0022, tris: [620, 260, 110], paint: (x, y, z) => mix(0x3fae2a, 0xd2ff72, clamp((y - friend[1]) * 14 + 0.45 + 0.4 * noise(x * 60, y * 60, z * 60))), dim: 0.85 },
      ...[[0.0275, 0.013, 0.0185], [0.0175, 0.013, 0.0305]].map(([a, b, c]) => ({ name: 'friend eye', color: 0x18300f, f: ball([friend[0] + a, friend[1] + b, friend[2] + c], 0.0056), box: [[0.12, 0.15, 0.06], [0.21, 0.22, 0.14]], h: 0.0014, tris: [90, 40, 0], hide: true })),
      { name: 'trousers', f: pants, box: [[-0.25, -0.12, -0.15], [0.25, 0.2, 0.6]], h: 0.005, tris: [1900, 800, 340], paint: (x, y, z) => mix(0x483729, 0x2b211a, clamp(0.4 + 0.6 * noise(x * 18, y * 18, z * 18))) },
      ...lines,
      { name: 'trouser hems', f: bumpy(both(grow(pants, 0.0035), (x, y, z) => Math.abs(y + 0.086) - 0.0175, 0.005), fold(40, 0.002)), box: [[-0.2, -0.115, 0.42], [0.2, -0.06, 0.62]], h: 0.0032, tris: [620, 260, 90], color: 0x5d6240 },
      { name: 'shins', color: SKIN, f: both(B.legs, both(below(-0.095), above(-0.15)), 0.001), box: [[-0.17, -0.16, 0.45], [0.17, -0.08, 0.62]], h: 0.0036, tris: [220, 90, 40] },
      { name: 'socks', f: both(grow(B.legs, 0.0035), below(-0.145), 0.002), box: [[-0.17, -0.27, 0.46], [0.17, -0.14, 0.62]], h: 0.0034, tris: [360, 150, 60], paint: (x, y) => (Math.abs(y + 0.158) < 0.0045 ? 0xe2632c : 0x303a5e) },
      { name: 'shoes', f: S.upper, box: [[-0.18, -0.29, 0.47], [0.18, -0.14, 0.78]], h: 0.0034, tris: [800, 340, 130], paint: (x, y, z) => mix(0xe6e3dc, 0xb9b2a5, clamp(0.3 + (0.6 - z) * 2 + 0.4 * noise(x * 40, y * 40, z * 40))) },
      { name: 'laces', color: 0x3c4b7a, f: both(grow(S.upper, 0.0028), pair((x, y, z) => { const a = Math.abs((((z - 0.585) * 62) % 1 + 1) % 1 - 0.5) * 0.016 - 0.0032; return Math.max(a, Math.abs(x - 0.11) - 0.019, 0.585 - z, z - 0.665); }), 0.0008), box: [[-0.15, -0.26, 0.57], [0.15, -0.17, 0.68]], h: 0.0019, tris: [420, 160, 0] },
      { name: 'soles', f: S.sole, box: [[-0.18, -0.305, 0.46], [0.18, -0.235, 0.79]], h: 0.0036, tris: [420, 180, 70], paint: (x, y) => (y < -0.277 ? 0x4a2f3c : 0xbfa873) },
    ];
  },
};
