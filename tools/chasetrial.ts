// The trial of the police chase: cars of one simulation each on the same road in the same traffic, with exact places and no network, play
// it many times. It says how often runners get away, without the extras (boost, spikes) and with them. The drivers are no people: what
// counts is how the numbers change, and that no side always wins.
import { hashInts, Rng } from '../src/core/prng';
import { behind, CATCH_MS, CatchClocks, CHASE_MS_PER_KM, FAR_BEHIND_M, FRESH_MS, HEAD_START_MS, policeFor } from '../src/game/chase';
import { ClosePasses } from '../src/game/closePass';
import { gateZ } from '../src/game/race';
import { Simulation, type SimInput } from '../src/game/simulation';
import { laneAt, lies, SPIKES, spikesIn, type Spikes } from '../src/game/spikes';
import { LANES, MODELS } from '../src/traffic/conveyor';
import { ROAD } from '../src/world/road';
import { newLaneGaps, scanTraffic, steerToward } from './driver';

const DT = 1 / 60, HALF = 2.2, WIDE = 0.9, NEXT_LANE = 0.7, CLOSE_SHARE = 0.4;
/** Back on the road so long after a crash, s; and a police car left behind may come back so often, s. */
const BACK_S = 4.5, CATCH_UP_S = 12;

export interface Extras { boost: boolean; spikes: boolean }
export interface Game { runners: number; away: number; caught: number; crashed: number; seconds: number; boosts: number; laid: number; flat: number }

/** Somebody who drives as fast as the traffic lets them. `calm` 0..1: how much room they keep. */
class Racer {
  readonly sim: Simulation;
  readonly passes = new ClosePasses();
  police: boolean;
  /** Catches from this run time on, ms. */
  from: number;
  /** Through the gate; off the road until; may come back to the others again at (s). */
  done = false; until = 0; again = 0;
  lane: number;
  z = 0; x = 0; vx = 0; vz = 0;
  boosts = 0;
  private readonly gaps = newLaneGaps();
  private readonly rng: Rng;
  private readonly calm: number;
  private next = 0;
  private sees = true; private strip = -1;
  private readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };

  constructor(seed: number, readonly slot: number, police: boolean) {
    this.sim = new Simulation(seed);
    this.sim.restartRun(seed, slot, 'brz', { weather: 'clear', time: 'day' }, 'normal', police ? 'police' : 'runner');
    this.police = police; this.from = police ? HEAD_START_MS : Infinity;
    this.rng = new Rng(hashInts(seed, 0xc4a5e, slot)); this.calm = this.rng.range(0.15, 0.85);
    this.lane = laneAt(this.offset); this.look();
  }

  get offset(): number { return this.sim.road.offsetAt(this.sim.snapshot.carCurr.x, this.sim.worldZ()); }
  look(): void { const s = this.sim.snapshot; this.z = this.sim.worldZ(); this.x = s.carCurr.x; this.vx = s.velocity.x; this.vz = s.velocity.z; }

  step(t: number, prey: Racer | null, chased: boolean, spikes: Spikes | undefined, extras: Extras): void {
    const { sim, input, gaps } = this, v = Math.hypot(this.vx, this.vz), s = sim.snapshot, away = t < this.until;
    if (away || (this.police && t < HEAD_START_MS)) { input.throttle = input.brake = 0; input.handbrake = true; sim.step(input); this.look(); return; }
    input.handbrake = false;
    if (t >= this.next) {
      this.next = t + 120;
      scanTraffic(sim, gaps);
      if (spikes && spikes.ms !== this.strip) { this.strip = spikes.ms; this.sees = this.rng.next() < 0.7; } // (not everybody notices it in time)
      const wall = spikes && this.sees && lies(spikes, t) && spikes.z > this.z && spikes.z - this.z < 260 ? spikes.lane : -1, near = prey !== null && prey.z - this.z < 70 && prey.z > this.z;
      let best = this.lane, most = -1;
      for (const l of [this.lane, this.lane - 1, this.lane + 1]) {
        if (l < 0 || l >= ROAD.lanes) continue;
        const g = gaps[l], room = 3 + 5 * this.calm;
        if (l !== this.lane && (g.aheadGap < room + Math.max(0, v - g.aheadSpeed) * 0.35 || g.behindGap < room * 0.6)) continue;
        let score = Math.min(5, g.aheadGap / Math.max(1, v - g.aheadSpeed)) + (l === this.lane ? 0.5 : 0) + (l === wall ? -9 : 0) + this.rng.range(0, 0.4);
        if (near && l === laneAt(prey.offset)) score += 4;
        if (score > most) { most = score; best = l; }
      }
      this.lane = best;
    }
    const g = gaps[this.lane], q = s.carCurr, at = sim.road.pointAt(this.z + Math.max(12, 0.65 * v), ROAD.laneOffset(this.lane, -1));
    input.steer = steerToward(q.x, this.z, q.qx, q.qy, q.qz, q.qw, at.x, at.z, 2.6);
    // As fast as a bend and the car in front allow; right behind a runner no faster than them.
    let want = Math.min(80, Math.sqrt((8.5 - 1.5 * this.calm) / Math.max(1e-4, Math.abs(sim.road.lateralBend(this.z + v)))));
    if (g.aheadGap < 90) want = Math.min(want, g.aheadSpeed + Math.max(0, g.aheadGap - 4 - 6 * this.calm) * 0.8);
    if (prey !== null && prey.z > this.z && prey.z - this.z < 40) want = Math.min(want, Math.hypot(prey.vx, prey.vz) + 0.5 * (prey.z - this.z - 11));
    input.throttle = v < want ? 1 : 0; input.brake = v > want + 2 ? Math.min(1, 0.16 * (v - want)) : 0;
    if (extras.boost && !this.police && sim.boost.full && input.throttle > 0 && (chased || g.aheadGap > 110) && sim.boost.use()) this.boosts++;
    sim.spikes = spikes; sim.step(input); this.look();
    if (!extras.boost || this.police) return;
    // (It drives in the middle of its lane; somebody who wants the boost comes nearer: so often a pass in the next lane counts as a close one.)
    const p = this.passes; p.begin(t / 1000, this.z, this.offset, HALF, WIDE + NEXT_LANE, v);
    for (const e of sim.traffic.entries.values()) { if (e.mode === 'hit') continue; const m = MODELS[e.model]; if (p.car(e.id, e.curr.z + sim.physics.originZ, e.offset, LANES[e.laneIndex].velocity, m.length, m.width) && this.rng.next() < CLOSE_SHARE) sim.boost.pass(Math.min(2, p.times)); }
  }

  /** On the road again, or back near the others. */
  put(z: number, speed: number): void { let l = this.lane; if (l < 0) l = 0; this.sim.comeBack(z, ROAD.laneOffset(l, -1), speed); this.passes.hit(); this.look(); }
}

/** One chase of `drivers` over `km`. */
export function chase(seed: number, drivers: number, extras: Extras, km = 5): Game {
  const rng = new Rng(hashInts(seed, 0x90)), police = policeFor(drivers), first = Math.floor(rng.next() * drivers), cars = Array.from({ length: drivers }, (_, i) => new Racer(seed, i, (i - first + drivers) % drivers < police));
  const clocks = new CatchClocks(), out: Game = { runners: drivers - police, away: 0, caught: 0, crashed: 0, seconds: 0, boosts: 0, laid: 0, flat: 0 }, gate = gateZ(km);
  let spikes: Spikes | undefined;
  const join = (r: Racer, t: number): void => { r.police = true; r.from = t + FRESH_MS; r.sim.retune('police'); r.sim.boost.clear(); clocks.stop(r.slot); };
  try {
    for (let i = 0; i < (km * CHASE_MS_PER_KM) / 1000 / DT; i++) {
      const t = i * DT * 1000, runs = cars.filter((c) => !c.police && !c.done);
      if (runs.length === 0) break;
      out.seconds = t / 1000;
      const front = runs.reduce((a, b) => (b.z > a.z ? b : a)), last = runs.reduce((a, b) => (b.z < a.z ? b : a));
      for (const c of cars) {
        if (c.done) continue;
        let prey: Racer | null = null;
        if (c.police) for (const r of runs) if (r.z > c.z - 5 && (prey === null || r.z < prey.z)) prey = r;
        c.step(t, prey, clocks.ms[c.slot] > 0 || cars.some((p) => p.police && c.z - p.z > 0 && c.z - p.z < 90), spikes, extras);
        if (c.sim.snapshot.crash && c.until <= t) { c.until = t + BACK_S * 1000; if (!c.police) { out.crashed++; join(c, t); } continue; }
        if (c.until > 0 && t >= c.until) { c.until = 0; c.put(c.z, 20); }
        if (!c.police && c.z >= gate) { c.done = true; out.away++; clocks.stop(c.slot); }
        if (c.police && t > HEAD_START_MS + 5000 && t / 1000 > c.again && last.z - c.z > FAR_BEHIND_M) { c.again = t / 1000 + CATCH_UP_S; c.put(last.z - 200, Math.hypot(last.vx, last.vz)); }
      }
      if (extras.spikes && i % 60 === 0 && spikesIn(spikes, t) === 0 && gate - front.z > SPIKES.gate && cars.some((c) => c.police && front.z - c.z < 700)) { spikes = { ms: t, z: front.z + SPIKES.ahead, lane: laneAt(front.offset), by: 0 }; out.laid++; }
      if (i % 12 !== 0) continue;
      for (const r of runs) {
        if (r.police || r.done || r.until > t) continue;
        let by = -1, least = Infinity;
        for (const p of cars) if (p.police && t >= p.from && p.until <= t) { const d = behind(p.x, p.z, p.vx, p.vz, r.x, r.z, r.vx, r.vz); if (d >= 0 && d < least) { least = d; by = p.slot; } }
        if (clocks.step(r.slot, t, by) >= CATCH_MS) { out.caught++; join(r, t); }
      }
    }
    for (const c of cars) { out.boosts += c.boosts; out.flat += c.sim.spiked; }
    return out;
  } finally { for (const c of cars) c.sim.dispose(); }
}
