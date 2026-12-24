// The trial of Co-pilot: a driver who sees nothing but the speed, and a guide who sees everything and tells them where to go. What the
// guide says is coarse ("left", "a bit left", "straight", "100") and is done `late` seconds later: seeing it, saying it, hearing it,
// doing it. Pure physics, no network: it says how fast and in how much traffic a team like that gets to the gate at all.
import { hashInts, Rng } from '../src/core/prng';
import { gateZ, startZ } from '../src/game/race';
import { Simulation, type SimInput } from '../src/game/simulation';
import { setTrafficDensityOverride } from '../src/traffic/conveyor';
import { steerFor } from '../src/vehicle/handling';
import { ROAD } from '../src/world/road';
import { LANE_SPEEDS, newLaneGaps, scanTraffic } from './driver';

const DT = 1 / 60;
/** Sideways push the driver makes of "a bit", of "left" and of "hard left", m/s2. */
export const WORDS = [0, 0.8, 2, 3.6];
/** The guide says no more than this many words a second. */
const WORDS_A_SECOND = 3;
/** The guide's own picture is this old, s. */
const LINK_LATE = 0.1;

export interface Team {
  /** From what is on the road to the wheel that turns, s; and how fast they may go, m/s. */
  late: number; top: number;
  /** How well the guide thinks ahead, with all that they have said and that is not done yet: 0 says what is right now, 1 what will be right when it is done. */
  ahead: number;
}

/** `meant`: the push the guide has in mind, `push`: what the driver makes of it. */
interface Word { at: number; meant: number; push: number; speed: number }
/** The guide's look ahead goes in steps of this, s. */
const STEP = 0.05;

/** One pair: feed it the simulation, get what the driver does. */
export class BlindTeam {
  lane: number;
  words = 0;
  private readonly gaps = newLaneGaps();
  private readonly said: Word[] = [];
  private readonly rng: Rng;
  private readonly pt = { x: 0, y: 0, z: 0 };
  private now = 0;
  private nextWord = 0;
  private push = 0;
  private speed = 0;
  private steer = 0;
  private heading = Number.NaN;
  private turning = 0;
  private changed = -9;

  constructor(private readonly sim: Simulation, private readonly team: Readonly<Team>, seed: number, lane: number) {
    this.lane = lane;
    this.rng = new Rng(hashInts(seed, 0xb11d));
    this.speed = team.top * 0.7;
  }

  /** The car stands somewhere else: all that was said is forgotten. */
  again(lane: number): void {
    this.said.length = 0; this.push = this.steer = 0; this.lane = lane; this.heading = Number.NaN; this.speed = this.team.top * 0.7; this.nextWord = this.now;
  }

  control(out: SimInput): void {
    this.now += DT;
    this.look();
    // ---- the driver: the newest word that has arrived, held until the next one.
    while (this.said.length > 0 && this.said[0].at <= this.now) { const w = this.said.shift()!; this.push = w.push; this.speed = w.speed; }
    const v = this.sim.snapshot.speed, want = steerFor(this.push, v);
    this.steer += Math.max(-DT * 2.5, Math.min(DT * 2.5, want - this.steer));
    out.steer = this.steer; out.analog = true; out.handbrake = false;
    out.throttle = v < this.speed - 0.5 ? 0.8 : v < this.speed + 0.5 ? 0.3 : 0;
    out.brake = v > this.speed + 3 ? Math.min(1, (v - this.speed) * 0.08) : 0;
  }

  /** The guide. */
  private look(): void {
    const s = this.sim.snapshot, c = s.carCurr, at = c.z + s.originZ, v = Math.max(3, s.speed), yaw = Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));
    if (this.heading === this.heading) this.turning += ((yaw - this.heading) / DT - this.turning) * 0.2;
    this.heading = yaw;
    if (this.now < this.nextWord) return;
    this.nextWord = this.now + 1 / WORDS_A_SECOND;
    scanTraffic(this.sim, this.gaps);
    // ---- which lane, how fast: past whoever is slow if there is room, else behind them.
    const t = this.team, own = this.gaps[this.lane], room = v * t.late + 25; let speed = t.top;
    if (own.aheadGap < 45 + (v - own.aheadSpeed) * (3 + t.late) && own.aheadSpeed < t.top - 1 && this.now - this.changed > 4) {
      for (const lane of [this.lane + 1, this.lane - 1]) {
        if (lane < 0 || lane >= ROAD.lanes) continue; const g = this.gaps[lane];
        if (g.aheadGap > room * 0.8 + Math.max(0, v - g.aheadSpeed) * 4 && g.behindGap > 14 + Math.max(0, g.behindSpeed - v) * (4 + t.late)) { this.lane = lane; this.changed = this.now; break; }
      }
    }
    const g = this.gaps[this.lane];
    if (g.aheadGap < 40 + v * (0.8 + t.late)) speed = Math.min(speed, g.aheadSpeed + (g.aheadGap - 12 - v * t.late * 0.5) * 0.12);
    // (Somebody comes up from behind in this lane.)
    if (g.behindGap < 40 && g.behindSpeed > speed && g.aheadGap > 60) speed = Math.max(speed, Math.min(t.top, LANE_SPEEDS[this.lane]));
    speed = Math.max(0, Math.round(speed * 0.36) / 0.36); // (in tens of km/h)
    // ---- where the car will be when this is done, if it goes on as now, and the push that takes it to the lane from there.
    let x = c.x, z = at, then = yaw, next = 0;
    for (let s = STEP; s <= (t.late + LINK_LATE) * t.ahead; s += STEP) {
      while (next < this.said.length && this.said[next].at <= this.now + s) next++;
      then += (next === 0 ? this.turning : this.said[next - 1].meant / v) * STEP; x += Math.sin(then) * v * STEP; z += Math.cos(then) * v * STEP;
    }
    const look = Math.max(12, v * (1.1 + 0.8 * t.late)); this.sim.road.pointAt(z + look, ROAD.laneOffset(this.lane, -1), this.pt);
    const push = (2 * Math.sin(Math.atan2(this.pt.x - x, this.pt.z - z) - then) * v * v) / look;
    let word = 0; for (const w of WORDS) if (Math.abs(Math.abs(push) - w) < Math.abs(Math.abs(push) - word)) word = w;
    this.said.push({ at: this.now + t.late * this.rng.range(0.85, 1.15), meant: Math.sign(push) * word, push: Math.sign(push) * word * this.rng.range(0.8, 1.2), speed });
    this.said.sort((a, b) => a.at - b.at); this.words++;
  }
}

/** What a word does: the sideways push the car really gets from it at a speed, m/s2 (is the driver's hand any good?). */
export function wordAt(push: number, speed: number, car: 'swift' | 'fortuner' | 'brz' = 'fortuner'): number {
  setTrafficDensityOverride(1);
  const sim = new Simulation(5), input: SimInput = { throttle: 0.4, brake: 0, steer: 0, handbrake: false, analog: true };
  try {
    sim.restartRun(5, 0, car); sim.comeBack(3000, ROAD.laneOffset(1, -1), speed); let was = 0, turned = 0;
    for (let i = 0; i < 55; i++) {
      input.steer = steerFor(push, sim.snapshot.speed); sim.step(input);
      const c = sim.snapshot.carCurr, yaw = Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy)); if (i === 35) was = yaw; turned = yaw - was;
    }
    return (turned / (19 * DT)) * sim.snapshot.speed;
  } finally { sim.dispose(); setTrafficDensityOverride(null); }
}

export interface Ride { finished: boolean; hits: number; seconds: number; km: number; words: number }

/** One round: `km` to the gate, three hearts, a hit costs one and five seconds. `skip`: how many places for cars stay empty (null: as in a race). */
export function ride(seed: number, team: Readonly<Team>, skip: number | null, km = 5, hearts = 3): Ride {
  setTrafficDensityOverride(skip);
  const sim = new Simulation(seed), lane = 1, pair = new BlindTeam(sim, team, seed, lane), input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  try {
    sim.restartRun(seed, 0, 'fortuner', undefined, 'normal', 'blind'); let hits = 0, lost = 0, steps = 0;
    for (; steps < 60 * 60 * 6; steps++) {
      pair.control(input); sim.step(input);
      const z = sim.worldZ(); if (z >= gateZ(km)) return { finished: true, hits, seconds: steps / 60 + lost, km, words: pair.words };
      if (!sim.snapshot.crash) continue;
      hits++; lost += 5; if (hits >= hearts) return { finished: false, hits, seconds: steps / 60 + lost, km: (z - startZ(0)) / 1000, words: pair.words };
      for (let i = 0; i < 60 * 3; i++) sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
      const back = sim.worldZ(), off = sim.road.offsetAt(sim.snapshot.carCurr.x, back); let l = 0; for (let i = 0; i < ROAD.lanes; i++) if (Math.abs(ROAD.laneOffset(i, -1) - off) < Math.abs(ROAD.laneOffset(l, -1) - off)) l = i;
      sim.comeBack(back, ROAD.laneOffset(l, -1), 20); pair.again(l);
    }
    return { finished: false, hits, seconds: steps / 60, km: (sim.worldZ() - startZ(0)) / 1000, words: pair.words };
  } finally { sim.dispose(); setTrafficDensityOverride(null); }
}
