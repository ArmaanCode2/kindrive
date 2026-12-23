// A car's bodywork as seen straight from one side: how far out it reaches at each place, and whether there is paint, glass or
// something else. What is put on a car (lettering, a light bar) finds its place by this, not by hand. For the ends alone skin.ts is enough.
import type * as THREE from 'three';

export type Side = 'left' | 'top' | 'front' | 'rear';
/** Which axes run across the picture, up it, and out of it (x left, y up, z ahead), and the way out. */
const AXES: Record<Side, readonly [number, number, number, 1 | -1]> = { left: [2, 1, 0, 1], top: [0, 2, 1, 1], front: [0, 1, 2, 1], rear: [0, 1, 2, -1] };
export const NOTHING = 0, PAINT = 1, GLASS = 2, OTHER = 3;

export interface BodyMap {
  side: Side;
  /** The first place, metres between two of them, and how many across and up. */
  u0: number; v0: number; step: number; nu: number; nv: number;
  /** How far out the outermost surface is (along the axis, not along the way out), NaN where there is none; and what it is. */
  out: Float32Array; what: Uint8Array;
}

/** `glass` is drawn on top of `body`; paint is what takes the car's own colour. */
export function bodyMap(body: THREE.BufferGeometry, glass: THREE.BufferGeometry, side: Side, step = 0.02): BodyMap {
  const [au, av, ao, dir] = AXES[side], u0 = side === 'left' ? -2.4 : -1.3, nu = Math.round((-2 * u0) / step) + 1, v0 = side === 'top' ? -2.4 : 0, nv = Math.round((side === 'top' ? 4.8 : 1.6) / step) + 1;
  const out = new Float32Array(nu * nv).fill(Number.NaN), what = new Uint8Array(nu * nv);
  for (const g of [body, glass]) {
    const p = g.getAttribute('position').array, own = g.getAttribute('surface'), t = g.index!.array;
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3, cu = p[c + au], cv = p[c + av], ax = p[a + au] - cu, ay = p[a + av] - cv, bx = p[b + au] - cu, by = p[b + av] - cv, area = ax * by - bx * ay;
      if (Math.abs(area) < 1e-9) continue;
      const kind = g === glass ? GLASS : own.getW(t[i]) > 0.5 ? PAINT : OTHER;
      const lo = (k: number, from: number): number => Math.max(0, Math.ceil((Math.min(p[a + k], p[b + k], p[c + k]) - from) / step)), hi = (k: number, from: number, n: number): number => Math.min(n - 1, Math.floor((Math.max(p[a + k], p[b + k], p[c + k]) - from) / step));
      for (let y = lo(av, v0); y <= hi(av, v0, nv); y++) for (let x = lo(au, u0); x <= hi(au, u0, nu); x++) {
        const du = u0 + x * step - cu, dv = v0 + y * step - cv, k = (du * by - bx * dv) / area, m = (ax * dv - du * ay) / area;
        if (k < -1e-4 || m < -1e-4 || k + m > 1.0001) continue;
        const reach = k * p[a + ao] + m * p[b + ao] + (1 - k - m) * p[c + ao], at = y * nu + x;
        if (!(out[at] * dir >= reach * dir)) { out[at] = reach; what[at] = kind; }
      }
    }
  }
  return { side, u0, v0, step, nu, nv, out, what };
}
