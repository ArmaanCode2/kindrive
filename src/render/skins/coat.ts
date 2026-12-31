// The paint of a car that has one of its own, with pictures on it (index.ts) or without (../paints.ts): the same material as every other car's, with what belongs to this one.
import type * as THREE from 'three';
import type { CarId } from '../../vehicle/cars';
import { paintOf } from '../paints';
import { patchSurface, type SurfaceKind } from '../worldShading';
import { isPictured, skinOf } from './index';

const made = new WeakMap<THREE.Material, Map<CarId, THREE.Material>>();
/** `base` (made by patchSurface) as the car `id` wears it: `base` itself for a car in its driver's colour, and for a police car without pictures, whose paint is that of all police cars. `id` has to be the car whose shape is drawn (shownAs). */
export function coatOf(base: THREE.Material, id: CarId, police = false): THREE.Material {
  const kind = base.userData.kind as SurfaceKind | undefined, skin = isPictured(id) ? skinOf(id) : null, paint = police ? null : paintOf(id);
  if ((!skin && !paint) || !kind) return base; // (a plain material, as in the studio and in tests, has no such shader)
  let all = made.get(base); if (!all) made.set(base, (all = new Map()));
  let m = all.get(id);
  if (!m) all.set(id, (m = patchSurface((base as THREE.MeshLambertMaterial).clone(), kind, skin, paint)));
  return m;
}
