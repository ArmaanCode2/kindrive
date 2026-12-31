// What is mounted on a police car: a light bar on the roof with the car's number behind it, a push bar with two lamps in front,
// an aerial. Shaped in code to fit each of the three cars; every place comes from the bodywork (bodyMap.ts). Same materials as the
// cars (heroCars.ts), one mesh a car. Its lamps, and what is in the player's colour, are told by `axle.x` (policeGlsl.ts, KIT).
import * as THREE from 'three';
import { PAINT, type BodyMap } from './bodyMap';
import { geometry, join, MAT } from './heroCars';
import { KIT, LIVERY } from './policeGlsl';
import { outAt, whatAt, wordLength, WORD, type Maps, type Places, type Word } from './policePaint';
import { Shape } from './vehicles';

type P3 = readonly [number, number, number];
/** The lamps of a police car, in groups: 1 left outside and 2 left inside (red), 3 right inside and 4 right outside (blue), then the two on the push bar, 5 left and 6 right. */
export const LAMP_GROUPS = 6;

/** A lamp for the glow over it (car-local, from the road): its group, its place, and whether it only shines ahead. */
export interface KitLamp { group: number; x: number; y: number; z: number; ahead: boolean }
export interface PoliceKit { mesh: THREE.BufferGeometry; lamps: readonly KitLamp[]; /** Middle of the light bar. */ bar: THREE.Vector3 }

const RED = new THREE.Color(0.32, 0.004, 0.006), BLUE = new THREE.Color(0.012, 0.045, 0.52);

/** A straight bar from a to b: `wide` across, `high` up, its long edges broken by `edge`. */
function beam(s: Shape, a: P3, b: P3, wide: number, high: number, mat: number, edge = 0): void {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), n = new THREE.Vector3().crossVectors(up, d).normalize(), v = new THREE.Vector3().crossVectors(d, n);
  const w = wide / 2, h = high / 2, e = Math.min(edge, w * 0.9, h * 0.9), ring: [number, number][] = e > 0 ? [[w, -h + e], [w, h - e], [w - e, h], [-w + e, h], [-w, h - e], [-w, -h + e], [-w + e, -h], [w - e, -h]] : [[w, -h], [w, h], [-w, h], [-w, -h]];
  const at = (p: P3, [x, y]: readonly [number, number]): number[] => [p[0] + n.x * x + v.x * y, p[1] + n.y * x + v.y * y, p[2] + n.z * x + v.z * y];
  for (let i = 0; i < ring.length; i++) { const q = ring[i], r = ring[(i + 1) % ring.length], x = (q[0] + r[0]) / 2, y = (q[1] + r[1]) / 2; s.quad(at(a, q), at(a, r), at(b, r), at(b, q), [n.x * x + v.x * y, n.y * x + v.y * y, n.z * x + v.z * y], mat); }
  for (const [p, k] of [[a, -1], [b, 1]] as const) for (let i = 1; i + 1 < ring.length; i += 2) s.quad(at(p, ring[0]), at(p, ring[i]), at(p, ring[i + 1]), at(p, ring[(i + 2) % ring.length]), [d.x * k, d.y * k, d.z * k], mat);
}

/** Mark a part: a lamp of a group (with its colour), or in the player's colour. */
function coded(s: Shape, code: number, color?: THREE.Color): THREE.BufferGeometry {
  const g = s.build(), a = g.getAttribute('axle'), c = g.getAttribute('color'), f = g.getAttribute('finish');
  for (let i = 0; i < a.count; i++) { a.setX(i, code); if (color) { c.setXYZ(i, color.r, color.g, color.b); f.setZ(i, 0); } }
  return g;
}

/** A thin sheet laid on the bodywork seen from above, `over` metres off it: from (x0, z0) to (x1, z1). `at` says what each point carries in `axle`. */
function sheet(m: BodyMap, x0: number, z0: number, x1: number, z1: number, over: number, at: (s: number, t: number) => P3): THREE.BufferGeometry {
  const nx = 14, nz = 10, y = new Float32Array(nx * nz), p: number[] = [], n: number[] = [], t: number[] = [], a: number[] = [], dx = (x1 - x0) / (nx - 1), dz = (z1 - z0) / (nz - 1);
  // The highest near each point, then smooth: over slats and gaps it lies like a board.
  for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) { let top = -1; for (let e = -1; e <= 1; e++) for (let f = -1; f <= 1; f++) { const h = outAt(m, x0 + (j + e * 0.5) * dx, z0 + (k + f * 0.5) * dz); if (h > top) top = h; } y[k * nx + j] = top; }
  // An aerial is no bodywork: the sheet would climb up it like a tent. Row by row across the car, as a bonnet slopes along it.
  for (let k = 0; k < nz; k++) { const row = y.subarray(k * nx, (k + 1) * nx), flat = row.slice().sort()[nx >> 1]; for (let j = 0; j < nx; j++) if (row[j] > flat + 0.05) row[j] = flat; }
  // Past an edge of the bodywork there is only what lies far below: there it goes on as its neighbours do.
  let peak = -1; for (const h of y) peak = Math.max(peak, h);
  for (let pass = 0; pass < 6; pass++) { const s = y.slice(); for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) { if (s[k * nx + j] > peak - 0.3) continue; let sum = 0, c = 0; for (const [e, f] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const J = j + e, K = k + f, h = J >= 0 && K >= 0 && J < nx && K < nz ? s[K * nx + J] : -1; if (h > peak - 0.3) { sum += h; c++; } } if (c > 0) y[k * nx + j] = sum / c; } }
  for (let pass = 0; pass < 2; pass++) { const s = y.slice(); for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) { let sum = 0, c = 0; for (const [e, f] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const J = j + e, K = k + f; if (J >= 0 && K >= 0 && J < nx && K < nz) { sum += s[K * nx + J]; c++; } } y[k * nx + j] = Math.max(s[k * nx + j] - 0.002, sum / c); } }
  for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) {
    const near = (J: number, K: number): number => y[Math.min(nz - 1, Math.max(0, K)) * nx + Math.min(nx - 1, Math.max(0, J))], gx = -(near(j + 1, k) - near(j - 1, k)) / (2 * dx), gz = -(near(j, k + 1) - near(j, k - 1)) / (2 * dz), l = 127 / Math.hypot(gx, 1, gz);
    p.push(x0 + j * dx, near(j, k) + over, z0 + k * dz); n.push(Math.round(gx * l), Math.round(l), Math.round(gz * l)); a.push(...at(j / (nx - 1), k / (nz - 1)));
    if (j + 1 < nx && k + 1 < nz) { const i = k * nx + j; t.push(i, i + nx, i + 1, i + 1, i + nx, i + nx + 1); }
  }
  const g = geometry({ p: Float32Array.from(p), n: Int8Array.from(n), m: new Uint8Array(nx * nz).fill(MAT.paint), a: new Uint8Array(nx * nz).fill(245), t: Uint16Array.from(t) });
  (g.getAttribute('axle').array as Float32Array).set(a);
  return g;
}

/** A word on a sheet of its own. `boot`: read from behind, else from ahead. */
function plate(m: Maps, w: Word, boot: boolean): THREE.BufferGeometry | null {
  if (!w.sheet || w.high <= 0) return null;
  const x = (wordLength(WORD) * w.high) / 2 + 0.035, z = w.high / 2 + 0.03, k = LIVERY.wordHigh / w.high, [cx, cy] = LIVERY.wordAt, way = boot ? -1 : 1;
  return sheet(m.top, w.u - x, w.v - z, w.u + x, w.v + z, 0.012, (s, t) => [KIT.word, cx + way * (s * 2 - 1) * x * k, cy - way * (t * 2 - 1) * z * k]);
}

/** A flat board with the word on it that looks ahead, its middle at (y, z). */
function board(y: number, z: number, high: number): THREE.BufferGeometry {
  const x = (wordLength(WORD) * high) / 2 + 0.02, up = high / 2 + 0.012, k = LIVERY.wordHigh / high, [cx, cy] = LIVERY.wordAt, at = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const g = geometry({ p: Float32Array.from(at.flatMap(([s, t]) => [s * x, y + t * up, z])), n: Int8Array.from(at.flatMap(() => [0, 0, 127])), m: new Uint8Array(4).fill(MAT.paint), a: new Uint8Array(4).fill(245), t: Uint16Array.from([0, 1, 2, 0, 2, 3]) });
  (g.getAttribute('axle').array as Float32Array).set(at.flatMap(([s, t]) => [KIT.word, cx + s * x * k, cy + t * up * k])); return g;
}

/** `width`: of the car, m. On a small one the light bar and the wings of the push bar are shorter; from 1.68 m on they are as long as they get. */
export function buildKit(m: Maps, p: Places, width: number): PoliceKit {
  const parts: THREE.BufferGeometry[] = [], lamps: KitLamp[] = [], body = new Shape(false), own = new Shape(false), lens = Array.from({ length: LAMP_GROUPS }, () => new Shape(false)), leds = lens.map(() => new Shape(false));

  // ---- the light bar, across the highest part of the roof; its ends lean back.
  let top = 0, zBar = 0;
  for (let z = -0.35; z <= 0.3; z += 0.02) { const y = outAt(m.top, 0, z); if (y > top + 0.001) { top = y; zBar = z; } }
  const y0 = top + 0.034, y = y0 + 0.052, half = Math.min(0.565, 0.35 * width), wide = half / 0.565, back = (x: number): number => zBar - 0.16 * x * x, on = (x: number, h: number): P3 => [x, h, back(x)];
  for (const s of [1, -1]) {
    beam(body, on(0, y0), on(s * 0.3 * wide, y0), 0.25, 0.03, MAT.trim, 0.008); beam(body, on(s * 0.3 * wide, y0), on(s * half, y0), 0.25, 0.03, MAT.trim, 0.008);
    beam(body, on(s * 0.03, y + 0.043), on(s * 0.31 * wide, y + 0.043), 0.15, 0.014, MAT.black, 0.006); beam(body, on(s * 0.31 * wide, y + 0.043), on(s * (half - 0.03), y + 0.043), 0.15, 0.014, MAT.black, 0.006);
    // What holds the lenses: dark ribs between them.
    for (const x of [0.082 * wide, 0.312 * wide, 0.548 * wide]) beam(body, on(s * (x - 0.006), y), on(s * (x + 0.006), y), 0.292, 0.082, MAT.trim, 0.02);
    beam(own, on(s * 0.552 * wide, y), on(s * (half + 0.018), y), 0.27, 0.07, MAT.paint, 0.022);
    // Feet down to the roof.
    for (const d of [0.07, -0.07]) { const x = s * 0.4 * wide; let r = top - 0.12; for (const e of [0, 0.02, -0.02]) for (const f of [0, 0.02, -0.02]) { const h = outAt(m.top, x + e, back(x) + d + f); if (h > r) r = h; } beam(body, [x, r - 0.01, back(x) + d], [x, y0, back(x) + d], 0.05, 0.05, MAT.trim); }
    for (const [i, from, to] of [[1, 0.09, 0.304], [0, 0.32, 0.54]] as const) {
      const x0 = from * wide, x1 = to * wide, group = s > 0 ? i : 3 - i, mid = (x0 + x1) / 2;
      beam(lens[group], on(s * x0, y), on(s * x1, y), 0.27, 0.068, MAT.lens, 0.02);
      for (let k = 0; k < 3; k++) for (const face of [1, -1]) { const x = x0 + ((k + 0.5) / 3) * (x1 - x0), z = back(x) + face * 0.136; beam(leds[group], [s * (x - 0.027 * wide), y, z], [s * (x + 0.027 * wide), y, z], 0.008, 0.034, MAT.lens); }
      lamps.push({ group: group + 1, x: s * mid, y, z: back(mid), ahead: false });
    }
  }
  beam(own, on(-0.074 * wide, y), on(0.074 * wide, y), 0.26, 0.066, MAT.paint, 0.02);

  // ---- the push bar: two uprights before the nose, a bar across them, wings that follow the bumper round.
  const nose = (x: number, h: number): number => { let z = 0; for (const d of [0, 0.03, -0.03]) { const o = outAt(m.front, x + d, h); if (o > z) z = o; } return z; };
  let far = 0; for (let h = 0.3; h < 0.75; h += 0.02) for (const x of [0, 0.13, 0.25]) far = Math.max(far, nose(x, h));
  let high = 0.62; while (high < 0.84 && nose(0.25, high + 0.02) > far - 0.17) high += 0.02;
  const zp = far + 0.05 + (p.ahead ?? 0), low = 0.3, reach = Math.min(0.74, width / 2 - 0.1), bend = Math.min(0.5, reach - 0.2);
  for (const s of [1, -1]) {
    const x = s * 0.25;
    beam(body, [x, low, zp - 0.03], [x, low + 0.12, zp], 0.05, 0.075, MAT.trim, 0.012); beam(body, [x, low + 0.11, zp], [x, high, zp], 0.05, 0.075, MAT.trim, 0.012);
    beam(body, [x, low + 0.16, zp + 0.038], [x, high - 0.05, zp + 0.038], 0.034, 0.016, MAT.rubber, 0.005);
    beam(body, [x, low + 0.05, zp - 0.02], [x, low + 0.05, zp - 0.16], 0.04, 0.05, MAT.trim); beam(body, [x, high - 0.08, zp - 0.02], [x, high - 0.08, nose(0.25, high - 0.08) - 0.03], 0.035, 0.045, MAT.trim);
    // Wings: round the corner in two steps.
    const h = (low + high) / 2 + 0.02, z1 = Math.max(nose(bend, h) + 0.045, zp - 0.12), z2 = nose(reach, h) + 0.05;
    for (const up of [0.055, -0.055]) { beam(body, [x, h + up, zp], [s * bend, h + up, z1], 0.036, 0.036, MAT.trim, 0.009); beam(body, [s * bend, h + up, z1], [s * reach, h + up * 0.6, z2], 0.036, 0.036, MAT.trim, 0.009); }
    beam(body, [s * (reach - 0.005), h - 0.05, z2], [s * (reach - 0.005), h + 0.05, z2], 0.036, 0.036, MAT.trim, 0.009);
    // A lamp each side of the middle.
    const group = s > 0 ? 4 : 5, y1 = high - 0.105;
    beam(body, [s * 0.045, y1, zp - 0.012], [s * 0.215, y1, zp - 0.012], 0.05, 0.07, MAT.trim, 0.012); beam(lens[group], [s * 0.055, y1, zp + 0.016], [s * 0.205, y1, zp + 0.016], 0.014, 0.044, MAT.lens, 0.004);
    for (let k = 0; k < 3; k++) beam(leds[group], [s * (0.067 + k * 0.045), y1, zp + 0.024], [s * (0.1 + k * 0.045), y1, zp + 0.024], 0.005, 0.026, MAT.lens);
    lamps.push({ group: group + 1, x: s * 0.13, y: y1, z: zp + 0.03, ahead: true });
  }
  beam(body, [-0.36, high - 0.025, zp], [0.36, high - 0.025, zp], 0.045, 0.05, MAT.trim, 0.012);
  beam(body, [-0.27, low + 0.17, zp], [0.27, low + 0.17, zp], 0.036, 0.09, MAT.trim, 0.01);
  if (p.shield) beam(body, [-0.285, p.shield, zp - 0.037], [0.285, p.shield, zp - 0.037], 0.02, 0.112, MAT.trim, 0.008);
  if (p.board) { beam(body, [-0.222, p.board, zp], [0.222, p.board, zp], 0.024, 0.116, MAT.trim, 0.006); parts.push(board(p.board, zp + 0.0135, 0.085)); }

  // ---- the aerial, on the back of the roof, and a short one beside it.
  // (Where the word lies on the roof they stand ahead of it, not in its letters.)
  const word = p.boot.side === 'top' && p.boot.sheet ? p.boot.v + p.boot.high / 2 + 0.06 : -9; let zA = Math.max(zBar - 0.98, word);
  // (On a short roof they would stand on the rear window: forward until there is paint under both.)
  if (p.small) while (zA < zBar - 0.76 && [0.2, -0.2].some((x) => whatAt(m.top, x, zA - 0.035) !== PAINT)) zA += 0.02;
  const foot = (x: number, z: number): number => { const h = outAt(m.top, x, z); return Number.isNaN(h) ? top - 0.1 : h; };
  for (const [x, long] of [[-0.2, 0.5], [0.2, 0.13]] as const) { const b = foot(x, zA); beam(body, [x, b - 0.01, zA], [x, b + 0.035, zA], 0.045, 0.045, MAT.trim, 0.012); beam(body, [x, b + 0.02, zA], [x, b + 0.02 + long, zA - 0.2 * long], long > 0.3 ? 0.007 : 0.012, long > 0.3 ? 0.007 : 0.012, MAT.trim); }

  parts.push(body.build(), coded(own, KIT.own));
  lens.forEach((s, i) => { const color = i < 2 || i === 4 ? RED : BLUE; parts.push(coded(s, i + 1, color), coded(leds[i], i + 1, color.clone().multiplyScalar(2.6))); });
  // ---- the number, to be read from behind and above, where friends see each other from.
  const zN = zBar - (p.number ?? 0.5), wn = 0.29, dn = 0.24;
  parts.push(sheet(m.top, -wn, zN - dn, wn, zN + dn, p.number ? 0.018 : 0.007, // (over the small step in the middle of a short roof)
    (s, t) => [KIT.number, (1 - s) * LIVERY.digit, LIVERY.digits + t * (LIVERY.digit - 0.02)]));
  for (const g of [plate(m, p.bonnet, false), plate(m, p.boot, true)]) if (g) parts.push(g);
  return { mesh: join(parts), lamps, bar: new THREE.Vector3(0, y, zBar) };
}
