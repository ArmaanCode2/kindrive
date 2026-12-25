// The trial of the traffic: a driver who looks ahead and weaves through it, by numbers alone, over many kilometres. It says how much
// there is to steer, how often one has to brake, and whether there is always a way through. The driver knows what a player sees: the
// cars within SEES metres, how fast they are and what they signal, not what the timetable has planned. Its car is the heavy one, which
// steers and brakes worst of all (tests/vehicle/cars.test.ts), and it keeps off the hard shoulder.
import { AIM } from '../src/game/rollOut';
import { Simulation, type SimInput } from '../src/game/simulation';
import { carsInRange, MODELS, OUR_LANE_INDEXES, type TrafficCar, type TrafficLevel } from '../src/traffic/conveyor';
import { placeBack } from '../src/traffic/roomiest';
import type { CarId } from '../src/vehicle/cars';
import { steerFor } from '../src/vehicle/handling';
import { ROAD } from '../src/world/road';

/** As far as one sees on Low, and in the mirror, m. */
const SEES = 250, MIRROR = 70;
/** Seconds between two decisions, how many of them it thinks ahead, and how many a change of lanes takes. */
const STEP = 0.5, AHEAD = 13, CHANGE = 3;
/** Half its car, along and across, and the room it wants to others: along (now, and so much more for every second it thinks ahead) and across, m. */
const HALF = 2.4, WIDE = 0.95, ROOM = 1.8, UNSURE = 0.45, SIDE = 0.25;
/** What the brakes do when it takes some speed off, and when it has to, m/s2. */
const EASE = 3, HARD = 7;
/** The world's own step, s. */
const DT = 0.1;

/** What the engine still gives at this speed, m/s2. */
const pull = (v: number): number => Math.max(0.4, 5 * (1 - v / 60));

export interface Drive {
  km: number; seconds: number;
  /** Average speed, and the slowest once it was up to speed, km/h. */
  kmh: number; slowest: number;
  /** Cars it went past, for every kilometre. */
  passes: number;
  /** Changes of lanes a minute, and the longest time without one, s. */
  changes: number; straight: number;
  /** Times a minute it took speed off, and times it braked hard. */
  eased: number; hard: number;
  /** Share of the time it was slower than 85 % of what it wanted, and the longest such stretch, s; the longest below 100 km/h, s. */
  held: number; heldFor: number; under100: number;
  /** Cars it drove into, cars that ran into it from behind, and moments it saw no way out. */
  hits: number; rear: number; trapped: number;
}

const MOST = 4096;
/** Cars of each lane as the driver expects them: place now, speed, half the length. */
const lz = [new Float64Array(64), new Float64Array(64), new Float64Array(64)], lv = [new Float64Array(64), new Float64Array(64), new Float64Array(64)], lh = [new Float64Array(64), new Float64Array(64), new Float64Array(64)], ln = [0, 0, 0];

/** Ways of driving after so many steps. `first`: what each of them begins with, 10 * (lane + 1) + the way it uses the pedals. */
interface Layer { n: number; z: Float64Array; v: Float64Array; lane: Int8Array; to: Int8Array; left: Int8Array; score: Float64Array; first: Int16Array }
const layer = (): Layer => ({ n: 0, z: new Float64Array(MOST), v: new Float64Array(MOST), lane: new Int8Array(MOST), to: new Int8Array(MOST), left: new Int8Array(MOST), score: new Float64Array(MOST), first: new Int16Array(MOST) });
let now = layer(), next = layer();
const best = new Int32Array(3 * 7 * 64), stamp = new Int32Array(best.length);
let round = 0;

/** Whether a car stands in the way in `lane` at `z`, `tau` seconds from now. */
function blocked(lane: number, z: number, tau: number): boolean {
  const Z = lz[lane], V = lv[lane], H = lh[lane], room = HALF + ROOM + (late ? LATE_ROOM : 0) + UNSURE * Math.min(4, tau);
  for (let i = 0, n = ln[lane]; i < n; i++) if (Math.abs(Z[i] + V[i] * tau - z) < H[i] + room) return true;
  return false;
}

/** The pedals: 0 on the throttle, 1 as it is, 2 takes speed off, 3 brakes hard. */
const push = (pedal: number, v: number): number => (pedal === 0 ? pull(v) : pedal === 1 ? 0 : pedal === 2 ? -EASE : -HARD);
const ACTION = { lane: 0, pedal: 0, stuck: false };
/** A real car answers late: it is in its old lane until the end of the change, and wants this much more room, m. */
let late = false;
const LATE_ROOM = 0.7;
/** And whoever drives one goes over as soon as there is room, not at the last moment: so much a change costs more for every decision it is put off. */
const SOON = 0.4;

/** Plan from (z, v), in `lane` or on the way to `to` for `left` more steps, wanting `want` m/s. */
function plan(z: number, v: number, lane: number, to: number, left: number, want: number): void {
  now.n = 1; now.z[0] = z; now.v[0] = v; now.lane[0] = lane; now.to[0] = to; now.left[0] = left; now.score[0] = 0; now.first[0] = -1;
  let deepest = -1;
  for (let k = 0; k < AHEAD; k++) {
    round++; next.n = 0;
    const tau = k * STEP;
    for (let i = 0; i < now.n; i++) {
      const L = now.lane[i], T = now.to[i], left0 = now.left[i], v0 = now.v[i];
      for (let turn = -1; turn <= 1; turn++) {
        if (left0 > 0 && turn !== 0) continue;
        const goal = left0 > 0 ? T : L + turn;
        if (goal < 0 || goal >= ROAD.lanes) continue;
        const moving = left0 > 0 || turn !== 0, rest = left0 > 0 ? left0 - 1 : moving ? CHANGE - 1 : 0;
        for (let p = 0; p < 4; p++) {
          if (p === 0 && v0 >= want - 0.05) continue;
          const v1 = Math.max(4, Math.min(want, v0 + push(p, v0) * STEP)), zm = now.z[i] + (0.375 * v0 + 0.125 * v1) * STEP, z1 = now.z[i] + ((v0 + v1) / 2) * STEP;
          // In the new lane from the start, in the old one until past the middle.
          if (blocked(goal, zm, tau + STEP / 2) || blocked(goal, z1, tau + STEP)) continue;
          if (moving && (late || rest >= CHANGE - 2) && (blocked(L, zm, tau + STEP / 2) || blocked(L, z1, tau + STEP))) continue;
          const score = now.score[i] + (z1 - now.z[i]) - (turn !== 0 ? (late ? 3 + SOON * k : 3) : 0) - (p === 2 ? 1 : p === 3 ? 5 : 0);
          const key = (goal * 7 + (rest > 0 ? rest * 2 + (goal > L ? 1 : 0) : 0)) * 64 + Math.min(63, Math.round(v1));
          let slot = next.n;
          if (stamp[key] === round) { slot = best[key]; if (next.score[slot] >= score) continue; } else { if (next.n >= MOST) continue; stamp[key] = round; best[key] = slot; next.n++; }
          next.z[slot] = z1; next.v[slot] = v1; next.lane[slot] = rest === 0 ? goal : L; next.to[slot] = goal; next.left[slot] = rest; next.score[slot] = score;
          next.first[slot] = now.first[i] < 0 ? (goal + 1) * 10 + p : now.first[i];
        }
      }
    }
    if (next.n === 0) break;
    deepest = k;
    const swap = now; now = next; next = swap;
  }
  ACTION.stuck = deepest < AHEAD - 1;
  if (deepest < 0) { ACTION.lane = left > 0 ? to : lane; ACTION.pedal = 3; return; }
  // Of two ways as good so far, the one with room before it.
  let most = -Infinity;
  const t1 = (deepest + 1) * STEP;
  for (let i = 0; i < now.n; i++) {
    let free = 90; const l = now.to[i];
    for (let c = 0; c < ln[l]; c++) { const d = lz[l][c] + lv[l][c] * t1 - now.z[i] - lh[l][c]; if (d > 0 && d < free) free = d; }
    const s = now.score[i] + now.v[i] + 0.12 * free;
    if (s > most) { most = s; ACTION.lane = Math.floor(now.first[i] / 10) - 1; ACTION.pedal = now.first[i] % 10; }
  }
}

const cars: TrafficCar[] = [];

/** What the driver sees at run time t from z: every car in each lane it is in or signals for. */
function look(seed: number, t: number, z: number): void {
  ln[0] = ln[1] = ln[2] = 0;
  const n = carsInRange(seed, t, z - MIRROR, z + SEES, cars, OUR_LANE_INDEXES);
  for (let i = 0; i < n; i++) {
    const c = cars[i], m = MODELS[c.model];
    for (let l = 0; l < ROAD.lanes; l++) {
      const mid = ROAD.laneOffset(l, -1), reach = m.width / 2 + WIDE + SIDE;
      if ((Math.abs(c.offset - mid) < reach || (c.blink !== 0 && Math.abs(c.offset + c.blink * ROAD.laneWidth * 0.75 - mid) < reach)) && ln[l] < 64) { const k = ln[l]++; lz[l][k] = c.z; lv[l][k] = c.velocity; lh[l][k] = m.length / 2; }
    }
  }
}

/** What went wrong, for a closer look. */
export const TOLD: string[] = [];

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** The same driver for whoever has a car of their own to steer: feed it where the car is, get the lane to go for and what to do with the pedals. */
export class Weaver {
  lane: number; to: number; left = 0;
  constructor(private readonly seed: number, private readonly want: number, lane: number, private readonly late = false) { this.lane = this.to = lane; }
  /** Once every STEP seconds. True: it saw a way for the whole time it thinks ahead. */
  think(t: number, z: number, v: number): boolean {
    look(this.seed, t, z); late = this.late;
    if (this.left > 0 && --this.left === 0) this.lane = this.to;
    plan(z, v, this.lane, this.to, this.left, this.want);
    if (this.left === 0 && ACTION.lane !== this.lane) { this.to = ACTION.lane; this.left = CHANGE; }
    this.pedal = ACTION.pedal;
    return !ACTION.stuck;
  }
  pedal = 0;
}
export { STEP };

/** Drive `km` kilometres of run `seed`, wanting `want` m/s. `from`: run time and place to begin at, already rolling (else from standing at the start). */
export function drive(seed: number, want: number, km: number, from?: { t: number; z: number; v: number; lane: number }): Drive {
  let t = from?.t ?? 0, z = from?.z ?? 20, v = from?.v ?? 0, moved = 0;
  const z0 = z, t0 = t, w = new Weaver(seed, want, from?.lane ?? 1), per = Math.round(STEP / DT);
  const d: Drive = { km: 0, seconds: 0, kmh: 0, slowest: 999, passes: 0, changes: 0, straight: 0, eased: 0, hard: 0, held: 0, heldFor: 0, under100: 0, hits: 0, rear: 0, trapped: 0 };
  let up = false, upAt = 0, upZ = 0, heldNow = 0, underNow = 0, pedalWas = 0, since = 0, step = 0, inHit = false;
  while (z - z0 < km * 1000 && t - t0 < km * 120) {
    if (step++ % per === 0) {
      const saw = w.think(t, z, v);
      if (!saw && up) d.trapped++;
      if (w.left === CHANGE) { moved = 0; if (up) { d.changes++; d.straight = Math.max(d.straight, since); } since = 0; }
      if (up && w.pedal >= 2 && pedalWas < 2) d.eased++;
      if (up && w.pedal === 3 && pedalWas < 3) d.hard++;
      pedalWas = w.pedal;
    }
    const v1 = Math.max(v > 4 ? 4 : 0, Math.min(want, v + push(w.pedal, v) * DT)), was = z;
    z += ((v + v1) / 2) * DT; v = v1; t += DT; since += DT;
    if (w.to !== w.lane) moved += DT / (CHANGE * STEP);
    const a = ROAD.laneOffset(w.lane, -1), across = w.to !== w.lane ? a + (ROAD.laneOffset(w.to, -1) - a) * smooth(Math.min(1, moved)) : a;
    const n = carsInRange(seed, t, z - 30, z + 30, cars, OUR_LANE_INDEXES);
    let hit = false, rear = false;
    for (let i = 0; i < n; i++) {
      const c = cars[i], m = MODELS[c.model];
      if (up && c.z - c.velocity * DT > was && c.z <= z) d.passes++;
      if (Math.abs(c.z - z) < m.length / 2 + HALF && Math.abs(c.offset - across) < m.width / 2 + WIDE) { hit = true; if (c.z < z && c.velocity > v) rear = true; }
    }
    if (hit && !inHit) { if (rear) d.rear++; else d.hits++; TOLD.push(`${rear ? 'run into' : 'hit'} at ${t.toFixed(1)} s, ${z.toFixed(0)} m, lane ${w.lane} to ${w.to}, run ${seed}`); }
    inHit = hit;
    if (!up && (v > want * 0.95 || t - t0 > 25)) { up = true; upAt = t; upZ = z; since = 0; }
    if (!up) continue;
    d.slowest = Math.min(d.slowest, v * 3.6);
    if (v < want * 0.85) { d.held += DT; heldNow += DT; d.heldFor = Math.max(d.heldFor, heldNow); } else heldNow = 0;
    if (v < 100 / 3.6) { underNow += DT; d.under100 = Math.max(d.under100, underNow); } else underNow = 0;
  }
  d.straight = Math.max(d.straight, since);
  d.km = (z - upZ) / 1000; d.seconds = t - upAt; d.kmh = (d.km * 3600) / d.seconds;
  const minutes = d.seconds / 60;
  d.passes /= d.km; d.changes /= minutes; d.eased /= minutes; d.hard /= minutes; d.held /= d.seconds;
  return d;
}

/** The same driver at the wheel of a real car: feed it the time that has passed, get what its hands and feet do. */
export class RealDriver {
  readonly w: Weaver;
  /** Whether it sees a way right now, and how many lanes it has changed. */
  sees = true; changes = 0;
  private since = 9; private next = 0; private steer = 0; private hold = 0;
  private readonly to = { x: 0, y: 0, z: 0 };
  constructor(private readonly sim: Simulation, private readonly want: number, lane = 1) { this.w = new Weaver(sim.trafficSeed, want, lane, true); }
  /** Returns whether it has just thought again. */
  drive(dt: number, out: { throttle: number; brake: number; steer: number; handbrake: boolean; analog?: boolean }): boolean {
    const { sim, w } = this, s = sim.snapshot, z = sim.worldZ(), c = s.carCurr, thinks = s.runTime >= this.next;
    if (thinks) {
      this.next = s.runTime + STEP - dt / 2;
      this.sees = w.think(s.runTime, sim.road.alongAt(c.x, z), s.speed); // (where the timetable has it: beside a slanted road that is some metres off)
      if (w.left === CHANGE) { this.since = 0; this.changes++; }
      this.hold = s.speed;
    }
    // Where it wants to be when it gets as far as it looks.
    const ahead = Math.min(AIM.far, Math.max(AIM.near, s.speed * AIM.ahead)), a = ROAD.laneOffset(w.lane, -1), b = ROAD.laneOffset(w.to, -1);
    sim.road.pointAt(z + ahead, a + (b - a) * smooth(Math.min(1, (this.since + 0.3) / (CHANGE * STEP))), this.to);
    let off = Math.atan2(this.to.x - c.x, this.to.z - z) - Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));
    if (off > Math.PI) off -= 2 * Math.PI; else if (off < -Math.PI) off += 2 * Math.PI;
    this.steer += (Math.max(-1, Math.min(1, steerFor((AIM.gain * 2 * Math.sin(off) * s.speed * s.speed) / ahead, s.speed))) - this.steer) * Math.min(1, dt * AIM.turn);
    this.since += dt;
    out.steer = this.steer; out.analog = true; out.handbrake = false;
    out.throttle = w.pedal === 0 ? (s.speed < this.want ? 1 : 0.1) : w.pedal === 1 ? Math.max(0, Math.min(1, 0.25 + (this.hold - s.speed) * 0.5)) : 0;
    out.brake = w.pedal === 2 ? 0.3 : w.pedal === 3 ? 0.9 : 0;
    return thinks;
  }
}

/** Drive a real car, with its tyres and its weight, on the road of that run: `hits` are cars it wrecked, `rear` cars that touched it from behind, `touches` all it touched. */
export function driveCar(car: CarId, seed: number, want: number, km: number, level: TrafficLevel, weather: 'clear' | 'rain' = 'clear'): Drive & { touches: number; crashed: boolean } {
  const sim = new Simulation(1), input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  sim.takeRoad(seed); sim.restartRun(seed, 0, car, { weather, time: 'day' }, 'normal', 'own', level);
  const w = new RealDriver(sim, want), z0 = sim.worldZ(), brushed = new Set<number>(), thoughts: string[] = [];
  const d = { km: 0, seconds: 0, kmh: 0, slowest: 999, passes: 0, changes: 0, straight: 0, eased: 0, hard: 0, held: 0, heldFor: 0, under100: 0, hits: 0, rear: 0, trapped: 0, touches: 0, crashed: false };
  let up = -1, upZ = 0;
  for (let i = 0; sim.worldZ() - z0 < km * 1000 && i < km * 120 * 60 && !sim.snapshot.crash; i++) {
    if (w.drive(1 / 60, input)) {
      if (up >= 0 && !w.sees) d.trapped++;
      if (process.env.TELL) { // its last ten decisions, and who was before it in each lane
        const c = sim.snapshot.carCurr, z = sim.road.alongAt(c.x, sim.worldZ()), near = ln.map((n, l) => `${l}: ${Array.from({ length: n }, (_, k) => lz[l][k] - z).filter((m) => m > -12 && m < 120).sort((a, b) => a - b).map((m) => m.toFixed(0)).join(' ')}`);
        thoughts.push(`${sim.runTime.toFixed(1)} s ${z.toFixed(0)} m ${(sim.snapshot.speed * 3.6).toFixed(0)} km/h, across ${sim.road.offsetAt(c.x, sim.worldZ()).toFixed(1)}, lane ${w.w.lane} to ${w.w.to}, pedal ${w.w.pedal}, ${w.sees ? 'sees' : 'stuck'}; ${near.join('; ')}`);
        if (thoughts.length > 10) thoughts.shift();
      }
    }
    sim.step(input);
    const s = sim.snapshot;
    for (let k = 0; k < s.touchCount; k++) {
      const e = sim.traffic.entries.get(s.touches[k]);
      if (!brushed.has(s.touches[k]) && e && e.curr.z < s.carCurr.z - 1.5) d.rear++;
      if (!brushed.has(s.touches[k])) {
        const z = sim.road.alongAt(s.carCurr.x, sim.worldZ()), at = sim.road.offsetAt(s.carCurr.x, sim.worldZ()), n = carsInRange(sim.trafficSeed, s.runTime, z - 15, z + 45, cars, OUR_LANE_INDEXES);
        TOLD.push(`${car} touched ${s.touches[k]} in run ${seed} at ${s.runTime.toFixed(1)} s, ${z.toFixed(0)} m, ${(s.speed * 3.6).toFixed(0)} km/h, pedal ${w.w.pedal}, lane ${w.w.lane} to ${w.w.to} (${w.w.left} left), sees ${w.sees}, across ${at.toFixed(1)}; near: ${Array.from({ length: n }, (_, j) => cars[j]).map((c) => `${c.id} ${(c.z - z).toFixed(0)} m, across ${c.offset.toFixed(1)}, ${MODELS[c.model].name}, ${(c.velocity * 3.6).toFixed(0)} km/h, blink ${c.blink}`).join(' / ')}`, ...thoughts);
      }
      brushed.add(s.touches[k]);
    }
    if (up < 0 && (s.speed > want * 0.93 || i > 25 * 60)) { up = i; upZ = sim.worldZ(); w.changes = 0; }
    if (up >= 0) d.slowest = Math.min(d.slowest, s.speed * 3.6);
  }
  d.crashed = sim.snapshot.crash !== null; d.hits = sim.traffic.hits; d.touches = brushed.size;
  d.km = (sim.worldZ() - upZ) / 1000; d.seconds = Math.max(1, sim.runTime - up / 60); d.kmh = (d.km * 3600) / d.seconds; d.changes = w.changes / (d.seconds / 60);
  sim.dispose();
  return d;
}

/**
 * How fair it is to stand or roll on the road at all. `stands`: at the start for so many seconds (the police in a chase), then off; else back on the road
 * after a crash, at `z`, rolling as Simulation.comeBack has it, in its `own` lane or in the one with room (roomiest.ts). Says how long it was a ghost, and whether anybody ran into it in the ten seconds after that.
 */
export function joinIn(car: CarId, seed: number, slot: number, level: TrafficLevel, stands: number | null, at = 0, z = 0, own = false): { ghost: number; rear: boolean; hits: number } {
  const sim = new Simulation(1), input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true };
  sim.takeRoad(seed); sim.restartRun(seed, slot, car, { weather: 'clear', time: 'day' }, 'normal', 'own', level);
  let lane = [1, 2, 0][slot % 3];
  if (stands === null) { sim.syncRunTime(at); const place = own ? { z, lane: slot % 3 } : placeBack(sim.trafficSeed, at, z, 82 / 3.6, slot); z = place.z; lane = place.lane; sim.comeBack(z, ROAD.laneOffset(lane, -1), 82 / 3.6); }
  else for (let i = 0; i < stands * 60; i++) sim.step({ ...input, brake: 1 });
  const w = new RealDriver(sim, 150 / 3.6, lane);
  let ghost = 0, solid = 0, rear = false;
  for (; ghost + solid < 60 * 25 && solid < 60 * 10; ) {
    w.drive(1 / 60, input);
    if (sim.snapshot.ghost) { input.throttle = sim.snapshot.speed < 30 ? 1 : 0.3; input.brake = 0; } // (nobody can hit us yet: get going)
    sim.step(input);
    if (sim.snapshot.ghost) ghost++; else solid++;
    for (let k = 0; k < sim.snapshot.touchCount; k++) { const e = sim.traffic.entries.get(sim.snapshot.touches[k]); if (e && e.curr.z < sim.snapshot.carCurr.z - 1.5) rear = true; }
  }
  const hits = sim.traffic.hits;
  sim.dispose();
  return { ghost: ghost / 60, rear, hits };
}

/** Somebody stops in a lane, in the middle of the traffic, and stays there: how many cars pile up in `seconds`, how many bodies that takes, and how many cars near by had none. */
export function pileUp(car: CarId, seed: number, level: TrafficLevel, lane: number, seconds: number): { hits: number; bodies: number; missing: number } {
  const sim = new Simulation(1), near: TrafficCar[] = [];
  sim.takeRoad(seed); sim.restartRun(seed, 0, car, { weather: 'clear', time: 'day' }, 'normal', 'own', level);
  sim.syncRunTime(90 + (seed % 17)); sim.comeBack(4000, ROAD.laneOffset(lane, -1), 82 / 3.6);
  let bodies = 0, missing = 0;
  for (let i = 0; i < seconds * 60; i++) {
    sim.step({ throttle: 0, brake: 1, steer: 0, handbrake: true, analog: true });
    bodies = Math.max(bodies, sim.traffic.activeCount());
    if (i % 30 !== 29) continue;
    const n = carsInRange(sim.trafficSeed, sim.runTime, sim.worldZ() - 45, sim.worldZ() + 60, near, OUR_LANE_INDEXES);
    let none = 0; for (let k = 0; k < n; k++) if (!sim.traffic.isDetached(near[k].id) && !sim.traffic.entries.has(near[k].id)) none++;
    missing = Math.max(missing, none);
  }
  const hits = sim.traffic.hits;
  sim.dispose();
  return { hits, bodies, missing };
}

/** Many drives as one: averages, and the worst where the worst counts. */
export function together(list: readonly Drive[]): Drive {
  const sum = (f: (d: Drive) => number): number => list.reduce((s, d) => s + f(d), 0), mean = (f: (d: Drive) => number): number => sum(f) / list.length, most = (f: (d: Drive) => number): number => Math.max(...list.map(f));
  return {
    km: sum((d) => d.km), seconds: sum((d) => d.seconds), kmh: mean((d) => d.kmh), slowest: Math.min(...list.map((d) => d.slowest)), passes: mean((d) => d.passes), changes: mean((d) => d.changes), straight: most((d) => d.straight),
    eased: mean((d) => d.eased), hard: mean((d) => d.hard), held: mean((d) => d.held), heldFor: most((d) => d.heldFor), under100: most((d) => d.under100), hits: sum((d) => d.hits), rear: sum((d) => d.rear), trapped: sum((d) => d.trapped),
  };
}

export const row = (name: string, d: Drive): string => `${name} | ${d.km.toFixed(0)} km | ${d.kmh.toFixed(0)} km/h, slowest ${d.slowest.toFixed(0)} | passes/km ${d.passes.toFixed(1)}, /min ${((d.passes * d.kmh) / 60).toFixed(0)} | changes/min ${d.changes.toFixed(1)}, longest straight ${d.straight.toFixed(0)} s | eased/min ${d.eased.toFixed(1)}, hard ${d.hard.toFixed(2)} | held ${(100 * d.held).toFixed(0)} %, longest ${d.heldFor.toFixed(0)} s, under 100 ${d.under100.toFixed(0)} s | hits ${d.hits}, run into from behind ${d.rear}, no way seen ${d.trapped}`;

/** Cars on our carriageway in the kilometre round z at run time t. */
export const perKm = (seed: number, t: number, z: number): number => carsInRange(seed, t, z - 500, z + 500, cars, OUR_LANE_INDEXES);

/** The least room between two cars that share a strip of road, bumper to bumper, on both carriageways, seen from a car that drives `km` kilometres at 40 m/s. */
export function closest(seed: number, km: number, every = 0.7): { gap: number; where: string } {
  let gap = Infinity, where = '';
  for (let t = 0; t < (km * 1000) / 40; t += every) {
    const n = carsInRange(seed, t, 40 * t - 300, 40 * t + 700, cars), list = cars.slice(0, n).sort((a, b) => a.z - b.z);
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n && list[k].z - list[i].z < 25; k++) {
      const a = list[i], b = list[k], A = MODELS[a.model], B = MODELS[b.model];
      if (Math.abs(a.offset - b.offset) >= (A.width + B.width) / 2 + 0.15) continue;
      const room = b.z - a.z - (A.length + B.length) / 2;
      if (room < gap) { gap = room; where = `cars ${a.id} and ${b.id} at ${t.toFixed(1)} s of run ${seed}`; }
    }
  }
  return { gap, where };
}
