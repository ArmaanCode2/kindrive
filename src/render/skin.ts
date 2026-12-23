// Where the outside of a car is: what sits on it (lamps, hazard lights) is placed by this, not by hand.

/**
 * How far triangles (points `p`, x y z each; `t` three points a triangle, null: in their order) reach along z, to the
 * front (`dir` 1) or the back (-1), at these places (x, y). No triangle there: -Infinity * dir. `keep`: only these triangles.
 */
export function skin(p: ArrayLike<number>, t: ArrayLike<number> | null, dir: number, at: readonly (readonly [number, number])[], keep?: (point: number) => boolean): number[] {
  const n = t ? t.length : p.length / 3, found = at.map(() => -Infinity);
  for (let i = 0; i < n; i += 3) {
    const a = 3 * (t ? t[i] : i), b = 3 * (t ? t[i + 1] : i + 1), c = 3 * (t ? t[i + 2] : i + 2);
    if (p[a + 2] * dir < 1 || (keep && !keep(a / 3))) continue; // the ends of the car only
    const cx = p[c], cy = p[c + 1], ax = p[a] - cx, ay = p[a + 1] - cy, bx = p[b] - cx, by = p[b + 1] - cy, area = ax * by - bx * ay;
    if (Math.abs(area) < 1e-9) continue;
    for (let k = 0; k < at.length; k++) {
      const x = at[k][0] - cx, y = at[k][1] - cy, u = (x * by - bx * y) / area, v = (ax * y - x * ay) / area;
      if (u >= 0 && v >= 0 && u + v <= 1) found[k] = Math.max(found[k], (u * p[a + 2] + v * p[b + 2] + (1 - u - v) * p[c + 2]) * dir);
    }
  }
  return found.map((z) => z * dir);
}
