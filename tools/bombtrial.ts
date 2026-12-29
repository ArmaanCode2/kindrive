// The trial of Pass the Bomb: cars of one simulation each on the same road in the same traffic, with exact places and no network, play it many
// times by the game's own rules (src/game/bomb.ts). It says how often a new bomb is passed in time, how long a round is, and whether staying behind the
// bomb car or crashing on purpose pays. The marks were written before the first run (temp/two-modes-marks.md, section 1). The drivers are no people.
//
// What is simpler than in the game:
// - The cars cannot push each other. A hit is worked out for the bomb car alone: the gap between the two shapes closes, both are solid, and half
//   the speed they close at is the push (both weigh the same). Then both have the same speed along that line. Runners drive through each other, but keep clear.
// - A hit counts from its first moment. Under HIT_FROM it is only a graze, and the two have to come apart before they can hit again.
// - R and a comeback after a crash are what they are in the game: placeBack and Simulation.comeBack, so a ghost at first (3 to 8 s) that can hit nobody.
//
// How long it takes (worked out, not measured): RIDES=60 for one arm, with 2, 3, 4 and 8 players in normal and packed traffic, are 480 rounds: about 20
// hours on the road, or 70 hours of a single car, some 15 million steps. All arms and all three kinds of drivers are seven times that. TRIAL=bombsmoke says how fast a machine is.
// Every round has simulations of its own, though that costs a moment: one that has been used remembers a few things, and a round would depend on the one before it.
import { hashInts, Rng } from '../src/core/prng';
import { draw, endHold, FUSE_LEAST_MS, fuseMs, HIT_FROM, holdNow, leapBehind, LEAP_BEHIND_M, newBomb, NO_BACK_MS, NOBODY_WITHIN_M, noHitBack, pass, type BombState } from '../src/game/bomb';
import { BUMP, carGap } from '../src/game/bumpCars';
import { COME_BACK_M, COME_BACK_SLOWEST, speedBack } from '../src/game/lives';
import { Simulation, START_Z, type SimInput } from '../src/game/simulation';
import { laneAt } from '../src/game/spikes';
import { COME_BACK_MS } from '../src/net/protocol';
import type { TrafficLevel } from '../src/traffic/conveyor';
import { placeBack } from '../src/traffic/roomiest';
import { POLICE, RUNNER } from '../src/vehicle/cars';
import { CRASH_DV } from '../src/vehicle/crashDetector';
import { halfLength, halfWidth } from '../src/vehicle/shapes';
import { ROAD } from '../src/world/road';
import { newLaneGaps, scanTraffic, steerToward } from './driver';

const DT = 1 / 60, CAR = 'brz' as const, LONG = halfLength(CAR), WIDE = halfWidth(CAR);
/** No round is longer than this: it is stopped and counted, ms. */
export const LONGEST_MS = 15 * 60_000;
/** R: they see at once that it works and press it so much later; the car is on its way for so long (as the police's leap in server/room.ts), ms. */
const REACTS_MS = 400, LEAPS_MS = 1500;
/** Whoever crashes so close in front of the bomb car gets the bomb, m (nothing: not tried; the owner's rule since 2026-12-29 is 30). */
const DODGE_GETS = Number(process.env.DODGEGETS ?? 0);
/** Tried besides the marks: after a leap a ghost for so long, ms (nothing: as after a crash, 3 to 8 s); and so far behind the other one, m. */
const LEAP_GHOST = process.env.LEAPGHOST === undefined ? undefined : Number(process.env.LEAPGHOST), LEAP_M = Number(process.env.LEAPM ?? LEAP_BEHIND_M);
/** Whoever is no further behind the bomb car than this is waited for, m, but no longer than so long, ms: then R. */
const WAIT_M = 40, WAITS_MS = 4000;
/** With somebody else within reach ahead R does not work: then they go for that one, and wait for nobody for so long, ms. */
const TIRED_MS = 8000;
/** Who crashes on purpose: with the bomb car so near behind them, m, for so long, ms. */
const DODGE_M = 25, DODGE_MS = 1500;
/** Who stays behind the bomb car stays about so far behind it, m (60 to 150 is meant). */
const BEHIND_M = 105;
/** A runner keeps so far behind a bomb car in their lane or the next one, m; and it is on their mind so near behind and ahead, m. */
const KEEPS_M = 25, FEARS_BEHIND = 45, FEARS_AHEAD = 60;
/** Slower than this for so long is stuck, m/s and ms: put back as after a crash. (Nobody here slows down that far on purpose.) */
const STUCK = 3, STUCK_MS = 5000;

/** How the bomb car and another one stand to each other: apart; in each other, since one of them was not solid or they may not hit; or touching since a graze. */
const APART = 0, THROUGH = 1, TOUCH = 2;

/** How well whoever has the bomb drives, and the others, 0..1. */
export interface Skills { bomb: number; others: number }
/** What player 0 does (`all`: everybody) while somebody else has the bomb. */
export interface Arm { name: string; does: 'behind' | 'crash' | null; all: boolean }

/** What is counted in a cell. `full`: new bombs that were passed or went off, `passed`: those of them that were passed; `crashed holds`: how often the bomb car crashed at least once with it, `passed after`: and still passed it. */
const COUNTS = ['rounds', 'aborted', 'won by 0', 'bombs', 'full', 'passed', 'passes', 'grazes', 'wrecks', 'holder crashes', 'crashed holds', 'passed after', 'runner crashes', 'stuck', 'R', 'dodged'] as const;
type Count = (typeof COUNTS)[number];
/** By the length of the timer, s. */
type ByFuse = Record<number, number>;
/** The same rounds, added up. */
export interface Cell {
  arm: string; level: string; drivers: number; who: string;
  n: Record<Count, number>;
  /** Everybody who had the bomb until they passed it or it went off, and those who passed it. */
  tries: ByFuse; hits: ByFuse;
  /** Seconds from the draw to the first pass, for each new bomb that was passed; and seconds of each round (one that was stopped: LONGEST_MS). */
  first: number[]; seconds: number[];
}
export const newCell = (arm: string, level: string, drivers: number, who: string): Cell => ({
  arm, level, drivers, who, n: Object.fromEntries(COUNTS.map((c) => [c, 0])) as Record<Count, number>, tries: {}, hits: {}, first: [], seconds: [],
});

const clamp = (v: number, least: number, most: number): number => Math.max(least, Math.min(most, v));

/** Somebody who drives as fast as the traffic lets them, goes for the others when they have the bomb, and keeps away from it when they do not. */
class Racer {
  readonly sim: Simulation;
  /** Out of the round. */
  gone = false;
  /** Off the road after a crash until then, ms (0: on it). On its way with R until then, ms (0: not), and behind whom. */
  until = 0; leap = 0; to = -1;
  /** Since when, ms (0: not): R would help; the one they want is just behind them; the bomb car is right behind them; the car stands. */
  wish = 0; waits = 0; hot = 0; stands = 0;
  /** Whom they go for with the bomb; until when they have had enough of waiting for somebody behind them, ms. */
  prey: Racer | null = null; tired = 0;
  /** Where and how fast it was when it crashed. */
  readonly hit = { z: 0, v: 0 };
  lane: number;
  z = 0; x = 0; vx = 0; vz = 0;
  /** Which way it points, and how far beside the middle of the road it is. */
  fx = 0; fz = 1; offset = 0;
  private readonly gaps = newLaneGaps();
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly rng: Rng;
  /** How much room they keep, 0..1; how often they look, ms; how near the limit they drive; and until when they do not look (nobody pays attention all the time). */
  private calm = 0; private every = 0; private pace = 1; private blind = 0; private skill = 0;
  private next = 0;
  private scanned = 0;
  /** The lane of the bomb car (or of whom they go for) at their last look and the one before: they answer to the older one (-1: nobody). */
  private mirror = -1; private seen = -1;
  private readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };

  constructor(private readonly seed: number, readonly slot: number, skill: number, level: TrafficLevel) {
    this.sim = new Simulation(seed);
    this.sim.restartRun(seed, slot, CAR, { weather: 'clear', time: 'day' }, 'normal', 'runner', level);
    this.rng = new Rng(hashInts(seed, 0xb03b, slot));
    this.drives(skill);
    this.look(); this.lane = laneAt(this.offset);
  }

  drives(skill: number): void { this.skill = skill; this.calm = 0.75 - 0.6 * skill + this.rng.range(-0.05, 0.05); this.every = 90 + 260 * (1 - skill); this.pace = 0.88 + 0.12 * skill; }
  get ghost(): boolean { return this.sim.snapshot.ghost; }
  /** On the road and not on its way with R: somebody can touch it. */
  get solid(): boolean { return !this.gone && this.until === 0 && this.leap === 0 && !this.ghost; }
  get speed(): number { return Math.hypot(this.vx, this.vz); }

  look(): void {
    const s = this.sim.snapshot, q = s.carCurr, fx = 2 * (q.qx * q.qz + q.qw * q.qy), fz = 1 - 2 * (q.qx * q.qx + q.qy * q.qy), n = Math.hypot(fx, fz) || 1;
    this.z = this.sim.worldZ(); this.x = q.x; this.vx = s.velocity.x; this.vz = s.velocity.z; this.fx = fx / n; this.fz = fz / n;
    this.offset = this.sim.road.offsetAt(this.x, this.z);
  }

  /** `h`: who has the bomb; `pair`: how the bomb car stands to each of the others. */
  step(t: number, b: Readonly<BombState>, h: Racer | null, cars: readonly Racer[], pair: Readonly<Uint8Array>, does: Arm['does']): void {
    const { sim, input, gaps } = this, v = this.speed, holds = h === this;
    if (this.until > 0) { input.throttle = input.brake = input.steer = 0; input.handbrake = true; sim.step(input); this.look(); return; }
    input.handbrake = false;
    const bomb = h !== null && !holds && h.until === 0 ? h : null;
    if (t >= this.next) this.looks(t, v, b, holds, bomb, cars);
    // (Between two looks the cars go on: what was seen is that much older.)
    const seen = gaps[this.lane], ahead = seen.aheadGap - Math.max(0, ((v - seen.aheadSpeed) * (t - this.scanned)) / 1000) * this.skill;
    // As fast as a bend and the traffic in front allow.
    let want = this.pace * Math.min(90, Math.sqrt((8.5 * (holds ? POLICE.gripFront / RUNNER.gripFront : 1)) / Math.max(1e-4, Math.abs(sim.road.lateralBend(this.z + v)))));
    if (ahead < 160) want = Math.min(want, seen.aheadSpeed + Math.sqrt(2 * 7 * Math.max(0, ahead - 3 - 5 * this.calm)));
    // And what the others make them do.
    let game = Infinity, aim = ROAD.laneOffset(this.lane, -1);
    if (holds) {
      const p = this.prey !== null && !this.prey.gone && this.prey.until === 0 ? this.prey : null;
      if (p === null) game = 28; // (all of them have just crashed and come back behind the place)
      else {
        const d = p.z - this.z, theirs = p.speed, lane = laneAt(p.offset), g = gaps[lane];
        // While it cannot hit them it waits a car's length and a half behind them. Then it comes on and does not stop: 5 m/s faster than they are at the touch, side by side as fast as they are, and slower when they are behind.
        const ready = pair[p.slot] === APART && this.solid && p.solid && !noHitBack(b, this.slot, p.slot, t);
        if (!ready) { if (d < 90) game = theirs + clamp(0.5 * (d - 12), -10, 12); }
        else if (d > 5) { if (d < 90) game = theirs + Math.min(12, 5 + 0.2 * (d - 2 * LONG)); }
        else game = d > -5 ? theirs + d : theirs - 8;
        // Beside them or nearly there, and nobody of the traffic in between: at the other car.
        if (ready && d < 14 && d > -6 && Math.abs(p.offset - this.offset) < 4.5 && g.aheadGap > Math.max(1, d - 4) && g.behindGap > 1.5) { aim = p.offset; this.lane = lane; }
      }
    } else if (bomb !== null) {
      const d = bomb.z - this.z, theirs = bomb.speed;
      if (does === 'behind' && d > 0) { if (d < 250) game = theirs + 0.3 * (d - BEHIND_M); }
      // (With the bomb car behind them they let it by if somebody else is nearer to it. If it comes for them they run like everybody.)
      else if (does === 'behind' && cars.some((o) => o !== this && o !== bomb && !o.gone && o.until === 0 && Math.abs(o.z - bomb.z) < -d)) game = theirs - 8;
      // (Two lanes away they go past it.)
      else if (d > 0 && d < 90 && Math.abs(bomb.offset - this.offset) < 5) game = theirs + 0.4 * (d - KEEPS_M);
    }
    // Nobody slows down for the game to less than the slow lane drives, or brakes in front of the traffic: it would run into them.
    const back = gaps[this.lane];
    if (game < Infinity) want = Math.min(want, Math.max(game, COME_BACK_SLOWEST, back.behindGap < 15 ? back.behindSpeed : 0));
    const q = sim.snapshot.carCurr, at = sim.road.pointAt(this.z + Math.max(12, 0.65 * v), aim, this.at);
    input.steer = steerToward(q.x, this.z, q.qx, q.qy, q.qz, q.qw, at.x, at.z, 2.6);
    input.throttle = v < want ? 1 : 0; input.brake = v > want + 1.5 ? Math.min(1, 0.3 * (v - want)) : 0;
    sim.step(input); this.look();
  }

  /** A look around: the traffic, the others, whom to go for, and which lane is best. */
  private looks(t: number, v: number, b: Readonly<BombState>, holds: boolean, bomb: Racer | null, cars: readonly Racer[]): void {
    const { gaps } = this;
    this.next = t + this.every;
    if (t > this.blind + 4000 && this.rng.next() < 0.012 * (1 - this.skill)) this.blind = t + 600 + 900 * (1 - this.skill);
    if (holds) this.prey = this.picks(t, b, cars);
    const other = holds ? this.prey : bomb;
    if (t > this.blind) {
      scanTraffic(this.sim, gaps); this.scanned = t;
      // (To whoever has the bomb the others are no traffic: a touch is what they want. Runners do not run into each other.)
      if (!holds) for (const o of cars) if (o !== this && o !== bomb && !o.gone && o.until === 0) this.minds(o);
      const now = other === null ? -1 : laneAt(other.offset);
      this.seen = this.mirror < 0 ? now : now < 0 ? -1 : this.mirror; this.mirror = now;
    }
    const d = other === null ? Infinity : other.z - this.z, near = this.seen >= 0 && (holds ? d > -WAIT_M && d < 90 : d > -FEARS_BEHIND && d < FEARS_AHEAD);
    let best = this.lane, most = -Infinity;
    for (let l = Math.max(0, this.lane - 1); l <= Math.min(ROAD.lanes - 1, this.lane + 1); l++) {
      if (l !== this.lane && Math.abs(this.offset - ROAD.laneOffset(this.lane, -1)) > 0.9) continue; // (one lane after the other)
      const g = gaps[l], room = 3 + 5 * this.calm;
      if (l !== this.lane && (g.aheadGap < room + Math.max(0, v - g.aheadSpeed) * 0.35 || g.behindGap < room * 0.6)) continue;
      let score = Math.min(5, g.aheadGap / Math.max(1, v - g.aheadSpeed)) + (l === this.lane ? 0.5 : 0) + this.rng.range(0, 0.4);
      // Into their lane with the bomb, out of its lane without it.
      if (near) score += holds ? 4 - 2 * Math.abs(l - this.seen) : 1.6 * Math.abs(l - this.seen);
      if (score > most) { most = score; best = l; }
    }
    this.lane = best;
  }

  /** Another player's car in the lanes it is in, as scanTraffic does it. */
  private minds(o: Racer): void {
    const dz = o.z - this.z, gap = Math.abs(dz) - 2 * LONG;
    if (gap > 120) return;
    for (let l = 0; l < ROAD.lanes; l++) {
      if (Math.abs(o.offset - ROAD.laneOffset(l, -1)) >= ROAD.laneWidth / 2 + 0.7) continue;
      const g = this.gaps[l];
      if (dz >= 0) { if (gap < g.aheadGap) { g.aheadGap = gap; g.aheadSpeed = o.vz; } }
      else if (gap < g.behindGap) { g.behindGap = gap; g.behindSpeed = o.vz; }
    }
  }

  /** Whom they reach first, by a guess: seconds until the touch. */
  private picks(t: number, b: Readonly<BombState>, cars: readonly Racer[]): Racer | null {
    let best: Racer | null = null, least = Infinity;
    // (With somebody within reach ahead there is no R, so whoever is far behind is out of reach.)
    const reach = cars.some((o) => o !== this && !o.gone && o.until === 0 && o.z > this.z && o.z - this.z <= NOBODY_WITHIN_M);
    for (const o of cars) {
      if (o === this || o.gone || o.until > 0) continue;
      const d = o.z - this.z;
      // (8 m/s faster than they are; slowing down for somebody just behind takes a moment longer; to the others R goes.)
      let s = d > NOBODY_WITHIN_M ? 9 + d / 50 : d > 0 ? d / 8 : d > -WAIT_M && t >= this.tired ? 2 - d / 10 : (reach ? 60 : 9) - d / 50;
      if (o.ghost) s += 2;
      if (noHitBack(b, this.slot, o.slot, t)) s += NO_BACK_MS / 1000;
      if (o === this.prey) s *= 0.75;
      if (s < least) { least = s; best = o; }
    }
    return best;
  }

  /** On the road again near place `z`, where there is room. */
  put(t: number, z: number, speed: number, cars: readonly Racer[], ghostMs?: number): void {
    const at = placeBack(this.seed, t / 1000, Math.max(START_Z, z), speed, this.slot, cars.filter((o) => o !== this && !o.gone && o.until === 0).map((o) => ({ z: o.z, offset: o.offset, speed: o.vz })), 0, ghostMs !== undefined);
    this.lane = at.lane; this.sim.comeBack(at.z, ROAD.laneOffset(at.lane, -1), speed, ghostMs); this.look();
  }

  /** A hit gives the car so much speed. */
  shove(dx: number, dz: number): void {
    const { body } = this.sim.car;
    this.vx += dx; this.vz += dz;
    body.setLinvel({ x: this.vx, y: this.sim.snapshot.velocity.y, z: this.vz }, true); this.sim.car.syncWheels();
  }
}

/** Room between two of them, m (under 0: so deep in each other). */
const gapOf = (a: Racer, c: Racer): number => carGap(c.x - a.x, c.z - a.z, a.fx, a.fz, c.fx, c.fz, LONG, WIDE, LONG, WIDE);

/** The line along which the two touch, from `a` to `c`, unit length: the one of carGap's four that has them furthest apart. */
const normal = { x: 0, z: 1 };
function findNormal(a: Racer, c: Racer): void {
  const dx = c.x - a.x, dz = c.z - a.z, cos = Math.abs(a.fx * c.fx + a.fz * c.fz), sin = Math.abs(a.fx * c.fz - a.fz * c.fx), along = LONG + LONG * cos + WIDE * sin, across = WIDE + LONG * sin + WIDE * cos;
  let most = -Infinity;
  const line = (x: number, z: number, reach: number): void => { const d = dx * x + dz * z, room = Math.abs(d) - reach; if (room > most) { most = room; normal.x = d < 0 ? -x : x; normal.z = d < 0 ? -z : z; } };
  line(a.fx, a.fz, along); line(a.fz, -a.fx, across); line(c.fx, c.fz, along); line(c.fz, -c.fx, across);
}

/** One round with as many players as `cell` says, counted into it. Road, traffic, how everybody drives and who is drawn come from the seed alone, whatever the arm: so the same rounds can be compared. `say`: is told what happens. */
export function round(seed: number, cell: Cell, arm: Readonly<Arm>, skills: Readonly<Skills>, level: TrafficLevel, say?: (line: string) => void): void {
  const { n, drivers } = cell, b = newBomb(drivers), draws = new Rng(hashInts(seed, 0xd4a3)), cars = Array.from({ length: drivers }, (_, i) => new Racer(seed, i, skills.others, level));
  const pair = new Uint8Array(drivers), zs = new Float64Array(drivers);
  let crashed = false, push = 0; // (whether the bomb car has crashed since it got the bomb; how hard the last hit was)
  const tell = (now: number, what: string): void => say?.(`${(now / 1000).toFixed(1).padStart(6)} s | ${what}`);

  /** The car is off the road for a while. */
  const down = (c: Racer, now: number, z: number, v: number, why: string): void => {
    c.hit.z = z; c.hit.v = v; c.until = now + COME_BACK_MS; c.leap = c.wish = c.waits = c.hot = c.stands = 0;
    if (holdNow(b)?.slot === c.slot) { n['holder crashes']++; crashed = true; tell(now, `${c.slot} crashes with the bomb (${why}, ${(v * 3.6).toFixed(0)} km/h)`); }
    else { n['runner crashes']++; tell(now, `${c.slot} crashes (${why}, ${(v * 3.6).toFixed(0)} km/h)`); }
  };
  /** It is the bomb car from now on. */
  const gets = (c: Racer): void => {
    c.sim.retune('police', false); c.drives(skills.bomb); c.prey = null; c.wish = c.waits = c.hot = c.tired = 0; crashed = false;
    for (const o of cars) pair[o.slot] = o === c || o.gone || gapOf(c, o) > BUMP.room ? APART : THROUGH;
  };
  /** Somebody had the bomb until now, and has passed it or not. */
  const had = (now: number, passed: boolean): void => {
    const h = holdNow(b);
    if (h === null) return;
    const fuse = Math.round((h.zero - h.ms) / 1000);
    cell.tries[fuse] = (cell.tries[fuse] ?? 0) + 1;
    if (passed) { cell.hits[fuse] = (cell.hits[fuse] ?? 0) + 1; n.passes++; }
    if (h.by < 0) { n.full++; if (passed) { n.passed++; cell.first.push((now - h.ms) / 1000); } }
    if (crashed) { n['crashed holds']++; if (passed) n['passed after']++; }
  };
  /** A runner who crashes at `z`: right in front of the bomb car `h` that does not save them. */
  let dodged = -1;
  const dodges = (c: Racer, h: Racer | null, now: number, z: number): void => {
    if (DODGE_GETS > 0 && dodged < 0 && h !== null && h !== c && h.until === 0 && h.leap === 0 && z >= h.z && z - h.z <= DODGE_GETS && !noHitBack(b, h.slot, c.slot, now)) dodged = c.slot;
  };
  /** The bomb goes from `h` to `o`. */
  const passes = (h: Racer, o: Racer, now: number): void => {
    had(now, true); pass(b, o.slot, now);
    h.sim.retune('runner', false); h.drives(skills.others); h.prey = null; h.wish = h.waits = h.hot = 0;
    gets(o);
  };
  /** Whom the bomb car `h` hits in this step; null: nobody. */
  const touched = (h: Racer, now: number): Racer | null => {
    for (const o of cars) {
      if (o === h || o.gone || o.until > 0) continue;
      const gap = Math.abs(o.z - h.z) > 8 ? Infinity : gapOf(h, o);
      if (gap > BUMP.room) { pair[o.slot] = APART; continue; }
      // (Whoever is in the other one when it gets solid has to get out first, as in the game.)
      if (!h.solid || !o.solid || noHitBack(b, h.slot, o.slot, now)) { pair[o.slot] = THROUGH; continue; }
      if (gap > 0 || pair[o.slot] === THROUGH) continue;
      findNormal(h, o);
      const closing = (h.vx - o.vx) * normal.x + (h.vz - o.vz) * normal.z, was = pair[o.slot];
      if (closing <= 0) continue;
      push = closing / 2; pair[o.slot] = TOUCH;
      const mine = h.speed, theirs = o.speed;
      h.shove(-push * normal.x, -push * normal.z); o.shove(push * normal.x, push * normal.z);
      if (was === TOUCH) continue; // (still the same graze: they lean on each other)
      if (push < HIT_FROM) { n.grazes++; tell(now, `${h.slot} grazes ${o.slot} at ${push.toFixed(2)} m/s`); continue; }
      h.hit.v = mine; o.hit.v = theirs; // (how fast they were before it, if it wrecks them)
      return o;
    }
    return null;
  };

  try {
    let end = -1;
    for (let i = 0; end < 0; i++) {
      const t = i * DT * 1000, now = (i + 1) * DT * 1000;
      if (t >= LONGEST_MS) { n.aborted++; end = LONGEST_MS; tell(t, 'stopped: too long'); break; }
      if (b.next !== null && t >= b.next) {
        const left = cars.filter((c) => !c.gone), c = left[Math.floor(draws.next() * left.length)];
        draw(b, c.slot, t); gets(c); n.bombs++;
        tell(t, `bomb ${b.n} goes to ${c.slot}, ${(fuseMs(drivers, 0) / 1000).toFixed(0)} s, ${left.length} left`);
      }
      const hold = holdNow(b), h = hold === null ? null : cars[hold.slot];
      for (const c of cars) if (!c.gone) c.step(t, b, h, cars, pair, arm.all || c.slot === 0 ? arm.does : null);
      if (say && i % 120 === 0) tell(t, `    ${cars.filter((c) => !c.gone).map((c) => `${c === h ? '*' : ''}${c.slot}: ${h === null || c === h ? `at ${c.z.toFixed(0)}` : `${(c.z - h.z).toFixed(0)}`} m, lane ${laneAt(c.offset)}, ${(c.speed * 3.6).toFixed(0)} km/h${c.until > 0 ? ', away' : c.leap > 0 ? ', leaping' : c.ghost ? ', ghost' : ''}${c === h && c.prey !== null ? `, after ${c.prey.slot}` : ''}`).join(' | ')}`);

      // Crashes, and who comes back.
      dodged = -1;
      for (const c of cars) {
        if (c.gone) continue;
        if (c.until > 0) {
          if (now >= c.until) { c.until = 0; c.put(now, c.hit.z - COME_BACK_M, speedBack(c.hit.v), cars); }
          continue;
        }
        const crash = c.sim.snapshot.crash, near = h !== null && c !== h && h.until === 0 && !c.ghost && c.z > h.z && c.z - h.z <= DODGE_M;
        if (crash !== null) { dodges(c, h, now, crash.pz); down(c, now, crash.pz, Math.hypot(crash.vx, crash.vz), 'the road'); continue; }
        c.hot = !near ? 0 : c.hot || now;
        if (arm.does === 'crash' && (arm.all || c.slot === 0) && c.hot > 0 && now - c.hot >= DODGE_MS) { dodges(c, h, now, c.z); down(c, now, c.z, c.speed, 'on purpose'); continue; }
        c.stands = c.speed > STUCK || now < 8000 ? 0 : c.stands || now;
        if (c.stands > 0 && now - c.stands >= STUCK_MS) { n.stuck++; dodges(c, h, now, c.z); down(c, now, c.z, c.speed, 'stuck'); }
      }

      // R.
      if (h !== null && h.until === 0) {
        for (const c of cars) zs[c.slot] = c.gone || c.until > 0 ? Number.NaN : c.z;
        if (h.leap > 0) {
          if (now >= h.leap) {
            // (Whoever it was meant for has crashed in the meantime: then the nearest one, by the same rule.)
            const to = zs[h.to] === zs[h.to] ? h.to : leapBehind(h.z, zs, h.slot);
            h.leap = 0;
            if (to >= 0) { h.put(now, cars[to].z - LEAP_M, Math.max(COME_BACK_SLOWEST, cars[to].vz), cars, LEAP_GHOST); tell(now, `${h.slot} is behind ${to}, ${(cars[to].z - h.z).toFixed(0)} m`); }
            else tell(now, `${h.slot} does not leap: nobody to go to`);
          }
        } else {
          const p = h.prey, to = leapBehind(h.z, zs, h.slot), d = to < 0 ? 0 : zs[to] - h.z;
          h.waits = p !== null && !p.gone && p.until === 0 && p.z - h.z < -5 ? h.waits || now : 0;
          if (h.waits > 0 && now - h.waits >= WAITS_MS) h.tired = now + TIRED_MS;
          h.wish = to >= 0 && (d > 0 || d < -WAIT_M || (h.waits > 0 && now - h.waits >= WAITS_MS)) ? h.wish || now : 0;
          if (h.wish > 0 && now - h.wish >= REACTS_MS) { h.leap = now + LEAPS_MS; h.to = to; h.wish = h.waits = 0; n.R++; tell(now, `${h.slot} presses R, ${to} is ${d.toFixed(0)} m away`); }
        }
      }

      // Hits, and zero.
      const o = h !== null && hold !== null && now < hold.zero ? touched(h, now) : null;
      if (o !== null && h !== null && hold !== null) {
        tell(now, `${h.slot} hits ${o.slot}: push ${push.toFixed(1)} m/s, ${((hold.zero - now) / 1000).toFixed(1)} s left`);
        passes(h, o, now);
        if (push >= CRASH_DV) { n.wrecks++; down(h, now, h.z, h.hit.v, 'the hit'); down(o, now, o.z, o.hit.v, 'the hit'); }
      } else if (dodged >= 0 && h !== null && hold !== null && now < hold.zero) {
        const c = cars[dodged];
        n.dodged++; tell(now, `${c.slot} crashed in front of ${h.slot} and gets it, ${((hold.zero - now) / 1000).toFixed(1)} s left`);
        passes(h, c, now);
      }
      const last = holdNow(b);
      if (last !== null && now >= last.zero) {
        const c = cars[last.slot];
        had(now, false); endHold(b, last.zero, true);
        c.gone = true; c.sim.dispose();
        const left = cars.filter((x) => !x.gone);
        tell(now, `bang: ${c.slot} is out, ${left.length} left`);
        if (left.length === 1) { b.won = left[0].slot; b.next = null; end = now; if (b.won === 0) n['won by 0']++; tell(now, `${b.won} wins`); }
      }
    }
    n.rounds++; cell.seconds.push(end / 1000);
  } finally { for (const c of cars) if (!c.gone) c.sim.dispose(); }
}

// ---------------------------------------------------------------- adding up

const fuses = (f: Readonly<ByFuse>): string => Object.keys(f).map(Number).sort((a, c) => c - a).map((s) => `${s}:${f[s]}`).join(' ');

/** A cell as one line; those of all parts give the whole (addUp). */
export const lineOf = (c: Readonly<Cell>): string => `BOMB ${c.arm} | ${c.level} | ${c.drivers} drivers | ${c.who} | ${COUNTS.map((k) => `${k} ${c.n[k]}`).join(' | ')} | tries ${fuses(c.tries)} | hits ${fuses(c.hits)} | first ${c.first.map((s) => s.toFixed(1)).join(' ')} | seconds ${c.seconds.map((s) => s.toFixed(0)).join(' ')}`;

/** The BOMB lines of all parts (other lines are passed over), cell by cell. */
export function addUp(lines: readonly string[]): Cell[] {
  const cells = new Map<string, Cell>();
  for (const line of lines) {
    const from = line.indexOf('BOMB ');
    if (from < 0) continue;
    const parts = line.slice(from + 5).split('|').map((p) => p.trim()), [arm, level, drivers, who] = parts, key = parts.slice(0, 4).join('|');
    let c = cells.get(key);
    if (!c) cells.set(key, (c = newCell(arm, level, parseInt(drivers, 10), who)));
    for (const part of parts.slice(4)) {
      const [word, ...rest] = part.split(' ');
      if (word === 'first' || word === 'seconds') c[word].push(...rest.map(Number));
      else if (word === 'tries' || word === 'hits') for (const r of rest) { const [s, k] = r.split(':').map(Number); c[word][s] = (c[word][s] ?? 0) + k; }
      else { const k = COUNTS.find((name) => part.startsWith(`${name} `) && /^\d+$/.test(part.slice(name.length + 1))); if (k) c.n[k] += Number(part.slice(k.length + 1)); }
    }
  }
  return [...cells.values()];
}

const share = (of: number, all: number): number => (all > 0 ? (100 * of) / all : Number.NaN);
const per = (x: number): string => (x === x ? `${x.toFixed(0)} %` : '-');
/** The middle one, or halfway between the two in the middle. */
const middle = (list: readonly number[]): number => { const l = [...list].sort((a, c) => a - c), k = l.length >> 1; return l.length === 0 ? Number.NaN : l.length % 2 ? l[k] : (l[k - 1] + l[k]) / 2; };
const num = (x: number, digits = 0): string => (x === x ? x.toFixed(digits) : '-');

/** The tables, and each mark of temp/two-modes-marks.md, section 1: kept or missed. */
export function report(cells: readonly Cell[]): string {
  const rows: string[] = [], table = (head: string, body: string[]): void => { rows.push('', head, head.replace(/[^|]/g, '-'), ...body); };
  const of = (arm: string, who = 'alike'): Cell[] => cells.filter((c) => c.arm === arm && c.who === who), where = (c: Cell): string => `${c.drivers} players ${c.level}`, full = (c: Cell): number => share(c.n.passed, c.n.full);
  table('arm | traffic | players | drivers are | rounds | new bombs | passed in time | passes per bomb | s to the first pass, middle | grazes | wrecks by a hit | bomb car crashes | passed after a crash | runner crashes | stuck | R | won by player 0 | s per round, middle | longest | stopped', cells.map((c) => [
    c.arm, c.level, c.drivers, c.who, c.n.rounds, c.n.full, per(full(c)), num(c.n.passes / (c.n.bombs || Number.NaN), 1), num(middle(c.first), 1), c.n.grazes, c.n.wrecks, c.n['holder crashes'], `${c.n['passed after']} of ${c.n['crashed holds']}`,
    c.n['runner crashes'], c.n.stuck, c.n.R, per(share(c.n['won by 0'], c.n.rounds)), num(middle(c.seconds)), num(Math.max(0, ...c.seconds)), c.n.aborted].join(' | ')));
  table('passed by length of the timer | arm | traffic | players | drivers are', cells.map((c) => `${Object.keys(c.tries).map(Number).sort((a, d) => d - a).map((s) => `${s} s: ${per(share(c.hits[s] ?? 0, c.tries[s]))} of ${c.tries[s]}${s * 1000 === FUSE_LEAST_MS ? ' (the shortest)' : ''}`).join(', ')} | ${c.arm} | ${c.level} | ${c.drivers} | ${c.who}`));
  // (A new bomb is the only one with the full timer, so it has been counted twice.)
  for (const c of cells) { const s = fuseMs(c.drivers, 0) / 1000; if (c.n.full !== (c.tries[s] ?? 0) || c.n.passed !== (c.hits[s] ?? 0) || c.seconds.length !== c.n.rounds) rows.push(`DOES NOT ADD UP: ${c.arm}, ${where(c)}, ${c.who}`); }

  const plain = of('plain'), marks: string[] = [], mark = (no: number, what: string, verdict: string, numbers: string): void => { marks.push(`${no} | ${what} | ${verdict} | ${numbers}`); };
  const shares = plain.map(full).filter((x) => x === x), mid = middle(shares), fits = (x: number, slack = 0): boolean => x >= 50 - slack && x <= 85 + slack;
  mark(1, 'new bombs passed in time, 50 to 85 %', shares.length === 0 ? 'not run' : !fits(mid) || shares.some((x) => !fits(x, 15)) ? 'MISSED, stop and ask' : shares.every((x) => fits(x)) ? 'kept' : 'missed in some cells, but no reason to stop',
    `middle of ${shares.length} cells ${per(mid)}; ${plain.map((c) => `${where(c)} ${per(full(c))}`).join(', ')}`);
  const four = plain.filter((c) => c.drivers === 4), long = four.flatMap((c) => c.seconds), quick = (l: readonly number[]): number => share(l.filter((s) => s <= 300).length, l.length);
  mark(2, 'four players: half of the rounds within 5 minutes', long.length === 0 ? 'not run' : quick(long) >= 50 ? 'kept' : 'MISSED, stop and ask', `${per(quick(long))} of ${long.length}, middle ${num(middle(long))} s; ${four.map((c) => `${c.level} ${per(quick(c.seconds))}`).join(', ')}`);
  for (const [no, arm, what] of [[3, 'behind', 'player 0 stays behind'], [4, 'crash', 'player 0 crashes on purpose']] as const) {
    // (The same rounds with and without it. Judged on all cells together: 60 rounds alone are too few for 10 points.)
    const both = of(arm).flatMap((c) => { const p = plain.find((x) => x.level === c.level && x.drivers === c.drivers); return p && p.n.rounds === c.n.rounds && p.n.rounds > 0 ? [[c, p] as const] : []; });
    const rounds = both.reduce((s, [c]) => s + c.n.rounds, 0), won = both.reduce((s, [c]) => s + c.n['won by 0'], 0), was = both.reduce((s, [, p]) => s + p.n['won by 0'], 0), more = share(won, rounds) - share(was, rounds), a = won / rounds, q = was / rounds;
    mark(no, `${what}: wins at most 10 points more`, rounds === 0 ? 'not run (or not the same rounds as plain)' : more <= 10 ? 'kept' : 'MISSED, stop and ask',
      `all ${rounds} rounds: ${per(share(won, rounds))} against ${per(share(was, rounds))}, ${num(more, 1)} points (give or take ${num(100 * Math.sqrt((a * (1 - a) + q * (1 - q)) / rounds), 1)}); ${both.map(([c, p]) => `${where(c)} ${num(share(c.n['won by 0'], c.n.rounds) - share(p.n['won by 0'], p.n.rounds))}`).join(', ')}`);
  }
  const fell = plain.reduce((s, c) => s + c.n['crashed holds'], 0), after = plain.reduce((s, c) => s + c.n['passed after'], 0);
  mark(5, 'a bomb car that crashed still passes it', 'written down', `${after} of ${fell}, ${per(share(after, fell))}`);
  for (const arm of ['all behind', 'all crash']) {
    const all = of(arm), x = share(all.reduce((s, c) => s + c.n.passed, 0), all.reduce((s, c) => s + c.n.full, 0));
    mark(6, `${arm}: new bombs passed`, all.length === 0 ? 'not run' : x < 40 ? 'UNDER 40 %: tell the owner' : 'written down', `${per(x)}; ${all.map((c) => `${where(c)} ${per(full(c))}`).join(', ')}`);
  }
  table('mark | what | verdict | numbers', marks);
  return rows.join('\n');
}
