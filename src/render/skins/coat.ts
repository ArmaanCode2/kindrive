// The paint of a car that has pictures (index.ts): the same material as every other car's, with the pictures of this one.
import type * as THREE from 'three';
import type { CarId } from '../../vehicle/cars';
import { patchSurface, type SurfaceKind } from '../worldShading';
import { isPictured, skinOf } from './index';

const made = new WeakMap<THREE.Material, Map<CarId, THREE.Material>>();
/** `base` (made by patchSurface) as the car `id` wears it: `base` itself for a car without pictures. `id` has to be the car whose shape is drawn (shownAs). */
export function coatOf(base: THREE.Material, id: CarId): THREE.Material {
  const kind = base.userData.kind as SurfaceKind | undefined;
  if (!isPictured(id) || !kind) return base; // (a plain material, as in the studio and in tests, has no such shader)
  let all = made.get(base); if (!all) made.set(base, (all = new Map()));
  let m = all.get(id);
  if (!m) all.set(id, (m = patchSurface((base as THREE.MeshLambertMaterial).clone(), kind, skinOf(id))));
  return m;
}
