// Orientation of a traffic car following its lane: yaw from the road direction and pitch from the
// grade, built with sqrt half-angle formulas (no trig), so physics and rendering agree on every browser.

import type { Road } from '../world/road';

export interface QuatLike { x: number; y: number; z: number; w: number }

/**
 * tx, tz: unit horizontal road direction toward +Z. grade: rise per metre toward +Z.
 * reversed: the car drives toward -Z (oncoming carriageway).
 */
export function laneQuaternion(tx: number, tz: number, grade: number, reversed: boolean, out: QuatLike): QuatLike {
  // Yaw: heading (sin, cos) = (tx, tz), turned around for oncoming cars.
  const sinYaw = reversed ? -tx : tx;
  const cosYaw = reversed ? -tz : tz;
  const cy = Math.sqrt(Math.max(0, (1 + cosYaw) / 2));
  const sy = (sinYaw >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, (1 - cosYaw) / 2));
  // Pitch about the car's own x axis; nose up means a negative angle (rotating +Z toward +Y).
  const g = reversed ? -grade : grade;
  const inv = 1 / Math.sqrt(1 + g * g);
  const cosP = inv;
  const sinP = -g * inv;
  const cx = Math.sqrt(Math.max(0, (1 + cosP) / 2));
  const sx = (sinP >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, (1 - cosP) / 2));
  // q = yaw * pitch
  out.w = cy * cx;
  out.x = cy * sx;
  out.y = sy * cx;
  out.z = -sy * sx;
  return out;
}

/** Speed (x, z) of a scheduled car, and how it stands: it faces where it goes, also from lane to lane. */
export function carHeading(road: Road, car: { z: number; offset: number; velocity: number; offsetSpeed: number }, vel: { x: number; z: number }, out: QuatLike): QuatLike {
  road.laneVelocity(car.z, car.offset, car.velocity, car.offsetSpeed, vel);
  const reversed = car.velocity < 0, n = (reversed ? -1 : 1) / Math.sqrt(vel.x * vel.x + vel.z * vel.z);
  return laneQuaternion(vel.x * n, vel.z * n, road.elevationSlope(car.z), reversed, out);
}
