// The cars of the game (P7): which model stands for which traffic slot and for which player car, at what size. Meshes are
// built on first use and shared by everyone who draws that car (traffic, wrecks, players).
import * as THREE from 'three';
import { hashInts } from '../core/prng';
import type { CarId } from '../vehicle/cars';
import type { Stand } from './groundShadows';
import { HERO_WHEEL, heroBody, heroLamps, heroWheel, heroWhole, heroWreck, type HeroBody, type HeroId, type HeroLamps, heroFineReady } from './heroCars';
import { asTaxi, vehicle, type VehicleName } from './vehicles';

/** Traffic as drawn. The first six sit in the order of MODELS (traffic/conveyor.ts); the others are varieties of them. */
export const LOOKS = ['hatch', 'sedan', 'suv', 'van', 'truck', 'bus', 'roadster', 'taxi', 'pickup', 'crossover'] as const;
export type Look = (typeof LOOKS)[number];

/** Outer sizes as in MODELS (a variety keeps the length and width of its slot), and which detailed car it is, so much taller. The others: vehicles.ts. */
const SHAPES: Record<Look, { length: number; width: number; hero?: HeroId; height?: number; own?: VehicleName }> = {
  hatch: { length: 3.9, width: 1.72, hero: 'hatchback', height: 1.06 },
  sedan: { length: 4.6, width: 1.8, hero: 'sedan', height: 1.08 },
  suv: { length: 4.7, width: 1.9, own: 'suv' },
  van: { length: 5.0, width: 1.95, own: 'van' },
  truck: { length: 8.5, width: 2.45, own: 'truck' },
  bus: { length: 11.5, width: 2.5, own: 'bus' },
  roadster: { length: 4.6, width: 1.84, hero: 'sports', height: 1.02 },
  taxi: { length: 4.6, width: 1.8, hero: 'sedan', height: 1.08 },
  pickup: { length: 4.7, width: 1.9, own: 'pickup' },
  crossover: { length: 4.7, width: 1.9, hero: 'hatchback', height: 1.22 },
};

/** Eight kinds of each slot, so a share of 1 in 8 is the smallest. */
const VARIETIES: readonly (readonly Look[])[] = [
  ['hatch'],
  ['sedan', 'sedan', 'sedan', 'sedan', 'sedan', 'roadster', 'roadster', 'taxi'],
  ['suv', 'suv', 'suv', 'crossover', 'crossover', 'crossover', 'pickup', 'pickup'],
  ['van'], ['truck'], ['bus'],
];

/** Index into LOOKS for a traffic car: the same on every screen, and when it is hit or claimed. */
export function lookOf(model: number, id: number): number {
  const v = VARIETIES[model] ?? VARIETIES[0];
  return LOOKS.indexOf(v.length === 1 ? v[0] : v[hashInts(0x6c6f6f6b, id) % v.length]);
}

/** What lights and spray need to know about a car. */
export interface DrawnCar { length: number; width: number; lamps: HeroLamps; /** How it stands on the road, for its shadow. */ stand: Stand; /** In the middle of the back; burns only while braking. */ thirdLight?: { y: number; z: number } }

/** Wheels and cabins of the vehicles made in code (vehicles.ts). */
const FEET: Record<VehicleName, { track: number; front: number; rear: number; rearHalf?: number; low: number; cabin: number }> = {
  van: { track: 0.85, front: 1.62, rear: -1.5, low: 0.24, cabin: 0.77 }, suv: { track: 0.82, front: 1.45, rear: -1.42, low: 0.26, cabin: 0.68 }, pickup: { track: 0.81, front: 1.5, rear: -1.5, low: 0.3, cabin: 0.24 },
  truck: { track: 1.0, front: 3.3, rear: -2.75, rearHalf: 0.55, low: 0.5, cabin: 0 }, bus: { track: 1.07, front: 3.55, rear: -3.3, low: 0.3, cabin: 0 },
};
const roofOf = (g: THREE.BufferGeometry): number => { if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox!.max.y; };
/** How one of the detailed cars stands, in the size it is drawn. */
const heroStand = (id: HeroId, body: THREE.BufferGeometry, length: number, width: number): Stand => ({
  length, width, low: 0.17, tall: roofOf(body), cabin: id === 'hatchback' ? 0.34 : 0.3, track: (HERO_WHEEL[id].x * width) / 1.8, front: (1.36 * length) / 4.4, rear: (-1.36 * length) / 4.4, rearHalf: 0,
});

export interface TrafficCarMesh extends DrawnCar { near: THREE.BufferGeometry; far: THREE.BufferGeometry; /** For the few right beside you; not every car has it. */ close?: THREE.BufferGeometry }
const traffic = new Map<Look, TrafficCarMesh>();
export function trafficCar(look: Look): TrafficCarMesh {
  let c = traffic.get(look);
  if (!c) {
    const { length, width, hero, height = 1, own } = SHAPES[look], both = <T>(make: (far: boolean) => T) => ({ near: make(false), far: make(true) });
    if (hero) {
      const size = { length, width, height }, made: { near: THREE.BufferGeometry; far: THREE.BufferGeometry; close?: THREE.BufferGeometry } = { ...both((far) => heroWhole(hero, far ? 3 : 2, size)), close: heroWhole(hero, 1, size) };
      if (look === 'taxi') { made.near.computeBoundingBox(); const roof = made.near.boundingBox!.max.y; Object.assign(made, both((far) => asTaxi(far ? made.far : made.near, roof, width, far)), { close: asTaxi(made.close!, roof, width, false) }); }
      c = { length, width, lamps: heroLamps(hero, size), stand: heroStand(hero, made.near, length, width), ...made };
    } else {
      const { near, far } = both((f) => vehicle(own!, f));
      c = { length, width, lamps: near.lamps, stand: { length, width, tall: roofOf(near.mesh), rearHalf: 0, ...FEET[own!] }, near: near.mesh, far: far.mesh };
    }
    traffic.set(look, c);
  }
  return c;
}

/** Physics decides the size and the axles of player cars (vehicle/playerCar.ts). */
export const PLAYER_SIZE = { length: 4.4, width: 1.8, wheelRadius: 0.34, axle: 1.36, track: 0.78 };

export interface PlayerCarMesh extends HeroBody, DrawnCar { /** Solid, with wheels, for faded wrecks. */ whole: THREE.BufferGeometry }
const players: Partial<Record<CarId, PlayerCarMesh[]>> = {};
/** A player's car. `level`: 0 in full, 1 for Mid and Low, 2 for far away. Lights and glass are the same at every level. */
export function playerCar(id: CarId, wanted = 1): PlayerCarMesh {
  const level = wanted === 0 && !heroFineReady() ? 1 : wanted;
  const levels = players[id] ?? (players[id] = []);
  let c = levels[level];
  if (!c) {
    const lamps = heroLamps(id);
    const hero = heroBody(id, level);
    c = { ...hero, lamps, stand: heroStand(id, hero.body, PLAYER_SIZE.length, PLAYER_SIZE.width), length: PLAYER_SIZE.length, width: PLAYER_SIZE.width, thirdLight: { y: lamps.tailY, z: lamps.thirdZ ?? lamps.tailZ }, whole: heroWreck(id) };
    levels[level] = c;
  }
  return c;
}

/** The wheel of a player's car, its outside toward +X (`fast`: as seen at speed), and how it stands: its middle this much higher and further out than physics has it. */
export const playerWheel = (id: CarId, level = 1, fast = false): THREE.BufferGeometry => heroWheel(id, level, fast);
export const wheelPlace = (id: CarId): { up: number; out: number } => ({ up: HERO_WHEEL[id].radius - PLAYER_SIZE.wheelRadius, out: HERO_WHEEL[id].x - PLAYER_SIZE.track });

/** Concatenate non-indexed geometries that all have position, normal and color. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const total = parts.reduce((s, g) => s + g.getAttribute(name).array.length, 0);
    const arr = new Float32Array(total);
    let off = 0;
    for (const g of parts) {
      arr.set(g.getAttribute(name).array as Float32Array, off);
      off += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  out.computeBoundingSphere();
  return out;
}
