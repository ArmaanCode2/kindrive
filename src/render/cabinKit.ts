// What the driver sits in (P7C): the inside of the car's model (playerModels.ts) as the cockpit draws it, with the glass before it.
// Car-local: +Z ahead, +X left, y from the physics body's origin (0.57 m above the road). How it is lit stands in interior.ts,
// where displays, mirrors and hands are in cars/<id>.ts.
import * as THREE from 'three';
import type { CarId } from '../vehicle/cars';
import { ORIGIN } from '../vehicle/shapes';
import { cabinParts, drawable, insideSteps, known, playerCar, type Level } from './playerModels';

export interface Cabin {
  /** Everything that stands still, but the frames. */
  fixed: THREE.BufferGeometry;
  /** Pillars and roof: seen from both sides. */
  frame: THREE.BufferGeometry;
  /** The steering wheel, radius 1, facing -Z. */
  rim: THREE.BufferGeometry;
  /** The windscreen from inside: `uv` 0..1, `onGlass` metres from its middle and up from its lower edge, on a glass of the usual width. */
  screen: THREE.BufferGeometry;
  /** The glass as a plane where the wipers move: its lower edge in the middle, the direction up along it, and how wide it is against the usual one. */
  low: THREE.Vector3;
  up: THREE.Vector3;
  wide: number;
}

const NOTHING = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
/** Half the width of the glass the wipers are made for, metres. */
const USUAL = 0.72;

const cabins = new Map<string, Cabin>();
/** The inside of a car in the detail of a quality level (0 to 2), or of Low while that is not here. */
export function cabinOf(car: CarId, wanted = 2): Cabin {
  const id = known(car), level = Math.min(2, drawable(id, wanted)) as Level, key = `${id} ${level}`;
  let c = cabins.get(key);
  if (!c) cabins.set(key, (c = build(id, level)));
  return c;
}

/** One that was made elsewhere (maker.ts). */
export function takeCabin(id: CarId, level: Level, made: Cabin): void { if (!cabins.has(`${id} ${level}`)) cabins.set(`${id} ${level}`, made); }

/** What has to be made for it, in pieces of a few milliseconds each. */
export const cabinSteps = (id: CarId, level: Level): (() => void)[] => (cabins.has(`${known(id)} ${Math.min(2, drawable(known(id), level))}`) ? [] : [...insideSteps(id, level), () => void cabinOf(id, level)]);

const lowered = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.clone().translate(0, -ORIGIN, 0);

function build(id: CarId, level: Level): Cabin {
  const parts = cabinParts(id, level), screen = lowered(playerCar(id, level).screen);
  // The middle line of the glass, from its lower edge up.
  const mesh = new THREE.Mesh(screen, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), line: THREE.Vector3[] = [], box = new THREE.Box3().setFromObject(mesh), from = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= 24; i++) { ray.set(from.set(0.01, -1, box.max.z - 0.02 - (i / 24) * (box.max.z - box.min.z - 0.04)), up); const hit = ray.intersectObject(mesh, false)[0]; if (hit) line.push(hit.point.clone().setX(0)); }
  if (line.length < 2) line.splice(0, 2, new THREE.Vector3(0, box.min.y, box.max.z), new THREE.Vector3(0, box.max.y, box.min.z));
  const low = line[0], along = new THREE.Vector3().subVectors(line[Math.floor(line.length * 0.6)], low).setX(0).normalize(), wide = box.max.x / USUAL;
  const at = screen.getAttribute('position'), on = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) { on[i * 2] = at.getX(i) / wide; on[i * 2 + 1] = ((at.getY(i) - low.y) * along.y + (at.getZ(i) - low.z) * along.z) / wide; }
  screen.setAttribute('onGlass', new THREE.BufferAttribute(on, 2));
  return { fixed: lowered(parts.cabin), frame: parts.shell ? lowered(parts.shell) : NOTHING, rim: parts.rim ?? NOTHING, screen, low, up: along, wide };
}
