// The trial of the police chase: cars of one simulation each on the same road in the same traffic, with exact places and no network, play
// it many times. It says how long until somebody is caught, how often runners get away and how often they slip out of a clock, under given
// rules (another police car, another clock, what a crash costs). The drivers are no people: what counts is how the numbers change, and that
// no side always wins.
import { hashInts, Rng } from '../src/core/prng';
import { behind, CatchClocks, CHASE_MS_PER_KM, FRESH_MS, HEAD_START_MS, policeFor, reachOf, WITH_M } from '../src/game/chase';
import { ClosePasses } from '../src/game/closePass';
import { gateZ } from '../src/game/race';
import { Simulation, type SimInput } from '../src/game/simulation';
import { laneAt, lies, SPIKES, spikesIn, type Spikes } from '../src/game/spikes';
import { MODELS, type TrafficLevel } from '../src/traffic/conveyor';
import { placeBack, placeWith } from '../src/traffic/roomiest';
import { POLICE, RUNNER } from '../src/vehicle/cars';
import { ROAD } from '../src/world/road';
import { newLaneGaps, scanTraffic, steerToward } from './driver';

const DT = 1 / 60, HALF = 2.2, WIDE = 0.9, NEXT_LANE = 0.7, CLOSE_SHARE = 0.4;
/** A police car left behind may come back to the others so often, s. */
const CATCH_UP_S = 12;
/** So long somebody needs to crash on purpose, ms. */
const CRASHES_IN_MS = 1500;
/** A clock that ran this long and stopped: somebody has slipped away, ms. */
const SLIPPED_MS = 3000;
/** Never slower than this comes back who crashed, m/s. */
const SLOWEST_BACK = 82 / 3.6;

/** What may change between two trials. */
export interface Rules {
  /** The police car against a runner's: top speed, engine, and (with the brakes) grip. */
  top: number; power: number; grip: number;
  /** So long right behind a runner, ms; how far behind counts, m; and what gap is forgiven, ms. (Without a number here and below: as in the game, reachOf.) */
  catchMs: number; within?: number; gapMs?: number;
  /** After a crash the clock waits so long for the police, ms (0: it begins afresh), but not while they are all ahead (`runsOut`: then too). */
  keepMs?: number; runsOut?: boolean;
  /** Runners crash on purpose when their clock has run so long, ms (they need a moment to find something to crash into), and then stay behind the police, until the clock is at nought or for so long, s. */
  dodgeMs?: number; hideS?: number;
  /** Police who have overtaken every runner may come back so far behind the last one, m, more than what counts as right behind. */
  turnsM?: number;
  /** Whoever was right behind a runner who crashed comes back with them, as in the game (WITH_M, or so far behind them, m). */
  together?: boolean; withM?: number;
  /** A crash with police behind puts the clock at least here, ms. */
  jumpMs?: number;
  /** The police start so much later, s. Whoever of them is `far` m behind the last runner may come back `near` m behind them. */
  headS?: number; far?: number; near?: number;
  /** A crash: `joins`: a runner is police then, and comes back 200 m behind the last runner. Otherwise 50 m behind the place, half as fast as before; `ends`: a runner is out. */
  crash: 'joins' | 'back' | 'ends';
  /** Back on the road after so long, s. */
  backS: number;
  /** A runner who slips out of a clock has a full boost at once. */
  slip?: boolean;
  /** The police car gets weaker by this share for every police car there is more than runners. */
  less?: number;
}
/** How well the runners and the police drive, 0..1. */
export interface Skills { runners: number; police: number }
export interface Game {
  runners: number; away: number; caught: number; crashed: number; policeCrashed: number; out: number; seconds: number;
  /** Seconds until the first catch (NaN: nobody was caught), clocks that ran for a second, and those that ran for three and stopped. */
  first: number; clocks: number; slipped: number;
  /** Somebody got away. */
  won: number;
}

/** Somebody who drives as fast as the traffic lets them. */
class Racer {
  readonly sim: Simulation;
  readonly passes = new ClosePasses();
  police: boolean;
  /** Catches from this run time on, ms. */
  from: number;
  /** Through the gate or out; off the road until; may come back to the others again at (s). */
  done = false; until = 0; again = 0;
  /** Stays behind the police until then, ms; and how long police have been right behind them without a break, ms. */
  hides = 0; hot = 0;
  /** How many police came back with them last, and when. */
  back = { t: -1, n: 0 };
  /** Where and how fast it was when it crashed. */
  readonly hit = { z: 0, v: 0 };
  lane: number;
  z = 0; x = 0; vx = 0; vz = 0;
  private readonly gaps = newLaneGaps();
  private readonly near = { aheadGap: Infinity, aheadSpeed: 0 };
  private readonly rng: Rng;
  /** How much room they keep, 0..1; how often they look, ms; and until when they do not (nobody pays attention all the time). */
  private calm = 0; private every = 0; private pace = 1; private blind = 0; private skill = 0;
  private next = 0;
  private scanned = 0;
  private sees = true; private strip = -1;
  private readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };

  constructor(seed: number, readonly slot: number, police: boolean, skills: Readonly<Skills>, level: TrafficLevel, private readonly head = HEAD_START_MS) {
    this.sim = new Simulation(seed);
    this.sim.restartRun(seed, slot, 'brz', { weather: 'clear', time: 'day' }, 'normal', police ? 'police' : 'runner', level);
    this.police = police; this.from = police ? head : Infinity;
    this.rng = new Rng(hashInts(seed, 0xc4a5e, slot));
    this.drives(police ? skills.police : skills.runners);
    this.lane = laneAt(this.offset); this.look();
  }

  drives(skill: number): void { this.skill = skill; this.calm = 0.75 - 0.6 * skill + this.rng.range(-0.05, 0.05); this.every = 90 + 260 * (1 - skill); this.pace = 0.88 + 0.12 * skill; }
  get offset(): number { return this.sim.road.offsetAt(this.sim.snapshot.carCurr.x, this.sim.worldZ()); }
  look(): void { const s = this.sim.snapshot; this.z = this.sim.worldZ(); this.x = s.carCurr.x; this.vx = s.velocity.x; this.vz = s.velocity.z; }

  step(t: number, prey: Racer | null, chased: boolean, spikes: Spikes | undefined, extras: boolean, ahead: Racer | null = null): void {
    const { sim, input, gaps } = this, v = Math.hypot(this.vx, this.vz), s = sim.snapshot, away = t < this.until;
    if (away || (this.police && t < this.head)) { input.throttle = input.brake = 0; input.handbrake = true; sim.step(input); this.look(); return; }
    input.handbrake = false;
    const near = prey !== null && prey.z - this.z < 70 && prey.z > this.z;
    if (t >= this.next) {
      this.next = t + this.every;
      if (t > this.blind + 4000 && this.rng.next() < 0.012 * (1 - this.skill)) this.blind = t + 600 + 900 * (1 - this.skill);
      if (t > this.blind) { scanTraffic(sim, gaps); this.scanned = t; }
      if (spikes && spikes.ms !== this.strip) { this.strip = spikes.ms; this.sees = this.rng.next() < 0.7; } // (not everybody notices it in time)
      const wall = spikes && this.sees && lies(spikes, t) && spikes.z > this.z && spikes.z - this.z < 260 ? spikes.lane : -1;
      let best = this.lane, most = -1;
      for (const l of [this.lane, this.lane - 1, this.lane + 1]) {
        if (l < 0 || l >= ROAD.lanes) continue;
        if (l !== this.lane && Math.abs(this.offset - ROAD.laneOffset(this.lane, -1)) > 0.9) continue; // (one lane after the other)
        const g = gaps[l], room = 3 + 5 * this.calm;
        if (l !== this.lane && (g.aheadGap < room + Math.max(0, v - g.aheadSpeed) * 0.35 || g.behindGap < room * 0.6)) continue;
        let score = Math.min(5, g.aheadGap / Math.max(1, v - g.aheadSpeed)) + (l === this.lane ? 0.5 : 0) + (l === wall ? -9 : 0) + this.rng.range(0, 0.4);
        if (near && l === laneAt(prey.offset)) score += 4;
        if (score > most) { most = score; best = l; }
      }
      this.lane = best;
    }
    // (Between two looks the cars go on: what was seen is that much older.)
    const seen = gaps[this.lane], g = this.near, q = s.carCurr, at = sim.road.pointAt(this.z + Math.max(12, 0.65 * v), ROAD.laneOffset(this.lane, -1));
    g.aheadSpeed = seen.aheadSpeed; g.aheadGap = seen.aheadGap - Math.max(0, ((v - seen.aheadSpeed) * (t - this.scanned)) / 1000) * this.skill;
    input.steer = steerToward(q.x, this.z, q.qx, q.qy, q.qz, q.qw, at.x, at.z, 2.6);
    // As fast as a bend and the car in front allow (who drives badly brakes late); right behind a runner no faster than them, and slower when they are behind.
    let want = this.pace * Math.min(90, Math.sqrt((8.5 * (this.police ? this.grip() : 1)) / Math.max(1e-4, Math.abs(sim.road.lateralBend(this.z + v)))));
    if (g.aheadGap < 160) want = Math.min(want, g.aheadSpeed + Math.sqrt(2 * 7 * Math.max(0, g.aheadGap - 3 - 5 * this.calm)));
    if (prey !== null) {
      const ahead = prey.z - this.z, theirs = Math.hypot(prey.vx, prey.vz);
      if (ahead > 0 && ahead < 40) want = Math.min(want, theirs + 0.5 * (ahead - 11)); else if (ahead <= 0) want = Math.min(want, Math.max(12, theirs - 12));
    }
    if (ahead !== null) { const gap = ahead.z - this.z; if (gap < 160) want = Math.min(want, Math.max(0, Math.hypot(ahead.vx, ahead.vz) + 0.3 * (gap - 90))); }
    input.throttle = v < want ? 1 : 0; input.brake = v > want + 1.5 ? Math.min(1, 0.3 * (v - want)) : 0;
    if (extras && !this.police && sim.boost.full && input.throttle > 0 && (chased || g.aheadGap > 110)) sim.boost.use();
    sim.spikes = spikes; sim.step(input); this.look();
    if (!extras || this.police) return;
    // (It drives in the middle of its lane; somebody who wants the boost comes nearer: so often a pass in the next lane counts as a close one.)
    const p = this.passes; p.begin(t / 1000, this.z, this.offset, HALF, WIDE + NEXT_LANE, v);
    for (const e of sim.traffic.entries.values()) { if (e.mode === 'hit') continue; const m = MODELS[e.model]; if (p.car(e.id, e.curr.z + sim.physics.originZ, e.offset, e.vz, m.length, m.width) && this.rng.next() < CLOSE_SHARE) sim.boost.pass(Math.min(2, p.times)); }
  }

  /** How much more the police car holds on in a bend. */
  private grip(): number { return POLICE.gripFront / RUNNER.gripFront; }

  /** On the road again, or back near the others: where there is room. */
  put(seed: number, t: number, z: number, speed: number, others: readonly Racer[]): void {
    const at = placeBack(seed, t / 1000, z, speed, this.slot, others.filter((o) => o !== this && !o.done && t >= o.until).map((o) => ({ z: o.z, offset: o.offset, speed: o.vz })));
    this.stand(at.z, at.lane, speed);
  }

  stand(z: number, lane: number, speed: number): void { this.lane = lane; this.sim.comeBack(z, ROAD.laneOffset(lane, -1), speed); this.passes.hit(); this.look(); }
}

/** The police car of these rules, and as it is in the game again. */
function tuned<T>({ top, power, grip }: Readonly<Rules>, run: () => T): T {
  const { topSpeed, engine, gripFront, gripRear, brakes } = POLICE, was = { topSpeed, engine, gripFront, gripRear, brakes };
  Object.assign(POLICE, { topSpeed: RUNNER.topSpeed * top, engine: { ...RUNNER.engine, torque: RUNNER.engine.torque * power }, gripFront: RUNNER.gripFront * grip, gripRear: RUNNER.gripRear * grip, brakes: RUNNER.brakes * grip });
  try { return run(); } finally { Object.assign(POLICE, was); }
}

/** One chase of `drivers` over `km`. */
export function chase(seed: number, drivers: number, rules: Readonly<Rules>, skills: Readonly<Skills>, level: TrafficLevel = 'normal', km = 5, extras = true): Game {
  return tuned(rules, () => play(seed, drivers, rules, skills, level, km, extras));
}

function play(seed: number, drivers: number, rules: Readonly<Rules>, skills: Readonly<Skills>, level: TrafficLevel, km: number, extras: boolean): Game {
  const head = (rules.headS ?? HEAD_START_MS / 1000) * 1000, reach = reachOf(level), far = rules.far ?? reach.far, near = rules.near ?? reach.near, within = rules.within ?? reach.within, rng = new Rng(hashInts(seed, 0x90)), police = policeFor(drivers), first = Math.floor(rng.next() * drivers), cars = Array.from({ length: drivers }, (_, i) => new Racer(seed, i, (i - first + drivers) % drivers < police, skills, level, head));
  const clocks = new CatchClocks(rules.gapMs ?? reach.gap, rules.keepMs), out: Game = { runners: drivers - police, away: 0, caught: 0, crashed: 0, policeCrashed: 0, out: 0, seconds: 0, first: Number.NaN, clocks: 0, slipped: 0, won: 0 }, gate = gateZ(km), was = new Float64Array(drivers), fell = new Uint8Array(drivers);
  let spikes: Spikes | undefined;
  const join = (r: Racer, t: number): void => { r.police = true; r.from = t + FRESH_MS; r.sim.retune('police'); r.sim.boost.clear(); r.drives(skills.police); clocks.stop(r.slot); was[r.slot] = 0; };
  try {
    for (let i = 0; i < (km * CHASE_MS_PER_KM) / 1000 / DT; i++) {
      const t = i * DT * 1000, runs = cars.filter((c) => !c.police && !c.done);
      if (runs.length === 0) break;
      out.seconds = t / 1000;
      const front = runs.reduce((a, b) => (b.z > a.z ? b : a)), last = runs.reduce((a, b) => (b.z < a.z ? b : a));
      for (const c of cars) {
        if (c.done) continue;
        let prey: Racer | null = null;
        // (The nearest one ahead; when all are behind, the first of them.)
        if (c.police) for (const r of runs) if (t >= r.until && (prey === null || (r.z > c.z - 5 ? prey.z <= c.z - 5 || r.z < prey.z : prey.z <= c.z - 5 && r.z > prey.z))) prey = r;
        // (Who hides stays behind the next police car ahead.)
        let ahead: Racer | null = null;
        if (!c.police && t < c.hides && clocks.ms[c.slot] > 0) for (const p of cars) if (p.police && t >= p.until && p.z > c.z && (ahead === null || p.z < ahead.z)) ahead = p;
        c.step(t, prey, clocks.ms[c.slot] > 0 || cars.some((p) => p.police && c.z - p.z > 0 && c.z - p.z < 90), spikes, extras, ahead);
        const crash = c.sim.snapshot.crash, dodges = !c.police && rules.dodgeMs !== undefined && clocks.ms[c.slot] >= rules.dodgeMs && c.hot >= CRASHES_IN_MS;
        if ((crash || dodges) && c.until === 0) {
          if (c.police) out.policeCrashed++; else out.crashed++;
          if (!c.police && rules.jumpMs !== undefined && clocks.ms[c.slot] > 0 && clocks.waits(c.slot, t) === 0) clocks.ms[c.slot] = Math.max(clocks.ms[c.slot], rules.jumpMs);
          if (dodges) { c.hides = t + (rules.hideS ?? 60) * 1000; c.hot = 0; }
          c.hit.z = crash?.pz ?? c.z; c.hit.v = crash ? Math.hypot(crash.vx, crash.vz) : Math.hypot(c.vx, c.vz);
          c.until = t + rules.backS * 1000;
          if (rules.crash === 'joins') clocks.stop(c.slot);
          if (!c.police && rules.crash === 'joins') join(c, t);
          else if (!c.police && rules.crash === 'ends') { c.done = true; out.out++; }
          continue;
        }
        if (c.until > 0 && t >= c.until) {
          c.until = 0;
          if (rules.crash === 'joins') c.put(seed, t, last.z - 200, Math.min(45, Math.max(SLOWEST_BACK, last.vz)), cars); else c.put(seed, t, c.hit.z - 50, Math.max(SLOWEST_BACK, c.hit.v / 2), cars);
        }
        const with_ = rules.together && c.police && c.until === 0 ? clocks.lost(c.slot, t) : -1, r = with_ < 0 ? undefined : runs.find((x) => x.slot === with_ && x.until === 0);
        if (r) { r.back = r.back.t === t ? { t, n: r.back.n + 1 } : { t, n: 0 }; clocks.takes(with_, c.slot, t); const at = placeWith(seed, t / 1000, r.z - (rules.withM ?? WITH_M), r.offset, r.back.n); c.stand(at.z, at.lane, Math.max(SLOWEST_BACK, r.vz)); }
        if (rules.turnsM !== undefined && c.police && t > head && t / 1000 > c.again && runs.every((r) => r.z < c.z - 20) && t >= last.until) { c.again = t / 1000 + CATCH_UP_S; c.put(seed, t, last.z - within - rules.turnsM, Math.min(45, Math.max(SLOWEST_BACK, last.vz)), cars); }
        if (!c.police && c.z >= gate) { c.done = true; out.away++; out.won = 1; clocks.stop(c.slot); }
        if (c.police && t > head + 5000 && t / 1000 > c.again && last.z - c.z > far) { c.again = t / 1000 + CATCH_UP_S; c.put(seed, t, last.z - near, Math.min(45, Math.max(SLOWEST_BACK, last.vz)), cars); }
      }
      if (extras && i % 60 === 0 && spikesIn(spikes, t) === 0 && gate - front.z > SPIKES.gate && cars.some((c) => c.police && front.z - c.z < 700)) spikes = { ms: t, z: front.z + SPIKES.ahead, lane: laneAt(front.offset), by: 0 };
      if (i % 12 !== 0) continue;
      const more = cars.filter((c) => c.police).length - runs.length;
      if (rules.less) { const f = 1 - rules.less * Math.max(0, more); POLICE.topSpeed = RUNNER.topSpeed * (1 + (rules.top - 1) * f); POLICE.engine.torque = RUNNER.engine.torque * (1 + (rules.power - 1) * f); }
      for (const r of runs) {
        if (r.police || r.done) continue;
        if (r.until > t) { fell[r.slot] = 1; if (rules.keepMs !== 0) clocks.away(r.slot, t); else clocks.stop(r.slot); continue; }
        let by = -1, least = Infinity, any = rules.runsOut === true;
        for (const p of cars) if (p.police && t >= p.from && p.until <= t) { if (p.z <= r.z) any = true; const d = behind(p.x, p.z, p.vx, p.vz, r.x, r.z, r.vx, r.vz, within); if (d >= 0) clocks.sees(r.slot, p.slot, t); if (d >= 0 && d < least) { least = d; by = p.slot; } }
        const ms = clocks.step(r.slot, t, by, any), before = was[r.slot];
        r.hot = by >= 0 ? r.hot + 200 : 0;
        was[r.slot] = ms;
        if (before < 1000 && ms >= 1000) out.clocks++;
        if (ms < before && before >= SLIPPED_MS && fell[r.slot] === 0) { out.slipped++; if (rules.slip) r.sim.boost.level = 1; } // (not by a crash)
        if (ms === 0) fell[r.slot] = 0;
        if (ms >= rules.catchMs) { out.caught++; if (!(out.first < t / 1000)) out.first = t / 1000; join(r, t); }
      }
    }
    return out;
  } finally { for (const c of cars) c.sim.dispose(); }
}

/** An open road or a full one: how long a police car needs to come from `gap` m to right behind a runner who drives as well as it does, s (NaN: not within three minutes). */
export function closing(seed: number, rules: Readonly<Rules>, skill: number, level: TrafficLevel, gap = 300): number {
  return tuned(rules, () => {
    const skills = { runners: skill, police: skill }, run = new Racer(seed, 0, false, skills, level), cop = new Racer(seed, 1, true, skills, level);
    try {
      // (Both rolling, some way down the road.)
      const from = 20_000; run.put(seed, from, 900, 40, []); cop.put(seed, from, 900 - gap, 40, []);
      for (let i = 0; i < 180 / DT; i++) {
        const t = from + i * DT * 1000;
        for (const c of [run, cop]) {
          c.step(t, c === cop ? run : null, false, undefined, false);
          if (c.sim.snapshot.crash) return Number.NaN; // (it says nothing then)
        }
        if (run.z - cop.z < 28) return i * DT;
      }
      return Number.NaN;
    } finally { run.sim.dispose(); cop.sim.dispose(); }
  });
}
