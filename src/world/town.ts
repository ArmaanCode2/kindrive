// The houses of a town (P7C): boxes the shader gives walls, windows and lights (worldShading.ts, KD_TOWN). Where they
// stand is a pure function of seed and place.
import * as THREE from 'three';
import { hashInts, unit } from '../core/prng';
import { underBridge } from './landmarks';
import { regionAt, regionEnd, regionStart, shareOf, TOWN } from './regions';
import { ROAD } from './road';

/** Houses in 100 m, both sides together: a row along the road and one behind it, each house with something on its roof. */
export const HOUSES = 18, HOUSE_BOXES = HOUSES * 2;
export interface House { z: number; offset: number; /** Along the road, up, and away from it, metres. */ long: number; high: number; deep: number; r: number; g: number; b: number }

const WALLS: readonly (readonly [number, number, number])[] = [[0.62, 0.58, 0.52], [0.5, 0.5, 0.52], [0.66, 0.6, 0.48], [0.46, 0.3, 0.24], [0.3, 0.33, 0.38], [0.7, 0.68, 0.64], [0.38, 0.27, 0.22], [0.24, 0.29, 0.35]];

export function houseAt(seed: number, z0: number, chunk: number, i: number, h: House): boolean {
  const u = (k: number) => unit(hashInts(seed, 521, chunk, i, k)), front = i < 10, side = i % 2 ? 1 : -1, row = front ? 5 : 4;
  const slot = Math.floor((front ? i : i - 10) / 2);
  h.z = z0 + ((slot + 0.5) * 100) / row;
  const town = shareOf(seed, h.z, TOWN);
  if (town < 0.35 + 0.6 * u(0) || u(1) > (front ? 0.88 : 0.95)) return false;
  // Low at the edge of town, towers in the middle.
  const n = regionAt(h.z), middle = 1 - Math.abs((h.z - regionStart(n)) / (regionEnd(n) - regionStart(n)) - 0.5) * 2, tall = middle * middle;
  h.long = (100 / row) * (0.62 + 0.24 * u(2));
  h.deep = front ? 11 + 6 * u(3) : 16 + 10 * u(3);
  h.high = (front ? 6.6 : 9.9) + 3.3 * Math.floor((front ? 2 + 7 * tall : 3 + 17 * tall) * u(4));
  h.offset = side * (ROAD.outerEdge + (front ? 10.5 + 3 * u(5) : 40 + 22 * u(5)) + h.deep / 2);
  const w = WALLS[Math.floor(u(6) * WALLS.length)], l = 0.85 + 0.3 * u(7);
  h.r = w[0] * l; h.g = w[1] * l; h.b = w[2] * l;
  return !underBridge(seed, h.z, h.offset);
}

/** A box 1 m along each side, standing on the ground. */
export function houseGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed(), n = g.getAttribute('position').count;
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return g;
}
