// The other traffic (P7C): van, truck, bus, off-roader and pickup, shaped here in code to go with the detailed cars. A body is
// a row of cross-sections from nose to tail, rounded over the roof, cut where doors, windows and pillars begin; then come
// the small things: grille, lamps, mirrors, handles, gaps between the doors, number plates. Built once at load, near and far.
// Cars face +Z, +X is their left, y = 0 the road, metres.
import * as THREE from 'three';
import { geometry, heroWheel, join, MAT, type HeroLamps } from './heroCars';

export type VehicleName = 'van' | 'truck' | 'bus' | 'suv' | 'pickup';
export interface Vehicle { mesh: THREE.BufferGeometry; lamps: HeroLamps }

/** One place along a body: roof (or bonnet) height, half width at the belt and at the roof, belt line, lower edge. */
interface Station { z: number; top: number; w: number; roof: number; belt: number; low: number }
type XY = readonly [number, number];
const ROWS = 9;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t, clamp = (x: number): number => Math.min(1, Math.max(0, x));

/** The left half of a cross-section from the lower edge up to the middle of the roof. */
function section(s: Station): XY[] {
  const belt = Math.min(s.belt, s.top - 0.07), glassTop = Math.max(belt + 0.01, s.top - 0.13), cabin = clamp((s.top - s.belt) / 0.5);
  return [
    [s.w * 0.955, s.low], [s.w, s.low + 0.1], [s.w * 1.004, mix(s.low, belt, 0.56)], [s.w * 0.985, belt], [mix(s.w * 0.96, s.roof + 0.05, cabin), glassTop],
    [mix(s.w * 0.93, s.roof, cabin), s.top - 0.06], [mix(s.w * 0.86, s.roof * 0.93, cabin), s.top - 0.015], [mix(s.w * 0.45, s.roof * 0.5, cabin), s.top + 0.012], [0, s.top + 0.018],
  ];
}

/** Triangles, each corner with a place; normals come at the end, smooth within a group where the bend is slight. */
export class Shape {
  private readonly p: number[] = []; private readonly mat: number[] = []; private readonly group: number[] = [];
  private groups = 0;
  constructor(readonly far: boolean) {}

  private tri(a: readonly number[], b: readonly number[], c: readonly number[], mat: number, group: number): void { this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); this.mat.push(mat); this.group.push(group); }
  /** A four-cornered face that looks toward `out`. */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], out: readonly number[], mat: number, group = -1): void {
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
    const turn = (uy * vz - uz * vy) * out[0] + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * out[2] < 0;
    if (turn) { this.tri(a, c, b, mat, group); this.tri(a, d, c, mat, group); } else { this.tri(a, b, c, mat, group); this.tri(a, c, d, mat, group); }
  }

  /** A body through the stations (front first). `mat`: of the cell behind station i (its middle at z) in row j; the ends by row. */
  loft(stations: readonly Station[], mat: (z: number, row: number, steep: number) => number, front: (row: number) => number, rear: (row: number) => number): void {
    const g = this.groups++, rows = stations.map(section), at = (i: number, j: number, s: number): number[] => [rows[i][j][0] * s, rows[i][j][1], stations[i].z];
    for (let i = 0; i + 1 < stations.length; i++) for (let j = 0; j + 1 < ROWS; j++) {
      const z = (stations[i].z + stations[i + 1].z) / 2, m = mat(z, j, Math.abs(rows[i + 1][8][1] - rows[i][8][1]) / Math.max(0.001, stations[i].z - stations[i + 1].z));
      for (const s of [1, -1]) this.quad(at(i, j, s), at(i, j + 1, s), at(i + 1, j + 1, s), at(i + 1, j, s), [j < 5 ? s : s * 0.2, j < 4 ? 0 : 1, stations[i].top < stations[i + 1].top ? 0.3 : -0.3], m, g);
    }
    for (const [i, out, m] of [[0, 1, front], [stations.length - 1, -1, rear]] as const) for (let j = 0; j + 1 < ROWS; j++) this.quad(at(i, j, 1), at(i, j + 1, 1), at(i, j + 1, -1), at(i, j, -1), [0, 0, out], m(j), this.groups);
    this.groups++;
  }

  /** A box, its edges broken by `edge`. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, mat: number, edge = 0): void {
    const X = w / 2, Y = h / 2, Z = d / 2, e = this.far ? 0 : Math.min(edge, X * 0.9, Y * 0.9, Z * 0.9), at = (sx: number, sy: number, sz: number, k: number): number[] => [x + sx * (k === 0 ? X : X - e), y + sy * (k === 1 ? Y : Y - e), z + sz * (k === 2 ? Z : Z - e)];
    for (const s of [1, -1]) {
      this.quad(at(s, 1, 1, 0), at(s, 1, -1, 0), at(s, -1, -1, 0), at(s, -1, 1, 0), [s, 0, 0], mat);
      this.quad(at(1, s, 1, 1), at(1, s, -1, 1), at(-1, s, -1, 1), at(-1, s, 1, 1), [0, s, 0], mat);
      this.quad(at(1, 1, s, 2), at(1, -1, s, 2), at(-1, -1, s, 2), at(-1, 1, s, 2), [0, 0, s], mat);
    }
    if (e <= 0) return;
    for (const s of [1, -1]) for (const t of [1, -1]) {
      this.quad(at(s, t, 1, 0), at(s, t, -1, 0), at(s, t, -1, 1), at(s, t, 1, 1), [s, t, 0], mat);
      this.quad(at(s, 1, t, 0), at(s, -1, t, 0), at(s, -1, t, 2), at(s, 1, t, 2), [s, 0, t], mat);
      this.quad(at(1, s, t, 1), at(-1, s, t, 1), at(-1, s, t, 2), at(1, s, t, 2), [0, s, t], mat);
      for (const u of [1, -1]) { const a = at(s, t, u, 0), b = at(s, t, u, 1), c = at(s, t, u, 2); if (s * t * u > 0) this.tri(a, b, c, mat, -1); else this.tri(a, c, b, mat, -1); }
    }
  }
  /** The same on both sides. */
  pair(w: number, h: number, d: number, x: number, y: number, z: number, mat: number, edge = 0): void { this.box(w, h, d, x, y, z, mat, edge); this.box(w, h, d, -x, y, z, mat, edge); }

  /** Turned round the axis of a wheel at y, z: `line` holds how far out along x, the radius, and the material up to the next point. `arch`: only the part over the wheel. */
  turned(line: readonly (readonly [number, number, number])[], y: number, z: number, side: number, steps: number, arch = false): void {
    const from = arch ? -0.35 : 0, turn = arch ? Math.PI + 0.7 : Math.PI * 2, g = this.groups++, at = (k: number, i: number): number[] => { const a = from + (i / steps) * turn; return [side * line[k][0], y + Math.sin(a) * line[k][1], z + Math.cos(a) * line[k][1]]; };
    for (let k = 0; k + 1 < line.length; k++) for (let i = 0; i < steps; i++) {
      const a = from + ((i + 0.5) / steps) * turn, dx = line[k + 1][0] - line[k][0], dr = line[k + 1][1] - line[k][1]; // out: a quarter turn from the way the line runs
      this.quad(at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i), [side * dr, -Math.sin(a) * dx, -Math.cos(a) * dx], line[k][2], g);
    }
  }

  build(): THREE.BufferGeometry {
    const n = this.mat.length, face = new Float32Array(n * 3), near = new Map<string, number[]>(), key = (i: number, k: number): string => { const o = i * 9 + k * 3; return `${this.group[i]} ${Math.round(this.p[o] * 2000)} ${Math.round(this.p[o + 1] * 2000)} ${Math.round(this.p[o + 2] * 2000)}`; };
    const area = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 9, p = this.p, ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
      area[i] = l; if (l < 1e-9) continue;
      face[i * 3] = x / l; face[i * 3 + 1] = y / l; face[i * 3 + 2] = z / l;
      if (this.group[i] >= 0) for (let k = 0; k < 3; k++) { const q = key(i, k), list = near.get(q); if (list) list.push(i); else near.set(q, [i]); }
    }
    const points = new Map<string, number>(), P: number[] = [], N: number[] = [], M: number[] = [], A: number[] = [], T: number[] = [];
    for (let i = 0; i < n; i++) {
      if (area[i] < 1e-9) continue;
      for (let k = 0; k < 3; k++) {
        const o = i * 9 + k * 3; let x = 0, y = 0, z = 0;
        if (this.group[i] >= 0) for (const j of near.get(key(i, k))!) { if (face[j * 3] * face[i * 3] + face[j * 3 + 1] * face[i * 3 + 1] + face[j * 3 + 2] * face[i * 3 + 2] > 0.76) { x += face[j * 3] * area[j]; y += face[j * 3 + 1] * area[j]; z += face[j * 3 + 2] * area[j]; } }
        else { x = face[i * 3]; y = face[i * 3 + 1]; z = face[i * 3 + 2]; }
        const l = 127 / Math.hypot(x, y, z), nx = Math.round(x * l), ny = Math.round(y * l), nz = Math.round(z * l), q = `${this.p[o].toFixed(4)} ${this.p[o + 1].toFixed(4)} ${this.p[o + 2].toFixed(4)} ${nx} ${ny} ${nz} ${this.mat[i]}`;
        let at = points.get(q);
        if (at === undefined) { points.set(q, (at = M.length)); P.push(this.p[o], this.p[o + 1], this.p[o + 2]); N.push(nx, ny, nz); M.push(this.mat[i]); A.push(255 * Math.min(1, 0.42 + 0.75 * Math.max(0, this.p[o + 1])) * (ny < -60 ? 0.45 : 1)); }
        T.push(at);
      }
    }
    return geometry({ p: Float32Array.from(P), n: Int8Array.from(N), m: Uint8Array.from(M), a: Uint8Array.from(A), t: Uint16Array.from(T) });
  }
}

/** Places between those of `line` (front first), wherever something begins or ends. */
function cut(line: readonly Station[], at: readonly number[]): Station[] {
  const out = [...line];
  for (const z of at) {
    if (out.some((s) => Math.abs(s.z - z) < 0.004)) continue;
    const i = out.findIndex((s) => s.z < z), a = out[i - 1], b = out[i], t = (a.z - z) / (a.z - b.z);
    out.splice(i, 0, { z, top: mix(a.top, b.top, t), w: mix(a.w, b.w, t), roof: mix(a.roof, b.roof, t), belt: mix(a.belt, b.belt, t), low: mix(a.low, b.low, t) });
  }
  return out;
}
const st = (z: number, top: number, w: number, roof: number, belt: number, low: number): Station => ({ z, top, w, roof, belt, low });

/** A dark line over the side of a body at `z`, from one height to another: the gap round a door. */
function gap(s: Shape, body: readonly Station[], z: number, from: number, to: number): void {
  if (s.far) return;
  const i = Math.max(1, body.findIndex((q) => q.z <= z)), a = body[i - 1], b = body[i], t = clamp((a.z - z) / Math.max(1e-6, a.z - b.z));
  const line = section(st(z, mix(a.top, b.top, t), mix(a.w, b.w, t), mix(a.roof, b.roof, t), mix(a.belt, b.belt, t), mix(a.low, b.low, t)));
  for (let j = 0; j + 1 < 6; j++) {
    const [x0, y0] = line[j], [x1, y1] = line[j + 1], lo = Math.max(from, y0), hi = Math.min(to, y1); if (hi - lo < 0.01) continue;
    const x = (y: number) => mix(x0, x1, (y - y0) / (y1 - y0)) + 0.004;
    for (const k of [1, -1]) s.quad([k * x(lo), lo, z + 0.006], [k * x(hi), hi, z + 0.006], [k * x(hi), hi, z - 0.006], [k * x(lo), lo, z - 0.006], [k, 0, 0], MAT.black);
  }
}

/** Number plate in a dark frame. */
function plate(s: Shape, y: number, z: number, out: number): void {
  if (!s.far) s.box(0.56, 0.14, 0.012, 0, y, z + out * 0.006, MAT.trim);
  s.box(0.5, 0.1, 0.014, 0, y, z + out * 0.012, MAT.plate);
}

/** Dark arches with their edges, and the wheels: those of the cars, or steel ones for trucks and buses. */
function wheels(s: Shape, axles: readonly number[], x: number, radius: number, width: number, steel: boolean, parts: THREE.BufferGeometry[], edge: number): void {
  const steps = s.far ? 8 : 16;
  for (const z of axles) for (const k of [1, -1]) {
    s.turned([[x + 0.003, 0.01, MAT.trim], [x + 0.003, radius + 0.055, MAT.trim]], radius, z, k, steps, true);
    if (!s.far) s.turned([[x + 0.004, radius + 0.05, edge], [x + 0.03, radius + 0.055, edge], [x + 0.03, radius + 0.1, edge], [x - 0.01, radius + 0.115, edge]], radius, z, k, steps, true);
    let w: THREE.BufferGeometry;
    if (steel) {
      const t = new Shape(s.far), r = radius, o = width / 2;
      if (s.far) t.turned([[o * 0.4, 0.01, MAT.rim], [o * 0.6, r * 0.64, MAT.rubber], [o, r * 0.72, MAT.rubber], [o, r, MAT.tread], [-o, r, MAT.tread]], 0, 0, 1, 10);
      else t.turned([[o * 0.42, 0.01, MAT.rim], [o * 0.5, r * 0.2, MAT.rim], [o * 0.2, r * 0.24, MAT.rim], [o * 0.12, r * 0.56, MAT.rim], [o * 0.9, r * 0.62, MAT.rim], [o * 0.96, r * 0.67, MAT.rubber], [o, r * 0.72, MAT.rubber], [o, r * 0.93, MAT.rubber], [o * 0.8, r, MAT.tread], [-o, r, MAT.tread]], 0, 0, 1, 26);
      if (!s.far) for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; t.box(0.03, 0.028, 0.028, o * 0.22, Math.sin(a) * r * 0.34, Math.cos(a) * r * 0.34, MAT.chrome); }
      w = t.build();
    } else w = heroWheel('hatchback', s.far ? 3 : 2).clone().applyMatrix4(new THREE.Matrix4().makeScale(width / 0.25, radius / 0.39, radius / 0.39));
    if (k < 0) w.rotateY(Math.PI);
    w.translate(k * (x + 0.02 - width / 2), radius, z);
    const a = w.getAttribute('axle'); for (let i = 0; i < a.count; i++) a.setXYZ(i, radius, z, 1 / radius);
    parts.push(w);
  }
}

const MAKERS: Record<VehicleName, (s: Shape, parts: THREE.BufferGeometry[]) => HeroLamps> = {
  van(s, parts) {
    const low = 0.24, belt = 1.17, body = cut([st(2.5, 0.8, 0.76, 0.7, belt, low), st(2.43, 0.9, 0.88, 0.8, belt, low), st(2.24, 0.97, 0.945, 0.84, belt, low), st(1.78, 1.1, 0.965, 0.86, belt, low), st(0.98, 2.03, 0.972, 0.84, belt, low), st(0.72, 2.12, 0.975, 0.85, belt, low), st(-2.3, 2.15, 0.975, 0.86, belt, low), st(-2.44, 2.14, 0.965, 0.85, belt, low), st(-2.5, 2.09, 0.93, 0.82, belt, low)], [1.42, 1.34, 0.36, 0.28]);
    s.loft(body, (z, j, steep) => {
      if (j === 0) return MAT.trim;
      if (z > 2.24 && j === 2) return MAT.lens;
      if (z < -2.36 && (j === 2 || j === 3)) return MAT.tail;
      if (j === 3 && z < 1.34 && z > 0.36) return MAT.glass; // the front doors
      if (j === 3 && z > 1.42 && z < 1.78) return MAT.glass;
      return j >= 6 && steep > 0.6 && z > 0.98 && z < 1.78 ? MAT.glass : MAT.paint;
    }, (j) => (j === 0 ? MAT.trim : j === 1 ? MAT.paint : MAT.black), (j) => (j === 0 ? MAT.trim : j === 3 ? MAT.glass : MAT.paint));
    s.pair(0.2, 0.09, 0.05, 0.72, 0.72, 2.48, MAT.head, 0.02); s.pair(0.05, 0.08, 0.14, 0.89, 0.74, 2.34, MAT.head, 0.02);
    s.box(1.1, 0.12, 0.05, 0, 0.44, 2.5, MAT.trim, 0.02); s.box(0.86, 0.018, 0.02, 0, 0.7, 2.505, MAT.chrome); if (!s.far) for (const y of [0.63, 0.66]) s.box(0.86, 0.008, 0.02, 0, y, 2.503, MAT.darkRim);
    s.pair(0.07, 0.24, 0.12, 1.07, 1.33, 1.28, MAT.trim, 0.025); s.pair(0.12, 0.03, 0.05, 0.99, 1.24, 1.3, MAT.trim);
    s.pair(0.03, 0.07, 3.1, 0.972, 0.66, -0.55, MAT.trim, 0.01); // the strip along the side
    for (const z of [1.52, 0.32, -1.02]) gap(s, body, z, 0.36, z > 1 ? 1.12 : 2.02);
    if (!s.far) { s.pair(0.02, 0.035, 0.17, 0.985, 1.05, 0.48, MAT.trim); s.pair(0.02, 0.035, 0.17, 0.985, 1.05, 0.14, MAT.trim); s.pair(0.02, 0.022, 2.4, 0.982, 1.25, -1.2, MAT.black); s.box(0.012, 1.75, 0.012, 0, 1.2, -2.502, MAT.black); s.box(0.16, 0.05, 0.03, 0.14, 1.05, -2.51, MAT.trim); }
    s.box(1.84, 0.2, 0.1, 0, 0.36, -2.47, MAT.trim, 0.03); s.box(0.5, 0.045, 0.03, 0, 2.1, -2.49, MAT.tail);
    plate(s, 0.5, 2.51, 1); plate(s, 0.72, -2.5, -1); s.box(1.7, 0.2, 4.6, 0, 0.27, 0, MAT.trim);
    wheels(s, [1.62, -1.5], 0.972, 0.35, 0.24, false, parts, MAT.trim);
    return { headX: 0.82, headY: 0.76, headZ: 2.42, tailX: 0.93, tailY: 1.1, tailZ: -2.5 };
  },

  suv(s, parts) { // an upright off-roader
    const low = 0.34, belt = 1.16, body = cut([st(2.35, 0.94, 0.82, 0.7, belt, low), st(2.3, 1.03, 0.9, 0.76, belt, low), st(2.1, 1.09, 0.935, 0.78, belt, low), st(1.0, 1.15, 0.945, 0.8, belt, low), st(0.58, 1.68, 0.948, 0.8, belt, low), st(0.4, 1.74, 0.95, 0.805, belt, low), st(-2.1, 1.75, 0.95, 0.8, belt, low), st(-2.27, 1.73, 0.94, 0.79, belt, low), st(-2.31, 1.68, 0.91, 0.77, belt, low)], [0.74, -0.18, -0.28, -1.16, -1.26, -2.0]);
    s.loft(body, (z, j, steep) => {
      if (j === 0) return MAT.trim;
      if (z < -2.21 && j === 2) return MAT.tail;
      if (j === 3 && z < 0.74 && z > -2.0) return (z < -0.18 && z > -0.28) || (z < -1.16 && z > -1.26) ? MAT.black : MAT.glass;
      if (j === 3 && z < 1.0 && z > 0.58) return MAT.black;
      return j >= 6 && steep > 0.6 && z > 0.58 ? MAT.glass : MAT.paint;
    }, (j) => (j === 0 ? MAT.trim : j === 1 ? MAT.paint : MAT.black), (j) => (j === 0 ? MAT.trim : j === 3 ? MAT.glass : MAT.paint));
    for (const k of [1, -1]) { // square lamps beside an upright grille
      s.box(0.23, 0.2, 0.05, k * 0.66, 0.84, 2.36, MAT.head, 0.05); s.box(0.27, 0.24, 0.03, k * 0.66, 0.84, 2.35, MAT.black, 0.05);
    }
    if (!s.far) for (let i = -3; i <= 3; i++) s.box(0.035, 0.2, 0.03, i * 0.12, 0.84, 2.365, MAT.chrome, 0.01);
    s.box(1.86, 0.2, 0.18, 0, 0.5, 2.33, MAT.trim, 0.04); s.box(0.9, 0.09, 0.03, 0, 0.44, 2.425, MAT.rim, 0.02); s.box(1.86, 0.2, 0.14, 0, 0.5, -2.29, MAT.trim, 0.04);
    s.pair(0.08, 0.17, 0.16, 1.05, 1.27, 0.72, MAT.paint, 0.03); s.pair(0.1, 0.03, 0.04, 0.97, 1.2, 0.72, MAT.trim);
    s.pair(0.035, 0.035, 2.2, 0.7, 1.8, -0.9, MAT.trim, 0.012); if (!s.far) for (const z of [0, -0.9, -1.8]) s.pair(0.035, 0.06, 0.06, 0.7, 1.765, z, MAT.trim);
    s.pair(0.12, 0.04, 1.75, 0.95, 0.36, -0.02, MAT.trim, 0.015);
    for (const z of [0.92, -0.23, -1.21]) gap(s, body, z, 0.44, z > 0.9 ? 1.1 : 1.62); if (!s.far) { s.pair(0.02, 0.03, 0.16, 0.962, 1.06, -0.05, MAT.chrome); s.pair(0.02, 0.03, 0.16, 0.962, 1.06, -1.04, MAT.chrome); }
    // The spare wheel on the back.
    const spare = heroWheel('hatchback', s.far ? 3 : 2).clone().applyMatrix4(new THREE.Matrix4().makeScale(0.85, 0.92, 0.92)); parts.push(spare.rotateY(Math.PI / 2).translate(0.12, 0.98, -2.38));
    plate(s, 0.62, -2.33, -1); plate(s, 0.6, 2.42, 1); s.box(1.6, 0.22, 4.2, 0, 0.36, 0, MAT.trim);
    wheels(s, [1.45, -1.42], 0.948, 0.39, 0.26, false, parts, MAT.trim);
    return { headX: 0.66, headY: 0.84, headZ: 2.39, tailX: 0.88, tailY: 0.95, tailZ: -2.31 };
  },

  pickup(s, parts) {
    const low = 0.36, belt = 1.13, body = cut([st(2.35, 0.95, 0.8, 0.7, belt, low), st(2.28, 1.04, 0.9, 0.76, belt, low), st(2.05, 1.08, 0.935, 0.78, belt, low), st(1.12, 1.15, 0.945, 0.78, belt, low), st(0.5, 1.66, 0.948, 0.75, belt, low), st(0.28, 1.71, 0.95, 0.755, belt, low), st(-0.62, 1.7, 0.95, 0.755, belt, low), st(-0.78, 1.63, 0.95, 0.75, belt, low), st(-0.9, 1.14, 0.95, 0.75, belt, low), st(-2.22, 1.15, 0.95, 0.75, belt, low), st(-2.32, 1.14, 0.93, 0.74, belt, low), st(-2.35, 1.1, 0.9, 0.73, belt, low)], [0.72, -0.1, -0.18, -0.6]);
    s.loft(body, (z, j, steep) => {
      if (j === 0) return MAT.trim;
      if (z > 2.16 && j === 2) return MAT.lens;
      if (z < -2.27 && j === 2) return MAT.tail;
      if (j === 3 && z < 0.72 && z > -0.62) return z < -0.1 && z > -0.18 ? MAT.black : MAT.glass;
      if (j === 3 && z < 1.12 && z > 0.5) return MAT.black;
      return j >= 6 && steep > 0.6 && (z > 0.5 || z < -0.78) ? MAT.glass : MAT.paint;
    }, (j) => (j === 0 ? MAT.trim : j === 1 ? MAT.paint : MAT.black), (j) => (j === 0 ? MAT.trim : MAT.paint));
    s.pair(0.18, 0.1, 0.05, 0.75, 0.83, 2.32, MAT.head, 0.02); s.pair(0.05, 0.1, 0.12, 0.9, 0.85, 2.21, MAT.head, 0.02);
    s.box(1.2, 0.2, 0.04, 0, 0.82, 2.35, MAT.trim, 0.03); s.box(1.24, 0.035, 0.03, 0, 0.9, 2.37, MAT.chrome, 0.01); s.box(1.24, 0.035, 0.03, 0, 0.76, 2.37, MAT.chrome, 0.01);
    s.box(1.84, 0.17, 0.16, 0, 0.5, 2.33, MAT.chrome, 0.04); s.box(1.84, 0.16, 0.14, 0, 0.5, -2.3, MAT.chrome, 0.04);
    s.box(1.56, 0.03, 1.32, 0, 1.17, -1.6, MAT.trim, 0.012); if (!s.far) for (const z of [-1.2, -1.6, -2.0]) s.box(1.5, 0.012, 0.03, 0, 1.19, z, MAT.black); // the cover over the bed
    s.pair(0.05, 0.05, 0.05, 0.62, 1.42, -1.02, MAT.chrome); s.box(1.3, 0.05, 0.05, 0, 1.45, -1.02, MAT.chrome, 0.02); s.pair(0.05, 0.32, 0.05, 0.62, 1.3, -1.02, MAT.chrome, 0.02);
    s.pair(0.08, 0.17, 0.16, 1.06, 1.25, 0.76, MAT.chrome, 0.03); s.pair(0.1, 0.03, 0.04, 0.97, 1.19, 0.76, MAT.trim); s.pair(0.12, 0.04, 1.5, 0.96, 0.38, 0.0, MAT.trim, 0.015);
    for (const z of [0.98, -0.14, -0.84]) gap(s, body, z, 0.46, z > 0.9 || z < -0.8 ? 1.1 : 1.6); if (!s.far) { s.pair(0.02, 0.03, 0.16, 0.962, 1.03, 0.04, MAT.chrome); s.box(0.3, 0.05, 0.02, 0, 1.0, -2.355, MAT.trim); }
    plate(s, 0.5, 2.42, 1); plate(s, 0.5, -2.38, -1); s.box(1.6, 0.22, 4.2, 0, 0.38, 0, MAT.trim);
    wheels(s, [1.5, -1.5], 0.948, 0.4, 0.27, false, parts, MAT.trim);
    return { headX: 0.82, headY: 0.9, headZ: 2.32, tailX: 0.86, tailY: 0.92, tailZ: -2.35 };
  },

  truck(s, parts) {
    const low = 0.42, belt = 1.72, body = cut([st(4.25, 2.92, 1.04, 0.98, belt, low), st(4.17, 3.0, 1.17, 1.08, belt, low), st(3.95, 3.04, 1.205, 1.12, belt, low), st(2.42, 3.04, 1.205, 1.12, belt, low), st(2.32, 3.0, 1.18, 1.1, belt, low)], [3.78, 2.98]);
    s.loft(body, (z, j) => (j === 0 ? MAT.trim : j === 3 && z < 3.78 && z > 2.98 ? MAT.glass : j === 3 && z > 3.95 ? MAT.black : MAT.paint), (j) => (j === 0 ? MAT.trim : j === 1 ? MAT.trim : j === 2 ? MAT.paint : j === 3 ? MAT.glass : MAT.paint), () => MAT.paint);
    s.box(1.6, 0.5, 0.05, 0, 1.34, 4.26, MAT.black, 0.03); for (const y of [1.18, 1.34, 1.5]) s.box(1.5, 0.035, 0.03, 0, y, 4.29, y > 1.4 ? MAT.chrome : MAT.darkRim);
    s.box(2.3, 0.34, 0.16, 0, 0.66, 4.17, MAT.paint, 0.05); s.pair(0.36, 0.17, 0.05, 0.84, 0.7, 4.25, MAT.head, 0.03); s.box(1.9, 0.12, 0.1, 0, 2.76, 4.3, MAT.trim, 0.03); // bumper, lamps, sun visor
    s.pair(0.1, 0.62, 0.2, 1.36, 2.16, 3.92, MAT.trim, 0.03); s.pair(0.24, 0.04, 0.05, 1.26, 2.42, 3.92, MAT.trim); s.pair(0.1, 0.5, 0.5, 1.13, 0.68, 2.72, MAT.trim, 0.03);
    s.box(2.0, 0.42, 1.1, 0, 3.2, 2.95, MAT.paint, 0.18); // it leads the air over the box
    gap(s, body, 3.8, 0.75, 2.9); gap(s, body, 2.9, 0.75, 2.9); if (!s.far) { s.pair(0.02, 0.04, 0.2, 1.215, 1.55, 3.06, MAT.trim); s.pair(0.03, 0.03, 0.7, 0.45, 1.83, 4.28, MAT.trim); }
    // The box, on its frame.
    s.box(2.44, 2.42, 6.3, 0, 2.28, -1.09, MAT.plate, 0.03); for (const y of [1.1, 3.46]) s.pair(0.05, 0.08, 6.32, 1.205, y, -1.09, MAT.rim, 0.01); for (const z of [2.05, -4.22]) s.pair(0.06, 2.42, 0.06, 1.2, 2.28, z, MAT.rim, 0.01);
    s.pair(0.012, 0.5, 5.9, 1.222, 1.75, -1.09, MAT.paint); s.pair(0.012, 0.07, 5.9, 1.222, 2.12, -1.09, MAT.paint);
    s.box(0.85, 0.24, 6.6, 0, 0.88, -0.95, MAT.trim); s.box(2.2, 0.16, 6.2, 0, 1.0, -1.09, MAT.trim); s.pair(0.5, 0.42, 1.0, 0.9, 0.7, 1.35, MAT.rim, 0.08);
    for (const y of [0.55, 0.8]) s.pair(0.04, 0.1, 2.4, 1.16, y, -0.7, MAT.rim, 0.01);
    s.box(0.014, 2.3, 0.014, 0, 2.28, -4.245, MAT.black); if (!s.far) for (const x of [0.35, 0.85]) { s.pair(0.035, 2.3, 0.035, x, 2.28, -4.25, MAT.chrome); s.pair(0.14, 0.05, 0.05, x, 1.7, -4.26, MAT.trim); }
    s.box(2.3, 0.14, 0.12, 0, 0.62, -4.16, MAT.rim, 0.02); s.pair(0.42, 0.15, 0.06, 0.95, 0.86, -4.22, MAT.tail, 0.02); s.pair(0.16, 0.1, 0.03, 1.1, 3.36, -4.25, MAT.tail);
    if (!s.far) for (let z = 1.6; z > -4; z -= 1.4) s.pair(0.02, 0.05, 0.12, 1.228, 1.16, z, MAT.amber); s.pair(0.5, 0.5, 0.02, 0.9, 0.62, -3.95, MAT.trim);
    plate(s, 0.62, 4.26, 1); plate(s, 0.86, -4.23, -1);
    wheels(s, [3.3], 1.2, 0.48, 0.32, true, parts, MAT.trim); wheels(s, [-2.2, -3.3], 1.13, 0.48, 0.46, true, parts, MAT.trim);
    return { headX: 0.84, headY: 0.7, headZ: 4.28, tailX: 0.95, tailY: 0.86, tailZ: -4.25 };
  },

  bus(s, parts) {
    const low = 0.3, belt = 1.38, H = 3.2, body = cut([st(5.75, H - 0.16, 1.02, 0.94, belt, low), st(5.66, H - 0.05, 1.17, 1.04, belt, low), st(5.42, H, 1.235, 1.1, belt, low), st(-5.5, H, 1.235, 1.1, belt, low), st(-5.68, H - 0.03, 1.2, 1.07, belt, low), st(-5.75, H - 0.09, 1.13, 1.02, belt, low)], [5.3, 4.46, -5.2]);
    s.loft(body, (z, j) => (j === 0 ? MAT.trim : j === 3 && z > -5.2 ? MAT.glass : j === 2 && z < -5.5 ? MAT.tail : j === 1 ? MAT.accent : MAT.paint), (j) => (j === 0 ? MAT.trim : j === 1 ? MAT.accent : j === 3 ? MAT.glass : j === 2 ? MAT.paint : MAT.black), (j) => (j === 0 ? MAT.trim : j === 3 ? MAT.glass : j === 1 ? MAT.accent : MAT.paint));
    if (!s.far) { for (let z = 3.3; z > -5; z -= 1.42) gap(s, body, z, belt, 3.06); gap(s, body, 4.42, 0.4, 3.06); gap(s, body, 5.32, 0.4, 3.06); gap(s, body, 4.87, 0.4, 3.06); }
    s.box(0.012, 0.86, 0.8, -1.238, 0.98, 4.88, MAT.glass); s.box(0.012, 0.86, 1.1, -1.244, 0.98, -0.6, MAT.glass); // the doors, on the kerb side
    s.box(1.7, 0.26, 0.05, 0, 2.94, 5.74, MAT.black, 0.02); for (let i = 0; i < (s.far ? 0 : 7); i++) s.box(i === 1 ? 0.05 : 0.11, 0.13, 0.02, -0.6 + i * 0.2, 2.94, 5.77, MAT.amber);
    s.pair(0.4, 0.17, 0.06, 0.78, 0.78, 5.73, MAT.head, 0.04); s.box(1.0, 0.16, 0.04, 0, 0.78, 5.75, MAT.black, 0.03); s.box(2.2, 0.2, 0.12, 0, 0.44, 5.69, MAT.trim, 0.04); s.box(2.3, 0.22, 0.12, 0, 0.44, -5.69, MAT.trim, 0.04);
    s.pair(0.14, 0.46, 0.18, 1.32, 2.3, 5.72, MAT.trim, 0.04); s.pair(0.2, 0.05, 0.06, 1.18, 2.62, 5.68, MAT.trim);
    s.box(1.7, 0.2, 2.6, 0, 3.29, 1.9, MAT.paint, 0.08); s.box(1.5, 0.18, 1.7, 0, 3.28, -3.2, MAT.paint, 0.08); // air conditioning
    s.box(1.5, 0.42, 0.03, 0, 1.0, -5.75, MAT.trim, 0.01); if (!s.far) for (let y = 0.86; y < 1.16; y += 0.07) s.box(1.4, 0.02, 0.03, 0, y, -5.765, MAT.darkRim);
    s.pair(0.016, 0.05, 10.6, 1.24, 1.3, -0.05, MAT.chrome); plate(s, 0.62, 5.76, 1); plate(s, 0.62, -5.76, -1); s.box(2.2, 0.2, 10.8, 0, 0.36, 0, MAT.trim);
    wheels(s, [3.55, -3.3], 1.232, 0.48, 0.32, true, parts, MAT.trim);
    return { headX: 0.78, headY: 0.78, headZ: 5.76, tailX: 1.1, tailY: 1.05, tailZ: -5.75 };
  },
};

export function vehicle(name: VehicleName, far: boolean): Vehicle {
  const s = new Shape(far), parts: THREE.BufferGeometry[] = [], lamps = MAKERS[name](s, parts);
  return { mesh: join([s.build(), ...parts]), lamps };
}

/** A detailed car as a taxi: yellow, a sign on the roof, a chequered line along the doors. */
export function asTaxi(car: THREE.BufferGeometry, roof: number, width: number, far: boolean): THREE.BufferGeometry {
  const body = car.clone(), color = body.getAttribute('color'), surface = body.getAttribute('surface'), yellow = new THREE.Color(0xf0a80c), s = new Shape(far);
  for (let i = 0; i < color.count; i++) if (surface.getW(i) > 0.5) { color.setXYZ(i, color.getX(i) * yellow.r, color.getY(i) * yellow.g, color.getZ(i) * yellow.b); surface.setW(i, 0); }
  s.box(0.62, 0.13, 0.2, 0, roof + 0.05, -0.1, MAT.plate, 0.03); s.box(0.66, 0.03, 0.24, 0, roof - 0.01, -0.1, MAT.trim);
  if (!far) for (let i = 0; i < 14; i++) for (const r of [0, 1]) if ((i + r) % 2) s.pair(0.006, 0.05, 0.1, width / 2 - 0.004, 0.66 + r * 0.05, 0.6 - i * 0.1, MAT.trim);
  return join([body, s.build()]);
}
