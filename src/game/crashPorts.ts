// Phase 4 adapter points: the crash flow (workstream C) calls the simulation's crash, ragdoll and claim API
// (workstream B) and the render pieces (workstream E), which are built in parallel. Everything the game
// code calls goes through the two interfaces below, so the crash logic is testable with fakes and the
// merge touches this file only:
//
// - CrashSim: B's names exactly as the Phase 4 brief gives them (snapshot.crash, hardHit, newHits /
//   newHitCount, ragdolls / ragdollCount; sim.ejectOccupants, releaseRagdoll, setRagdollCap,
//   setFollowedRagdoll, hostRagdolls, stepRagdolls, applyClaim). simulationCrashApi() reads them through
//   one Partial view, so before B lands every call is a no-op, and after B lands (same names) they are
//   live without an edit. Once merged, the Partial casts can become direct calls.
// - CrashRender: E's camera shake, windshield, ragdoll view, ragdoll camera and ghost-wreck model. Game
//   builds it from E's exports at merge; until then it uses a fallback (see crashRenderFallback.ts).
//
// No three.js and no DOM here.
import type { BodyState, CrashReport } from '../net/protocol';
import type { Pose, SimSnapshot } from './snapshot';

/** A hard crash as the simulation reports it: the car just before the impact, the impact direction, when. */
export interface SimCrash extends CrashReport {
  runMs: number;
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
}

/** B's snapshot fields (brief, section B). */
export interface CrashSnapshotFields {
  crash: SimCrash | null;
  hardHit: number;
  newHits: NewHit[];
  newHitCount: number;
  ragdolls: RagdollState[];
  ragdollCount: number;
}

/** B's simulation methods (brief, section B). */
export interface CrashSimMethods {
  ejectOccupants(crash: CrashReport, seed: number, seats: number[]): number[];
  releaseRagdoll(id: number): void;
  setRagdollCap(n: number): void;
  setFollowedRagdoll(id: number): void;
  hostRagdolls(worldZ: number): void;
  stepRagdolls(): void;
  applyClaim(id: number): void;
}

/** Everything the crash flow reads from and asks of the simulation. */
export interface CrashSim extends CrashSimMethods {
  crash(): SimCrash | null;
  hardHit(): number;
  newHitCount(): number;
  newHit(i: number): NewHit;
  ragdollCount(): number;
  ragdoll(i: number): RagdollState;
}

/**
 * Coordinate frame of `snapshot.crash` and of the crash given to `ejectOccupants` (not stated in the brief).
 * true: world coordinates, like the protocol's CrashReport (the room's crash event goes straight in).
 * false: physics coordinates (world z minus the floating origin); the adapter converts both ways.
 */
export const CRASH_STATE_IN_WORLD = true;

/** The simulation pieces the adapter needs (Simulation satisfies it). */
export interface SimLike {
  readonly snapshot: SimSnapshot;
  readonly physics: { originZ: number };
}

const NO_HIT: NewHit = {
  state: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 },
  id: -1,
};
const NO_RAGDOLL: RagdollState = { id: -1, seat: -1, parts: [] };
const NO_IDS: number[] = [];

/** Adapter over the real Simulation: B's names, read through a Partial view until B is merged. */
export class SimulationCrashApi implements CrashSim {
  private readonly worldCrash: SimCrash = {
    px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1, runMs: 0,
  };
  private readonly simCrash: CrashReport = { ...this.worldCrash };

  constructor(private readonly sim: SimLike) {}

  private get snap(): Partial<CrashSnapshotFields> {
    return this.sim.snapshot as SimSnapshot & Partial<CrashSnapshotFields>;
  }

  private get api(): Partial<CrashSimMethods> {
    return this.sim as SimLike & Partial<CrashSimMethods>;
  }

  /** The crash in world coordinates (converted from physics coordinates if B reports those). */
  crash(): SimCrash | null {
    const c = this.snap.crash;
    if (!c) return null;
    if (CRASH_STATE_IN_WORLD) return c;
    Object.assign(this.worldCrash, c);
    this.worldCrash.pz = c.pz + this.sim.physics.originZ;
    return this.worldCrash;
  }

  hardHit(): number {
    const v = this.snap.hardHit;
    return typeof v === 'number' && v > 0 ? v : 0;
  }

  newHitCount(): number {
    return this.snap.newHitCount ?? 0;
  }

  newHit(i: number): NewHit {
    return this.snap.newHits?.[i] ?? NO_HIT;
  }

  ragdollCount(): number {
    return this.snap.ragdollCount ?? 0;
  }

  ragdoll(i: number): RagdollState {
    return this.snap.ragdolls?.[i] ?? NO_RAGDOLL;
  }

  /** `crash` in world coordinates (as the room sends it). */
  ejectOccupants(crash: CrashReport, seed: number, seats: number[]): number[] {
    const eject = this.api.ejectOccupants;
    if (!eject) return NO_IDS;
    let c = crash;
    if (!CRASH_STATE_IN_WORLD) {
      Object.assign(this.simCrash, crash);
      this.simCrash.pz = crash.pz - this.sim.physics.originZ;
      c = this.simCrash;
    }
    return eject.call(this.sim, c, seed, seats) ?? NO_IDS;
  }

  releaseRagdoll(id: number): void { this.api.releaseRagdoll?.call(this.sim, id); }
  setRagdollCap(n: number): void { this.api.setRagdollCap?.call(this.sim, n); }
  setFollowedRagdoll(id: number): void { this.api.setFollowedRagdoll?.call(this.sim, id); }
  hostRagdolls(worldZ: number): void { this.api.hostRagdolls?.call(this.sim, worldZ); }
  stepRagdolls(): void { this.api.stepRagdolls?.call(this.sim); }
  applyClaim(id: number): void { this.api.applyClaim?.call(this.sim, id); }
}

/** A pose in world coordinates (z includes the floating origin). */
export interface WorldPose {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
}

export const newWorldPose = (): WorldPose => ({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

/**
 * Workstream E's render pieces as game.ts calls them. Built in game.ts from E's exports at merge (see
 * createCrashRender there); crashRenderFallback.ts is what runs until then.
 */
export interface CrashRender {
  /** Camera shake for a hit of `dv` m/s (E: amplitude from Δv, decays in about 0.4 s). */
  shake(dv: number): void;
  /** Own car's windshield: 0 clear (new run), 1 cracked (hard hit), 2 shattered with a glass burst (crash). */
  setWindshield(level: 0 | 1 | 2): void;
  /** Draw the active ragdolls (snapshot poses, physics = render coordinates), interpolated by `alpha`. */
  drawRagdolls(sim: CrashSim, alpha: number): void;
  /**
   * Ragdoll camera: follow this pelvis pose (render coordinates) from behind and above, smoothed. Returns
   * false when there is no ragdoll camera (the game then chases the pelvis with the normal rig).
   */
  followRagdoll(pelvis: Pose, dt: number): boolean;
  /** Leave the ragdoll camera (back to the normal camera modes). */
  stopRagdollCamera(): void;
  /**
   * E's ghost-wreck model: where a wreck that was in `state` is `tSeconds` later, coasting to rest on or
   * above the road (`roadY(z)` gives the road height at world z). World coordinates in and out.
   */
  ghostWreckPose(state: BodyState, tSeconds: number, roadY: (z: number) => number, out: WorldPose): WorldPose;
  /** Before and after the frame's traffic ghost wrecks. */
  beginGhosts(): void;
  endGhosts(): void;
  /**
   * A claimed traffic car's ghost wreck, render coordinates, model origin at road level (as the traffic
   * renderer takes it). False when there is no ghost view: the game then draws it as an ordinary traffic car.
   */
  addTrafficGhost(model: number, colorIndex: number, pos: Vec3Like, rot: QuatLike): boolean;
}

export interface Vec3Like { x: number; y: number; z: number }
export interface QuatLike { x: number; y: number; z: number; w: number }
