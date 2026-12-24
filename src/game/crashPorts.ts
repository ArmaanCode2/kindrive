// What the crash code (crashDirector.ts, crashFlow.ts, game.ts) asks of the simulation (P4, workstream B):
// the crash, hard hits, new traffic hits and ragdolls from the snapshot, and the ejection, ragdoll and claim
// calls. Everything goes through CrashSim so the crash logic is testable with fakes; SimulationCrashApi is
// the real one over Simulation. Its state is world coordinates (snapshot.crash, crash events, hits); ragdoll
// poses are physics (render) coordinates like the car's.
//
// B's rules kept here and in the callers: hardHit and newHits are per physics step (read after every step);
// snapshot.crash is one reused object, held until restartRun; ejectOccupants returns ids for a prefix of
// `seats` in an array the next call reuses (callers copy them, and pass the seat that matters first).
//
// No three.js and no DOM here.
import type { BodyMotion, BodyState, CrashReport } from '../net/protocol';
import type { CarId } from '../vehicle/cars';
import type { Simulation } from './simulation';
import type { Pose } from './snapshot';

/** A hard crash as the simulation reports it: the car just before the impact, the impact direction, when, and how it moves on. */
export interface SimCrash extends CrashReport {
  runMs: number;
  after: BodyMotion;
}

/** A traffic car this client's car hit on a step (world coordinates), to be claimed. */
export interface NewHit {
  id: number;
  state: BodyState;
}

/** An active ragdoll: one pose per AVATAR_PARTS entry, physics coordinates like the car's. */
export interface RagdollState {
  id: number;
  seat: number;
  parts: Pose[];
  /** The step before, for interpolation (E's RagdollView and ragdollPelvis use it). */
  prev?: Pose[];
}

/** Everything the crash flow reads from and asks of the simulation. */
export interface CrashSim {
  crash(): SimCrash | null;
  hardHit(): number;
  newHitCount(): number;
  newHit(i: number): NewHit;
  ragdollCount(): number;
  ragdoll(i: number): RagdollState;
  /**
   * World-coordinate crash; ids for a prefix of `seats` (reused array: copy it). `own`: our own car's crash
   * (only then may the ragdolls collide with cars; a remote crash's never do).
   */
  ejectOccupants(crash: CrashReport, seed: number, seats: number[], own: boolean, car: CarId): readonly number[];
  releaseRagdoll(id: number): void;
  setRagdollCap(n: number): void;
  setFollowedRagdoll(id: number): void;
  hostRagdolls(worldZ: number): void;
  stepRagdolls(): void;
  applyClaim(id: number): void;
  /** Traffic car `id` has left this simulation's schedule (we hit it, or its claim was applied). */
  isOffSchedule(id: number): boolean;
  /** Where traffic car `id` we hit, or (-1) our own car, is now, in world coordinates; false: not in this simulation (any more). */
  wreckPose(id: number, out: BodyState): boolean;
  /** And how it moves: velocity and spin into `out`. */
  wreckMotion(id: number, out: BodyState): void;
}

/** The real simulation behind CrashSim. */
export class SimulationCrashApi implements CrashSim {
  constructor(private readonly sim: Simulation) {}

  crash(): SimCrash | null { return this.sim.snapshot.crash; }
  hardHit(): number { return this.sim.snapshot.hardHit; }
  newHitCount(): number { return this.sim.snapshot.newHitCount; }
  newHit(i: number): NewHit { return this.sim.snapshot.newHits[i]; }
  ragdollCount(): number { return this.sim.snapshot.ragdollCount; }
  ragdoll(i: number): RagdollState { return this.sim.snapshot.ragdolls[i]; }
  ejectOccupants(crash: CrashReport, seed: number, seats: number[], own: boolean, car: CarId): readonly number[] {
    return this.sim.ejectOccupants(crash, seed, seats, own, undefined, car);
  }
  releaseRagdoll(id: number): void { this.sim.releaseRagdoll(id); }
  setRagdollCap(n: number): void { this.sim.setRagdollCap(n); }
  setFollowedRagdoll(id: number): void { this.sim.setFollowedRagdoll(id); }
  hostRagdolls(worldZ: number): void { this.sim.hostRagdolls(worldZ); }
  stepRagdolls(): void { this.sim.stepRagdolls(); }
  applyClaim(id: number): void { this.sim.applyClaim(id); }
  isOffSchedule(id: number): boolean { return this.sim.snapshot.removedIds.has(id); }
  wreckPose(id: number, out: BodyState): boolean { return this.sim.wreckPose(id, out); }
  wreckMotion(id: number, out: BodyState): void { this.sim.wreckMotion(id, out); }
}

/** A pose in world coordinates (z includes the floating origin). */
export interface WorldPose {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
}

export const newWorldPose = (): WorldPose => ({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
