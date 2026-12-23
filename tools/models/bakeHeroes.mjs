// Turns detailed car models into the game's: src/render/models/heroData.ts. Run it as
//   node tools/models/bakeHeroes.mjs <folder with the .glb files> <path of meshoptimizer/index.js>
// The .glb files are not in this repository (40 MB): assets-src/cars/SOURCE.md says where they come from.
//
// For every car: fitted to the size and the axles physics uses, every surface sorted into one of the materials the
// paint shader knows (heroCars.ts), simplified to several levels of detail, and shaded: how much sky each point sees,
// counted from 72 directions. Then the wheels, a seat and the steering wheel, for all cars.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readGlb } from './glb.mjs';

const [dir, meshopt, only] = process.argv.slice(2); // only: names of cars to make anew, the others stay as they are in the files
const wanted = (name) => !only || only.split(',').includes(name);
const { MeshoptSimplifier: M } = await import(pathToFileURL(meshopt).href);
await M.ready;

/** The numbers of heroCars.ts. */
const MAT = { paint: 0, accent: 1, trim: 2, black: 3, chrome: 4, glass: 5, lens: 6, head: 7, tail: 8, rubber: 9, rim: 10, darkRim: 11, disc: 12, caliper: 13, leather: 14, colour: 15, amber: 16, plate: 17, tread: 18, screen: 19, led: 20 };
const isGlass = (m) => m === MAT.glass || m === MAT.screen;
const LENGTH = 4.4, AXLE = 1.36;

/** In front of or beside a wheel, further out than `x`: covers in the arches of the models. */
const nearWheel = (c, x) => Math.abs(c[0]) > x && Math.min(Math.abs(c[2] - AXLE), Math.abs(c[2] + AXLE)) < 0.5;
/** What each part is made of; `null`: left out. `c`: middle of the triangle in the game's place and size, `n`: its normal. */
const CARS = {
  sports: {
    // The body of one supercar with what another does better: door mirrors, and louvres over the engine.
    rear({ piece, both, text, plate, detail }) {
      plate(0.7, 'KIN 303', true); text('KINDRIVE', 0, 0.845, 0.0095, MAT.chrome, 0.012);
      void piece; void both; void detail;
    },
    // `from`: the box (in metres of that car) the pieces lie in; `to`: where they go.
    extra: {
      file: '0a20e49a', at: ([x, y, z]) => [x * 37.3 - 3.81, y * 37.3 + 13.2, -z * 37.3], parts: [
        { from: [[0.7, 0.66, 0.5], [0.95, 0.82, 0.75]], mat: MAT.black, both: true, to: ([x, y, z]) => [(x - 0.75) * 1.35 + 0.8, (y - 0.67) * 1.35 + 0.845, (z - 0.65) * 1.35 + 0.62] },
      ],
    },
    /** Over the engine: slats, and a lid under the gaps round its cover. `top(x, z)`: the body's highest point there. */
    deck({ top, sheet }) {
      sheet(12, 30, (u, v) => { const z = -0.55 - 1.38 * v, x = (u * 2 - 1) * (0.5 - 0.3 * v); return [x, top(x, z) - 0.03, z]; }, MAT.black);
      for (let k = 0; k < 6; k++) {
        const z = -0.98 - 0.135 * k, half = 0.262 - 0.024 * k, up = (x) => 0.03 * Math.sqrt(Math.max(0, 1 - (x / half) ** 4)), at = (x, back) => top(x, z - back) + 0.004;
        sheet(10, 1, (u, v) => { const x = (u * 2 - 1) * half, back = 0.1 * v; return [x, at(x, back) + up(x) * v, z - back]; }, MAT.trim); // up toward the back
        sheet(10, 1, (u, v) => { const x = (u * 2 - 1) * half; return [x, at(x, 0.1) + up(x) * (1 - v) - 0.004 * v, z - 0.1 - 0.004 * v]; }, MAT.trim); // and down behind
      }
    },
    // Two more sit behind: the roof falls off later than on the real one.
    raise: ([, y, z]) => { const s = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }; return 0.055 * s(y, 0.9, 1.04) * s(z, -0.15, -0.8) * (1 - s(z, -1.0, -1.8)); },
    file: '9fa46080', inside: true, shell: (q, c) => /MainBody_10/.test(q.path) && /Roof/.test(q.material) && c[1] > 0.72 && c[2] > -1.35, width: 1.94, bodyHalf: 0.991, roof: 1.23, top: 1.047, axles: [-1.493, 1.313], ends: [-2.346, 2.371],
    of(q, c, n) {
      const m = q.material, o = q.path;
      if (/Interior|_chairs|Cube0|Torus0|DoorInside|UZBFlag|Logo|Name.001|Tire|Rims|RimP|RimB|Brake|Camera|TopSensorCap|ChargeCapLight|HeadlightsGlass|WindscreenWashers/.test(o + ' ' + m)) return null;
      if (m === 'WindowsGlass') return /HeadlightsWhite/.test(o) || c[2] < -0.75 ? MAT.black : n[2] > 0.13 && Math.abs(n[0]) < 0.8 && c[2] > 0.3 ? MAT.screen : MAT.glass;
      if (m === 'HeadlightsWhite') return Math.abs(c[0]) < 0.1 ? MAT.trim : MAT.head;
      if (/^RearLight[13s]/.test(m)) return MAT.led;
      if (m === 'RearLight5') return MAT.tail;
      if (m === 'CarBodyDarkBlue') return MAT.paint;
      if (m === 'BlackMetallic') return MAT.accent;
      return m === 'BlackTemperedGlassRoof' || m === 'BluLineLight' ? MAT.black : MAT.trim;
    },
  },
  sedan: {
    tail: { lo: [0.5, 0.7, -2.2], hi: [0.82, 0.8, -2.14] },
    rear({ piece, both, text, plate, detail }) {
      piece(0.9, -0.9, 0.09, (x) => 0.33 + 0.1 * Math.min(1, Math.max(0, (Math.abs(x) - 0.42) / 0.2)), MAT.trim, 0.004, 40, 8, 0.75); // the lower bumper, as a diffuser
      if (detail < 2) for (const x of [-0.3, -0.1, 0.1, 0.3]) piece(x + 0.009, x - 0.009, 0.11, 0.27, MAT.black, 0.02, 1, 5, 0.6);
      piece(0.86, -0.86, 0.685, 0.815, MAT.black, 0.005, 44, 5); // lamps: one dark band with a line of light through it
      piece(0.83, -0.83, 0.744, 0.757, MAT.led, 0.009, 44, 1);
      for (let k = 0; k < 3; k++) both(0.82 - k * 0.095, 0.755 - k * 0.095, 0.7, 0.8, MAT.led, 0.0095, 3, 3);
      both(0.86, 0.74, 0.35, 0.372, MAT.tail, 0.008, 4, 1);
      if (detail < 2) { both(0.745, 0.735, 0.47, 0.685, MAT.trim, 0.003, 1, 8); piece(0.745, -0.745, 0.462, 0.47, MAT.trim, 0.003, 30, 1); }
      plate(0.55, 'KIN 202'); text('KINDRIVE', 0, 0.662, 0.0085, MAT.chrome, 0.008);
    },
    file: '002', shell: (q, c) => q.material === 'plastic' && c[1] > 0.9 && Math.abs(c[0]) < 0.82 && c[2] > -1.75 && c[2] < 1.6, width: 1.9, bodyHalf: 1.0, roof: 1.29, axles: [-1.3825, 1.1675], ends: [-2.116, 2.099],
    of(q, c, n) {
      const m = q.material;
      if (m === 'rubber' || m === 'metal2') return Math.abs(c[0]) > 0.5 && Math.min(Math.abs(c[2] - AXLE), Math.abs(c[2] + AXLE)) < 0.6 ? null : MAT.trim;
      if (m === 'chrome' && Math.abs(c[0]) > 0.6 && Math.min(Math.abs(c[2] - AXLE), Math.abs(c[2] + AXLE)) < 0.35) return null;
      if (m === 'blocker') return c[1] > 0.78 || nearWheel(c, 0.62) ? null : MAT.trim;
      if (m === 'glass1') return n[2] > 0.13 && Math.abs(n[0]) < 0.8 && c[2] > 0.3 ? MAT.screen : MAT.glass;
      if (m === 'glass2') return MAT.lens;
      if (m === 'glass3' || m === 'taillights') return MAT.tail;
      if (m === 'chrome') return c[2] > 1.4 && c[1] > 0.5 ? MAT.head : MAT.chrome;
      if (m === 'metal1') return MAT.chrome;
      if (m === 'carpaint') return c[2] < -1.75 && c[1] < (Math.abs(c[0]) < 0.42 ? 0.3 : Math.abs(c[0]) > 0.62 ? 0.4 : 0.35) && Math.abs(c[0]) < 0.88 ? MAT.trim : MAT.paint;
      return MAT.black;
    },
  },
  hatchback: {
    rear({ piece, both, text, plate, detail }) {
      both(0.8, 0.36, 0.7, 0.81, MAT.black, 0.006, 14, 4); // lamps: a C of light in dark glass on each side
      both(0.775, 0.4, 0.787, 0.799, MAT.led, 0.01, 12, 1); both(0.775, 0.4, 0.711, 0.723, MAT.led, 0.01, 12, 1); both(0.775, 0.755, 0.711, 0.799, MAT.led, 0.0105, 1, 3);
      both(0.7, 0.47, 0.738, 0.772, MAT.tail, 0.01, 8, 1);
      both(0.8, 0.68, 0.36, 0.385, MAT.tail, 0.008, 4, 1);
      if (detail < 2) { both(0.71, 0.7, 0.42, 0.695, MAT.trim, 0.003, 1, 8); piece(0.71, -0.71, 0.412, 0.42, MAT.trim, 0.003, 30, 1); for (const x of [-0.21, 0, 0.21]) piece(x + 0.009, x - 0.009, 0.13, 0.24, MAT.black, 0.02, 1, 4, 0.6); }
      plate(0.545, 'KIN 101'); text('KINDRIVE', 0, 0.7, 0.01, MAT.chrome, 0.008);
    },
    file: '040', shell: (q, c, n) => (q.material === 'plasticShiny' && n[1] > 0.93 && c[2] < 0.45) || (/body_color/.test(q.material) && c[1] > 1.0 && Math.abs(c[0]) < 0.72 && c[2] > -1.35 && c[2] < 1.0), width: 1.86, bodyHalf: 0.92, roof: 1.33, belt: [0.985, 0.925], // the edge of the bonnet, in the file and in the game: the driver looks over it
    axles: [-3.3695, -0.9535], ends: [-4.115, -0.158],
    of(q, c, n) {
      const m = q.material;
      if (/rims|tireProtector|rubber|brakeCalipers|metal_1/.test(m)) return null;
      if (m === 'blockers') return c[1] > 0.95 || nearWheel(c, 0.7) ? null : MAT.trim;
      if (m === 'plasticShiny') return n[1] > 0.93 && c[2] < 0.45 ? MAT.black : n[2] > 0.13 && c[2] > 0 && Math.abs(n[0]) < 0.8 ? MAT.screen : MAT.glass;
      if (m === 'headlightCovers') return MAT.lens;
      if (m === 'Material.002') return MAT.tail;
      if (m === 'chrome_StopLight') return MAT.tail;
      if (m === 'chrome_turnlight') return MAT.amber;
      if (m === 'chrome') return c[2] > 1.5 && c[1] > 0.55 && Math.abs(c[0]) > 0.3 ? MAT.head : MAT.chrome;
      if (m === 'chrome.001') return null; // lettering
      if (m === 'plasticBlur') return MAT.trim;
      return MAT.paint;
    },
  },
};

/** Welded triangles: { p, n, mat, i }, points with the same place, normal and material once. */
function weld(tris) {
  const ids = new Map(), p = [], n = [], mat = [], i = [];
  for (const t of tris) {
    const at = t.v.map((q, k) => {
      const key = [...q.map((x) => Math.round(x * 5000)), ...t.n[k].map((x) => Math.round(x * 40)), t.mat].join();
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, (id = mat.length)); p.push(...q); n.push(...t.n[k]); mat.push(t.mat); }
      return id;
    });
    if (at[0] !== at[1] && at[1] !== at[2] && at[0] !== at[2]) i.push(...at);
  }
  return { p: Float32Array.from(p), n: Float32Array.from(n), mat, i: Uint32Array.from(i) };
}

/** The mesh with about `count` triangles; only the points that are left. `soft`: how much bending the normals counts. */
function simplify(m, count, soft = 0.5, error = 0.05) {
  let index = m.i;
  if (count * 3 < m.i.length) [index] = M.simplifyWithAttributes(m.i, m.p, 3, m.n, 3, [soft, soft, soft], null, count * 3, error, ['Prune', 'ErrorAbsolute']);
  if (index.length > count * 3.4) [index] = M.simplifyWithAttributes(index, m.p, 3, m.n, 3, [soft * 0.2, soft * 0.2, soft * 0.2], null, count * 3, 1, ['Prune', 'Permissive']);
  return compact({ ...m, i: index });
}
function compact(m) {
  const map = new Map(), out = { p: [], n: [], mat: [], ao: m.ao ? [] : undefined, i: [] };
  for (const k of m.i) {
    let id = map.get(k);
    if (id === undefined) { map.set(k, (id = out.mat.length)); out.p.push(m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]); out.n.push(m.n[k * 3], m.n[k * 3 + 1], m.n[k * 3 + 2]); out.mat.push(m.mat[k]); if (m.ao) out.ao.push(m.ao[k]); }
    out.i.push(id);
  }
  return { p: Float32Array.from(out.p), n: Float32Array.from(out.n), mat: out.mat, ao: out.ao, i: Uint32Array.from(out.i) };
}

/** Directions spread evenly over the sphere's upper part (down to a little below the horizon: light comes off the road too). */
const DIRS = Array.from({ length: 72 }, (_, i) => { const y = 1 - (i + 0.5) / 72 * 1.35, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });
const RES = 420;
/** How much of the sky each point of `m` sees past the triangles of `blockers` (0..1), as if lit evenly. */
function openness(m, blockers, dirs = DIRS) {
  const seen = new Float64Array(m.mat.length), whole = new Float64Array(m.mat.length);
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const b of [...blockers, m]) for (let i = 0; i < b.p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], b.p[i]); hi[i % 3] = Math.max(hi[i % 3], b.p[i]); }
  const mid = lo.map((x, k) => (x + hi[k]) / 2), radius = Math.hypot(...hi.map((x, k) => (x - lo[k]) / 2)), px = RES / (2 * radius);
  for (const d of dirs) {
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...u); u = u.map((x) => x / l);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const flat = (p, k) => { const x = p[k] - mid[0], y = p[k + 1] - mid[1], z = p[k + 2] - mid[2]; return [(x * u[0] + y * u[1] + z * u[2] + radius) * px, (x * v[0] + y * v[1] + z * v[2] + radius) * px, x * d[0] + y * d[1] + z * d[2]]; };
    const depth = new Float32Array(RES * RES).fill(-1e9);
    for (const b of blockers) for (let t = 0; t < b.i.length; t += 3) {
      const A = flat(b.p, b.i[t] * 3), B = flat(b.p, b.i[t + 1] * 3), C = flat(b.p, b.i[t + 2] * 3);
      const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(RES - 1, Math.ceil(Math.max(A[0], B[0], C[0]))), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(RES - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const cx = x + 0.5, cy = y + 0.5, w1 = ((cx - A[0]) * (C[1] - A[1]) - (cy - A[1]) * (C[0] - A[0])) / area, w2 = ((B[0] - A[0]) * (cy - A[1]) - (B[1] - A[1]) * (cx - A[0])) / area;
        if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
        const z = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]); if (z > depth[y * RES + x]) depth[y * RES + x] = z;
      }
    }
    const weight = dirs === DIRS && d[1] < 0.05 ? 0.35 : 1; // what comes off the road is darker
    for (let k = 0; k < m.mat.length; k++) {
      const c = m.n[k * 3] * d[0] + m.n[k * 3 + 1] * d[1] + m.n[k * 3 + 2] * d[2]; if (c <= 0) continue;
      const q = flat(m.p, k * 3), x = Math.min(RES - 1, Math.max(0, Math.floor(q[0]))), y = Math.min(RES - 1, Math.max(0, Math.floor(q[1])));
      whole[k] += c; if (q[2] + 0.03 >= depth[y * RES + x]) seen[k] += c * weight;
    }
  }
  return Array.from(seen, (s, k) => (whole[k] > 0 ? Math.min(1, (s / whole[k]) * 1.12) : 0.4));
}

const b64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
/** Places in tenths of a millimetre, normals in 1/127, material, sky seen in 1/255. */
function pack(m) {
  if (m.mat.length > 65535) throw new Error('too many points');
  return { p: b64(Int16Array.from(m.p, (x) => Math.round(x * 10000))), n: b64(Int8Array.from(m.n, (x) => Math.round(x * 127))), m: b64(Uint8Array.from(m.mat)), a: b64(Uint8Array.from(m.ao ?? m.mat.map(() => 1), (x) => Math.round(x * 255))), t: b64(Uint16Array.from(m.i)) };
}

const through = (x, from, to) => { let i = 0; while (i < from.length - 2 && x > from[i + 1]) i++; return to[i] + ((x - from[i]) * (to[i + 1] - to[i])) / (from[i + 1] - from[i]); };
const slope = (x, from, to) => { let i = 0; while (i < from.length - 2 && x > from[i + 1]) i++; return (to[i + 1] - to[i]) / (from[i + 1] - from[i]); };

/** Every triangle of a file through `place` (point and scales of the normal) and `of` (material). */
function triangles(parts, place, of) {
  const out = [];
  for (const q of parts) for (let t = 0; t < q.i.length; t += 3) {
    const v = [], n = [];
    for (let k = 0; k < 3; k++) { const o = q.i[t + k] * 3, [p, s] = place([q.p[o], q.p[o + 1], q.p[o + 2]]); v.push(p); const a = [q.n[o] / s[0], q.n[o + 1] / s[1], q.n[o + 2] / s[2]], l = Math.hypot(...a) || 1; n.push(a.map((x) => x / l)); }
    // The files are drawn from both sides, the game only from the front: turn what is wound against its normals.
    const a = v[1].map((x, k) => x - v[0][k]), b = v[2].map((x, k) => x - v[0][k]), f = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (n.reduce((s, m) => s + m[0] * f[0] + m[1] * f[1] + m[2] * f[2], 0) < 0) { v.reverse(); n.reverse(); }
    const mat = of(q, [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3), [0, 1, 2].map((k) => (n[0][k] + n[1][k] + n[2][k]) / 3));
    if (mat !== null) out.push({ v, n, mat });
  }
  return out;
}
/** Files whose surfaces look the wrong way (drawn from both sides there): every part turned so that most of it faces away from the middle of the car. */
function outward(parts) {
  for (const q of parts) {
    let sum = 0;
    for (let t = 0; t < q.i.length; t += 3) {
      const v = [0, 1, 2].map((k) => { const o = q.i[t + k] * 3; return [q.p[o], q.p[o + 1], q.p[o + 2]]; }), a = v[1].map((x, k) => x - v[0][k]), b = v[2].map((x, k) => x - v[0][k]), area = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
      const c = [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3), from = [c[0], c[1] - 0.5, c[2] - Math.min(1.2, Math.max(-1.2, c[2]))], o = q.i[t] * 3;
      sum += area * (q.n[o] * from[0] + q.n[o + 1] * from[1] + q.n[o + 2] * from[2]);
    }
    if (sum < 0) for (let i = 0; i < q.n.length; i++) q.n[i] = -q.n[i];
  }
  return parts;
}
const boxOf = (tris) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const q of t.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } return { lo, hi }; };

// ---- what the makers left out at the back: lamps, bumper, number plate, boot line. Each piece lies on the body as it is in that level of detail.
/** The rearmost surface over (x, y), every 4 mm. */
function rearMap(m) {
  const W = 520, H = 340, S = 250, z = new Float32Array(W * H).fill(9);
  for (let t = 0; t < m.i.length; t += 3) {
    const [A, B, C] = [0, 1, 2].map((k) => { const o = m.i[t + k] * 3; return [(m.p[o] + 1.04) * S, m.p[o + 1] * S, m.p[o + 2]]; }); if (A[2] > -0.9) continue;
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); y <= Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1]))); y++) for (let x = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); x <= Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0]))); x++) {
      const w1 = ((x - A[0]) * (C[1] - A[1]) - (y - A[1]) * (C[0] - A[0])) / area, w2 = ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) / area; if (w1 < -0.01 || w2 < -0.01 || w1 + w2 > 1.01) continue;
      const d = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]); if (d < z[y * W + x]) z[y * W + x] = d;
    }
  }
  return (x, y) => { const px = Math.min(W - 2, Math.max(0, (x + 1.04) * S)), py = Math.min(H - 2, Math.max(0, y * S)), i = Math.floor(px), j = Math.floor(py), a = px - i, b = py - j, q = [z[j * W + i], z[j * W + i + 1], z[(j + 1) * W + i], z[(j + 1) * W + i + 1]]; return q.some((v) => v > 8) ? (Math.min(...q) > 8 ? 9 : Math.min(...q)) : (q[0] * (1 - a) + q[1] * a) * (1 - b) + (q[2] * (1 - a) + q[3] * a) * b; };
}
const FONT = { K: '10001100101010011000101001001010001', I: '01110001000010000100001000010001110', N: '10001110011010110011100011000110001', D: '11110100011000110001100011000111110', R: '11110100011000111110101001001010001', V: '10001100011000110001010100101000100', E: '11111100001000011110100001000011111', 0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100110010001000011111', 3: '01110100010000100110000011000101110' };
function rearKit(level, detail, kit) {
  let at = rearMap(level); const add = { p: [], n: [], mat: [], ao: [], i: [] };
  /** A piece from x0 (left, +) to x1, between two heights that may change along x; mirrored to the other side if asked. */
  const piece = (x0, x1, low, high, mat, lift, nx, ny, ao = 1) => {
    const base = add.mat.length, lo = typeof low === 'function' ? low : () => low, hi = typeof high === 'function' ? high : () => high, cols = Math.max(1, Math.round(nx / [1, 1.6, 3.2][detail])), rows = Math.max(1, Math.round(ny / [1, 1.5, 3][detail]));
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const x = x0 + ((x1 - x0) * c) / cols, y0 = lo(x) + ((hi(x) - lo(x)) * r) / rows, y = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((k) => y0 + k * 0.008).find((y) => at(x, y) < -1) ?? y0, z = Math.min(at(x, y), 9), // (below its edge the body ends: from there up)
        e = 0.016, a = at(x + e, y), b = at(x - e, y), u = at(x, y + e), d = at(x, y - e), gx = a > 8 || b > 8 || Math.abs(a - b) > 0.06 ? 0 : (a - b) / (2 * e), gy = u > 8 || d > 8 || Math.abs(u - d) > 0.06 ? 0 : (u - d) / (2 * e), l = Math.hypot(gx, gy, 1);
      const n = [gx / l, gy / l, -1 / l]; add.p.push(x + n[0] * lift, y + n[1] * lift, z + n[2] * lift); add.n.push(...n); add.mat.push(mat); add.ao.push(ao);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const k = base + r * (cols + 1) + c, q = [k, k + 1, k + cols + 1, k + cols + 2], zs = q.map((v) => add.p[v * 3 + 2]); if (Math.max(...zs) - Math.min(...zs) > 0.12 || Math.max(...zs) > -1) continue; add.i.push(q[0], q[1], q[3], q[0], q[3], q[2]); }
  };
  const both = (x0, x1, ...rest) => { piece(x0, x1, ...rest); const [low, high, ...more] = rest, flip = (f) => (typeof f === 'function' ? (x) => f(-x) : f); piece(-x1, -x0, flip(low), flip(high), ...more); };
  const text = (word, x, y, size, mat, lift) => { if (detail > 1) return; size /= 1.6; const wide = [...word].reduce((s, c) => s + (c === ' ' ? 4 : c === 'I' ? 4 : 6), -1) * size; let cx = x + wide / 2; for (const c of word) { if (c === ' ') { cx -= 4 * size; continue; } const from = c === 'I' ? 1 : 0, to = c === 'I' ? 4 : 5, on = (r, k) => k >= from && k < to && FONT[c][r * 5 + k] === '1'; for (let r = 0; r < 7; r++) for (let k = from; k < to; k++) { if (!on(r, k) || on(r, k - 1)) continue; let e = k + 1; while (on(r, e)) e++; piece(cx - (k - from) * size, cx - (e - from) * size, y + (2.5 - r) * size * 1.25, y + (3.52 - r) * size * 1.25, mat, lift, 1, 1); } cx -= (to - from + 1) * size; } };
  const plate = (y, word, flat = false) => {
    const curved = at; if (flat) { const z = (h) => Math.min(...[-0.28, -0.2, -0.12, -0.06, 0, 0.06, 0.12, 0.2, 0.28].map((x) => curved(x, h))), low = z(y - 0.08), high = z(y + 0.08), line = (h) => low + ((high - low) * (h - y + 0.08)) / 0.16; let out = 0; for (let h = y - 0.08; h <= y + 0.08; h += 0.01) out = Math.min(out, z(h) - line(h)); at = (_x, h) => line(h) + out; }
    const off = detail > 1 ? 0.022 : 0; /* a coarse body would come through */ piece(0.3, -0.3, y - 0.085, y + 0.085, MAT.black, 0.004 + off, 8, 3, 0.7); piece(0.25, -0.25, y - 0.056, y + 0.056, MAT.plate, 0.008 + 1.6 * off, 6, 2); text(word, 0, y, 0.0165, MAT.trim, 0.011);  at = curved; };
  kit({ piece, both, text, plate, detail });
  const off = level.mat.length;
  return compact({ p: Float32Array.from([...level.p, ...add.p]), n: Float32Array.from([...level.n, ...add.n]), mat: [...level.mat, ...add.mat], ao: [...level.ao, ...add.ao], i: Uint32Array.from([...level.i, ...add.i.map((k) => k + off)]) });
}

/** The highest surface over (x, z), every centimetre. */
function topMap(tris) {
  const W = 220, L = 460, S = 100, y = new Float32Array(W * L).fill(-9);
  for (const { v } of tris) {
    const [A, B, C] = v.map((q) => [(q[0] + 1.1) * S, (q[2] + 2.3) * S, q[1]]), area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(area) < 1e-9) continue;
    for (let j = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); j <= Math.min(L - 1, Math.ceil(Math.max(A[1], B[1], C[1]))); j++) for (let i = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); i <= Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0]))); i++) {
      const w1 = ((i - A[0]) * (C[1] - A[1]) - (j - A[1]) * (C[0] - A[0])) / area, w2 = ((B[0] - A[0]) * (j - A[1]) - (B[1] - A[1]) * (i - A[0])) / area; if (w1 < -0.01 || w2 < -0.01 || w1 + w2 > 1.01) continue;
      const h = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]); if (h > y[j * W + i]) y[j * W + i] = h;
    }
  }
  // (Smoothed over 5 cm, and across the gaps between the panels.)
  return (x, z) => { let sum = 0, n = 0; const i = Math.round((x + 1.1) * S), j = Math.round((z + 2.3) * S); let best = -9; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) best = Math.max(best, y[(j + b) * W + i + a] ?? -9); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const h = y[(j + b) * W + i + a]; if (h > best - 0.05) { sum += h; n++; } } return n ? sum / n : 0; };
}

/** Pieces of another model: every one that hangs together and lies in the box `from`, put where `to` says. */
function pieces({ file, at, parts: wanted }) {
  const found = [];
  for (const q of readGlb(`${dir}/${file}.glb`)) {
    const v = Array.from({ length: q.p.length / 3 }, (_, i) => at([q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]])), ids = new Map(), up = [], of = v.map((c) => { const k = c.map((x) => Math.round(x * 2000)).join(); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); });
    const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, groups = new Map();
    for (let t = 0; t < q.i.length; t += 3) { up[root(of[q.i[t + 1]])] = root(of[q.i[t]]); up[root(of[q.i[t + 2]])] = root(of[q.i[t]]); }
    for (let t = 0; t < q.i.length; t += 3) { const r = root(of[q.i[t]]); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); }
    for (const { from: [lo, hi], to, mat, both } of wanted) for (const g of groups.values()) {
      if (!g.every((t) => [0, 1, 2].every((k) => v[q.i[t + k]].every((x, j) => x >= lo[j] && x <= hi[j])))) continue;
      for (const t of g) {
        const p = [0, 1, 2].map((k) => to(v[q.i[t + k]])), n = [0, 1, 2].map((k) => { const o = q.i[t + k] * 3; return [q.n[o], q.n[o + 1], -q.n[o + 2]]; }), a = p[1].map((x, k) => x - p[0][k]), b = p[2].map((x, k) => x - p[0][k]), f = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        if (n.reduce((s, m) => s + m[0] * f[0] + m[1] * f[1] + m[2] * f[2], 0) < 0) { p.reverse(); n.reverse(); }
        found.push({ v: p, n, mat });
        if (both) found.push({ v: p.map(([x, y, z]) => [-x, y, z]).reverse(), n: n.map(([x, y, z]) => [-x, y, z]).reverse(), mat });
      }
    }
  }
  return found;
}

const out = { cars: {}, wheels: {} }, say = (...a) => console.log(...a);
for (const [name, c] of Object.entries(CARS)) {
  if (!wanted(name)) continue;
  const parts = (c.inside ? outward : (x) => x)(readGlb(`${dir}/${c.file}.glb`)), top = c.top ?? Math.max(...parts.filter((q) => !/Tire|rubber/.test(q.material)).map((q) => q.p.reduce((a, x, i) => (i % 3 === 1 ? Math.max(a, x) : a), 0)));
  const from = [c.ends[0], ...c.axles, c.ends[1]], to = [-LENGTH / 2, -AXLE, AXLE, LENGTH / 2], kx = c.width / 2 / c.bodyHalf, yFrom = c.belt ? [0, c.belt[0], top] : [0, top], yTo = c.belt ? [0, c.belt[1], c.roof] : [0, c.roof];
  const place = (x, y, z) => { const p = [x * kx, through(y, yFrom, yTo), through(z, from, to)]; if (c.raise) p[1] += c.raise(p); return p; };
  const all = triangles(parts, ([x, y, z]) => [place(x, y, z), [kx, slope(y, yFrom, yTo), slope(z, from, to)]], c.of);
  if (c.deck) {
    const top = topMap(all);
    c.deck({ top, sheet: (nu, nv, at, m) => {
      const p = (i, k) => at(i / nu, k / nv), n = (i, k) => { const a = p(Math.min(nu, i + 1), k), b = p(Math.max(0, i - 1), k), c = p(i, Math.min(nv, k + 1)), d = p(i, Math.max(0, k - 1)), u = a.map((x, j) => x - b[j]), v = c.map((x, j) => x - d[j]), r = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...r) || 1; return r.map((x) => x / l); };
      for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) for (const q of [[[i, k], [i + 1, k], [i + 1, k + 1]], [[i, k], [i + 1, k + 1], [i, k + 1]]]) all.push({ v: q.map((x) => p(...x)), n: q.map((x) => n(...x)), mat: m });
    } });
  }
  if (c.extra) { const more = pieces(c.extra); say(name, 'gets', more.length, 'triangles from another car'); all.push(...more); }
  const body = weld(all.filter((t) => !isGlass(t.mat))), glass = weld(all.filter((t) => isGlass(t.mat)));
  // Pillars and roof apart, for the view from inside.
  const seen = triangles(parts, ([x, y, z]) => [place(x, y, z), [kx, slope(y, yFrom, yTo), slope(z, from, to)]], (q, p, n) => (c.shell(q, p, n) ? MAT.trim : null)), shell = simplify(weld(seen), 2200, 0.3, 0.01);
  const blocker = simplify(body, 14000);
  const levels = [24000, 9000, 2600, 480].map((n, k) => { const s = simplify(body, n, k < 2 ? 0.5 : 0.25, k < 2 ? 0.02 : 0.2); s.ao = openness(s, [blocker]); return rearKit(s, Math.min(k, 2), c.rear); });
  const panes = [2600, 1200, 420, 90].map((n) => simplify(glass, n, 0.6));
  const lamps = {}; for (const k of ['head', 'tail']) { const b = boxOf(all.filter((t) => (t.mat === MAT[k] || (k === 'tail' && t.mat === MAT.led)) && t.v[0][0] > 0.12)); lamps[k] = { lo: b.lo.map((x) => +x.toFixed(3)), hi: b.hi.map((x) => +x.toFixed(3)) }; }
  if (c.tail) lamps.tail = c.tail;
  out.cars[name] = { body: levels.map(pack), glass: panes.map(pack), shell: pack(shell), lamps };
  say(name, 'from', body.i.length / 3, 'triangles to', levels.map((l) => `${l.i.length / 3} (${l.mat.length} points)`).join(', '), 'glass', panes.map((l) => l.i.length / 3).join(', '), JSON.stringify(lamps));
}

// ---- wheels without their tyres (tyres.ts makes those): each around its own middle, outside toward +X, 1 = radius of the tyre, half its width 0.3.
// What turns (rim, bolts, disc) and what stands still (the caliper) are told apart by their material.
const WHEELS = {
  sports: { file: '9fa46080', side: [0.6, 1.1], z: [-1.9, -1.08], pick: (q) => /001_[0-6]$/.test(q.path), of: (q) => (q.material === 'Tire' ? MAT.rubber : /Rims\.?\d*_\d+$/.test(q.path) ? null /* its well: tyres.ts */ : q.material === 'TireBrake' ? MAT.disc : /Caliper/.test(q.material) ? MAT.caliper : /RimPentagon/.test(q.path) ? MAT.rim : /RimBolts/.test(q.path) ? MAT.chrome : MAT.darkRim) },
  sedan: { file: '002', side: [0.55, 1.2], z: [0.6, 1.75], cover: 0.8 / 0.912, /* one big cover: smaller, so that some tyre is left */ pick: (q) => /rubber|metal2|chrome/.test(q.material), of: (q) => (q.material === 'rubber' ? MAT.rubber : q.material === 'chrome' ? MAT.chrome : MAT.disc) },
  hatchback: { file: '040', side: [0.5, 1.0], z: [-1.42, -0.48], pick: (q) => /rims|tireProtector|rubber|brakeCalipers|metal_1/.test(q.material), of: (q) => (/tireProtector/.test(q.material) ? MAT.tread : /rubber/.test(q.material) ? MAT.rubber : /rims/.test(q.material) ? MAT.rim : /metal_1/.test(q.material) ? MAT.disc : MAT.caliper) },
};
/** Triangles for the rim, the disc and the caliper at each level of detail. */
const WHEEL_LEVELS = [[4200, 500, 600], [1400, 200, 180], [260, 50, 20], [60, 0, 0]];
/** A wheel turns: its shading must not know an up. Evenly from all around, but not from behind it. */
const WHEEL_DIRS = Array.from({ length: 110 }, (_, i) => { const x = 1 - (i + 0.5) / 110 * 1.25, r = Math.sqrt(1 - x * x), a = i * 2.399963; return [x, r * Math.cos(a), r * Math.sin(a)]; });
for (const [name, w] of Object.entries(WHEELS)) {
  if (!wanted(name) && !wanted('wheels')) continue;
  const parts = readGlb(`${dir}/${w.file}.glb`).filter(w.pick);
  let tris = triangles(parts, (p) => [p, [1, 1, 1]], (q, c) => (w.side && !(c[0] > w.side[0] && c[0] < w.side[1] && c[2] > w.z[0] && c[2] < w.z[1] && c[1] < 0.95) ? null : w.of(q)));
  const tyre = (t) => t.mat === MAT.rubber || t.mat === MAT.tread, b = boxOf(tris.filter(tyre)), mid = b.lo.map((x, k) => (x + b.hi[k]) / 2), r = (b.hi[2] - b.lo[2]) / 2, half = (b.hi[0] - b.lo[0]) / 2;
  tris = tris.map((t) => ({ mat: t.mat, v: t.v.map((q) => [(q[0] - mid[0]) / half * 0.3, (q[1] - mid[1]) / r, (q[2] - mid[2]) / r]), n: t.n })).filter((t) => t.v.every((q) => Math.hypot(q[1], q[2]) < 1.05 && Math.abs(q[0]) < 0.42));
  // Where the tyre sits on the rim, for tyres.ts.
  const far = (l) => Math.max(...l.map((t) => Math.max(...t.v.map((q) => Math.hypot(q[1], q[2]))))), inner = Math.min(...tris.filter(tyre).map((t) => Math.min(...t.v.map((q) => Math.hypot(q[1], q[2])))));
  const groups = [[], [], []]; for (const t of tris) if (!tyre(t)) groups[t.mat === MAT.caliper ? 2 : t.mat === MAT.disc && !w.cover ? 1 : 0].push(w.cover ? { ...t, v: t.v.map((q) => [q[0], q[1] * w.cover, q[2] * w.cover]) } : t);
  const block = simplify(weld(tris), 6000, 0.4), whole = groups.map((g) => (g.length ? weld(g) : null));
  const levels = WHEEL_LEVELS.map((counts, k) => {
    const all = { p: [], n: [], mat: [], i: [] };
    whole.forEach((m, g) => { if (!m || !counts[g]) return; const s = simplify(m, counts[g], k < 2 ? 0.4 : 0.15, k < 2 ? 0.02 : 0.3), off = all.mat.length; all.p.push(...s.p); all.n.push(...s.n); all.mat.push(...s.mat); all.i.push(...s.i.map((x) => x + off)); });
    const m = { p: Float32Array.from(all.p), n: Float32Array.from(all.n), mat: all.mat, i: Uint32Array.from(all.i) }; m.ao = openness(m, [block], WHEEL_DIRS).map((x) => 0.12 + 0.88 * x); return m;
  });
  out.wheels[name] = levels.map(pack);
  say('wheel', name, 'from', groups.map((g) => g.length).join('+'), 'to', levels.map((l) => l.i.length / 3).join(', '), 'tyre inside', inner.toFixed(3), 'rim', far(groups[0]).toFixed(3), 'across', boxOf(groups[0]).lo[0].toFixed(3), boxOf(groups[0]).hi[0].toFixed(3), 'width/radius', (half / r).toFixed(3));
}

// ---- a seat: hip point at the origin, facing +Z; and the steering wheel: middle of the rim at the origin, facing the driver (-Z), 1 = its radius.
{
  const parts = readGlb(`${dir}/seat.glb`), q = parts[0], colours = seatColours(`${dir}/seat.glb`);
  let tris = [];
  for (let t = 0; t < q.i.length; t += 3) { const k = [0, 1, 2].map((j) => q.i[t + j]), red = k.reduce((a, i) => a + colours[i], 0) / 3; tris.push({ v: k.map((i) => [q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]]), n: k.map((i) => [q.n[i * 3], q.n[i * 3 + 1], q.n[i * 3 + 2]]), mat: red > 0.5 ? MAT.colour : MAT.leather }); }
  const b = boxOf(tris); say('seat box', b);
  const turned = seatTurn(b);
  tris = tris.map((t) => ({ mat: t.mat, v: t.v.map(turned.point), n: t.n.map(turned.normal) }));
  const m = weld(tris), block = simplify(m, 6000), levels = [5200, 1500, 320].map((n) => { const s = simplify(m, n, 0.4, 0.02); s.ao = openness(s, [block]); return s; });
  out.seat = levels.map(pack); say('seat from', m.i.length / 3, 'to', levels.map((l) => l.i.length / 3).join(', '), boxOf(tris));
}
/** The seat model stands with its length along X or Z; the game's faces +Z and is 0.9 m high. */
function seatTurn(b) {
  const size = b.hi.map((x, k) => x - b.lo[k]), k = 0.9 / size[1], alongX = size[0] > size[2], mid = b.lo.map((x, j) => (x + b.hi[j]) / 2);
  const flip = process.env.SEAT_FLIP === '1' ? -1 : 1;
  const point = ([x, y, z]) => { const a = alongX ? (x - mid[0]) * flip : (z - mid[2]) * flip, s = alongX ? -(z - mid[2]) * flip : (x - mid[0]) * flip; return [s * k, (y - b.lo[1]) * k, a * k]; };
  const normal = ([x, y, z]) => (alongX ? [-z * flip, y, x * flip] : [x * flip, y, z * flip]);
  return { point, normal };
}
/** 1 where the vertex colour of the file is red (the padding), 0 where grey. */
function seatColours(file) {
  const c = readGlb(file)[0].c;
  return Array.from({ length: c.length / 4 }, (_, i) => (c[i * 4] > 1.3 * c[i * 4 + 1] ? 1 : 0));
}
{
  const parts = readGlb(`${dir}/wheel.glb`), of = (q) => (/Perforated/.test(q.material) ? MAT.leather : /Leather/.test(q.material) ? MAT.colour : /Alu/.test(q.material) ? MAT.chrome : /Symbols/.test(q.material) ? MAT.plate : /Buttons/.test(q.material) ? MAT.black : MAT.trim);
  // The rim's plane: the direction in which the leather of the rim is thinnest.
  const rim = parts.filter((q) => /Leather/.test(q.material)).flatMap((q) => Array.from({ length: q.p.length / 3 }, (_, i) => [q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]])), b = [0, 1, 2].map((k) => { const v = rim.map((q) => q[k]); return [Math.min(...v), Math.max(...v)]; }), mid = b.map(([lo, hi]) => (lo + hi) / 2);
  let best = [1e9, 0]; for (let a = 0; a < Math.PI; a += 0.002) { const d = rim.map((q) => (q[1] - mid[1]) * Math.sin(a) + (q[2] - mid[2]) * Math.cos(a)), w = Math.max(...d) - Math.min(...d); if (w < best[0]) best = [w, a]; }
  // Its column goes one way: away from the driver, the game's +Z.
  const column = parts.filter((q) => q.node === '_Plastic_0').flatMap((q) => Array.from({ length: q.p.length / 3 }, (_, i) => (q.p[i * 3 + 1] - mid[1]) * Math.sin(best[1]) + (q.p[i * 3 + 2] - mid[2]) * Math.cos(best[1]))), away = Math.sign(column.reduce((a, x) => a + x, 0)) || 1;
  const sn = Math.sin(best[1]) * away, cs = Math.cos(best[1]) * away, R = (b[0][1] - b[0][0]) / 2, turn = ([x, y, z]) => { const d = y * sn + z * cs, up = y * cs - z * sn; return [x * (away > 0 ? 1 : -1), up, d]; };
  const tris = triangles(parts, (p) => [p, [1, 1, 1]], (q) => of(q)).map((t, k) => ({ mat: t.mat, v: t.v.map((q) => turn(q.map((x, j) => (x - mid[j]) / R))), n: t.n.map(turn) }));
  const moves = [], stays = []; { let k = 0; for (const q of parts) for (let t = 0; t < q.i.length; t += 3) (q.node.startsWith('_') ? stays : moves).push(tris[k++]); }
  const m = weld(tris), block = simplify(m, 8000);
  out.steering = [moves, stays].map((l, k) => { const s = simplify(weld(l), k ? 900 : 5200, 0.4, 0.02); s.ao = openness(s, [block]).map((x) => 0.4 + 0.6 * x); return pack(s); });
  say('steering wheel: rim', R.toFixed(3), 'thickness', best[0].toFixed(3), 'tilt', (best[1] * 57.3).toFixed(0), 'turning', moves.length, 'standing', stays.length, boxOf(moves), boxOf(stays));
}
// Level 0 of bodies, glass and wheels is most of the data and only High draws it: in a file of its own, loaded after the menu.
if (only) {
  const old = (file, name) => JSON.parse(new RegExp(`export const ${name}: [^=]*= (.*);`).exec(readFileSync(new URL(`../../src/render/models/${file}.ts`, import.meta.url), 'utf8'))[1]);
  const cars = old('heroData', 'HERO_CARS'), wheels = old('heroData', 'HERO_WHEELS'), fine = old('heroFine', 'HERO_FINE');
  for (const id of Object.keys(CARS)) {
    out.cars[id] ??= { ...cars[id], body: [fine[id].body, ...cars[id].body.slice(1)], glass: [fine[id].glass, ...cars[id].glass.slice(1)] };
    out.wheels[id] ??= [fine[id].wheel, ...wheels[id].slice(1)];
  }
}
const ids = Object.keys(CARS), made = '// Made by tools/models/bakeHeroes.mjs: do not edit. Who made the models: assets-src/cars/SOURCE.md.\n', who = "Record<'hatchback' | 'sedan' | 'sports', ";
const fine = Object.fromEntries(ids.map((id) => [id, { body: out.cars[id].body[0], glass: out.cars[id].glass[0], wheel: out.wheels[id][0] }]));
const cars = Object.fromEntries(ids.map((id) => [id, { ...out.cars[id], body: [null, ...out.cars[id].body.slice(1)], glass: [null, ...out.cars[id].glass.slice(1)] }]));
const wheels = Object.fromEntries(ids.map((id) => [id, [null, ...out.wheels[id].slice(1)]]));
const text = `${made}// p: places in 1/10 mm, n: normals, m: material per point (heroCars.ts), a: how much sky it sees, t: triangles.\n// Level 0 of body, glass and wheels is null here: it is in heroFine.ts.\nexport interface PackedPart { p: string; n: string; m: string; a: string; t: string }\nexport interface HeroPack { body: (PackedPart | null)[]; glass: (PackedPart | null)[]; /** Pillars and roof. */ shell: PackedPart; lamps: Record<'head' | 'tail', { lo: number[]; hi: number[] }> }\nexport const HERO_CARS: ${who}HeroPack> = ${JSON.stringify(cars)};\nexport const HERO_WHEELS: ${who}(PackedPart | null)[]> = ${JSON.stringify(wheels)};\n/** The seat, in three levels of detail; the steering wheel: what turns, and the column with its levers. */\nexport const HERO_SEAT: PackedPart[] = ${JSON.stringify(out.seat)};\nexport const HERO_STEERING: PackedPart[] = ${JSON.stringify(out.steering)};\n`;
const textFine = `${made}// Level 0 of the players' cars, for High only.\nimport type { PackedPart } from './heroData';\nexport const HERO_FINE: ${who}{ body: PackedPart; glass: PackedPart; wheel: PackedPart }> = ${JSON.stringify(fine)};\n`;
for (const [name, t] of [['heroData.ts', text], ['heroFine.ts', textFine]]) {
  writeFileSync(new URL(`../../src/render/models/${name}`, import.meta.url), t);
  say(name, Math.round(t.length / 1024), 'KB');
}
