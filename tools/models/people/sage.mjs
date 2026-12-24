// Sage, as a fan sees her: long black hair tied high with a copper ring, falling over one shoulder, round green earrings, a white robe with teal borders
// and wide sleeves lined in violet, a braided teal belt, silver shoulders, green glass balls at her side. Our own shapes only.
import { above, ball, band, below, body, both, box, bumpy, clamp, combed, curve, cut, egg, facing, features, fold, grow, hair, hands, head, join, lock, melt, mix, n, noise, onto, pair, ring, rod, shoe, SKULL, tone, twice, under } from './kit.mjs';

const SKIN = 0xf3d3bd, HAIR = 0x24232e, WHITE = 0xece8ef, TEAL = 0x2c7f86, VIOLET = 0x5a3378, DARK = 0x1f1c22;
const H = head({ jaw: 0.95, chin: 0.92, nose: 0.92, lid: 0.93, slant: 0.2, cheek: 1 }), B = body({ waist: 0.95, arm: 0.95 }), hand = hands(0.93);

function locks() {
  const out = [], away = [0, 0.64, 0.09], tie = [0, 0.712, 0.002], TIE = [Math.PI, 0.72];
  const back = (a, e, w) => out.push(lock([...combed([a, e], TIE, [-0.0012, 0.0075, 0.005]), tie], w, { flat: 2, out: away, root: 0.16, tip: 0.45 }));
  for (let i = 0; i < 17; i++) { const a = -1.12 + (i / 16) * 2.24; back(a, 0.53 - 0.15 * (a / 1.12) ** 2 + 0.03 * Math.sin(i * 5), 0.0096); }
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) back(s * (1.22 + i * 0.2), [0.34, 0.12, -0.08, -0.16, -0.2, -0.36, -0.5][i], 0.0115);
  for (let i = 0; i < 9; i++) back(Math.PI + (i - 4) * 0.17, -0.62, 0.0115);
  const L = (pts, w, o = {}) => out.push(lock(pts, w, { flat: 2.3, out: away, tip: 0.05, ...o }));
  // The long side falls from the parting over her left temple to the shoulder; one thin lock on the other side.
  L([[-0.012, 0.739, 0.139], [0.028, 0.738, 0.173], [0.0625, 0.704, 0.18], [0.0785, 0.652, 0.166], [0.0785, 0.6, 0.154], [0.073, 0.545, 0.152], [0.081, 0.5, 0.158]], 0.0168);
  L([[-0.01, 0.741, 0.128], [0.034, 0.736, 0.16], [0.0715, 0.695, 0.161], [0.0845, 0.64, 0.145], [0.0825, 0.585, 0.133], [0.0795, 0.53, 0.134], [0.0885, 0.492, 0.142]], 0.0155);
  L([[-0.013, 0.737, 0.147], [0.013, 0.739, 0.184], [0.0445, 0.713, 0.193], [0.0635, 0.671, 0.186], [0.0705, 0.625, 0.175], [0.0665, 0.578, 0.172]], 0.0118);
  L([[-0.002, 0.742, 0.115], [0.044, 0.732, 0.135], [0.0785, 0.685, 0.133], [0.0865, 0.63, 0.12], [0.083, 0.575, 0.112]], 0.0135);
  L([[-0.012, 0.739, 0.146], [-0.036, 0.735, 0.168], [-0.0605, 0.707, 0.174], [-0.0745, 0.665, 0.158], [-0.0775, 0.625, 0.142]], 0.0095);
  L([[-0.012, 0.74, 0.138], [-0.044, 0.731, 0.151], [-0.0715, 0.697, 0.148], [-0.0805, 0.658, 0.13]], 0.0105);
  // The tail as far as it turns with the head.
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a); out.push(lock([[0, 0.712, 0.002], [0.004 + x * 0.013, 0.727 + y * 0.012, -0.022], [0.026 + x * 0.021, 0.712 + y * 0.016, -0.054], [0.046 + x * 0.022, 0.664 + y * 0.014, -0.066], [0.066 + x * 0.018, 0.592, -0.06 + y * 0.012]], 0.0145, { flat: 1.4, out: [0.03, 0.68, -0.03], root: 0.55, tip: 0.4 })); }
  return out;
}
/** What of the tail lies on the shoulder and the breast. */
function tail() {
  const out = [];
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a), long = 1 - 0.09 * (i % 3); out.push(lock([[0.066 + x * 0.014, 0.612, -0.06 + y * 0.01], [0.08 + x * 0.018, 0.556 + y * 0.008, -0.05], [0.088 + x * 0.02, 0.525 + y * 0.012, 0.004], [0.09 + x * 0.02, 0.498 + y * 0.01, 0.07], [0.088 + x * 0.019, 0.43, 0.132 + y * 0.012], [0.082 + x * 0.017, 0.335, 0.165 + y * 0.011], [0.076 + x * 0.014, 0.245, 0.157 + y * 0.01], [0.073 + x * 0.004, 0.245 - 0.075 * long, 0.15 + y * 0.004]], 0.0145, { flat: 1.4, out: [0.09, 0.4, 0.04], root: 0.6, tip: 0.05 })); }
  return out;
}

export default {
  sleeve: [{ to: 0.56, color: WHITE, wide: 1.75, cloth: true }, { to: 0.6, color: VIOLET, wide: 1.95 }, { to: 0.905, color: 0x2a262e, wide: 1.02 }, { to: 1, color: SKIN, wide: 0.92 }],
  hand: [SKIN, SKIN, SKIN],
  layers() {
    const h = hair(locks(), 0.0014), cap = both(grow(SKULL, 0.0026), under([0, 0.633, 0.103], [0, -1, 1.1]), 0.003), top = melt(0.002, h.f, cap), t2 = hair(tail(), 0.0018);
    const strand = (from) => (x, y, z) => { const { shade } = from.at(x, y, z), gleam = Math.max(0, noise(x * 30, y * 14, z * 30)); return mix(tone(HAIR, 1 + 0.12 * shade), 0x565a78, 0.45 * gleam + 0.1 * Math.max(0, shade)); };
    const face = (x, y, z) => { const b = clamp(1 - Math.hypot(Math.abs(x) - 0.043, (y - 0.608) * 1.3, (z - 0.168) * 0.6) / 0.026), e = clamp(1 - Math.hypot(Math.abs(x) - 0.038, (y - 0.6405) * 1.6, z - 0.181) / 0.017); return mix(mix(SKIN, 0xe59a8a, 0.28 * b), 0xc98a7a, 0.38 * e); };
    // The robe: crossed at the front, open at the neck over a dark suit.
    const gap = (y) => Math.max(0, (y - 0.345) * 0.42), core = melt(0.02, grow(B.trunk, 0.0115), egg([0, 0.2, 0.034], [0.118, 0.05, 0.088])), robe0 = both(core, above(0.155), 0.005), robe = bumpy(cut(robe0, (x, y, z) => Math.max((Math.abs(x - 0.004) - gap(y)) * 0.9, 0.05 - z), 0.004), fold(20, 0.0022));
    const v = [0.348, 0.375, 0.405, 0.432, 0.455].map((y) => onto(robe0, [gap(y) + 0.002, y, 0.2], 0.0035)), collar = curve([...v, [0.0575, 0.4805, 0.066], [0.0585, 0.492, 0.03], [0.045, 0.497, -0.002]], 4), side = (f) => (q) => { const d = facing(f, q); return [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]]; };
    const middle = [0.352, 0.32, 0.29, 0.26, 0.23, 0.2].map((y) => onto(robe0, [0.004 + (0.352 - y) * 0.05, y, 0.2], 0.0032));
    const s0 = [0.139, 0.428, 0.063], elbow = [0.222, 0.224, 0.195], end = [0.1935, 0.176, 0.315], dir = n(end[0] - elbow[0], end[1] - elbow[1], end[2] - elbow[2]);
    const sleeve = (by, over) => pair(both(melt(0.03, rod(s0, elbow, 0.05 + by, 0.0545 + by), rod(elbow, [end[0] + dir[0] * 0.03, end[1] + dir[1] * 0.03 - 0.012, end[2] + dir[2] * 0.03], 0.054 + by, 0.0655 + by)), under(end.map((q, k) => q + dir[k] * over), dir), 0.003));
    const sleeves = bumpy(sleeve(0, 0), (x, y, z) => 0.0028 * noise(x * 22, y * 26, z * 18)), arms = both(grow(B.arms, 0.0035), pair(under(end.map((q, k) => q - dir[k] * 0.02), dir.map((q) => -q))), 0.002);
    const skirt = bumpy(both(melt(0.03, grow(both(B.trunk, below(0.13), 0.02), 0.0125), grow(B.legs, 0.0155)), join((x, y, z) => Math.max(z - 0.315 + Math.abs(x) * 0.25, y - 0.17)), 0.005), fold(18, 0.0024)), stripe = (z0, w) => both(grow(skirt, 0.0022), (x, y, z) => Math.abs(z + Math.abs(x) * 0.25 - z0) - w, 0.0015);
    const waist = grow(core, 0.0035), belt = (y, w, by) => both(grow(core, by), (x, yy) => Math.abs(yy - y) - w, 0.004), guard = melt(0.01, egg([0.156, 0.437, 0.066], [0.051, 0.041, 0.063], [0, 0, -0.45]), egg([0.185, 0.4, 0.079], [0.032, 0.05, 0.058], [0, 0, -0.25])), low = n(0.35, -1, 0.35), slab = (d, w) => { const f = under([0.196 + low[0] * d, 0.366 + low[1] * d, 0.082 + low[2] * d], low); return (x, y, z) => Math.abs(f(x, y, z)) - w; };
    const braid = [0, 1, 2].map((i) => band(Array.from({ length: 49 }, (_, k) => { const a = (k / 48) * 2 * Math.PI, b = a * 9 + (i / 3) * 2 * Math.PI, q = onto(waist, [0.2 * Math.sin(a), 0.1665 + 0.0075 * Math.sin(b), 0.03 + 0.2 * Math.cos(a)], 0.0035 + 0.0042 * Math.cos(b)); return q; }), 0.0066, 0.0066, [0, 1, 0], 5));
    const ribbon = (x, long) => band(curve([[x * 0.4, 0.17, 0.122], [x, 0.16, 0.146], [x * 1.25, 0.136, 0.178], [x * 1.6, 0.121, 0.215 + long * 0.4], [x * 2.1, 0.109, 0.24 + long]], 4), (t) => (0.0085 + 0.009 * t) * (t > 0.92 ? 0.55 : 1), 0.0022, [1, 0, 0], 6);
    const leg = grow(B.legs, 0.0045), boot = both(melt(0.012, grow(B.legs, 0.0105), pair(egg([0.112, 0.058, 0.512], [0.043, 0.045, 0.024], [-0.35, 0, 0]))), below(0.082), 0.004), S = shoe({ high: 1.1, thick: 1.3 });
    const jewel = (c, r) => ({ f: ball(c, r), box: [c.map((q) => q - r - 0.004), c.map((q) => q + r + 0.004)] }), orbs = [[0.158, 0.128, -0.012], [0.176, 0.112, 0.042], [0.172, 0.108, 0.098]];
    return [
      { name: 'head', part: 'head', f: H.skin, box: [[-0.095, 0.44, -0.02], [0.095, 0.75, 0.215]], h: 0.0015, tris: [4700, 2000, 680], paint: face },
      ...features(H.skin, { iris: 0x4a4038, ring: 0x191412, lash: 0x100d10, liner: 1.2, lid: 0.93, slant: 0.2, wing: 0.7, brows: { color: 0x2a242a, thick: 0.92, arch: 0.85, tilt: 0.17 }, lips: 0xc4584f, mouth: 1.02 }).map((l) => ({ ...l, hide: true })),
      { name: 'hair', part: 'head', cover: true, stiff: true, f: top, box: [[-0.11, 0.485, -0.095], [0.115, 0.768, 0.215]], h: 0.0019, tris: [4600, 1900, 760], paint: strand(h), dim: 0.4 },
      { name: 'tail', move: 'torso', cover: true, f: t2.f, box: [[0.03, 0.14, -0.085], [0.15, 0.625, 0.19]], h: 0.002, tris: [1300, 560, 200], paint: strand(t2), dim: 0.4 },
      { name: 'hair ring', part: 'head', color: 0xb27a5f, f: join(ring([0, 0.7155, -0.004], n(0, 0.35, -1), 0.0195, 0.0062, 1.7), ring([0, 0.7315, 0.0045], n(0, 0.95, 0.32), 0.0125, 0.0042), ball([0, 0.7345, 0.0165], 0.0052)), box: [[-0.032, 0.685, -0.025], [0.032, 0.758, 0.028]], h: 0.0014, tris: [620, 260, 80] },
      { name: 'earrings', part: 'head', color: 0x35d99a, f: pair(ball([0.0775, 0.5835, 0.098], 0.0082)), box: [[-0.09, 0.572, 0.085], [0.09, 0.595, 0.11]], h: 0.0014, tris: [180, 80, 30], hide: true },
      { name: 'neck', move: 'torso', color: DARK, f: both(grow(H.skin, 0.0028), both(below(0.515), above(0.43)), 0.004), box: [[-0.075, 0.42, -0.01], [0.075, 0.53, 0.15]], h: 0.0026, tris: [420, 180, 70] },
      { name: 'suit', color: DARK, f: grow(B.trunk, 0.0045), box: [[-0.2, 0.3, -0.07], [0.2, 0.5, 0.16]], h: 0.0045, tris: [420, 180, 80] },
      { name: 'robe', f: robe, box: [[-0.2, 0.14, -0.085], [0.2, 0.505, 0.18]], h: 0.003, tris: [1900, 800, 300], paint: (x, y, z) => mix(WHITE, 0xc4bfd4, clamp(0.3 + 0.6 * noise(x * 18, y * 18, z * 18) - (y - 0.3))) },
      ...twice(band(collar, 0.0118, 0.0034, side(robe0), 7), { name: 'border', color: TEAL, tris: [1, 0.6, 0.2], hide: true }), { name: 'border', color: TEAL, mesh: band(middle, 0.0115, 0.0034, side(robe0), 7), tris: [1, 0.6, 0.4], hide: true },
      { name: 'sleeves', part: 'arms', f: sleeves, box: [[-0.31, 0.07, 0.0], [0.31, 0.5, 0.36]], h: 0.0038, tris: [1500, 640, 230], paint: (x, y, z) => mix(WHITE, 0xbfb9d2, clamp(0.3 + 0.7 * noise(x * 16, y * 16, z * 16) + (0.2 - y) * 1.5)) },
      { name: 'lining', part: 'arms', color: VIOLET, f: both(sleeve(-0.0028, 0.0045), pair(under(end.map((q, k) => q - dir[k] * 0.035), dir.map((q) => -q))), 0.001), box: [[-0.31, 0.07, 0.24], [0.31, 0.27, 0.37]], h: 0.0032, tris: [520, 220, 90] },
      { name: 'shoulders', color: 0xaeb5c0, f: pair(both(both(grow(guard, 0.0065), (x, y) => 0.112 - x + (y - 0.44) * 0.2, 0.004), under([0.196, 0.366, 0.082], low), 0.003)), box: [[-0.24, 0.33, -0.02], [0.24, 0.51, 0.16]], h: 0.0028, tris: [1000, 420, 150] },
      { name: 'shoulder edges', color: 0x3a3a44, f: pair(both(both(grow(guard, 0.0108), (x, y) => 0.112 - x + (y - 0.44) * 0.2, 0.002), join(slab(-0.003, 0.0052), slab(-0.038, 0.0026)), 0.002)), box: [[-0.27, 0.3, -0.03], [0.27, 0.5, 0.17]], h: 0.002, tris: [620, 260, 0] },
      { name: 'under sleeves', part: 'arms', color: 0x2a262e, f: arms, box: [[-0.29, 0.1, 0.24], [0.29, 0.26, 0.45]], h: 0.0032, tris: [520, 220, 90] },
      { name: 'hands', part: 'arms', color: SKIN, f: hand.all, box: [[-0.23, 0.04, 0.38], [0.23, 0.24, 0.58]], h: 0.0024, tris: [1500, 600, 180] },
      { name: 'sash', color: VIOLET, f: belt(0.1985, 0.0125, 0.0045), box: [[-0.2, 0.17, -0.12], [0.2, 0.22, 0.16]], h: 0.0032, tris: [360, 150, 70] },
      { name: 'belt', color: 0x28242e, f: join(belt(0.1365, 0.019, 0.0045), belt(0.181, 0.006, 0.0058)), box: [[-0.2, 0.105, -0.13], [0.2, 0.2, 0.17]], h: 0.0034, tris: [420, 180, 80] },
      ...braid.map((mesh, i) => ({ name: 'braid', color: i === 1 ? 0x2f8f92 : TEAL, mesh, tris: [1, 0.5, 0.14], hide: true })),
      { name: 'buckle', color: 0xb5bbc4, f: box([0.0, 0.1895, 0.123], [0.021, 0.0125, 0.007], 0.003, [-0.05, 0, 0]), box: [[-0.03, 0.17, 0.105], [0.03, 0.21, 0.14]], h: 0.0017, tris: [120, 60, 0] },
      ...[ribbon(0.014, 0.02), ribbon(-0.012, 0.05)].map((mesh) => ({ name: 'ribbon', color: 0x35a0a0, mesh, tris: [1, 0.6, 0.4], hide: true })),
      { name: 'skirt', f: skirt, box: [[-0.24, -0.07, -0.15], [0.24, 0.19, 0.34]], h: 0.0045, tris: [1700, 720, 280], paint: (x, y, z) => mix(WHITE, 0xbcb6cf, clamp(0.35 + 0.7 * noise(x * 14, y * 14, z * 14))) },
      { name: 'skirt stripes', color: 0x3fa79f, f: join(stripe(0.288, 0.0062), stripe(0.262, 0.0034)), box: [[-0.24, -0.07, 0.17], [0.24, 0.19, 0.34]], h: 0.0032, tris: [720, 300, 110] },
      { name: 'legs', color: 0x262127, f: both(leg, (x, y, z) => 0.13 - z), box: [[-0.2, -0.12, 0.11], [0.2, 0.19, 0.6]], h: 0.0046, tris: [900, 380, 150] },
      { name: 'boots', f: boot, box: [[-0.18, -0.25, 0.42], [0.18, 0.12, 0.63]], h: 0.0038, tris: [900, 380, 140], paint: (x, y, z) => mix(0x37313a, 0x201c22, clamp(0.5 + 0.7 * noise(x * 24, y * 24, z * 24))) },
      { name: 'boot straps', color: 0x8d929c, f: both(grow(boot, 0.0025), join((x, y) => Math.abs(y - 0.012) - 0.0075, (x, y) => Math.abs(y + 0.1) - 0.0055), 0.001), box: [[-0.18, -0.12, 0.42], [0.18, 0.04, 0.63]], h: 0.0032, tris: [420, 180, 0] },
      { name: 'shoes', color: 0x2b262d, f: S.upper, box: [[-0.18, -0.29, 0.47], [0.18, -0.14, 0.78]], h: 0.0036, tris: [620, 260, 110] },
      { name: 'soles', color: 0x141216, f: S.sole, box: [[-0.18, -0.305, 0.46], [0.18, -0.235, 0.79]], h: 0.0038, tris: [300, 130, 60] },
      ...orbs.map((c, i) => ({ name: 'glass ball', ...jewel(c, [0.026, 0.0285, 0.025][i]), h: 0.0026, tris: [240, 100, 40], paint: (x, y, z) => mix(0x0f7f74, 0x7df2cf, clamp((y - c[1]) * 18 + 0.35 + 0.35 * noise(x * 60, y * 60, z * 60))), dim: 0.8 })),
    ];
  },
};
