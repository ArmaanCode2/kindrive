// Rapier world wrapper: collision groups, the fixed 60 Hz step, and the floating origin.
// Physics and render coordinates are world coordinates minus (0, 0, originZ), so numbers
// stay small however far the run goes. Only z is rebased: the road's x and y stay bounded.
import RAPIER from '@dimforge/rapier3d-compat';

export { RAPIER };

export const GROUP = {
  WORLD: 0x0001,
  CAR: 0x0002,
  TRAFFIC: 0x0004,
  RAGDOLL: 0x0008,
  /** Stand-ins of friends' cars (game/bumpCars.ts): they touch our own car, nothing else. */
  FRIEND: 0x0010,
} as const;

/** Rapier interaction groups: 16-bit membership in the high bits, 16-bit filter in the low bits. */
export function groups(member: number, filter: number): number {
  return ((member & 0xffff) << 16) | (filter & 0xffff);
}

/** Rapier's rule: two colliders interact only if each one's membership is in the other's filter. */
export function interacts(a: number, b: number): boolean {
  const memberA = a >>> 16, filterA = a & 0xffff;
  const memberB = b >>> 16, filterB = b & 0xffff;
  return (memberA & filterB) !== 0 && (memberB & filterA) !== 0;
}

let ready: Promise<void> | null = null;

/** Load the Rapier wasm once. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export const PHYSICS_DT = 1 / 60;

export class PhysicsWorld {
  readonly world: RAPIER.World;
  readonly events: RAPIER.EventQueue;
  /** World z that maps to physics/render z = 0. */
  originZ = 0;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = PHYSICS_DT;
    // After every step Rapier's script asks for every body and collider, some hundreds, whether it is new or gone: only the tearing of
    // soft bodies makes or removes any by itself, and there are none here. It was most of a drive's garbage.
    this.world.mapNewSoftBodies = () => {};
    this.events = new RAPIER.EventQueue(true);
  }

  step(): void {
    this.world.step(this.events);
  }

  localZ(worldZ: number): number {
    return worldZ - this.originZ;
  }

  dispose(): void {
    this.events.free();
    this.world.free();
  }
}
