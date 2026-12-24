// What is special about the Porsche when it is made from its model (bakeCar.mjs): a race car without its stickers, with four seats.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readModel } from '../gltf.mjs';
import { MAT, OWN } from '../materials.mjs';
import { weld } from '../mesh.mjs';

await MeshoptSimplifier.ready;

const bright = (c) => Math.max(c[0], c[1], c[2]), WHEELS = [[0.832, 0.3405, 1.301], [0.829, 0.352, -1.215]];
/** From the file to the game: metres, y = 0 the road, +Z ahead, z = 0 the middle of the car, +X left. */
const place = { scale: 100, back: false, x: -0.0056, y: -0.0212, z: 0 };
/** Materials of its own. `surface`: clear coat, headlamp, tail lamp, the player's colour. */
const looks = {
  // Outside: dull black plastic, the rims, the cooler behind the grille, the exhaust, the caps of tank and oil.
  satin: { color: 0x131416, surface: [0.3, 0, 0, 0], metal: 0, rough: 0.55 },
  rim: { color: 0x202225, surface: [0.35, 0, 0, 0], metal: 0.45, rough: 0.42 },
  disc: { color: 0x5b5e63, surface: [0, 0, 0, 0], metal: 0.75, rough: 0.5 },
  cooler: { color: 0x2a2c2f, surface: [0, 0, 0, 0], metal: 0.3, rough: 0.6 },
  pipe: { color: 0xa2a6ab, surface: [0, 0, 0, 0], metal: 0.9, rough: 0.28 },
  // Inside the headlamps (what shines there is MAT.head) and the tail lamps.
  mirror: { color: 0x7e848b, surface: [0.8, 0.04, 0, 0], metal: 0.6, rough: 0.3 },
  shade: { color: 0x3c4045, surface: [0.8, 0, 0, 0], metal: 0.6, rough: 0.3 },
  clear: { color: 0xa9adb2, surface: [0.9, 0, 0, 0], metal: 0.4, rough: 0.2 },
  brake: { color: 0x6e0a08, surface: [0.95, 0, 0, 0], metal: 0, rough: 0.2 },
  // The inside.
  soft: { color: 0x101113, surface: [0.08, 0, 0, 0], metal: 0, rough: 0.8 },
  panel: { color: 0x17181b, surface: [0.3, 0, 0, 0], metal: 0, rough: 0.5 },
  tube: { color: 0x1b1d20, surface: [0.7, 0, 0, 0], metal: 0.35, rough: 0.3 },
  suede: { color: 0x18191c, surface: [0, 0, 0, 0], metal: 0, rough: 0.95 },
  belt: { color: 0x3b3d42, surface: [0, 0, 0, 0], metal: 0, rough: 0.9 },
  grey: { color: 0x46494e, surface: [0.3, 0, 0, 0], metal: 0.15, rough: 0.5 },
  silver: { color: 0x85898f, surface: [0.4, 0, 0, 0], metal: 0.75, rough: 0.3 },
  rubber: { color: 0x2c2e31, surface: [0.1, 0, 0, 0], metal: 0, rough: 0.75 },
  duct: { color: 0x303337, surface: [0.5, 0, 0, 0], metal: 0.6, rough: 0.35 },
  key: { color: 0x44474b, surface: [0.3, 0, 0, 0], metal: 0.1, rough: 0.5 },
  brass: { color: 0xb08d1c, surface: [0.5, 0, 0, 0], metal: 0.5, rough: 0.4 },
  // The buttons of the steering wheel.
  red: { color: 0xb01a13, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  green: { color: 0x3f8f2c, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  blue: { color: 0x1732a8, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  cyan: { color: 0x2b86b5, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  yellow: { color: 0xc4aa14, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  orange: { color: 0xc86a1c, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
  purple: { color: 0x7430b0, surface: [0.4, 0, 0, 0], metal: 0, rough: 0.5 },
};
const L = Object.fromEntries(Object.keys(looks).map((k, i) => [k, OWN + i]));

// ------------------------------------------------------------------ paint and black

/**
 * The paint of the whole car is one skin with one picture on it, livery and all. A panel is what hangs together on that picture:
 * those with yellow on them are painted, the others (lips, scoops, wing, floor) are black. For each triangle, by its middle: is its panel painted?
 */
let painted = null;
const spot = (c) => c.map((x) => Math.round(x * 20000)).join();
function panels() {
  painted = new Map();
  const { parts, colorAt } = readModel(`${process.argv[3] ?? 'car_models/raw'}/porsche`);
  for (const q of parts) {
    if (!/Carpaint/.test(q.material)) continue;
    const n = q.p.length / 3, at = (i) => [q.p[i * 3] * place.scale + place.x, q.p[i * 3 + 1] * place.scale + place.y, q.p[i * 3 + 2] * place.scale + place.z], ids = new Map(), of = new Int32Array(n), up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let i = 0; i < n; i++) { const k = [...at(i).map((x) => Math.round(x * 4000)), Math.round(q.uv[i * 2] * 4096), Math.round(q.uv[i * 2 + 1] * 4096)].join(); let a = ids.get(k); if (a === undefined) { ids.set(k, (a = up.length)); up.push(a); } of[i] = a; }
    for (let t = 0; t < q.i.length; t += 3) { up[root(of[q.i[t + 1]])] = root(of[q.i[t]]); up[root(of[q.i[t + 2]])] = root(of[q.i[t]]); }
    const all = new Map(), mine = [];
    for (let t = 0; t < q.i.length; t += 3) {
      const k = [q.i[t], q.i[t + 1], q.i[t + 2]], [a, b, c] = k.map(at), u = [0, 1].map((j) => k.reduce((s, i) => s + q.uv[i * 2 + j], 0) / 3), rgb = colorAt(q, ...u), x = b.map((v, j) => v - a[j]), y = c.map((v, j) => v - a[j]);
      const area = Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]), r = root(of[k[0]]); let e = all.get(r); if (!e) all.set(r, (e = { area: 0, yellow: 0, lo: [9, 9, 9], hi: [-9, -9, -9] }));
      e.area += area; if (rgb[0] > 0.45 && rgb[1] > 0.3 && rgb[2] < 0.4) e.yellow += area; for (const p of [a, b, c]) for (let j = 0; j < 3; j++) { e.lo[j] = Math.min(e.lo[j], p[j]); e.hi[j] = Math.max(e.hi[j], p[j]); } mine.push([[0, 1, 2].map((j) => (a[j] + b[j] + c[j]) / 3), e]);
    }
    for (const [c, e] of mine) painted.set(spot(c), e.yellow / e.area > 0.1 && e.lo[2] > -1.95 && !(e.lo[0] > -0.53 && e.hi[0] < -0.27)); // (the wing; and the scoop on one side of the bonnet)
  }
}

/** The borders between paint and black are straight cuts through the car: the rear, from the wheel up over the door windows, and a stripe that gets narrower to the nose. More than 0: black. */
const REAR = [(p) => (p[1] - 0.82) * 1.24 - p[2] - 0.54], STRIPE = [(p) => 0.815 - p[0] - 0.25 * p[2], (p) => 0.815 + p[0] - 0.25 * p[2]], SILL = [(p) => 0.105 - p[1]];
/** Triangles of `from` are cut along planes; what lies on the far side of all of them becomes `to`. `where`: only those with their middle there. */
function cut(list, from, planes, to, where = () => true) {
  const out = [];
  for (const t of list) {
    if (t.mat !== from || !where([0, 1, 2].map((k) => (t.v[0][k] + t.v[1][k] + t.v[2][k]) / 3))) { out.push(t); continue; }
    let inside = [t];
    for (const f of planes) {
      const next = [];
      for (const s of inside) {
        const d = s.v.map(f), sides = d.map((x) => x > 0);
        if (sides.every(Boolean)) { next.push(s); continue; } if (!sides.some(Boolean)) { out.push(s); continue; }
        // One corner lies alone on its side: a triangle there, two on the other side.
        const k = sides.findIndex((x) => sides.filter((y) => y === x).length === 1), [a, b, c] = [k, (k + 1) % 3, (k + 2) % 3], on = (i, j) => { const w = d[i] / (d[i] - d[j]), mix = (p, q) => p.map((x, m) => x + (q[m] - x) * w), n = mix(s.n[i], s.n[j]), l = Math.hypot(...n) || 1; return [mix(s.v[i], s.v[j]), n.map((x) => x / l)]; };
        const p = on(a, b), q = on(a, c), corner = (i) => [s.v[i], s.n[i]], tri = (...l) => ({ v: l.map((x) => x[0]), n: l.map((x) => x[1]), mat: from });
        (sides[a] ? next : out).push(tri(corner(a), p, q)); (sides[a] ? out : next).push(tri(p, corner(b), corner(c)), tri(p, corner(c), q));
      }
      inside = next;
    }
    for (const s of inside) out.push({ ...s, mat: to });
  }
  return out;
}

/** Between the wheels: arms, shafts and boxes nobody sees past them. The floor stays. */
const BEHIND = (c) => c[1] > 0.1 && c[1] < 0.6 && (c[2] > 0.85 && c[2] < 1.72 || c[2] > -1.75 && c[2] < -0.55);
/** Is this whole piece in the box (left and right alike)? x0 to x1 counts from the middle outwards. */
const within = (b, x0, x1, y0, y1, z0, z1) => {
  if (!b) return false;
  const [lo, hi] = b.lo[0] > -0.001 ? [b.lo[0], b.hi[0]] : b.hi[0] < 0.001 ? [-b.hi[0], -b.lo[0]] : [0, Math.max(-b.lo[0], b.hi[0])];
  return lo >= x0 && hi <= x1 && b.lo[1] >= y0 && b.hi[1] <= y1 && b.lo[2] >= z0 && b.hi[2] <= z1;
};
const size = (b) => Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]);

export default {
  licence: 'Changed from "2024 Porsche 992 GT3 R" by Dave Love SketchFab, CC BY 4.0.',
  place,
  wheel: { at: WHEELS[0], radius: 0.3405, width: 0.33, side: 1 },
  rim: 0.73,
  steering: { at: [0.3005, 0.717, 0.196], tilt: 0.188, radius: 0.142 },
  looks,
  counts: { body: [42000, 15000, 6500, 1600], cabin: [45000, 12000, 6300, 1150], shell: [8000, 3500, 1000, 220], wheel: [5000, 1500, 400, 60], steering: [9000, 4000, 860, 160] },
  lamps: { head: { lo: [0.626, 0.544, 1.681], hi: [0.849, 0.741, 1.937] }, tail: { lo: [0.463, 0.629, -2.13], hi: [0.808, 0.691, -1.654] } },

  sort({ m, o, c, n, rgb, box }) {
    const x = Math.abs(c[0]), light = bright(rgb);
    // ---- stickers, plates, letters, films with a picture on them, what only the model's own game drew, and the nets (they hide the friends).
    if (/DECALS/.test(m) && /steer/.test(o)) return plate(c, box) ? ['steering', L.panel] : null;
    if (/DECALS/.test(m) && within(box, 0, 0.04, 0.54, 0.67, 0.3, 0.37)) return ['cabin', L.soft]; // (the keys on the console)
    if (/DECALS|INT_BANNER|PHISICS|DISPLAY|WorldGrid|LED_RACELOGIC|INT_LED|INT_NET|RIM_BLUR|Tyre|INT_W|INT_Glass|EXT_Grid|Glass_Emissive_Front|MARK_/.test(`${m} ${o}`)) return null;

    // ---- the front left wheel stands for all.
    if (/EXT_RIM|EXT_Disc|EXT_CALIPER/.test(m)) return /RIM_LF|DISC_LF|CALIPER_LF/.test(o) && !/STATIC/.test(o) ? ['wheel', /RIM/.test(m) ? L.rim : /Disc/.test(m) ? L.disc : MAT.caliper] : null;

    // ---- the skin. The right door mirror is made from the left one: the game has one glass for both.
    if (/Carpaint/.test(m)) {
      if (within(box, 0.79, 1.02, 0.72, 0.93, 0.26, 0.55)) return c[0] > 0 ? ['body', MAT.black] : null;
      if (!painted) panels();
      return ['body', painted.get(spot(c)) ? MAT.paint : MAT.black];
    }
    if (/MIRROR/.test(m)) return c[0] > 0.5 ? ['body', MAT.lens] : null;

    // ---- glass: the windscreen with the dark strip along its upper edge, the doors, and the windows behind them (films on the model).
    if (/EXT_Windows/.test(m)) return ['glass', within(box, 0, 0.7, 0.8, 1.16, 0.2, 1) && box.hi[0] > 0.6 && box.lo[0] < -0.6 ? MAT.screen : MAT.glass];
    if (/EXT_Banner/.test(m)) return c[2] > 0 ? ['body', STRIP] : null;

    // ---- lamps: open, so that one sees into them.
    if (/Emissive_Light_Front/.test(m)) return /L0_/.test(o) ? ['body', MAT.head] : /L1_/.test(o) ? null : ['body', light > 0.5 ? L.mirror : light > 0.3 ? L.shade : MAT.black];
    if (/Glass_Emissive_Rear/.test(m)) return within(box, 0, 0.74, 0.66, 0.72, -2.2, -1.7) && size(box) > 1 ? ['body', MAT.led] : within(box, 0, 0.06, 0.4, 0.5, -2.3, -2.2) ? ['body', L.brake] : null;
    if (/Emissive_Light_Rear/.test(m)) return /SUB8/.test(o) ? ['body', size(box) > 1 ? MAT.black : light > 0.3 ? L.clear : L.shade] : null;

    // ---- small things outside.
    if (/EXT_Details/.test(m)) return size(box) < 0.03 || x > 0.9 || rgb[0] > 0.45 && rgb[1] > 0.3 && rgb[2] < 0.4 || within(box, 0, 0.03, 0.52, 0.57, 2.09, 2.17) || within(box, 0.23, 0.37, 0.48, 0.55, 2.1, 2.2) ? null : ['body', MAT.black];
    if (/AUX_LIGHT/.test(m)) return /ST_FRONT/.test(o) ? ['body', L.clear] : null;
    if (/EXALTS/.test(m)) return ['body', L.pipe];
    if (/TAMP_FUEL/.test(m)) return box.lo[1] > 0.6 ? ['body', L.satin] : null;
    if (/RADIATOR/.test(m)) return ['body', L.cooler];
    if (/EXT_Mechanics/.test(m) && BEHIND(c) && !/WIPER/.test(o) || /EXT_Mechanics/.test(m) && !/WIPER/.test(o) && (size(box) < 0.14 || within(box, 0.6, 0.86, 0.5, 0.75, 1.6, 1.85))) return null; // (hooks, hinges, struts, and the back of the lamps)
    if (/EXT_Mechanics/.test(m)) return ['body', size(box) > 2 ? SKIN : L.satin]; // (a dark skin under the paint: it goes a little deeper, or it would shine through at the coarse levels)
    if (/KEVLAR/.test(m)) return ['body', L.satin];

    return inside(m, o, c, n, rgb, box, x);
  },

  extra({ bins, mesh, add }) {
    // ---- outside: straight borders between paint and black; the right door mirror; the strip on the windscreen a little off the glass.
    // (Two round covers on the nose lie across the border: closed like the skin round them, or it would not be straight at the coarse levels.)
    for (const s of [1, -1]) lid(bins.body, (p) => p[0] * s > 0.225 && p[0] * s < 0.375 && p[1] > 0.46 && p[1] < 0.55 && p[2] > 2.1 && p[2] < 2.2, [0, 1, 0], MAT.paint);
    bins.body = cut(bins.body, MAT.paint, REAR, MAT.black);
    bins.body = cut(bins.body, MAT.paint, STRIPE, MAT.black, (c) => c[2] > 0.75);
    bins.body = cut(bins.body, MAT.paint, SILL, MAT.black);
    bins.body.push(...mirrored(bins.body.filter((t) => t.v.every((p) => p[0] > 0.79 && p[1] > 0.72 && p[1] < 0.93 && p[2] > 0.26 && p[2] < 0.55) && (t.mat === MAT.black || t.mat === MAT.lens))));
    bins.body = cut(bins.body, STRIP, [(p) => p[2] - 0.452], GONE).filter((t) => t.mat !== GONE).map((t) => (t.mat === STRIP ? { ...moved(t, (p, n) => p.map((v, k) => v + n[k] * 0.007)), mat: L.satin } : t.mat === SKIN ? { ...moved(t, ([x, y, z]) => [x * 0.972, 0.45 + (y - 0.45) * (y > 0.45 ? 0.94 : 0.97), z * 0.985]), mat: L.satin } : t));
    // The window at the back a little higher: hair is close under it.
    bins.glass = bins.glass.map((t) => (t.v.every((p) => p[2] < -0.8 && p[1] > 0.92 && Math.abs(p[0]) < 0.53) ? moved(t, (p) => [p[0], p[1] + 0.009, p[2]]) : t));

    // The badge on the nose lies in a hollow, and there is writing pressed into the lid at the back: smooth there.
    flat(bins.body, MAT.black, (p) => Math.abs(p[0]) < 0.094 && p[2] < -1.762 && p[2] > -1.852 && p[1] > 0.78 && p[1] < 0.95);
    close(bins.body, MAT.black, (p) => p[2] > 2.07 && p[2] < 2.19 && p[1] > 0.5 && Math.abs(p[0]) < 0.034);
    // The slots for the hooks in the fenders: closed with a black sheet along their edge.
    for (const s of [1, -1]) {
      lid(bins.body, (p) => p[0] * s > 0.85 && p[1] > 0.445 && p[1] < 0.56 && p[2] > 1.67 && p[2] < 1.715, [s, 0, 0]);
      lid(bins.body, (p) => p[0] * s > 0.85 && p[1] > 0.245 && p[1] < 0.367 && p[2] > -0.756 && p[2] < -0.71, [s, 0, 0]);
      lid(bins.body, (p) => p[0] * s > 0.85 && p[1] > 0.63 && p[1] < 0.733 && p[2] > -1.565 && p[2] < -1.49, [s, 0, 0]);
    }

    room(bins, mesh, add);
    for (const [part, l] of Object.entries(bins)) smooth(l, part === 'body' ? 0.5 : 0.8);
    calm(bins.body, 1); calm(bins.cabin, 3); calm(bins.shell, 3);
    lining(bins, add);
    hidden(bins);
    // It is dark behind the openings in front and at the back.
    add('body', 4, 2, (u, v) => [-0.64 + 1.28 * u, 0.1 + 0.44 * v, 1.62], MAT.trim); add('body', 4, 2, (u, v) => [-0.84 + 1.68 * u, 0.2 + 0.4 * v, -1.8], MAT.trim, true);
    // Dark walls behind the dash and under the floor: the coarse levels have fine cracks, and what lay behind them is gone.
    add('cabin', 6, 2, (u, v) => [-0.62 + 1.24 * u, 0.5 + 0.28 * v, 0.7], L.soft, true);
    add('cabin', 2, 4, (u, v) => [-0.6 + 1.2 * u, 0.073, -0.5 + 1.4 * v], L.soft, true);
    // The inside the same way: small things and seats most of all.
    for (const part of ['cabin', 'shell']) {
      const kept = [], small = [], big = [], soft = []; for (const l of connected(bins[part])) ({ [L.suede]: soft, [L.belt]: soft }[l[0].mat] ?? (l[0].mat === L.tube ? kept : extent(l) < 0.2 ? small : big)).push(...l);
      bins[part] = [...kept, ...crude(small, 0.14, 0.4), ...crude(soft, 0.2, 0.4), ...crude(big, part === 'cabin' ? 0.4 : 0.17, 0.6)];
    }
    // The wheel: only what its outside shows; bolts are too small, hub and caliper simple. The steering wheel's knobs and screws, too.
    const [X, Y, Z] = WHEELS[0]; bins.wheel = bins.wheel.filter((t) => t.mat !== L.rim || t.v.some((p) => Math.hypot(p[1] - Y, p[2] - Z) < 0.2315 && p[0] > 0.86)); // (the game makes the inside of the rim, and its edge is made below)
    const face = seen(bins.wheel, [], around(90, -1).filter((d) => d[0] > 0.12), [], 0.001); bins.wheel = connected(bins.wheel.filter((_, i) => face[i])).filter((l) => l[0].mat === L.rim || extent(l) > 0.045).flatMap((l) => (l[0].mat === L.rim ? l : crude(l, l[0].mat === L.disc ? 0.12 : 0.06, 0.5)));
    // A dark lip on the rim: the one every wheel gets (tyres.ts, well) is bright.
    const lip = new THREE.LatheGeometry([[0.743, 0.279], [0.731, 0.299], [0.712, 0.299]].map(([a, b]) => new THREE.Vector2(a * 0.3405, b * 0.55)), 40); mesh('wheel', lip.rotateZ(-Math.PI / 2).translate(X, Y, Z), L.rim);
    bins.steering = connected(bins.steering).flatMap((l) => (extent(l) < 0.045 && l.length > 60 ? crude(l, 0.2, 0.5) : l[0].mat === L.soft || l[0].mat === L.panel ? (l.every((t) => t.v.every((p) => p[2] > 0.235)) ? crude(l, 0.12, 0.4) : l) : l)); // (the coupling is behind the plate)
    calm(bins.steering, 2); buttons(bins, mesh);
    // What is small, or hidden for the most part, gets simple now: else it keeps so many triangles at every level that the coarse ones tear the body to save some.
    const plain = (mats, share, cos, most = 9, least = 0) => { const mine = [], rest = []; for (const t of bins.body) (mats.includes(t.mat) ? mine : rest).push(t); const some = []; for (const l of connected(mine)) (extent(l) > least && extent(l) < most ? some : rest).push(...l); bins.body = [...rest, ...crude(some, share, cos)]; };
    bins.body = connected(bins.body.filter((t) => t.mat === L.satin)).filter((l) => extent(l) > 0.05).flat().concat(bins.body.filter((t) => t.mat !== L.satin)); const under = (t) => t.mat === MAT.black && t.v.every((p) => p[1] < 0.255 && p[2] < -1.31 && Math.abs(p[0]) < 0.72); bins.body = [...bins.body.filter((t) => !under(t)), ...crude(bins.body.filter(under), 0.45, 0.6)]; // (the fins under the back)
    plain([L.satin], 0.25, 0.3, 0.6); plain([L.satin], 0.1, 0, 9, 0.6); plain([L.pipe], 0.35, 0.6); plain([L.mirror, L.shade, L.clear], 0.4, 0.6); plain([MAT.head], 0.5, 0.7); plain([MAT.black], 0.3, 0.6, 0.37, 0.33); plain([MAT.black], 0.2, 0.4, 0.33); // (flaps, mirrors, what holds the lamps)
    bins.body = bins.body.filter((t) => !(wiper(t) && EYES.some((e) => faces(t, e))));
  },
};

/**
 * The wiper of the model stands upright on the windscreen. For who sits inside the game draws its own two, which move in the rain: so this
 * one has no faces toward the seats, and as only the front of a face is drawn it is seen from outside alone.
 */
const EYES = [[0.3, 1.03, -0.15], [-0.3, 1.03, -0.15], [0.3, 0.95, -0.82], [-0.3, 0.95, -0.82]];
const wiper = (t) => t.mat === L.satin && t.v.every((p) => Math.abs(p[0]) < 0.06 && p[1] > 0.77 && p[2] > 0.3 && p[2] < 1.12);
const faces = ({ v: [a, b, c] }, eye) => { const [x, y, z] = [b, c, eye].map((p) => p.map((v, k) => v - a[k])); return (x[1] * y[2] - x[2] * y[1]) * z[0] + (x[2] * y[0] - x[0] * y[2]) * z[1] + (x[0] * y[1] - x[1] * y[0]) * z[2] > 0; };

/** Numbers for what is still to be worked on in `extra`. */
const STRIP = 200, SKIN = 201, GONE = 202, SEAT = 203;
const moved = (t, f) => ({ ...t, v: t.v.map((p, k) => f(p, t.n[k])) });
/** The same on the other side. */
const mirrored = (l) => l.map((t) => ({ mat: t.mat, v: t.v.map(([x, y, z]) => [-x, y, z]).reverse(), n: t.n.map(([x, y, z]) => [-x, y, z]).reverse() }));

// ------------------------------------------------------------------ the inside

/** The buttons of the steering wheel: left and up along it, colour (their letters are too small to be made of triangles), and the rings round its four dials. */
const BUTTONS = [[0.4145, 0.7865, 'blue'], [0.3975, 0.7765, 'green'], [0.3805, 0.7665, 'rubber'], [0.3715, 0.7265, 'red'], [0.3685, 0.7075, 'orange'], [0.3665, 0.6875, 'purple'], [0.1855, 0.7865, 'red'], [0.2035, 0.7765, 'cyan'], [0.2205, 0.7665, 'rubber'], [0.2295, 0.7265, 'yellow'], [0.2315, 0.7075, 'cyan'], [0.2345, 0.6875, 'purple']];
const DIALS = [[0.333, 0.7415, 'red'], [0.267, 0.7415, 'green'], [0.326, 0.681, 'yellow'], [0.275, 0.681, 'blue']];
/** What of the pictures on the steering wheel is a surface: the plates under the dials, and the one where the badge was. */
const plate = (c, b) => c[2] < 0.2 && (b.hi[0] - b.lo[0] > 0.03 || b.lo[0] > 0.285 && b.hi[0] < 0.316 && b.lo[1] > 0.69 && b.hi[1] < 0.735);
/** Which of them (buttons 0 to 11, dials 12 to 15) hang together: see below. */
const TIES = [[12, 13, 14], [13, 15, 14], [0, 1, 12], [2, 3, 12], [4, 5, 14], [6, 7, 13], [8, 9, 13], [10, 11, 15]];
function buttons(bins, mesh) {
  const at = (y, out) => 0.176 + (y - 0.6875) * 0.19 - out, small = [...BUTTONS.map(([x, y, c]) => [new THREE.CircleGeometry(0.0057, 8), x, y, at(y, 0.0008), c]), ...DIALS.map(([x, y, c]) => [new THREE.RingGeometry(0.0116, 0.0168, 16), x, y, at(y, -0.0022), c])], points = [];
  // The simplifier throws small loose pieces away, but it never moves a point where the edges of two sheets meet. So every other point of
  // their round edges gets one more triangle, and a few reach from piece to piece: they look into the wheel, where nobody sees them, and rings stay rings on Low.
  const hold = (corners, c) => { const n = [0, 0.187, -0.982], t = { v: corners, n: [n, n, n], mat: L[c] }; if (faces(t, corners[0].map((v, k) => v + n[k]))) t.v.reverse(); bins.steering.push(t); };
  for (const [g, x, y, z, c] of small) {
    mesh('steering', g.rotateY(Math.PI).rotateX(0.188).translate(x, y, z), L[c]);
    const p = g.getAttribute('position'), on = (i) => [p.getX(i), p.getY(i), p.getZ(i)], ring = g.type === 'RingGeometry'; points.push([ring ? on(17) : on(1), ring ? on(21) : on(5), c]);
    for (const q of ring ? [[0, 4, 8], [2, 6, 10], [12, 14, 17], [19, 23, 27], [21, 25, 29], [31, 25, 19]] : [[1, 3, 5], [7, 3, 5]]) hold(q.map(on), c);
  }
  for (const q of TIES) hold(q.map((i, k) => points[i][k % 2]), points[q[0]][2]);
}

function inside(m, o, c, n, rgb, box, x) {
  // ---- the steering wheel with its coupling; its shaft stands still.
  if (/INT_Steer|STEER_PLASTIC/.test(m)) return [box.hi[2] < 0.31 ? 'steering' : 'cabin', /Carbon/.test(m) ? L.panel : bright(rgb) > 0.5 ? (rgb[2] < 0.3 ? L.brass : L.silver) : box.hi[1] - box.lo[1] > 0.1 && /PLASTIC/.test(m) && box.hi[2] > 0.21 ? L.suede : L.soft];
  // ---- padding round the tubes over the heads, cables and clips on them, and the cage itself: made below, past four heads.
  if (/SPARCO_FOAM(?!_)/.test(m)) return null;
  if (/ELECTRONICS_(3|2_64)$/.test(m) && within(box, 0.2, 0.4, 0.33, 0.5, 0.84, 0.92) || /METAL/.test(m) && within(box, 0.18, 0.42, 0.53, 0.72, 0.5, 0.95)) return null; // (behind the wheel, down there)
  if (/Occlusion/.test(m)) {
    if (within(box, 0.4, 0.56, 1.06, 1.19, -0.21, 0.01) || within(box, 0.59, 0.69, 0.82, 0.91, 0.44, 0.53)) return null; // clamps that hold the cage
    if (within(box, 0, 0.75, 0.15, 1.13, -1.3, 0.8) && box.lo[0] < -0.6 && box.hi[0] > 0.7 && box.lo[1] > 0.19) return null; // the cage
    if (within(box, 0, 0.12, 0.66, 0.87, -0.6, -0.52) || within(box, 0, 0.05, 0.67, 0.71, -0.6, -0.56)) return null; // its plates
  }
  if (!/Occlusion|SEAT|BELT|INT_Carbon|INT_CARBON|DASH|SPARCO/.test(m)) {
    if (box.lo[1] > 0.93 && x < 0.62 && box.hi[2] < 0.32 && box.lo[2] > -0.68 && size(box) < 0.25 && !/STEER/.test(m) && !within(box, 0, 0.23, 0.99, 1.15, 0.17, 0.35)) return null; // (ties round the padding, hooks)
    if (box.lo[2] < -0.45 && box.hi[1] - box.lo[1] > 0.2 && box.hi[0] - box.lo[0] > 0.4 && x < 0.63 && box.hi[1] < 1.14 && box.hi[2] < -0.2) return null;
    // ---- boxes, cables and hoses where the passenger sits, and all of it where the two behind sit.
    if (box.hi[0] < 0.03 && box.hi[1] < 0.77 && box.lo[2] > -0.95 && box.hi[2] < 0.96 && !(box.lo[0] > -0.11 && box.lo[1] > 0.42 && box.lo[2] > 0.2) && !(box.lo[0] < -0.655 && box.hi[1] > 0.6)) return null;
    if (box.hi[2] < -0.42 && box.hi[1] < 0.98 && x < 0.62) return null;
  }
  if (/ELECTRONICS_[02]$/.test(m) && box.hi[2] < -0.3) return null;
  const top = c[1] > 1.02 || c[1] > 0.86 && x > 0.5, part = top ? 'shell' : 'cabin';
  // ---- the seat: `room` sets it upright under its driver, and once more for the passenger.
  if (/BELT/.test(m)) return ['cabin', SEAT + (rgb[0] > 0.4 && rgb[2] > 0.4 ? 2 : 1)];
  if (/SEAT_ALC/.test(m)) return ['cabin', box.hi[2] < 0.32 ? SEAT : L.suede];
  if (/INT_Carbon_1/.test(m) && within(box, 0, 0.6, 0.12, 0.98, -0.54, 0.29) && box.lo[0] > 0) return ['cabin', SEAT + 3];
  if (/INT_ELECTRONICS(_1)?$/.test(m)) return [part, box.hi[1] - box.lo[1] > 0.2 ? L.soft : L.red];
  if (/BORRACHAS/.test(m)) return [part, within(box, 0, 0.05, 0.53, 0.67, 0.3, 0.38) ? L.key : L.rubber];
  if (/METAL|PLASTIC_BLACK|MANGUEIRAS/.test(m)) return [part, L.grey];
  if (/MANG_AR/.test(m)) return [part, L.duct];
  if (/ELECTRONICS_3/.test(m) && within(box, 0, 0.23, 0.99, 1.15, 0.17, 0.35)) return ['cabin', MIRROR];
  return [part, /Occlusion|Carbon|CARBON/.test(m) ? L.panel : L.soft];
}
/** The mirror inside, until `room` has moved it. */
const MIRROR = 210;

/** What makes a race car with one seat one with four: seats, the cage past the heads, and the floor behind. */
function room(bins, mesh, add) {
  // ---- the mirror a little higher, for a free view.
  const cabin = bins.cabin.map((t) => (t.mat === MIRROR ? { ...moved(t, (p) => [p[0], p[1] + 0.03, p[2]]), mat: L.soft } : t));
  // ---- the seats in front. A racing driver lies in his seat, ours sit upright: the lower a point, the further back it goes.
  const MATS = [L.suede, L.belt, L.silver, L.panel], seat = cabin.filter((t) => t.mat >= SEAT && t.mat < SEAT + 4).map((t) => ({ ...moved(t, (p) => [p[0], p[1], p[2] + 0.42 * (Math.min(p[1], 0.9) - 0.9)]), mat: MATS[t.mat - SEAT] }));
  const narrow = mirrored(seat).map((t) => moved(t, (p) => [-0.3 + (p[0] + 0.3) * 0.94, p[1], p[2]]));
  // ---- behind: no floor of the engine where people sit.
  const well = (p) => Math.abs(p[0]) < 0.6 && p[1] < 0.66 && p[2] < -0.56 && p[2] > -1.3;
  bins.cabin = [...cabin.filter((t) => !(t.mat >= SEAT && t.mat < SEAT + 4) && !t.v.every(well)), ...seat, ...narrow];
  // Its floor, its back with a shelf, its walls.
  add('cabin', 4, 2, (u, v) => [-0.6 + 1.2 * u, 0.2, -0.5 - 0.72 * v], L.soft);
  add('cabin', 4, 3, (u, v) => [-0.6 + 1.2 * u, 0.2 + 0.5 * v, -1.22], L.soft, true);
  for (const s of [1, -1]) add('cabin', 3, 3, (u, v) => [s * 0.6, 0.2 + 0.5 * v, -1.22 + 0.72 * u], L.soft, s < 0);
  // The two small seats: a bucket each, its rim a little higher at the sides.
  for (const s of [1, -1]) {
    const curve = new THREE.CatmullRomCurve3([[0.31, -0.13], [0.32, -0.07], [0.27, -0.055], [0.1, -0.1], [-0.04, -0.12], [-0.115, -0.085], [-0.14, 0.03], [-0.145, 0.2], [-0.14, 0.4], [-0.145, 0.53], [-0.165, 0.56], [-0.19, 0.54]].map(([z, y]) => new THREE.Vector3(0, y, z)));
    const at = (u, v) => { const p = curve.getPoint(v), a = (u - 0.5) * 2, up = p.y > 0.05 ? 1 : 0, wide = 0.215 - 0.03 * Math.max(0, p.y - 0.25) / 0.3, lift = 0.05 * Math.max(0, Math.abs(a) - 0.55) / 0.45; return [s * 0.3 + a * wide, 0.39 + p.y + (1 - up) * lift, -1.02 + p.z + up * lift * 1.2]; };
    add('cabin', 10, 22, at, L.suede, true);
    add('cabin', 6, 12, (u, v) => { const p = at(u, v); return [p[0], p[1] - (p[1] < 0.42 ? 0.035 : 0), p[2] - (p[1] < 0.42 ? 0.02 : 0.045)]; }, L.panel);
  }
  // ---- the cage: along the pillars, over the windscreen, behind the seats, down to the back, and in the doors.
  const tube = (part, points, r = 0.0195, steps = 2) => { const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal'); mesh(part, new THREE.TubeGeometry(c, Math.max(1, steps * (points.length - 1)), r, 10), L.tube); };
  for (const s of [1, -1]) {
    tube('shell', [[s * 0.63, 0.14, 0.62], [s * 0.635, 0.5, 0.62], [s * 0.64, 0.72, 0.6], [s * 0.585, 0.895, 0.405], [s * 0.552, 1.0, 0.255], [s * 0.525, 1.075, 0.11], [s * 0.508, 1.088, 0], [s * 0.493, 1.093, -0.3], [s * 0.482, 1.09, -0.54], [s * 0.492, 1.055, -0.575], [s * 0.555, 0.87, -0.55], [s * 0.618, 0.65, -0.525], [s * 0.63, 0.35, -0.51], [s * 0.63, 0.12, -0.51]]);
    tube('shell', [[s * 0.47, 1.06, -0.6], [s * 0.46, 0.92, -0.8], [s * 0.45, 0.8, -0.95], [s * 0.44, 0.64, -1.16]], 0.0195, 1);
    tube('shell', [[s * 0.43, 1.07, -0.575], [0, 0.765, -0.555]], 0.017, 1);
  }
  tube('shell', [[0.5, 1.085, 0.115], [0.4, 1.108, 0.165], [0.2, 1.128, 0.19], [0, 1.134, 0.196], [-0.2, 1.128, 0.19], [-0.4, 1.108, 0.165], [-0.5, 1.085, 0.115]], 0.0175, 3);
  tube('shell', [[0.48, 1.09, -0.575], [-0.48, 1.09, -0.575]], 0.0195, 1);
  tube('cabin', [[0.6, 0.745, -0.545], [-0.6, 0.745, -0.545]], 0.0175, 1);
  // In the doors: two that cross before the driver's, one before the passenger's.
  tube('cabin', [[0.63, 0.73, 0.6], [0.68, 0.6, 0.4], [0.7, 0.54, 0.25], [0.72, 0.485, 0.05], [0.7, 0.5, -0.15], [0.66, 0.57, -0.3], [0.62, 0.65, -0.5]], 0.0195, 3);
  tube('cabin', [[0.63, 0.32, 0.61], [0.68, 0.37, 0.4], [0.695, 0.395, 0.25], [0.71, 0.425, 0], [0.68, 0.4, -0.15], [0.63, 0.365, -0.3], [0.62, 0.34, -0.5]], 0.0195, 3);
  tube('cabin', [[-0.64, 0.7, 0.6], [-0.63, 0.5, 0], [-0.615, 0.34, -0.5]], 0.0195, 3);
}

/** A dark lining close under the skin of the roof: between the parts of the cage and the frames there were gaps to the sky. */
function lining(bins, add) {
  const skin = bins.body.filter((t) => (t.mat === MAT.paint || t.mat === MAT.black) && t.v.some((p) => p[1] > 1.05 && Math.abs(p[0]) < 0.62 && p[2] > -0.9 && p[2] < 0.35) && t.v.every((p) => p[1] > 0.95 && p[2] > -1.2));
  /** The skin over a place: the highest there. */
  const over = (x, z) => { let y = 0; for (const { v: [a, b, c] } of skin) { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0002) y = Math.max(y, u * a[1] + w * b[1] + (1 - u - w) * c[1]); } return y; };
  // Front to back, and at each place as far out as the roof goes there.
  const NZ = 9, NX = 10, rows = Array.from({ length: NZ + 1 }, (_, k) => { const z = 0.235 - 0.985 * k / NZ; let wide = 0.6; while (wide > 0.3 && !(over(wide, z) > 1.06)) wide -= 0.01; return Array.from({ length: NX + 1 }, (_, i) => { const x = wide * (2 * i / NX - 1), y = over(x, z) || over(x * 0.98, z); return [x, (y || 1.12) - 0.009, z]; }); });
  add('shell', NX, NZ, (u, v) => rows[Math.min(NZ, Math.max(0, Math.round(v * NZ)))][Math.min(NX, Math.max(0, Math.round(u * NX)))], L.soft);
}

// ------------------------------------------------------------------ closing a hole

/** Takes all triangles of `mat` away that have a point where `inside` says so, and lays a flat lid on the hole, looking up: along its edge, whatever shape that has. */
function flat(bin, mat, inside) {
  const gone = [], edges = new Map(); for (let i = bin.length - 1; i >= 0; i--) if (bin[i].mat === mat && bin[i].v.some(inside)) { gone.push(bin[i]); bin.splice(i, 1); }
  for (const t of gone) for (let k = 0; k < 3; k++) { const a = key(t.v[k]), b = key(t.v[(k + 1) % 3]); if (edges.has(`${b} ${a}`)) edges.delete(`${b} ${a}`); else edges.set(`${a} ${b}`, [t.v[k], t.n[k], b]); }
  // The sides that are left, one after the other: the longest way round is the edge of the hole.
  const from = new Map(); for (const [k, e] of edges) from.set(k.split(' ')[0], e);
  let best = []; while (from.size) { const loop = []; let k = from.keys().next().value; while (from.has(k)) { const e = from.get(k); from.delete(k); loop.push(e); k = e[2]; } if (loop.length > best.length) best = loop; }
  const up = best.map((e) => (e[1][1] > 0.6 ? e[1] : [0, 1, 0])), line = best.map((e) => new THREE.Vector2(e[0][0], -e[0][2]));
  for (const f of THREE.ShapeUtils.triangulateShape(line, [])) { const [a, b, c] = f, turn = (line[b].x - line[a].x) * (line[c].y - line[a].y) - (line[b].y - line[a].y) * (line[c].x - line[a].x) < 0, q = turn ? [a, c, b] : f; bin.push({ v: q.map((i) => best[i][0]), n: q.map((i) => up[i]), mat }); }
}

const key = (p) => `${Math.round(p[0] * 5000)},${Math.round(p[1] * 5000)},${Math.round(p[2] * 5000)}`;
/** Closes the holes of the skin whose edge lies where `inside` says so with sheets, seen from `way`. Where a gap between two panels runs through one, each half gets its own. */
function lid(bin, inside, way, mat = MAT.black) {
  const open = new Map();
  for (const t of bin) if ((t.mat === MAT.paint || t.mat === MAT.black) && t.v.some(inside)) for (let k = 0; k < 3; k++) { const a = key(t.v[k]), b = key(t.v[(k + 1) % 3]); if (open.has(`${b} ${a}`)) open.delete(`${b} ${a}`); else open.set(`${a} ${b}`, [t.v[k], t.v[(k + 1) % 3], b]); }
  // (Seen from the hole its edge runs the other way round.)
  const from = new Map(), ends = new Set(); for (const [k, e] of open) if (inside(e[0]) && inside(e[1])) { from.set(k.split(' ')[0], e); ends.add(e[2]); }
  for (const first of [...from.keys()].sort((a, b) => ends.has(a) - ends.has(b))) {
    const loop = []; let k = first, last = null; while (from.has(k)) { last = from.get(k); from.delete(k); loop.push(last[0]); k = last[2]; } if (last && k !== first) loop.push(last[1]); if (loop.length < 3) continue;
    const flat = loop.map((p) => (way[1] ? new THREE.Vector2(p[0], -p[2]) : new THREE.Vector2(-p[2] * way[0], p[1])));
    const n = [0, 0, 0]; loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length]; for (let j = 0; j < 3; j++) n[j] += (p[(j + 1) % 3] - q[(j + 1) % 3]) * (p[(j + 2) % 3] + q[(j + 2) % 3]); }); const turn = Math.sign(n[0] * way[0] + n[1] * way[1] + n[2] * way[2]) / Math.hypot(...n), up = n.map((v) => v * turn);
    for (const f of THREE.ShapeUtils.triangulateShape(flat, [])) { const [a, b, c] = f, q = (flat[b].x - flat[a].x) * (flat[c].y - flat[a].y) - (flat[b].y - flat[a].y) * (flat[c].x - flat[a].x) < 0 ? [a, c, b] : f; bin.push({ v: q.map((i) => loop[i]), n: q.map(() => up), mat }); }
  }
}
/**
 * Takes all triangles of `mat` away that have a point where `inside` says so, and closes the hole with a sheet that goes on
 * smoothly from its edge. The sheet faces +Z or -Z; it follows a bent surface laid through what is round the hole.
 */
function close(bin, mat, inside, face = 1) {
  const gone = [], edges = new Map(), normals = new Map(), near = [];
  for (let i = bin.length - 1; i >= 0; i--) if (bin[i].mat === mat && bin[i].v.some(inside)) { gone.push(bin[i]); bin.splice(i, 1); }
  // The edge: the sides that only one of the triangles left has, and that were not an edge before.
  const mine = new Set(gone.flatMap((t) => t.v.map(key)));
  for (const t of bin) if (t.mat === mat) for (let k = 0; k < 3; k++) { const a = key(t.v[k]), b = key(t.v[(k + 1) % 3]); if (mine.has(a) && !normals.has(a) && t.n[k][2] * face > 0.3) normals.set(a, [t.v[k], t.n[k]]); if (mine.has(a) && mine.has(b)) edges.set(a < b ? `${a} ${b}` : `${b} ${a}`, 1); }
  const loop = [...normals.values()], mid = [0, 1, 2].map((k) => loop.reduce((s, q) => s + q[0][k], 0) / loop.length);
  loop.sort((a, b) => Math.atan2(a[0][1] - mid[1], a[0][0] - mid[0]) - Math.atan2(b[0][1] - mid[1], b[0][0] - mid[0]));
  const far = Math.max(...loop.map((q) => Math.hypot(q[0][0] - mid[0], q[0][1] - mid[1])));
  for (const t of bin) if (t.mat === mat) t.v.forEach((p, k) => { if (Math.hypot(p[0] - mid[0], p[1] - mid[1]) < far * 1.7 && t.n[k][2] * face > 0.3 && Math.abs(p[2] - mid[2]) < far) near.push(p); });
  // z = a + bx + cy + dx² + ey² + fxy, by least squares.
  const row = (p) => { const x = (p[0] - mid[0]) / far, y = (p[1] - mid[1]) / far; return [1, x, y, x * x, y * y, x * y]; }, A = Array.from({ length: 6 }, () => new Array(7).fill(0));
  for (const p of near) { const r = row(p); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) A[i][j] += r[i] * r[j]; A[i][6] += r[i] * p[2]; } }
  for (let i = 0; i < 6; i++) { let k = i; for (let j = i; j < 6; j++) if (Math.abs(A[j][i]) > Math.abs(A[k][i])) k = j; [A[i], A[k]] = [A[k], A[i]]; for (let j = 0; j < 6; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let l = i; l < 7; l++) A[j][l] -= f * A[i][l]; } }
  const w = A.map((r, i) => r[6] / r[i]), fit = (p) => row(p).reduce((s, v, i) => s + v * w[i], 0), RINGS = 4;
  const slope = (p) => { const x = (p[0] - mid[0]) / far, y = (p[1] - mid[1]) / far, n = [-(w[1] + 2 * w[3] * x + w[5] * y) / far, -(w[2] + 2 * w[4] * y + w[5] * x) / far, 1], l = Math.hypot(...n) * face; return n.map((v) => v / l); };
  const at = (i, k) => { const [p, n] = loop[i % loop.length], t = 1 - k / RINGS, q = [mid[0] + (p[0] - mid[0]) * t, mid[1] + (p[1] - mid[1]) * t, 0], s = slope(q), m = n.map((v, j) => v * t * t + s[j] * (1 - t * t)), l = Math.hypot(...m); q[2] = fit(q) + (p[2] - fit(p)) * t * t; return [k === 0 ? p : q, k === 0 ? n : m.map((v) => v / l)]; };
  const put = (...c) => { if (face < 0) c.reverse(); bin.push({ v: c.map((q) => q[0]), n: c.map((q) => q[1]), mat }); };
  for (let i = 0; i < loop.length; i++) for (let k = 0; k < RINGS; k++) { const a = at(i, k), b = at(i + 1, k), c = at(i + 1, k + 1), d = at(i, k + 1); put(a, b, d); if (k < RINGS - 1) put(b, c, d); }
}

// ------------------------------------------------------------------ what nobody sees

/** Directions spread evenly over the sphere, from straight up down to y = `low`. */
const around = (n, low) => Array.from({ length: n }, (_, i) => { const y = 1 - (i + 0.5) / n * (1 - low), r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });
/**
 * Counts from how many sides the triangles of `list` are seen: from far away (`dirs`) or from a place (`eyes`) past all of `list` and `others`:
 * they win a point of the picture, or lie less than `slack` behind what does (for those smaller than a point).
 */
function seen(list, others, dirs, eyes, slack = 0.0025) {
  const all = [...list, ...others], out = new Uint8Array(list.length), P = new Float64Array(all.length * 9); all.forEach((t, i) => t.v.forEach((p, k) => P.set(p, i * 9 + k * 3)));
  const Q = new Float64Array(P.length), ok = new Uint8Array(all.length);
  const picture = (res, back) => {
    const depth = new Float64Array(res * res).fill(-1e9), id = new Int32Array(res * res).fill(-1);
    for (let t = 0; t < all.length; t++) {
      if (!ok[t]) continue; const o = t * 9, ax = Q[o], ay = Q[o + 1], bx = Q[o + 3] - ax, by = Q[o + 4] - ay, cx = Q[o + 6] - ax, cy = Q[o + 7] - ay, area = bx * cy - by * cx; if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(ax + Math.min(0, bx, cx))), x1 = Math.min(res - 1, Math.ceil(ax + Math.max(0, bx, cx))), y0 = Math.max(0, Math.floor(ay + Math.min(0, by, cy))), y1 = Math.min(res - 1, Math.ceil(ay + Math.max(0, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const gx = x + 0.5 - ax, gy = y + 0.5 - ay, u = (gx * cy - gy * cx) / area, v = (bx * gy - by * gx) / area; if (u < 0 || v < 0 || u + v > 1) continue; const z = Q[o + 2] + u * (Q[o + 5] - Q[o + 2]) + v * (Q[o + 8] - Q[o + 2]), k = y * res + x; if (z > depth[k]) { depth[k] = z; id[k] = t; } }
    }
    const hit = new Uint8Array(list.length); for (let k = 0; k < id.length; k++) if (id[k] >= 0 && id[k] < list.length) hit[id[k]] = 1;
    for (let t = 0; t < list.length; t++) { if (hit[t] || !ok[t]) continue; const o = t * 9; for (let s = 0; s < 4 && !hit[t]; s++) { const w = s === 0 ? [1 / 3, 1 / 3, 1 / 3] : [0, 1, 2].map((k) => (k === s - 1 ? 0.8 : 0.1)), x = Math.floor(w[0] * Q[o] + w[1] * Q[o + 3] + w[2] * Q[o + 6]), y = Math.floor(w[0] * Q[o + 1] + w[1] * Q[o + 4] + w[2] * Q[o + 7]); if (x < 0 || y < 0 || x >= res || y >= res) continue; if (back(w[0] * Q[o + 2] + w[1] * Q[o + 5] + w[2] * Q[o + 8], depth[y * res + x])) hit[t] = 1; } }
    for (let t = 0; t < list.length; t++) if (hit[t]) out[t]++;
  };
  for (const d of dirs) {
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...u), res = 1000, px = res / 5.2; u = u.map((x) => x / l); const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1] - 0.65, z = P[i + 2]; Q[i] = (x * u[0] + y * u[1] + z * u[2] + 2.6) * px; Q[i + 1] = (x * v[0] + y * v[1] + z * v[2] + 2.6) * px; Q[i + 2] = x * d[0] + y * d[1] + z * d[2]; }
    ok.fill(1); picture(res, (z, top) => z + slack >= top);
  }
  for (const e of eyes) for (const [f, u, v] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]]) {
    const res = 800, half = res / 2; ok.fill(1);
    for (let i = 0; i < P.length; i += 3) { const x = P[i] - e[0], y = P[i + 1] - e[1], z = P[i + 2] - e[2], far = x * f[0] + y * f[1] + z * f[2]; if (far < 0.03) { ok[Math.floor(i / 9)] = 0; continue; } Q[i] = ((x * u[0] + y * u[1] + z * u[2]) / far + 1) * half; Q[i + 1] = ((x * v[0] + y * v[1] + z * v[2]) / far + 1) * half; Q[i + 2] = 1 / far; }
    picture(res, (z, top) => 1 / z - slack <= 1 / Math.max(top, 1e-6));
  }
  return out;
}
/** Marks the neighbours of what is marked, too: the head moves a little. */
function next(list, marked) { const at = new Set(); list.forEach((t, i) => { if (marked[i]) t.v.forEach((p) => at.add(key(p))); }); list.forEach((t, i) => { if (t.v.some((p) => at.has(key(p)))) marked[i] = 1; }); }
/** `list` with about `share` of its triangles, no point more than `error` metres off; materials and sharp edges stay as they are. */
function simpler(list, share, error) {
  if (list.length < 50) return list;
  const m = weld(list), [index] = MeshoptSimplifier.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [0.4, 0.4, 0.4], null, Math.floor(m.i.length * share / 3) * 3, error, ['Prune', 'ErrorAbsolute']), out = [];
  const of = (l, i) => [l[i * 3], l[i * 3 + 1], l[i * 3 + 2]];
  for (let t = 0; t < index.length; t += 3) { const k = [index[t], index[t + 1], index[t + 2]]; out.push({ v: k.map((i) => of(m.p, i)), n: k.map((i) => of(m.n, i)), mat: m.mat[k[0]] }); }
  return out;
}
/**
 * One normal for all corners of a material that meet in a point and face nearly the same way (within `cos`). The model has
 * thousands of points whose corners differ by a hair: each would count as a sharp edge, and those are not made simpler.
 */
function smooth(list, cos = 0.9) {
  const at = new Map(); for (const t of list) t.v.forEach((p, k) => { const a = `${key(p)} ${t.mat}`; let l = at.get(a); if (!l) at.set(a, (l = [])); l.push([t, k]); });
  for (const l of at.values()) { const sums = []; for (const [t, k] of l) { const n = t.n[k]; let s = sums.find((q) => { const d = Math.hypot(...q.n) * Math.hypot(...n) || 1; return (q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2]) / d > cos; }); if (!s) sums.push((s = { n: [0, 0, 0], of: [] })); for (let j = 0; j < 3; j++) s.n[j] += n[j]; s.of.push([t, k]); } for (const s of sums) { const d = Math.hypot(...s.n) || 1, n = s.n.map((v) => v / d); for (const [t, k] of s.of) t.n[k] = n; } }
}

/** The pieces of a list that hang together by their points. */
function connected(list) {
  const id = new Map(), up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, one = (p) => { const k = key(p); let a = id.get(k); if (a === undefined) { id.set(k, (a = up.length)); up.push(a); } return a; };
  const of = list.map((t) => { const [a, b, c] = t.v.map(one); up[root(b)] = root(a); up[root(c)] = root(a); return a; }), out = new Map();
  list.forEach((t, i) => { const r = root(of[i]); let l = out.get(r); if (!l) out.set(r, (l = [])); l.push(t); }); return [...out.values()];
}
const extent = (l) => { let most = 0; for (let k = 0; k < 3; k++) { let lo = 9, hi = -9; for (const t of l) for (const p of t.v) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); } most = Math.max(most, hi - lo); } return most; };
/** Each piece with `share` of its triangles, as near to its shape as that goes. `cos`: edges less sharp than this are rounded first. */
function crude(list, share, cos, least = 14, soft = 0.004) {
  const out = [];
  for (const l of connected(list)) {
    const count = Math.max(least, Math.round(l.length * share)); if (l.length <= count) { out.push(...l); continue; }
    smooth(l, cos); const m = weld(l); if (m.i.length <= count * 3) { out.push(...l); continue; }
    const [index] = MeshoptSimplifier.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [soft, soft, soft], null, count * 3, extent(l) * 0.6, ['ErrorAbsolute', 'Permissive']), of = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
    for (let t = 0; t < index.length; t += 3) { const k = [index[t], index[t + 1], index[t + 2]]; out.push({ v: k.map((i) => of(m.p, i)), n: k.map((i) => of(m.n, i)), mat: m.mat[k[0]] }); }
  }
  return out;
}
/**
 * Where a big face meets the narrow rim of a gap, the rim takes the normal of the face: nobody sees the difference, and there is no
 * sharp edge left that every level would have to keep. `more`: so many times bigger the face has to be.
 */
function calm(list, more) {
  const at = new Map(), area = (t) => { const [x, y] = [1, 2].map((k) => t.v[k].map((v, j) => v - t.v[0][j])); return Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]); };
  for (const t of list) { const a = area(t); t.v.forEach((p, k) => { const c = `${key(p)} ${t.mat}`, n = t.n[k]; let l = at.get(c); if (!l) at.set(c, (l = [])); let s = l.find((q) => q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2] > 0.995); if (!s) l.push((s = { n, area: 0, of: [] })); s.area += a; s.of.push([t, k]); }); }
  for (const l of at.values()) { if (l.length < 2) continue; const all = l.reduce((s, q) => s + q.area, 0), top = l.reduce((a, b) => (b.area > a.area ? b : a)); if (top.area > (all - top.area) * more) for (const s of l) for (const [t, k] of s.of) t.n[k] = top.n; }
}
/** Leaves out what cannot be seen from anywhere (most of the model), and makes simple what is only seen from below or from the back seats. */
function hidden(bins) {
  // Wheels fill their arches: what is behind them is not seen.
  const shown = new Set(), discs = []; for (const [x, y, z] of WHEELS) for (const s of [1, -1]) for (const at of [x - 0.14, x + 0.12]) for (let i = 0; i < 20; i++) { const p = (k) => [s * at, y + 0.325 * Math.sin(k * Math.PI / 10), z + 0.325 * Math.cos(k * Math.PI / 10)]; discs.push({ v: [[s * at, y, z], p(i), p(i + 1)] }); }
  const inside = [...bins.cabin, ...bins.shell, ...bins.steering], top = seen(bins.body, [...inside, ...discs], around(64, -0.12), []), below = seen(bins.body, [...inside, ...discs], around(36, -1).filter((d) => d[1] < -0.12), []);
  const eyes = [[0.3, 1.02, -0.16], [0.3, 1.05, -0.17], [0.26, 1.01, -0.14], [0.34, 1.03, -0.18], [0.3, 0.98, -0.2], [0.3, 1.06, -0.25], [-0.3, 1.03, -0.16], [-0.28, 1.0, -0.2]], others = [[0, 1, -0.4], [0.1, 1.04, -0.82], [-0.1, 1.04, -0.82], [0.3, 1.01, -0.82], [-0.3, 1.01, -0.82]], body = bins.body.filter((_, i) => top[i] || below[i]);
  // (What only shows from three directions or fewer is the bottom of a gap: the dark skin under the paint is there anyway.)
  const said = { body: [bins.body.length], cabin: [bins.cabin.length], shell: [bins.shell.length], steering: [bins.steering.length] };
  for (const part of ['cabin', 'shell']) {
    const rest = [...body, ...(part === 'cabin' ? bins.shell : bins.cabin)], front = seen(bins[part], [...rest, ...bins.steering], [], eyes, 0.003), back = seen(bins[part], [...rest, ...bins.steering], [], others, 0.003), out = seen(bins[part], rest, around(26, 0), [], 0.003);
    next(bins[part], front);
    const first = bins[part].filter((_, i) => front[i]), second = bins[part].filter((_, i) => !front[i] && (back[i] || out[i])); said[part].push(first.length, second.length);
    bins[part] = [...first, ...simpler(second, 0.3, 0.006)];
  }
  const wheel = seen(bins.steering, [], around(60, -0.6).filter((d) => d[2] < 0.35), [], 0.002); bins.steering = bins.steering.filter((_, i) => wheel[i]); said.steering.push(bins.steering.length);
  const loose = [], first = [], under = []; bins.body.forEach((t, i) => { if (t.mat === L.satin) { if (top[i] || below[i]) shown.add(t); loose.push(t); } else if (top[i] > 3) first.push(t); else if (below[i] > 2) under.push(t); });
  // Black plastic and arms go as whole pieces: torn ones can not be made simple.
  const above = [...first, ...connected(loose).filter((l) => l.filter((t) => shown.has(t)).length > l.length * 0.12).flat()]; said.body.push(above.length, under.length);
  bins.body = [...above, ...simpler(under, 0.15, 0.03)];
  // From inside one sees the window frames and the inner half of the door mirrors, but the game leaves
  // most of the body out for the driver (playerModels.ts, hood): the cabin has them too, what is overhead the roof.
  const mid = (t, k) => Math.abs(t.v[0][k] + t.v[1][k] + t.v[2][k]) / 3, mirror = (t) => t.mat === MAT.black && mid(t, 0) > 0.77 && mid(t, 0) < 0.948 && t.v.every((p) => p[1] > 0.72 && p[1] < 0.93 && p[2] > 0.26 && p[2] < 0.55);
  const frames = bins.body.filter((t) => t.mat !== MAT.lens && t.mat !== L.satin && t.v.some((p) => p[2] < 0.5 && p[2] > -1.1 && p[1] > 0.8 && Math.abs(p[0]) < 0.79)), near = seen(frames, [...bins.cabin, ...bins.shell], [], eyes, 0.002), kept = frames.filter((_, i) => near[i]);
  bins.shell.push(...simpler(kept.filter((t) => mid(t, 1) > 0.95), 0.5, 0.001)); bins.cabin.push(...simpler(kept.filter((t) => mid(t, 1) <= 0.95), 0.5, 0.001), ...crude(bins.body.filter(mirror), 0.4, 0.6)); said.cabin.push(bins.cabin.length); said.shell.push(bins.shell.length);
  console.log('seen', JSON.stringify(said));
}
