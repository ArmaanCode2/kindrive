// The bot's driving: a lane keeper (pure pursuit toward a point ahead on a lane centre), a seeded
// "brain" that picks random lane changes and occasional braking, and car following so the bot does
// not run into traffic (the conveyor traffic never brakes, so the bot also avoids cutting in or
// braking in front of a car close behind). Everything is repeatable for a seed and allocation-free per step.
import { hashInts, Rng } from '../src/core/prng';
import type { SimInput, Simulation } from '../src/game/simulation';
import { LANES, MODELS, OUR_LANE_INDEXES } from '../src/traffic/conveyor';
import type { TrafficEntry } from '../src/traffic/trafficPhysics';
import { ROAD } from '../src/world/road';

/** Road seed shared by the game and the bots. */
export { ROAD_SEED } from '../src/net/protocol';
/** Highest cruise speed, m/s (the sedan tops out at 60 m/s). Each bot cruises between 30 and this. */
export const MAX_CRUISE = 50;
/** Lowest per-bot cruise speed, m/s. */
export const MIN_BOT_CRUISE = 30;
const LANE_COUNT = ROAD.lanes;
const MIN_CRUISE = 18;
const PLAYER_HALF_LENGTH = 2.2;
const STEER_GAIN = 3;
/** The bots' car: a calm one. A sports car turns in twice as fast as they were taught to steer. */
export const BOT_CAR = 'fortuner' as const;
/** The most a bend may ask of the bot's tyres, m/s2: in the mountains it slows down for that, everywhere else it need not. */
const MAX_PULL = 8.1;
/** It aims at a point ahead: in a bend no further than this share of its radius, or it would cut the corner. */
const LOOK_IN_BEND = 0.1;

/** Traffic speed of each of our lanes (0 = slow outside lane .. 3 = fast lane), m/s. */
export const LANE_SPEEDS: readonly number[] = Array.from({ length: LANE_COUNT }, (_, lane) =>
  LANES.find((l) => l.side === -1 && l.lane === lane)?.velocity ?? 25);
/** And in this run: a packed road is slower (conveyor.ts). */
const laneSpeed = (lane: number): number => LANES[OUR_LANE_INDEXES[lane]].velocity;

/**
 * Steering (-1..1, positive = left) toward a target point, for a car at (px, pz) with orientation q.
 * The heading error in radians times `gain`, wrapped to -pi..pi and clamped. Pure.
 */
export function steerToward(px: number, pz: number, qx: number, qy: number, qz: number, qw: number,
  tx: number, tz: number, gain: number): number {
  const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
  let d = Math.atan2(tx - px, tz - pz) - Math.atan2(fx, fz);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.max(-1, Math.min(1, d * gain));
}

/** Nearest traffic car ahead of and behind the bot in one lane (bumper-to-bumper gaps, metres). */
export interface LaneGaps {
  aheadGap: number;
  aheadSpeed: number;
  behindGap: number;
  behindSpeed: number;
}

export const newLaneGaps = (): LaneGaps[] => Array.from({ length: LANE_COUNT }, () => ({
  aheadGap: Infinity, aheadSpeed: 0, behindGap: Infinity, behindSpeed: 0,
}));

function clearGaps(gaps: LaneGaps[]): void {
  for (const g of gaps) {
    g.aheadGap = Infinity; g.aheadSpeed = 0; g.behindGap = Infinity; g.behindSpeed = 0;
  }
}

function noteCar(g: LaneGaps, dz: number, halfLength: number, speed: number): void {
  if (dz >= 0) {
    const gap = dz - halfLength - PLAYER_HALF_LENGTH;
    if (gap < g.aheadGap) { g.aheadGap = gap; g.aheadSpeed = speed; }
  } else {
    const gap = -dz - halfLength - PLAYER_HALF_LENGTH;
    if (gap < g.behindGap) { g.behindGap = gap; g.behindSpeed = speed; }
  }
}

/** Fill per-lane gaps from the simulation's traffic bodies (scheduled cars and wrecks). */
export function scanTraffic(sim: Simulation, out: LaneGaps[]): void {
  clearGaps(out);
  const originZ = sim.physics.originZ;
  const myZ = sim.snapshot.carCurr.z + originZ;
  for (const e of sim.traffic.entries.values()) {
    const wz = e.curr.z + originZ;
    const dz = wz - myZ;
    if (dz > 150 || dz < -80) continue;
    const half = MODELS[e.model].length / 2;
    if (e.mode !== 'hit') {
      const lane = LANES[e.laneIndex];
      if (lane.side !== -1) continue;
      // Every lane it is in, and the one it signals for.
      const at = e.offset + e.blink * 0.75 * ROAD.laneWidth;
      for (let l = 0; l < LANE_COUNT; l++) {
        const mid = ROAD.laneOffset(l, -1), reach = ROAD.laneWidth / 2 + 0.7;
        if (Math.abs(e.offset - mid) < reach || Math.abs(at - mid) < reach) noteCar(out[l], dz, half, e.vz);
      }
    } else {
      // A wreck blocks every lane it overlaps (it can lie across lanes); treat it as standing still.
      const off = sim.road.offsetAt(e.curr.x, wz);
      for (let l = 0; l < LANE_COUNT; l++) {
        if (Math.abs(off - ROAD.laneOffset(l, -1)) < ROAD.laneWidth / 2 + 1.5) noteCar(out[l], dz, half, 0);
      }
    }
  }
}

/** What the brain wants this step. */
export interface DriveCommand {
  /** Lane coordinate to follow (fractional while changing lanes). */
  lane: number;
  targetSpeed: number;
  throttle: number;
  brake: number;
}

export const newDriveCommand = (): DriveCommand => ({ lane: 1, targetSpeed: 0, throttle: 0, brake: 0 });

/** Careful driving: two lane cars closer together than this (gaps ahead + behind, m) count as the slot it sits in. */
const CAREFUL_PAIR = 150;
/** ...else it keeps at least this gap to a lone car ahead or behind, m, adjusting by at most CAREFUL_NUDGE m/s. */
const CAREFUL_GAP = 30;
const CAREFUL_NUDGE = 2;

const smoothstep = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Seeded driving decisions, independent of physics (pure apart from its own state): random lane
 * changes to an adjacent lane every few seconds when the gap is safe, car following, and short
 * random brake taps when nothing is close behind.
 */
export class DriverBrain {
  /** Lane the bot is in, or heading into during a change. */
  lane: number;
  laneChanges = 0;
  brakeEvents = 0;
  /** Seconds since the last lane change finished. */
  sinceChange = 0;
  private rng: Rng;
  private fromLane: number;
  private changeT = 1;
  private changeSeconds = 2.5;
  private time = 0;
  private nextDecision = 0;
  private nextBrake = 0;
  private brakeUntil = -1;
  private brakeLevel = 0;
  private cruiseBonus = 0;
  private resets = 0;
  /**
   * Careful (holdLane): no lane changes or brake taps; the lane's own traffic speed, midway between the
   * cars ahead and behind in the lane, so nothing in the lane ever closes on the car (not even after a
   * hitch that drops some of its physics time while the traffic schedule moves on).
   */
  careful = false;
  /** This bot's cruise speed, m/s: it drives at least this fast where the road is clear. */
  readonly cruiseTop: number;

  /** `cruise` (m/s) overrides the seeded cruise speed (MIN_BOT_CRUISE..MAX_CRUISE). */
  constructor(private readonly seed: number, lane: number, cruise?: number) {
    this.lane = lane;
    this.fromLane = lane;
    this.rng = new Rng(seed);
    this.cruiseTop = clamp(cruise ?? new Rng(hashInts(seed, 0xc0de)).range(MIN_BOT_CRUISE, MAX_CRUISE), MIN_CRUISE, MAX_CRUISE);
    this.reset(lane);
  }

  /** New run from `lane`. Repeatable: the n-th reset of a seed always plays out the same way. */
  reset(lane: number): void {
    this.rng = new Rng(hashInts(this.seed, this.resets++));
    this.lane = lane;
    this.fromLane = lane;
    this.changeT = 1;
    this.time = 0;
    this.sinceChange = 0;
    this.nextDecision = this.rng.range(4, 8);
    this.nextBrake = this.rng.range(8, 16);
    this.brakeUntil = -1;
    this.cruiseBonus = this.rng.range(0, 1.5);
    this.careful = false;
  }

  get changing(): boolean {
    return this.changeT < 1;
  }

  /** Lane coordinate to steer for (blends from the old lane to the new one during a change). */
  get laneCoord(): number {
    return this.fromLane + (this.lane - this.fromLane) * smoothstep(this.changeT);
  }

  update(dt: number, speed: number, gaps: readonly LaneGaps[], out: DriveCommand): void {
    this.time += dt;
    if (this.changeT < 1) {
      this.changeT = Math.min(1, this.changeT + dt / this.changeSeconds);
      if (this.changeT >= 1) {
        this.fromLane = this.lane;
        this.sinceChange = 0;
      }
    } else {
      this.sinceChange += dt;
    }

    if (this.careful) {
      this.carefulUpdate(speed, gaps, out);
      return;
    }

    if (this.time >= this.nextDecision) {
      this.nextDecision = this.time + this.rng.range(3, 8);
      const wantChange = this.rng.next() < 0.6;
      const dir = this.rng.next() < 0.5 ? -1 : 1;
      const own = gaps[this.lane];
      const blocked = own.aheadGap < 50 && own.aheadSpeed < this.cruise(this.lane) - 2;
      if (!this.changing && this.time > this.brakeUntil && (wantChange || blocked) && speed > 10) {
        for (let k = 0; k < 2; k++) {
          const cand = k === 0 ? this.lane + dir : this.lane - dir;
          if (cand >= 0 && cand < LANE_COUNT && this.isClear(gaps[cand], speed)) {
            this.fromLane = this.lane;
            this.lane = cand;
            this.changeT = 0;
            this.changeSeconds = this.rng.range(2, 3);
            this.laneChanges++;
            break;
          }
        }
      }
    }

    if (this.time >= this.nextBrake) {
      this.nextBrake = this.time + this.rng.range(10, 22);
      const level = this.rng.range(0.25, 0.5);
      const seconds = this.rng.range(0.4, 1);
      if (!this.changing && speed > 15 && gaps[this.lane].behindGap > 45) {
        this.brakeUntil = this.time + seconds;
        this.brakeLevel = level;
        this.brakeEvents++;
      }
    }

    // Car following on every lane the car occupies (both lanes while changing).
    let gap = gaps[this.lane].aheadGap, lead = gaps[this.lane].aheadSpeed;
    if (this.changing && gaps[this.fromLane].aheadGap < gap) {
      gap = gaps[this.fromLane].aheadGap;
      lead = gaps[this.fromLane].aheadSpeed;
    }
    let target = this.cruise(this.lane);
    const safeGap = 8 + 0.8 * Math.max(speed, 0);
    if (gap < 3 * safeGap) target = Math.min(target, lead + (gap - safeGap) * 0.3);
    target = Math.max(0, target);

    const err = target - speed;
    let throttle = clamp(err * 0.5, 0, 1);
    let brake = speed > 1.5 && err < -1.5 ? clamp((-err - 1.5) * 0.15, 0, 1) : 0;
    const closing = speed - lead;
    if (closing > 0 && gap < closing * 1.5 + 4 && speed > 1.5) {
      throttle = 0;
      brake = 1;
    }
    if (this.time < this.brakeUntil && speed > 1.5) {
      throttle = 0;
      brake = Math.max(brake, this.brakeLevel);
    }
    out.lane = this.laneCoord;
    out.targetSpeed = target;
    out.throttle = throttle;
    out.brake = brake;
  }

  /** Careful driving (see `careful`): the lane's speed, nudged toward the middle of the gap it sits in. */
  private carefulUpdate(speed: number, gaps: readonly LaneGaps[], out: DriveCommand): void {
    const g = gaps[this.lane];
    const ahead = g.aheadGap, behind = g.behindGap;
    let target = laneSpeed(this.lane);
    if (ahead + behind < CAREFUL_PAIR) target += clamp((ahead - behind) * 0.15, -CAREFUL_NUDGE, CAREFUL_NUDGE);
    else if (ahead < CAREFUL_GAP) target += clamp((ahead - CAREFUL_GAP) * 0.15, -CAREFUL_NUDGE, 0);
    else if (behind < CAREFUL_GAP) target += clamp((CAREFUL_GAP - behind) * 0.15, 0, CAREFUL_NUDGE);
    const err = target - speed;
    let throttle = clamp(err * 0.5, 0, 1);
    let brake = speed > 1.5 && err < -1.5 ? clamp((-err - 1.5) * 0.15, 0, 1) : 0;
    const closing = speed - g.aheadSpeed;
    if (closing > 0 && ahead < closing * 1.5 + 4 && speed > 1.5) {
      throttle = 0;
      brake = 1;
    }
    out.lane = this.laneCoord;
    out.targetSpeed = target;
    out.throttle = throttle;
    out.brake = brake;
  }

  /** Never slower than the lane's traffic (it would run into us from behind), else the bot's own cruise. */
  private cruise(lane: number): number {
    return clamp(Math.max(this.cruiseTop, laneSpeed(lane) + this.cruiseBonus), MIN_CRUISE, MAX_CRUISE);
  }

  private isClear(g: LaneGaps, speed: number): boolean {
    return laneClear(g, speed);
  }
}

/** A lane can be entered at `speed`: room ahead for the closing speed, and behind for anyone faster. */
function laneClear(g: LaneGaps, speed: number): boolean {
  return g.aheadGap > 18 + Math.max(0, speed - g.aheadSpeed) * 2.5
    && g.behindGap > 12 + Math.max(0, g.behindSpeed - speed) * 3;
}

/**
 * The median run-up's tighter merge (it passes through each lane in about a second on its way to the
 * shoulder, so it needs no room to stay): nothing beside us, and a second's closing speed of room either way.
 */
function mergeClear(g: LaneGaps, speed: number): boolean {
  return g.aheadGap > 6 + Math.max(0, speed - g.aheadSpeed) * 1.2
    && g.behindGap > 6 + Math.max(0, g.behindSpeed - speed) * 1.5;
}

/**
 * A deliberate crash (Phase 4): 'median' steers across the lanes into the median barrier at
 * CRASH_SPEED; 'traffic' rear-ends the nearest scheduled car ahead at full throttle (the car it hits is
 * claimed), and if that impact was not hard enough, goes on into the median MEDIAN_AFTER_RAM_S later.
 * The first contact must be the hard one (the game's wreck ignores the controls after a crash, so a
 * glancing first touch is all there is): the car keeps turning into the barrier all the way (it aims
 * beyond it), and it first swings out to the slow side when it starts too close to turn in steeply.
 */
export type CrashKind = 'median' | 'traffic';
/**
 * Speed of the turn into the median, m/s (65 km/h), reached on the shoulder before turning in. Slower turns
 * tighter, and the speed across the barrier is what crashes, so the hit is near head-on (measured over 40
 * runs on B's smooth barriers, with the lane-change run-up: all 69 crashed into the median, none through
 * traffic, no scrape, peak Δv 16.0-17.6 m/s, within 14.5 s; turning in at 36 m/s from the lanes: 10.7-13.2).
 */
export const CRASH_SPEED = 18;
/** Crossing the lanes to the shoulder, no slower than this (lane 3's traffic runs at 34.4 m/s), m/s. */
const RUN_UP_SPEED = 34;
/** The run-up waits at most this long in a lane for the next one to clear, then crosses anyway, s. */
const RUN_UP_MAX_WAIT_S = 3;
/** Hardest braking on the run-up (full braking while steering at speed spins the car into the median). */
const RUN_UP_MAX_BRAKE = 0.6;
/** Aim point this far ahead, on the oncoming side this far beyond the median's centre line, m. */
const MEDIAN_AIM_AHEAD = 12;
const MEDIAN_AIM_BEYOND = 15;
/**
 * The barrier lets a glancing hit slide, so what crashes is the speed across it, and that is what the car
 * gains sideways between the run-up line and the barrier (grip-limited: about sqrt(2 x room x 0.7 g)). So
 * the turn in starts from the outer shoulder: the car first moves out to MEDIAN_RUN_UP_AIM (m right of the
 * median's centre line, clear of the guardrail) and turns in once past MEDIAN_RUN_UP.
 */
const MEDIAN_RUN_UP_AIM = -(ROAD.outerEdge - 2.4);
const MEDIAN_RUN_UP = ROAD.outerEdge - 3.0;
/** Ram targets: scheduled cars on our side between these distances ahead, m (far enough to reach their lane first). */
const RAM_MIN_AHEAD = 40;
const RAM_MAX_AHEAD = 220;
/** Trucks and buses (9-12 t): rammed first when one is in range. */
const RAM_HEAVY_KG = 5000;
/** After the rammed car is hit without a crash, the driver turns into the median this much later, s. */
export const MEDIAN_AFTER_RAM_S = 1;
/** A ram follows the target's lane centre until within this of it, m, unless the target is closer than RAM_LANE_FIRST m. */
const RAM_IN_LANE = 1;
const RAM_LANE_FIRST = 25;
/**
 * A barrier that lets a glancing hit slide (no crash): once the car's centre has been within
 * MEDIAN_TOUCH m of the median's centre line for SCRAPE_TO_RAM_S without a crash, the driver gives up on the
 * median and rams traffic instead (a rear-end is head-on by nature). 3 m covers a car pressed against the
 * barrier at any angle (nose first: half its length, 2.2 m, plus the barrier's 0.3 m), not lane 3 (3.3 m).
 */
const MEDIAN_TOUCH = 3;
export const SCRAPE_TO_RAM_S = 0.8;

/** Drives a Simulation: scans traffic, asks the brain, and steers for the brain's lane. */
export class BotDriver {
  readonly brain: DriverBrain;
  private readonly gaps = newLaneGaps();
  private readonly cmd = newDriveCommand();
  private readonly pt = { x: 0, y: 0, z: 0 };
  private crashKind: CrashKind | null = null;
  private crashSpeed = CRASH_SPEED;
  /** Traffic id being rammed (-1: none chosen), and seconds since it was hit (NaN: not yet). */
  private ramId = -1;
  private sinceRamHit = Number.NaN;
  private wrecked = false;
  /** Into the median: still swinging out to the run-up line (true), or turning in. */
  private runUp = true;
  /** Seconds the car has been at the median barrier without a crash (a scrape). */
  private atBarrierS = 0;
  /** Seconds the median run-up has waited in a lane for the next one to clear. */
  private waitS = 0;
  /** Times this deliberate crash gave up on the median after a scrape and rammed traffic instead. */
  scrapes = 0;

  constructor(private readonly sim: Simulation, seed: number, lane: number, cruise?: number) {
    this.brain = new DriverBrain(seed, lane, cruise);
  }

  /** New run from `lane` (the spawn slot's lane): ordinary driving again. */
  reset(lane: number): void {
    this.brain.reset(lane);
    this.crashKind = null;
    this.ramId = -1;
    this.sinceRamHit = Number.NaN;
    this.wrecked = false;
    this.runUp = true;
    this.atBarrierS = 0;
    this.waitS = 0;
    this.scrapes = 0;
  }

  /** Drive carefully until told otherwise (DriverBrain.careful): hold this lane at its traffic's speed. */
  holdLane(): void {
    this.brain.careful = true;
  }

  /** The deliberate crash under way (null: ordinary driving). */
  get crashing(): CrashKind | null {
    return this.crashKind;
  }

  /** Traffic id of the car being rammed (-1: none). */
  get ramTarget(): number {
    return this.ramId;
  }

  get isWrecked(): boolean {
    return this.wrecked;
  }

  /** Crash on purpose (see CrashKind). `speed` is the speed held on the way into the median. */
  crashInto(kind: CrashKind, speed = CRASH_SPEED): void {
    this.crashKind = kind;
    this.crashSpeed = speed;
    this.ramId = -1;
    this.sinceRamHit = Number.NaN;
    this.runUp = true;
    this.atBarrierS = 0;
    this.waitS = 0;
    this.scrapes = 0;
  }

  /** The car crashed: from now on a wreck (no throttle or steering, brakes locked), as the game's wreck. */
  wreck(): void {
    this.wrecked = true;
  }

  /** Fill `out` with this step's input (analog steering). */
  control(dt: number, out: SimInput): void {
    const s = this.sim.snapshot;
    out.handbrake = false;
    out.analog = true;
    if (this.wrecked) {
      out.steer = 0;
      out.throttle = 0;
      out.brake = 1;
      return;
    }
    if (this.crashKind === 'traffic' && this.ram(dt, out)) return;
    if (this.crashKind !== null) {
      // Into the median: out to the shoulder at traffic speed (as a lane change), slow down to the crash
      // speed there (clear of lane 0's cars), then turn in, aiming beyond the barrier so the car keeps
      // turning into it all the way.
      const c = s.carCurr;
      const z = c.z + s.originZ;
      const off = this.sim.road.offsetAt(c.x, z);
      // Turn in from the shoulder at the crash speed (also from below: after a soft ram the car is slow).
      if (this.runUp && off <= -MEDIAN_RUN_UP && Math.abs(s.speed - this.crashSpeed) <= 1.5) this.runUp = false;
      if (this.runUp) {
        const onShoulder = off <= -MEDIAN_RUN_UP;
        // Crossing the lanes like a lane change, one at a time: into the next lane to the right only when it
        // is clear, else wait in this one; following the car ahead in it; no slower than the lanes' traffic
        // otherwise (RUN_UP_SPEED). On the shoulder (no lane traffic there): down to the crash speed.
        let aim = MEDIAN_RUN_UP_AIM;
        let want = onShoulder ? this.crashSpeed : Math.max(this.crashSpeed, RUN_UP_SPEED);
        let emergency = false;
        if (!onShoulder) {
          scanTraffic(this.sim, this.gaps);
          const lane = clamp(Math.round(ROAD.lanes - 1 - (-off - ROAD.innerEdge - ROAD.laneWidth / 2) / ROAD.laneWidth), 0, ROAD.lanes - 1);
          const g = this.gaps[lane];
          const safeGap = 8 + 0.8 * Math.max(s.speed, 0);
          if (g.aheadGap < 3 * safeGap) want = Math.min(want, g.aheadSpeed + (g.aheadGap - safeGap) * 0.3);
          const closing = s.speed - g.aheadSpeed;
          emergency = closing > 0 && g.aheadGap < closing * 1.5 + 4;
          if (s.speed > want + 2) {
            aim = ROAD.laneOffset(lane, -1); // slow down in this lane first: braking hard mid lane change spins the car
          } else if (lane > 0 && !mergeClear(this.gaps[lane - 1], s.speed) && this.waitS < RUN_UP_MAX_WAIT_S) {
            aim = ROAD.laneOffset(lane, -1);
            this.waitS += dt;
          } else {
            this.waitS = 0;
          }
        }
        // A long look ahead toward the shoulder (a gentle move out that cannot overshoot into the guardrail),
        // the lane-keeping one while waiting in a lane.
        const look = aim === MEDIAN_RUN_UP_AIM ? 40 : clamp(s.speed * 0.8, 12, 30);
        const p = this.sim.road.pointAt(z + look, aim, this.pt);
        out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - s.originZ, STEER_GAIN);
        out.throttle = s.speed < want ? 1 : onShoulder ? 0 : 0.2;
        out.brake = emergency ? RUN_UP_MAX_BRAKE : onShoulder ? (s.speed > want + 0.5 ? 0.5 : 0) : s.speed > want + 2 ? 0.3 : 0;
        if (out.brake > 0) out.throttle = 0;
        return;
      }
      if (!this.runUp && off > -MEDIAN_TOUCH) {
        this.atBarrierS += dt;
        if (this.atBarrierS >= SCRAPE_TO_RAM_S) {
          // It slid along the barrier: a rear-end instead (head-on by nature).
          this.crashKind = 'traffic';
          this.ramId = -1;
          this.sinceRamHit = Number.NaN;
          this.atBarrierS = 0;
          this.runUp = true;
          this.scrapes++;
          if (this.ram(dt, out)) return;
        }
      }
      const p = this.sim.road.pointAt(z + MEDIAN_AIM_AHEAD, MEDIAN_AIM_BEYOND, this.pt);
      out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - s.originZ, STEER_GAIN);
      out.throttle = s.speed < this.crashSpeed ? 1 : 0.2;
      out.brake = 0;
      return;
    }
    scanTraffic(this.sim, this.gaps);
    this.brain.update(dt, s.speed, this.gaps, this.cmd);
    const { road } = this.sim, at = s.carCurr.z + s.originZ;
    const look = clamp(Math.min(s.speed * 0.8, LOOK_IN_BEND / Math.max(1e-5, Math.abs(road.lateralBend(at + 10)))), 12, 30);
    const p = road.pointAt(at + look, ROAD.laneOffset(this.cmd.lane, -1), this.pt);
    const c = s.carCurr;
    out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - s.originZ, STEER_GAIN);
    out.throttle = this.cmd.throttle;
    out.brake = this.cmd.brake;
    // The sharpest it is within the next two and a half seconds.
    let bend = 1e-5;
    for (let t = 0; t <= 2.5; t += 0.5) bend = Math.max(bend, Math.abs(road.lateralBend(at + t * s.speed)));
    const most = Math.sqrt(MAX_PULL / bend);
    if (s.speed > most) { out.throttle = 0; out.brake = Math.max(out.brake, clamp((s.speed - most) * 0.12, 0, 0.4)); }
  }

  /**
   * The car to rear-end: a truck or bus if one is in range (it takes almost the whole closing speed off our
   * car: Δv about closing x M / (m + M)), then the slowest lane's (the largest closing speed), then the nearest.
   */
  private pickRamTarget(): TrafficEntry | undefined {
    const myZ = this.sim.snapshot.carCurr.z;
    let best: TrafficEntry | undefined, bestHeavy = false, bestSpeed = Infinity, bestDz = Infinity;
    for (const e of this.sim.traffic.entries.values()) {
      if (e.mode === 'hit') continue;
      const lane = LANES[e.laneIndex];
      const dz = e.curr.z - myZ;
      if (lane.side !== -1 || dz < RAM_MIN_AHEAD || dz > RAM_MAX_AHEAD) continue;
      const heavy = MODELS[e.model].mass >= RAM_HEAVY_KG;
      if (bestHeavy && !heavy) continue;
      if ((heavy && !bestHeavy) || lane.velocity < bestSpeed - 0.1 || (lane.velocity < bestSpeed + 0.1 && dz < bestDz)) {
        best = e;
        bestHeavy = heavy;
        bestSpeed = lane.velocity;
        bestDz = dz;
      }
    }
    return best;
  }

  /**
   * Rear-end a scheduled car (pickRamTarget) at full throttle, steering at its centre. False when the ram
   * is over (the target was hit MEDIAN_AFTER_RAM_S ago without a crash): the caller turns into the median instead.
   */
  private ram(dt: number, out: SimInput): boolean {
    const s = this.sim.snapshot;
    const traffic = this.sim.traffic;
    if (!Number.isNaN(this.sinceRamHit)) {
      this.sinceRamHit += dt;
      if (this.sinceRamHit >= MEDIAN_AFTER_RAM_S) return false;
    } else if ((this.ramId >= 0 && traffic.isDetached(this.ramId)) || s.newHitCount > 0) {
      // Our car hit a car (the target, or another on the way: that one is claimed too). Not a crash within
      // MEDIAN_AFTER_RAM_S: the median instead (pushing a wreck along at full throttle crashes nothing).
      this.sinceRamHit = 0;
    }
    let target = this.ramId >= 0 ? traffic.entries.get(this.ramId) : undefined;
    // (Re)choose when there is none, it was hit by something else, or it fell behind (missed: never chase it
    // backwards); and trade a light target for a heavy one that comes into range.
    if (Number.isNaN(this.sinceRamHit)) {
      const lost = !target || target.mode === 'hit' || target.curr.z < s.carCurr.z;
      if (lost || MODELS[target!.model].mass < RAM_HEAVY_KG) {
        const best = this.pickRamTarget();
        if (best && (lost || MODELS[best.model].mass >= RAM_HEAVY_KG)) target = best;
        else if (lost) target = undefined;
        this.ramId = target ? target.id : -1;
      }
    }
    const c = s.carCurr;
    if (target) {
      // Into the target's lane first, as a lane change (cutting straight at it at speed can end on the
      // guardrail instead), then at the car itself.
      const z = c.z + s.originZ;
      const laneOff = target.offset;
      if (Math.abs(this.sim.road.offsetAt(c.x, z) - laneOff) > RAM_IN_LANE && target.curr.z - c.z > RAM_LANE_FIRST) {
        const p = this.sim.road.pointAt(z + clamp(s.speed * 0.8, 12, 30), laneOff, this.pt);
        out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - s.originZ, STEER_GAIN);
      } else {
        out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, target.curr.x, target.curr.z, STEER_GAIN);
      }
    } else {
      // Nothing ahead yet: hold the brain's lane at full speed until a car comes into range.
      const p = this.sim.road.pointAt(c.z + s.originZ + 25, ROAD.laneOffset(this.brain.lane, -1), this.pt);
      out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - s.originZ, STEER_GAIN);
    }
    out.throttle = 1;
    out.brake = 0;
    return true;
  }
}
