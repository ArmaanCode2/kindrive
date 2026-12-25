// Where the number plate in front lies once the front is pushed in. The bodywork is folded in the shader (worldShading.ts, DENT);
// here the same is done to the few triangles round the plate, which is stiffer than they are: it leans on the folds and does not
// follow each of them. Worked out when a car is first drawn like that, one or two milliseconds, and kept.
import type * as THREE from 'three';

const smooth = (from: number, to: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
export interface Point { x: number; y: number; z: number }

/** DENT for a point of the front (z > 0), in place. `front` 0..1; `low`: how much lower than above the road the folds are worked out (GhostWreckView). */
export function dentPoint(p: Point, front: number, low = 0): void {
  const { x, z } = p, y = p.y - low, end = Math.round(front * 7) / 7, inward = end * smooth(0.95, 2.15, z), fold = end * smooth(0.8, 1.25, z) * (1 - smooth(1.45, 2, z));
  const a = Math.sin(y * 7.3 + x * 3.1 + 0.4), b = Math.sin(x * 9.1 + y * 2.3 + 1.9), c = Math.sin(z * 11.7 + x * 4.9 + 3.3);
  p.x += 0.07 * c * inward;
  p.y += fold * (0.075 + 0.05 * b) + 0.05 * inward * a;
  p.z -= inward * (0.4 + 0.15 * a + 0.09 * b);
}

/** A plate on the car: its middle, how far it is turned (to the left) and leans back, rad. */
export interface Lie { x: number; y: number; z: number; turn: number; lean: number }

/** The steepest it lies: rather a gap at one side than a plate that cannot be read from ahead. */
const STEEP = 0.4;
/** So much deeper than the rest is a hole (the grille): the plate lies over it, not in it. */
const HOLE = 0.06;

/** Spots looked at, across and up the plate. */
const ACROSS = 41, UP = 11;

/** The plane over these places (x y z, one after another), with nothing before it: the plate's middle is at (x, y). `over`: so far before them. */
function lay(x: number, y: number, on: readonly number[], over: number): Lie {
  const n = on.length / 3, high: number[] = []; for (let i = 0; i < n; i++) high.push(on[i * 3 + 2]);
  high.sort((a, b) => b - a);
  const deep = high[Math.floor(n / 4)] - HOLE;
  let c = 0, sx = 0, sy = 0, sz = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
  for (let i = 0; i < n; i++) { const dx = on[i * 3] - x, dy = on[i * 3 + 1] - y, z = on[i * 3 + 2]; if (z < deep) continue; c++; sx += dx; sy += dy; sz += z; xx += dx * dx; xy += dx * dy; yy += dy * dy; xz += dx * z; yz += dy * z; }
  // Least squares, held back a little toward straight.
  const a = xx - (sx * sx) / c + 0.02, b = xy - (sx * sy) / c, d = yy - (sy * sy) / c + 0.02, e = xz - (sx * sz) / c, f = yz - (sy * sz) / c, all = a * d - b * b, within = (v: number): number => Math.min(STEEP, Math.max(-STEEP, v));
  const across = within((e * d - f * b) / all), up = within((f * a - e * b) / all);
  let z = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) z = Math.max(z, on[i * 3 + 2] - across * (on[i * 3] - x) - up * (on[i * 3 + 1] - y));
  return { x, y, z: z + over, turn: Math.atan(-across), lean: Math.atan(-up) };
}

/**
 * How the plate lies on the pushed-in front. `at`: where its middle was; `wide`, `high`: half its size with the holder; `hang`: how
 * far it is turned round one of its screws, `screw` from its middle.
 */
export function onFolds(body: THREE.BufferGeometry, at: Point, wide: number, high: number, front: number, low: number, hang: number, screw: number): Lie {
  const mid = { ...at }; dentPoint(mid, front, low);
  // Spots all over the plate, across and up it as it hangs.
  const s = Math.sign(hang) * screw, c = Math.cos(hang), h = Math.sin(hang), most = new Float32Array(ACROSS * UP).fill(Number.NEGATIVE_INFINITY), stepX = (2 * wide) / (ACROSS - 1), stepY = (2 * high) / (UP - 1);
  const reach = Math.hypot(wide + screw, high) + 0.12, p = body.getAttribute('position').array, t = body.index!.array, on: number[] = [], q: Point[] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], [A, B, C] = q;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, d = t[i + 2] * 3;
    if (p[a + 2] < 1 || p[b + 2] < 1 || p[d + 2] < 1) continue;
    if (Math.min(p[a], p[b], p[d]) > reach || Math.max(p[a], p[b], p[d]) < -reach || Math.min(p[a + 1], p[b + 1], p[d + 1]) > at.y + reach || Math.max(p[a + 1], p[b + 1], p[d + 1]) < at.y - reach) continue;
    for (const [k, v] of [a, b, d].entries()) {
      const o = q[k]; o.x = p[v]; o.y = p[v + 1]; o.z = p[v + 2]; dentPoint(o, front, low);
      const x = o.x - mid.x - s, y = o.y - mid.y, across = c * x + h * y + s, up = c * y - h * x;
      // A corner right behind the plate counts by itself: something thin would slip through between the spots.
      if (Math.abs(across) < wide && Math.abs(up) < high) on.push(o.x, o.y, o.z);
      o.x = across; o.y = up; // (from here on in the plate's own axes)
    }
    const area = (B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil((Math.min(A.x, B.x, C.x) + wide) / stepX)), x1 = Math.min(ACROSS - 1, Math.floor((Math.max(A.x, B.x, C.x) + wide) / stepX)), y0 = Math.max(0, Math.ceil((Math.min(A.y, B.y, C.y) + high) / stepY)), y1 = Math.min(UP - 1, Math.floor((Math.max(A.y, B.y, C.y) + high) / stepY));
    for (let j = y0; j <= y1; j++) for (let k = x0; k <= x1; k++) {
      const x = k * stepX - wide - A.x, y = j * stepY - high - A.y, u = (x * (C.y - A.y) - (C.x - A.x) * y) / area, v = ((B.x - A.x) * y - x * (B.y - A.y)) / area;
      if (u >= 0 && v >= 0 && u + v <= 1) most[j * ACROSS + k] = Math.max(most[j * ACROSS + k], A.z + u * (B.z - A.z) + v * (C.z - A.z));
    }
  }
  const spotsOn: number[] = [];
  for (let i = 0; i < most.length; i++) if (most[i] > 0) { const x = (i % ACROSS) * stepX - wide - s, y = Math.floor(i / ACROSS) * stepY - high; spotsOn.push(mid.x + s + c * x - h * y, mid.y + h * x + c * y, most[i]); }
  if (spotsOn.length < 12) return { ...mid, turn: 0, lean: 0 };
  // It leans on what is behind it everywhere, but the slope comes from the spots alone, which are spread evenly.
  const lie = lay(mid.x, mid.y, spotsOn, 0.004), across = -Math.tan(lie.turn), up = -Math.tan(lie.lean);
  for (let i = 0; i < on.length; i += 3) lie.z = Math.max(lie.z, on[i + 2] - across * (on[i] - mid.x) - up * (on[i + 1] - mid.y) + 0.004);
  return lie;
}

/** The same on the push bar of a police car (policeKit.ts), a straight bar from side to side: it goes by its two ends. Hanging, the plate is before the uprights beside it. */
export function onBar(at: Point, front: number, hang: number): Lie {
  const mid = { ...at }, on: number[] = [];
  dentPoint(mid, front);
  for (const x of [-0.27, 0.27]) for (const y of [0.425, 0.515]) { const o = { x, y, z: at.z }; dentPoint(o, front); on.push(o.x, o.y, o.z); }
  return lay(mid.x, mid.y, on, hang === 0 ? 0.002 : 0.05);
}
