// Ghost wrecks on this client's timeline (P4, plan 5.5). Another player's crashed car: when the crash takes
// effect on our timeline the car snaps to the crash pose with a WRECK_BLEND_MS blend from where we last drew
// it (a driver's extrapolated copy may have run past the obstacle), then coasts with E's ghost-wreck model
// from crashWreckStart (the crash pose with the motion after the impact). Your own wreck,
// once you stop driving the physics one, is frozen at its last pose. Player wrecks despawn once far behind
// the camera or long at rest. Claimed traffic cars leave the drawn schedule and coast from the claim state
// (ours too: drawn once we no longer simulate them); each knows how far it can slide, so the game culls by
// distance before running the model.
// World coordinates throughout; pooled records, no allocation after construction.
import {
  crashWreckStart, ghostWreckRestTime, PLAYER_REST_HEIGHT, trafficRestHeight, WRECK_SLIDE_DRAG, WRECK_SLIDE_FRICTION,
} from '../render/ghostWreck';
import { LANES, carsInRange, type TrafficCar } from '../traffic/conveyor';
import { MAX_CLAIMS_PER_RUN, MAX_PLAYERS, type BodyMotion, type BodyState, type CrashReport } from '../net/protocol';
import { newWorldPose, type WorldPose } from './crashPorts';
import { copyBodyState, newBodyState } from './runEvents';

/** The snap from the drawn pose to the crash pose takes this long (plan 5.5). */
export const WRECK_BLEND_MS = 100;
/** A player wreck this far behind the camera (world z) is gone for good. */
export const WRECK_DESPAWN_BEHIND = 300;
/** A player wreck at rest this long is gone for good, ms. */
export const WRECK_DESPAWN_REST_MS = 60_000;

/** Farthest E's model slides from speed `s0` (dv/dt = -A - k v), plus a metre of margin. */
function slideReach(s0: number): number {
  const a = WRECK_SLIDE_FRICTION, k = WRECK_SLIDE_DRAG;
  return (s0 > 0 ? s0 / k - (a / (k * k)) * Math.log(1 + (k * s0) / a) : 0) + 1;
}

/**
 * E's ghostWreckPose with the road bound in: the wreck's state `tSeconds` after `state`, resting with its
 * body origin `restHeight` above the road. `model`: traffic model, -1 for a player car.
 */
export type WreckModel = (state: BodyState, tSeconds: number, restHeight: number, out: BodyState, model: number) => BodyState;

interface PlayerWreck {
  active: boolean;
  /** Despawned this run: never started or frozen again until reset. */
  gone: boolean;
  /** Your own wreck: drawn at `from`, no model. */
  frozen: boolean;
  runMs: number;
  state: BodyState;
  blend: boolean;
  from: WorldPose;
  blendStart: number;
  /** Timeline time the wreck is at rest from (coasting: crash + rest time; frozen: first frozen), ms. */
  restAt: number;
  /** World z where it was last placed. */
  lastZ: number;
}

export interface TrafficWreck {
  id: number;
  runMs: number;
  model: number;
  colorIndex: number;
  state: BodyState;
  /** Our own claim: we simulate that wreck while we drive (draw the ghost only once we watch). */
  own: boolean;
  /** Farthest it can slide from its start, m. */
  reach: number;
}

function toPose(s: BodyState, out: WorldPose): WorldPose {
  out.px = s.px; out.py = s.py; out.pz = s.pz;
  out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
  return out;
}

function copyPose(from: WorldPose, to: WorldPose): void {
  to.px = from.px; to.py = from.py; to.pz = from.pz;
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
}

export class GhostWrecks {
  private readonly players: PlayerWreck[] = [];
  private readonly traffic: TrafficWreck[] = [];
  private trafficN = 0;
  /** Every claimed id this run (hidden from the schedule), also those past the drawn capacity. */
  private readonly claimed = new Set<number>();
  private readonly target = newWorldPose();
  private readonly tmp = newBodyState();

  constructor(readonly trafficCapacity = MAX_CLAIMS_PER_RUN) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.players.push({
        active: false, gone: false, frozen: false, runMs: 0, state: newBodyState(), blend: false, from: newWorldPose(), blendStart: 0,
        restAt: 0, lastZ: 0,
      });
    }
    for (let i = 0; i < trafficCapacity; i++) {
      this.traffic.push({ id: -1, runMs: 0, model: 0, colorIndex: 0, state: newBodyState(), own: false, reach: 0 });
    }
  }

  /**
   * A player car crashed at `runMs` (now on our timeline). `from`: where we last drew it, or null. `after`: how
   * it moved on after the impact, or null when the crash came without it.
   */
  startPlayer(slot: number, crash: CrashReport, runMs: number, nowMs: number, from: WorldPose | null, after: BodyMotion | null = null): void {
    const w = this.players[slot];
    if (!w || w.active || w.gone) return;
    w.active = true;
    w.frozen = false;
    w.runMs = runMs;
    crashWreckStart(crash, w.state, after);
    w.restAt = runMs + ghostWreckRestTime(w.state) * 1000;
    w.lastZ = crash.pz;
    w.blend = from !== null;
    if (from) copyPose(from, w.from);
    w.blendStart = nowMs;
  }

  /** The crash of `slot` did not happen after all (P5): no wreck, and a later crash of that car counts again. */
  cancelPlayer(slot: number): void {
    const w = this.players[slot];
    if (w) w.active = w.gone = w.frozen = w.blend = false;
  }

  /**
   * Your own wreck once the physics one is no longer drawn: held at `pose` (called every frame while the
   * physics one is on screen). `timelineMs`: now on the timeline, for the despawn.
   */
  freezePlayer(slot: number, pose: WorldPose, timelineMs = Number.NaN): void {
    const w = this.players[slot];
    if (!w || w.gone) return;
    if (!w.active || !w.frozen) w.restAt = timelineMs;
    w.active = true;
    w.frozen = true;
    copyPose(pose, w.from);
    w.lastZ = pose.pz;
  }

  /**
   * Drop player wrecks (ours too) that are WRECK_DESPAWN_BEHIND metres behind the camera, or have been at
   * rest WRECK_DESPAWN_REST_MS; once gone they stay gone this run.
   */
  despawnPlayers(timelineMs: number, cameraWorldZ: number): void {
    for (let i = 0; i < this.players.length; i++) {
      const w = this.players[i];
      if (!w.active) continue;
      const behind = w.lastZ < cameraWorldZ - WRECK_DESPAWN_BEHIND;
      const rested = timelineMs - w.restAt > WRECK_DESPAWN_REST_MS;
      if (behind || rested) {
        w.active = w.frozen = w.blend = false;
        w.gone = true;
      }
    }
  }

  hasPlayer(slot: number): boolean {
    return !!this.players[slot]?.active;
  }

  /** How long ago player car `slot` crashed, seconds; long ago for a wreck whose crash we did not see. */
  secondsSince(slot: number, timelineMs: number): number {
    const w = this.players[slot];
    return w && w.active && !w.frozen && timelineMs > w.runMs ? (timelineMs - w.runMs) / 1000 : 10;
  }

  /** The wreck of player car `slot` at `timelineMs` (local time `nowMs` for the blend). False if none. */
  playerPose(slot: number, timelineMs: number, nowMs: number, model: WreckModel, out: WorldPose): boolean {
    const w = this.players[slot];
    if (!w || !w.active) return false;
    if (w.frozen) {
      copyPose(w.from, out);
      return true;
    }
    const t = timelineMs > w.runMs ? (timelineMs - w.runMs) / 1000 : 0;
    toPose(model(w.state, t, PLAYER_REST_HEIGHT, this.tmp, -1), out);
    if (w.blend) {
      const k = (nowMs - w.blendStart) / WRECK_BLEND_MS;
      if (k >= 1) w.blend = false;
      else blendPose(w.from, out, k > 0 ? k : 0, this.target, out);
    }
    w.lastZ = out.pz;
    return true;
  }

  /**
   * Traffic car `id` was claimed (by someone else, or `own`: by us): hide it from the schedule and coast its
   * wreck from `state`.
   */
  addTraffic(id: number, state: BodyState, runMs: number, model: number, colorIndex: number, own = false): void {
    if (this.claimed.has(id)) return;
    this.claimed.add(id);
    if (this.trafficN >= this.trafficCapacity) return;
    const t = this.traffic[this.trafficN++];
    t.id = id;
    t.runMs = runMs;
    t.model = model;
    t.colorIndex = colorIndex;
    t.own = own;
    copyBodyState(state, t.state);
    t.reach = slideReach(Math.hypot(state.vx, state.vz));
  }

  /** Whether traffic wreck `i` can be anywhere in world z [zMin, zMax] (no model run: cull first). */
  trafficInRange(i: number, zMin: number, zMax: number): boolean {
    const w = this.traffic[i];
    return w.state.pz + w.reach >= zMin && w.state.pz - w.reach <= zMax;
  }

  isClaimed(id: number): boolean {
    return this.claimed.has(id);
  }

  get trafficCount(): number {
    return this.trafficN;
  }

  trafficAt(i: number): Readonly<TrafficWreck> {
    return this.traffic[i];
  }

  trafficPose(i: number, timelineMs: number, model: WreckModel, out: WorldPose): WorldPose {
    const w = this.traffic[i];
    const t = timelineMs > w.runMs ? (timelineMs - w.runMs) / 1000 : 0;
    return toPose(model(w.state, t, trafficRestHeight(w.model), this.tmp, w.model), out);
  }

  /** A new run (or back to the menu). */
  reset(): void {
    for (const w of this.players) w.active = w.gone = w.frozen = w.blend = false;
    this.trafficN = 0;
    this.claimed.clear();
  }
}

/**
 * `out` = `a` blended toward `b` by k (0..1): positions linearly, rotations by normalised lerp along the
 * short way. `scratch` holds `b` so `out` may be `b`.
 */
export function blendPose(a: WorldPose, b: WorldPose, k: number, scratch: WorldPose, out: WorldPose): WorldPose {
  copyPose(b, scratch);
  const s = 1 - k;
  out.px = a.px * s + scratch.px * k;
  out.py = a.py * s + scratch.py * k;
  out.pz = a.pz * s + scratch.pz * k;
  const dot = a.qx * scratch.qx + a.qy * scratch.qy + a.qz * scratch.qz + a.qw * scratch.qw;
  const sa = dot < 0 ? -s : s;
  let qx = a.qx * sa + scratch.qx * k;
  let qy = a.qy * sa + scratch.qy * k;
  let qz = a.qz * sa + scratch.qz * k;
  let qw = a.qw * sa + scratch.qw * k;
  const n = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= n; qy /= n; qz /= n; qw /= n;
  out.qx = qx; out.qy = qy; out.qz = qz; out.qw = qw;
  return out;
}

const LANE_SLOTS = 16777216; // conveyor ids: lane index * 2^24 + (slot & 0xffffff)
const laneFilter: number[] = [0];
const lookCars: TrafficCar[] = [];

/**
 * Model and colour of scheduled traffic car `id` (the schedule picks them per slot, so any time works):
 * the conveyor's id carries the lane and the slot (24-bit, sign-extended here). False if no car is there.
 */
export function scheduledCarLook(seed: number, id: number, tSeconds: number, out: { model: number; colorIndex: number }): boolean {
  const li = Math.floor(id / LANE_SLOTS);
  const lane = LANES[li];
  if (!lane || !Number.isFinite(tSeconds)) return false;
  const j24 = id - li * LANE_SLOTS;
  const j = j24 >= LANE_SLOTS / 2 ? j24 - LANE_SLOTS : j24;
  const z = j * lane.spacing + lane.velocity * tSeconds;
  laneFilter[0] = li;
  const n = carsInRange(seed, tSeconds, z - 0.5, z + 0.5, lookCars, laneFilter);
  for (let i = 0; i < n; i++) {
    const c = lookCars[i];
    if (c.id !== id) continue;
    out.model = c.model;
    out.colorIndex = c.colorIndex;
    return true;
  }
  return false;
}
