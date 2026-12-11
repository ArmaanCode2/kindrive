// When a kinematic traffic car must become a real dynamic body (before contact, not after):
// a kinematic body acts as infinite mass, so a late promotion turns a rear-end into a wall hit.
// Inputs are traffic-minus-player horizontal position (dx, dz) and velocity (dvx, dvz) in m/s,
// and `extent`, roughly the sum of both cars' half-lengths.

const PROMOTE_GAP = 12;
const PROMOTE_CLOSING = 3;
const PROMOTE_TTC = 0.25;
const DEMOTE_GAP = 20;

function gapAndClosing(dx: number, dz: number, dvx: number, dvz: number, extent: number): { gap: number; closing: number } {
  const dist = Math.hypot(dx, dz);
  const gap = Math.max(0, dist - extent);
  const closing = dist > 1e-6 ? -(dx * dvx + dz * dvz) / dist : 0;
  return { gap, closing };
}

export function shouldPromote(dx: number, dz: number, dvx: number, dvz: number, extent: number): boolean {
  const { gap, closing } = gapAndClosing(dx, dz, dvx, dvz, extent);
  if (gap < PROMOTE_GAP && closing > PROMOTE_CLOSING) return true;
  return closing > 0 && gap / closing < PROMOTE_TTC;
}

export function shouldDemote(dx: number, dz: number, dvx: number, dvz: number, extent: number): boolean {
  const { gap, closing } = gapAndClosing(dx, dz, dvx, dvz, extent);
  return gap > DEMOTE_GAP && closing <= 0;
}
