// Where the outside of a car is: what sits on it (lamps, indicators) is placed by this, not by hand.

/** Which way one looks: what runs across (0: x, seen from an end; 2: z, seen from the side), and from how far out on. */
export interface Look { across: 0 | 2; from: number }
const ENDS: Look = { across: 0, from: 1 };

/**
 * How far triangles (points `p`, x y z each; `t` three points a triangle, null: in their order) reach along z, to the
 * front (`dir` 1) or the back (-1), at these places (x, y). No triangle there: -Infinity * dir. `keep`: only these triangles.
 * With another `look` along x, to the left (1) or the right (-1), at the places (z, y).
 */
export function skin(p: ArrayLike<number>, t: ArrayLike<number> | null, dir: number, at: readonly (readonly [number, number])[], keep?: (point: number) => boolean, look: Look = ENDS): number[] {
  const n = t ? t.length : p.length / 3, found = at.map(() => -Infinity), u0 = look.across, out = 2 - u0;
  for (let i = 0; i < n; i += 3) {
    const a = 3 * (t ? t[i] : i), b = 3 * (t ? t[i + 1] : i + 1), c = 3 * (t ? t[i + 2] : i + 2);
    if (p[a + out] * dir < look.from || (keep && !keep(a / 3))) continue; // the ends of the car only
    const cx = p[c + u0], cy = p[c + 1], ax = p[a + u0] - cx, ay = p[a + 1] - cy, bx = p[b + u0] - cx, by = p[b + 1] - cy, area = ax * by - bx * ay;
    if (Math.abs(area) < 1e-9) continue;
    for (let k = 0; k < at.length; k++) {
      const x = at[k][0] - cx, y = at[k][1] - cy, u = (x * by - bx * y) / area, v = (ax * y - x * ay) / area;
      if (u >= 0 && v >= 0 && u + v <= 1) found[k] = Math.max(found[k], (u * p[a + out] + v * p[b + out] + (1 - u - v) * p[c + out]) * dir);
    }
  }
  return found.map((z) => z * dir);
}
