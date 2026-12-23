// The cars of the game (P7): which model stands for which traffic slot and for which player car, at what size. Meshes are
// built on first use and shared by everyone who draws that car (traffic, wrecks, players).
import * as THREE from 'three';
import { hashInts } from '../core/prng';
import type { CarId } from '../vehicle/cars';
import { buildCar, withWheels, type CarModelName, type CarSizeWanted, type Lamps } from './carBuild';
import { HERO_WHEEL, heroBody, heroLamps, heroWheel, heroWhole, type HeroBody, type HeroId } from './heroCars';

/** Traffic as drawn. The first six sit in the order of MODELS (traffic/conveyor.ts); the others are varieties of them. */
export const LOOKS = ['hatch', 'sedan', 'suv', 'van', 'truck', 'bus', 'roadster', 'taxi', 'pickup'] as const;
export type Look = (typeof LOOKS)[number];

/** Outer sizes as in MODELS: a variety keeps the length and width of its slot. */
const SIZES: Record<Look, CarSizeWanted & { tyre: number }> = {
  hatch: { length: 3.9, width: 1.72, roof: 1.43, wheelRadius: 0.31, tyre: 0.23 },
  sedan: { length: 4.6, width: 1.8, roof: 1.42, wheelRadius: 0.33, tyre: 0.24 },
  suv: { length: 4.7, width: 1.9, roof: 1.76, wheelRadius: 0.37, tyre: 0.26 },
  van: { length: 5.0, width: 1.95, roof: 2.17, wheelRadius: 0.35, tyre: 0.25 },
  truck: { length: 8.5, width: 2.45, roof: 3.5, wheelRadius: 0.46, tyre: 0.34 },
  bus: { length: 11.5, width: 2.5, roof: 3.35, wheelRadius: 0.48, tyre: 0.34 },
  roadster: { length: 4.6, width: 1.84, roof: 1.27, wheelRadius: 0.34, tyre: 0.27 },
  taxi: { length: 4.6, width: 1.8, roof: 1.42, wheelRadius: 0.33, tyre: 0.24 },
  pickup: { length: 4.7, width: 1.9, roof: 1.74, wheelRadius: 0.38, tyre: 0.27 },
};

/** Looks whose model has another name in the data. */
const MODEL: Partial<Record<Look, CarModelName>> = { roadster: 'sports' };

/** Eight kinds of each slot, so a share of 1 in 8 is the smallest. */
const VARIETIES: readonly (readonly Look[])[] = [
  ['hatch'],
  ['sedan', 'sedan', 'sedan', 'sedan', 'sedan', 'roadster', 'roadster', 'taxi'],
  ['suv', 'suv', 'suv', 'suv', 'suv', 'pickup', 'pickup', 'pickup'],
  ['van'], ['truck'], ['bus'],
];

/** Index into LOOKS for a traffic car: the same on every screen, and when it is hit or claimed. */
export function lookOf(model: number, id: number): number {
  const v = VARIETIES[model] ?? VARIETIES[0];
  return LOOKS.indexOf(v.length === 1 ? v[0] : v[hashInts(0x6c6f6f6b, id) % v.length]);
}

/** What lights and spray need to know about a car. */
export interface DrawnCar { length: number; width: number; lamps: Lamps; /** In the middle of the back; burns only while braking. */ thirdLight?: { y: number; z: number } }

export interface TrafficCarMesh extends DrawnCar { near: THREE.BufferGeometry; far: THREE.BufferGeometry }
/** Looks that are drawn with a detailed car (heroCars.ts), and how much taller than that one they are. */
const HERO_LOOK: Partial<Record<Look, { car: HeroId; height: number }>> = { hatch: { car: 'hatchback', height: 1.06 }, sedan: { car: 'sedan', height: 1.08 }, roadster: { car: 'sports', height: 1.02 } };
const traffic = new Map<Look, TrafficCarMesh>();
export function trafficCar(look: Look): TrafficCarMesh {
  let c = traffic.get(look);
  if (!c) {
    const s = SIZES[look], hero = HERO_LOOK[look];
    if (hero) {
      const size = { length: s.length, width: s.width, height: hero.height };
      c = { length: s.length, width: s.width, lamps: heroLamps(hero.car, size), near: heroWhole(hero.car, 2, size), far: heroWhole(hero.car, 3, size) };
    } else {
      const model = MODEL[look] ?? (look as CarModelName), near = buildCar(model, s);
      c = { length: s.length, width: s.width, lamps: near.lamps, near: withWheels(near, s.wheelRadius, s.tyre, false), far: withWheels(buildCar(model, s, { far: true }), s.wheelRadius, s.tyre, true) };
    }
    traffic.set(look, c);
  }
  return c;
}

/** Physics decides the size and the axles of player cars (vehicle/playerCar.ts). */
export const PLAYER_SIZE = { length: 4.4, width: 1.8, wheelRadius: 0.34, axle: 1.36, track: 0.78 };

export interface PlayerCarMesh extends HeroBody, DrawnCar { /** Solid, with wheels, for faded wrecks. */ whole: THREE.BufferGeometry }
const players = new Map<string, PlayerCarMesh>();
/** A player's car. `level`: 0 in full, 1 for Mid and Low, 2 for far away. Lights and glass are the same at every level. */
export function playerCar(id: CarId, level = 1): PlayerCarMesh {
  const key = `${id} ${level}`;
  let c = players.get(key);
  if (!c) {
    const lamps = heroLamps(id);
    c = { ...heroBody(id, level), lamps, length: PLAYER_SIZE.length, width: PLAYER_SIZE.width, thirdLight: { y: lamps.tailY, z: lamps.tailZ }, whole: heroWhole(id, 2, undefined, false) };
    players.set(key, c);
  }
  return c;
}

/** The wheel of a player's car, its outside toward +X, and how it stands: its middle this much higher and further out than physics has it. */
export const playerWheel = (id: CarId, level = 1): THREE.BufferGeometry => heroWheel(id, level);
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
