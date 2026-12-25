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
  crashWreckStart, ghostWreckRestTime, PLAYER_REST_HEIGHT, slideOf, trafficRestHeight,
} from '../render/ghostWreck';
import { scheduledCar } from '../traffic/conveyor';
import { MAX_CLAIMS_PER_DRIVER, MAX_CLAIMS_PER_RUN, MAX_PLAYERS, type BodyMotion, type BodyState, type CrashReport } from '../net/protocol';
import { newWorldPose, type WorldPose } from './crashPorts';
import { copyBodyState, newBodyState } from './runEvents';

/** The snap from the drawn pose to the crash pose takes this long (plan 5.5). */
export const WRECK_BLEND_MS = 100;
/** And from the wreck as drawn to where the player who simulates it says it is (GhostWrecks.correctPlayer), this long. */
export const WRECK_CORRECT_MS = 200;
/** A player wreck this far behind the camera (world z) is gone for good. */
export const WRECK_DESPAWN_BEHIND = 300;
/** A player wreck at rest this long is gone for good, ms. */
export const WRECK_DESPAWN_REST_MS = 60_000;

/** Farthest E's model slides from speed `s0` (dv/dt = -A - k v), plus a metre of margin. */
function slideReach(s0: number, model: number): number {
  const { friction: a, drag: k } = slideOf(model);
  return (s0 > 0 ? s0 / k - (a / (k * k)) * Math.log(1 + (k * s0) / a) : 0) + 1;
}

/**
 * E's ghostWreckPose with the road bound in: the wreck's state `tSeconds` after `state`, resting with its
 * body origin `restHeight` above the road. `model`: traffic model, -1 for a player car.
 */
export type WreckModel = (state: BodyState, tSeconds: number, restHeight: number, out: BodyState, model: number) => BodyState;

/**
 * What a wreck is drawn from: `state` at run time `stateMs`. `blend`: `from` is how far off it was drawn when that state
 * came, and that fades; the wreck itself goes on moving meanwhile (easing over from a fixed place made it stop and leap). `still`: it lies as `state` says, whatever the model makes of it. */
interface Drawn { state: BodyState; stateMs: number; still: boolean; blend: boolean; from: WorldPose; blendStart: number; blendMs: number }

interface PlayerWreck extends Drawn {
  active: boolean;
  /** Despawned this run: never started or frozen again until reset. */
  gone: boolean;
  /** Your own wreck: drawn at `from`, no model. */
  frozen: boolean;
  /** Which car (ghostWreck.ts, playerKind). */
  kind: number;
  /** Run time of the crash. */
  runMs: number;
  /** Timeline time the wreck is at rest from (coasting: crash + rest time; frozen: first frozen), ms. */
  restAt: number;
  /** World z where it was last placed. */
  lastZ: number;
}

export interface TrafficWreck extends Drawn {
  id: number;
  model: number;
  colorIndex: number;
  /** Our own claim: we simulate that wreck while we drive (draw the ghost only once we watch). */
  own: boolean;
  /** Who hit it, and when (run time, ms). */
  by: number;
  hitMs: number;
  /** Counts up with every claim: the room lets the oldest one go. */
  order: number;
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

const newDrawn = (): Drawn => ({ state: newBodyState(), stateMs: 0, still: false, blend: false, from: newWorldPose(), blendStart: 0, blendMs: WRECK_BLEND_MS });

export class GhostWrecks {
  private readonly players: PlayerWreck[] = [];
  private readonly traffic: TrafficWreck[] = [];
  private trafficN = 0;
  private hits = 0;
  /** Every claimed id this run (hidden from the schedule), also those past the drawn capacity. */
  private readonly claimed = new Set<number>();
  /** Per player: back on the road since this run time. The traffic they hit before it is gone (clearOf). */
  private readonly backAt = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly target = newWorldPose();
  private readonly seen = newWorldPose();
  private readonly tmp = newBodyState();

  constructor(readonly trafficCapacity = MAX_CLAIMS_PER_RUN) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.players.push({
        active: false, gone: false, frozen: false, kind: -1, runMs: 0, ...newDrawn(), restAt: 0, lastZ: 0,
      });
    }
    for (let i = 0; i < trafficCapacity; i++) {
      this.traffic.push({ id: -1, model: 0, colorIndex: 0, ...newDrawn(), own: false, by: -1, hitMs: 0, order: 0, reach: 0 });
    }
  }

  /**
   * A player car crashed at `runMs` (now on our timeline). `from`: where we last drew it, or null. `after`: how
   * it moved on after the impact, or null when the crash came without it. `kind`: which car (playerKind).
   */
  startPlayer(slot: number, crash: CrashReport, runMs: number, nowMs: number, from: WorldPose | null, after: BodyMotion | null = null, kind = -1): void {
    const w = this.players[slot];
    if (!w || w.active || w.gone) return;
    w.active = true;
    w.kind = kind;
    w.frozen = false;
    w.runMs = w.stateMs = runMs;
    w.still = false;
    crashWreckStart(crash, w.state, after);
    w.restAt = runMs + ghostWreckRestTime(w.state) * 1000;
    w.lastZ = crash.pz;
    w.blend = from !== null;
    if (from) apart(from, toPose(w.state, this.target), w.from);
    w.blendStart = nowMs;
    w.blendMs = WRECK_BLEND_MS;
  }

  /**
   * The player whose car it is says where the wreck of `slot` really is and how it moves (`state` at run time `runMs`,
   * reached on our timeline now). It is drawn from there on, eased over from where it is drawn.
   */
  correctPlayer(slot: number, state: BodyState, runMs: number, timelineMs: number, nowMs: number, model: WreckModel): void {
    const w = this.players[slot];
    if (!w || !w.active || w.frozen || runMs < w.stateMs) return;
    this.correct(w, state, runMs, timelineMs, nowMs, model, PLAYER_REST_HEIGHT, w.kind);
    w.restAt = runMs + (w.still ? 0 : ghostWreckRestTime(state) * 1000);
  }

  /** The same for traffic car `id`. */
  correctTraffic(id: number, state: BodyState, runMs: number, timelineMs: number, nowMs: number, model: WreckModel): void {
    for (let i = 0; i < this.trafficN; i++) {
      const w = this.traffic[i];
      if (w.id !== id) continue;
      if (runMs < w.stateMs) return;
      this.correct(w, state, runMs, timelineMs, nowMs, model, trafficRestHeight(w.model), w.model);
      w.reach = slideReach(Math.hypot(state.vx, state.vz), w.model) + 2;
      return;
    }
  }

  private correct(w: Drawn, state: BodyState, runMs: number, timelineMs: number, nowMs: number, model: WreckModel, rest: number, kind: number): void {
    this.poseOf(w, timelineMs, nowMs, model, rest, kind, this.seen);
    copyBodyState(state, w.state);
    w.stateMs = runMs;
    w.still = Math.hypot(state.vx, state.vy, state.vz) < 0.01 && Math.abs(state.wy) < 0.01;
    w.blend = false;
    apart(this.seen, this.poseOf(w, timelineMs, nowMs, model, rest, kind, this.target), w.from);
    w.blend = true;
    w.blendStart = nowMs;
    w.blendMs = WRECK_CORRECT_MS;
  }

  private poseOf(w: Drawn, timelineMs: number, nowMs: number, model: WreckModel, rest: number, kind: number, out: WorldPose): WorldPose {
    toPose(w.still ? w.state : model(w.state, timelineMs > w.stateMs ? (timelineMs - w.stateMs) / 1000 : 0, rest, this.tmp, kind), out);
    if (w.blend) {
      const k = (nowMs - w.blendStart) / w.blendMs;
      if (k >= 1) w.blend = false;
      else moveApart(out, w.from, 1 - (k > 0 ? k : 0));
    }
    return out;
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
    this.poseOf(w, timelineMs, nowMs, model, PLAYER_REST_HEIGHT, w.kind, out);
    w.lastZ = out.pz;
    return true;
  }

  /**
   * Traffic car `id` was claimed (by someone else, or `own`: by us): hide it from the schedule and coast its
   * wreck from `state`. `by`: whose claim it is (-1: not known). When they have MAX_CLAIMS_PER_DRIVER lying there already the
   * oldest one goes, as in the room: `gone` is told of it first.
   */
  addTraffic(id: number, state: BodyState, runMs: number, model: number, colorIndex: number, own = false, by = -1, gone?: (i: number) => void): void {
    if (this.claimed.has(id)) return;
    this.claimed.add(id);
    if (by >= 0 && runMs < this.backAt[by]) return;
    if (by >= 0) {
      let n = 0, old = -1;
      for (let i = 0; i < this.trafficN; i++) if (this.traffic[i].by === by) { n++; if (old < 0 || this.traffic[i].order < this.traffic[old].order) old = i; }
      if (n >= MAX_CLAIMS_PER_DRIVER) { gone?.(old); this.takeOut(old); }
    }
    if (this.trafficN >= this.trafficCapacity) return;
    const t = this.traffic[this.trafficN++];
    t.id = id;
    t.stateMs = runMs;
    t.still = t.blend = false;
    t.model = model;
    t.colorIndex = colorIndex;
    t.own = own;
    t.by = by;
    t.hitMs = runMs;
    t.order = this.hits++;
    copyBodyState(state, t.state);
    t.reach = slideReach(Math.hypot(state.vx, state.vz), model);
  }

  /** Traffic car `id` left the schedule before we came, and its wreck is gone, too. */
  hide(id: number): void {
    this.claimed.add(id);
  }

  /**
   * Player `by` is on the road again since run time `backMs`, a little behind their accident: the wrecks of the traffic they hit before
   * go, or they would drive into them again. Who hit a car, and when, is the same on every page, however far behind the present it is;
   * where each of them draws the wreck is not. `gone` is told of each one that lay there.
   */
  clearOf(by: number, backMs: number, gone?: (i: number) => void): void {
    if (!(backMs > this.backAt[by])) return;
    this.backAt[by] = backMs;
    for (let i = this.trafficN - 1; i >= 0; i--) {
      const w = this.traffic[i];
      if (w.by !== by || w.hitMs >= backMs) continue;
      gone?.(i);
      this.takeOut(i);
    }
  }

  private takeOut(i: number): void {
    const w = this.traffic[i];
    this.traffic[i] = this.traffic[--this.trafficN];
    this.traffic[this.trafficN] = w;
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

  trafficPose(i: number, timelineMs: number, nowMs: number, model: WreckModel, out: WorldPose): WorldPose {
    const w = this.traffic[i];
    return this.poseOf(w, timelineMs, nowMs, model, trafficRestHeight(w.model), w.model, out);
  }

  /** A new run (or back to the menu). */
  reset(): void {
    for (const w of this.players) w.active = w.gone = w.frozen = w.blend = false;
    this.trafficN = 0;
    this.claimed.clear();
    this.backAt.fill(Number.NEGATIVE_INFINITY);
  }
}

/** What takes `base` to `pose`: metres, and a turn. */
function apart(pose: WorldPose, base: WorldPose, out: WorldPose): void {
  out.px = pose.px - base.px; out.py = pose.py - base.py; out.pz = pose.pz - base.pz;
  // pose * conjugate(base), the short way round
  const { qx: ax, qy: ay, qz: az, qw: aw } = pose, bx = -base.qx, by = -base.qy, bz = -base.qz, bw = base.qw;
  const x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz;
  const sign = w < 0 ? -1 : 1;
  out.qx = x * sign; out.qy = y * sign; out.qz = z * sign; out.qw = w * sign;
}

/** Move `pose` by the share `s` of `d`. */
function moveApart(pose: WorldPose, d: WorldPose, s: number): void {
  pose.px += d.px * s; pose.py += d.py * s; pose.pz += d.pz * s;
  let ax = d.qx * s, ay = d.qy * s, az = d.qz * s, aw = d.qw * s + (1 - s);
  const n = Math.hypot(ax, ay, az, aw) || 1;
  ax /= n; ay /= n; az /= n; aw /= n;
  const { qx: bx, qy: by, qz: bz, qw: bw } = pose;
  pose.qx = aw * bx + ax * bw + ay * bz - az * by; pose.qy = aw * by - ax * bz + ay * bw + az * bx;
  pose.qz = aw * bz + ax * by - ay * bx + az * bw; pose.qw = aw * bw - ax * bx - ay * by - az * bz;
}

/** Model and colour of scheduled traffic car `id` (the schedule picks them per slot, so any time works). False if no car is there. */
export function scheduledCarLook(seed: number, id: number, tSeconds: number, out: { model: number; colorIndex: number }): boolean {
  const c = scheduledCar(seed, id, tSeconds);
  if (!c) return false;
  out.model = c.model;
  out.colorIndex = c.colorIndex;
  return true;
}
