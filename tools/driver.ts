// The bot's driving: a lane keeper (pure pursuit toward a point ahead on a lane centre), a seeded
// "brain" that picks random lane changes and occasional braking, and car following so the bot does
// not run into traffic (the conveyor traffic never brakes, so the bot also avoids cutting in or
// braking in front of a car close behind). Everything is repeatable for a seed and allocation-free per step.
import { hashInts, Rng } from '../src/core/prng';
import type { SimInput, Simulation } from '../src/game/simulation';
import { LANES, MODELS } from '../src/traffic/conveyor';
import { ROAD } from '../src/world/road';

/** Road seed shared by the game and the bots. */
export { ROAD_SEED } from '../src/net/protocol';
/** Highest cruise speed, m/s (the car tops out at 57 m/s). Each bot cruises between 30 and this. */
export const MAX_CRUISE = 50;
/** Lowest per-bot cruise speed, m/s. */
export const MIN_BOT_CRUISE = 30;
const LANE_COUNT = ROAD.lanes;
const MIN_CRUISE = 18;
const PLAYER_HALF_LENGTH = 2.2;
const STEER_GAIN = 3;

/** Traffic speed of each of our lanes (0 = slow outside lane .. 3 = fast lane), m/s. */
export const LANE_SPEEDS: readonly number[] = Array.from({ length: LANE_COUNT }, (_, lane) =>
  LANES.find((l) => l.side === -1 && l.lane === lane)?.velocity ?? 25);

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
      noteCar(out[lane.lane], dz, half, lane.velocity);
    } else {
      // A wreck blocks every lane it overlaps (it can lie across lanes); treat it as standing still.
      const off = e.curr.x - sim.road.lateral(wz);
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

  /** Never slower than the lane's traffic (it would run into us from behind), else the bot's own cruise. */
  private cruise(lane: number): number {
    return clamp(Math.max(this.cruiseTop, LANE_SPEEDS[lane] + this.cruiseBonus), MIN_CRUISE, MAX_CRUISE);
  }

  private isClear(g: LaneGaps, speed: number): boolean {
    return g.aheadGap > 18 + Math.max(0, speed - g.aheadSpeed) * 2.5
      && g.behindGap > 12 + Math.max(0, g.behindSpeed - speed) * 3;
  }
}

/** Drives a Simulation: scans traffic, asks the brain, and steers for the brain's lane. */
export class BotDriver {
  readonly brain: DriverBrain;
  private readonly gaps = newLaneGaps();
  private readonly cmd = newDriveCommand();
  private readonly pt = { x: 0, y: 0, z: 0 };

  constructor(private readonly sim: Simulation, seed: number, lane: number, cruise?: number) {
    this.brain = new DriverBrain(seed, lane, cruise);
  }

  /** New run from `lane` (the spawn slot's lane). */
  reset(lane: number): void {
    this.brain.reset(lane);
  }

  /** Fill `out` with this step's input (analog steering). */
  control(dt: number, out: SimInput): void {
    const s = this.sim.snapshot;
    scanTraffic(this.sim, this.gaps);
    this.brain.update(dt, s.speed, this.gaps, this.cmd);
    const look = clamp(s.speed * 0.8, 12, 30);
    const p = this.sim.road.pointAt(s.carCurr.z + s.originZ + look, ROAD.laneOffset(this.cmd.lane, -1), this.pt);
    const c = s.carCurr;
    out.steer = steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, p.x, p.z - s.originZ, STEER_GAIN);
    out.throttle = this.cmd.throttle;
    out.brake = this.cmd.brake;
    out.handbrake = false;
    out.analog = true;
  }
}
