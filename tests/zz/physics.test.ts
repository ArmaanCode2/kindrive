// Throwaway questions to the traffic physics (agent check): prints tables, holds nothing.
import { beforeAll, describe, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../../src/game/simulation';
import { initPhysics } from '../../src/physics/physics';
import { carsInRange, LANES, MODELS, OUR_LANE_INDEXES, type TrafficCar } from '../../src/traffic/conveyor';
import { ROAD } from '../../src/world/road';
import type { CarId } from '../../src/vehicle/cars';
import { SHAPES } from '../../src/vehicle/shapes';
import { steerToward } from '../../tools/driver';

const SEED = 7, AT = 60;
let sim: Simulation;
const out: string[] = [];
const say = (s: string): void => { out.push(s); console.log(s); };
beforeAll(async () => { await initPhysics(); sim = new Simulation(42); });
const f = (n: number, d = 1): string => n.toFixed(d);

function straight(z: number, most = 0.0009): boolean { for (let d = 0; d <= 260; d += 20) if (Math.abs(sim.road.lateralBend(z + d)) > most || Math.abs(sim.road.elevationSlope(z + d)) > 0.025) return false; return true; }
/** Cars of this kind that keep their lane. */
function targets(model: number, want: number, lane = -1): TrafficCar[] {
  const cars: TrafficCar[] = [], later: TrafficCar[] = [], got: TrafficCar[] = [];
  for (let from = 2000; from < 160_000 && got.length < want; from += 1000) {
    const n = carsInRange(SEED, AT, from, from + 1000, cars, OUR_LANE_INDEXES);
    for (let i = 0; i < n && got.length < want; i++) {
      const c = cars[i];
      if (c.model !== model || (lane >= 0 ? LANES[c.laneIndex].lane !== lane : c.laneIndex > 1) || c.blink !== 0 || Math.abs(c.offset - LANES[c.laneIndex].offset) > 0.3 || !straight(c.z)) continue;
      let ok = true;
      for (let s = 0.5; ok && s <= 8; s += 0.5) { const m = carsInRange(SEED, AT + s, c.z + c.velocity * s - 1, c.z + c.velocity * s + 1, later, [c.laneIndex]), x = later.slice(0, m).find((q) => q.id === c.id); if (!x || x.blink !== 0 || Math.abs(x.offset - LANES[c.laneIndex].offset) > 0.3) ok = false; }
      if (ok) got.push({ ...c });
    }
  }
  return got;
}
function alone(car: CarId, c: TrafficCar): void {
  sim.restartRun(SEED, 0, car); sim.syncRunTime(AT);
  const near: TrafficCar[] = [];
  for (let t = AT; t < AT + 30; t += 0.5) { const n = carsInRange(sim.trafficSeed, t, c.z - 700, c.z + 1700, near, OUR_LANE_INDEXES); for (let i = 0; i < n; i++) if (near[i].id !== c.id) sim.traffic.claim(near[i].id); }
}
function put(z: number, offset: number, turn: number, speed: number): void {
  const p = sim.road.pointAt(z, offset), g = sim.road.tangent(z), yaw = Math.atan2(g.x, g.z) + turn;
  sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: Math.sin(yaw) * speed, vy: sim.road.elevationSlope(z) * Math.cos(yaw) * speed, vz: Math.cos(yaw) * speed, wx: 0, wy: 0, wz: 0 });
}
function hold(speed: number, offset: number): SimInput {
  const s = sim.snapshot, c = s.carCurr, o = s.originZ, a = sim.road.pointAt(c.z + o + Math.max(14, Math.abs(s.speed) * 0.4), offset);
  return { throttle: Math.max(0, Math.min(1, (speed - s.speed) * 0.4 + 0.12)), brake: speed - s.speed < -3 ? 0.6 : 0, handbrake: false, steer: steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, a.x, a.z - o, 2) };
}
const stop: SimInput = { throttle: 0, brake: 0, handbrake: true, steer: 0 };
interface Log { touches: number; hits: number; crash: number; hard: number; high: number; low: number; far: number; near: number; deep: number; vMax: number; drift: number; jump: number; mode: string; modes: string }
/** Run and look: how high our car goes, how far out and in, how deep it is in the other's box. */
function watch(car: CarId, c: TrafficCar, seconds: number, input: (i: number) => SimInput): Log {
  const L: Log = { touches: 0, hits: 0, crash: Number.NaN, hard: 0, high: -9, low: 9, far: 0, near: -99, deep: 0, vMax: 0, drift: 0, jump: 0, mode: '', modes: '' };
  const s = SHAPES[car], m = MODELS[c.model], now: TrafficCar[] = []; let last = '', px = Number.NaN, pz = 0;
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(input(i)); const q = sim.snapshot, z = sim.worldZ(), off = sim.road.offsetAt(q.carCurr.x, z), h = q.carCurr.y - sim.road.elevation(z) - BODY_ORIGIN_HEIGHT;
    L.hits += q.newHitCount; for (let k = 0; k < q.touchCount; k++) if (q.touches[k] === c.id) L.touches++;
    if (q.crash && Number.isNaN(L.crash)) L.crash = i / 60; if (q.hardHit > 0) L.hard = Math.max(L.hard, q.hardHit);
    L.high = Math.max(L.high, h); L.low = Math.min(L.low, h); L.far = Math.min(L.far, off); L.near = Math.max(L.near, off); L.vMax = Math.max(L.vMax, Math.hypot(q.velocity.x, q.velocity.z));
    const e = sim.traffic.entries.get(c.id);
    if (e) {
      if (e.mode !== last) { L.modes += `${e.mode[0]}@${f(i / 60)} `; last = e.mode; }
      // How deep the boxes are in one another along the road and across (both must be > 0).
      const dz = Math.abs(e.curr.z - q.carCurr.z), dx = Math.abs(sim.road.offsetAt(e.curr.x, e.curr.z + q.originZ) - off), across = (s.width + m.width) / 2 - dx, along = (s.length + m.length) / 2 - dz;
      if (across > 0 && along > 0) L.deep = Math.max(L.deep, Math.min(across, along));
      if (e.mode !== 'hit') {
        const n = carsInRange(sim.trafficSeed, q.runTime, e.curr.z + q.originZ - 30, e.curr.z + q.originZ + 30, now, [c.laneIndex]), x = now.slice(0, n).find((y) => y.id === c.id);
        if (x) L.drift = Math.max(L.drift, Math.hypot(e.curr.z + q.originZ - x.z, sim.road.offsetAt(e.curr.x, e.curr.z + q.originZ) - x.offset));
        if (px === px) L.jump = Math.max(L.jump, Math.abs(Math.hypot(e.curr.x - px, e.curr.z + q.originZ - pz) - Math.hypot(e.vx, e.vz) / 60));
        px = e.curr.x; pz = e.curr.z + q.originZ;
      }
    }
  }
  L.mode = sim.traffic.entries.get(c.id)?.mode ?? 'gone';
  return L;
}
const row = (L: Log): string => `touch ${L.touches} hits ${L.hits} crash ${Number.isNaN(L.crash) ? '-' : f(L.crash, 2)} hard ${f(L.hard)} high ${f(L.high, 2)} low ${f(L.low, 2)} out ${f(L.far, 2)} in ${f(L.near, 2)} deep ${f(L.deep, 2)} vmax ${f(L.vMax)} drift ${f(L.drift, 2)} jump ${f(L.jump, 2)} ${L.modes}`;

describe('questions', () => {
  it('A nudges from behind, by us', () => {
    for (const car of ['swift', 'm8', 'fortuner'] as const) for (const model of [0, 1, 2, 4, 5]) for (const closing of [0.6, 0.8, 1, 1.2, 1.5, 2, 3, 5]) {
      const c = targets(model, 1)[0], v = c.velocity / sim.road.tangent(c.z).z; alone(car, c); put(c.z - (MODELS[model].length + SHAPES[car].length) / 2 - closing * 0.12 - 0.01, c.offset, 0, v + closing);
      const L = watch(car, c, 3, () => hold(v + closing, c.offset)); say(`A ${car} ${MODELS[model].name} +${closing}: touch ${L.touches} hits ${L.hits} ${L.modes} speed ${f(v + closing)} -> ${f(sim.snapshot.speed)}`);
    }
  }, 300_000);
  it('C hit from behind and braking, holding, pulling away', () => {
    for (const car of ['swift', 'fortuner'] as const) for (const model of [0, 1, 4, 5]) for (const v of [0, 8, 12, 14, 16, 18, 20, 21.5]) for (const what of ['brake', 'hold', 'away'] as const) {
      const c = targets(model, 1)[0]; alone(car, c); put(c.z + 45, c.offset, 0, v); let hit = -1, still = 0, moved = 0; const from = c.z + 45;
      const L = watch(car, c, 25, (i) => { if (hit < 0 && sim.snapshot.touchCount > 0) { hit = i; moved = sim.worldZ(); } if (hit >= 0 && still === 0 && sim.snapshot.speed < 1) still = sim.worldZ() - moved; const h = hold(hit >= 0 && what === 'away' ? 26 : v, hit >= 0 && what === 'away' ? c.offset + 3.3 : c.offset); return hit >= 0 && what === 'brake' ? { throttle: 0, brake: sim.snapshot.speed > 0.5 ? 1 : 0, handbrake: sim.snapshot.speed <= 0.5, steer: 0 } : h; });
      say(`C ${car} ${MODELS[model].name} v${v} ${what}: touch ${L.touches} hits ${L.hits} crash ${Number.isNaN(L.crash) ? '-' : f(L.crash, 2)} hard ${f(L.hard)} ${L.modes} end ${f(sim.snapshot.speed)} m/s, way ${f(sim.worldZ() - from)} m${what === 'brake' ? `, stood ${f(still)} m after it` : ''}`);
    }
  }, 600_000);
  it('E our middle before its nose, and we lean on it, or it comes over and pushes', () => {
    for (const car of ['swift', 'fortuner'] as const) for (const model of [0, 1, 4]) for (const press of [0.05, 0.15, 0.4]) for (const before of [0.3, 1.2]) {
      const c = targets(model, 1)[0], at = c.offset + (MODELS[model].width + SHAPES[car].width) / 2 + 0.05; alone(car, c); const v = c.velocity / sim.road.tangent(c.z).z; put(c.z + MODELS[model].length / 2 + before, at, 0, v);
      const L = watch(car, c, 5, () => ({ ...hold(v, at), steer: -press, analog: true })); say(`E ${car} ${MODELS[model].name} press ${press} our middle ${before} m before its nose: touch ${L.touches} hits ${L.hits} ${L.modes} speed ${f(v)} -> ${f(sim.snapshot.speed)}`);
    }
  }, 300_000);
  it('D one comes over into our lane, we hold, or brake', () => {
    const cars: TrafficCar[] = [], later: TrafficCar[] = [], now: TrafficCar[] = [], mine = new Set<string>(); let done = 0;
    for (let T = AT; T < AT + 200 && done < 48; T += 1.7) for (let from = 3000 + 40 * T; from < 40_000 && done < 48; from += 4000) {
      const n = carsInRange(SEED, T, from, from + 4000, cars, OUR_LANE_INDEXES);
      for (let i = 0; i < n && done < 48; i++) {
        const c = { ...cars[i] }; if (c.blink === 0 || Math.abs(c.offset - LANES[c.laneIndex].offset) > 0.25 || !straight(c.z, 0.0014) || mine.has(`${c.id}`)) continue;
        const m = carsInRange(SEED, T + 4.5, c.z + c.velocity * 4.5 - 1, c.z + c.velocity * 4.5 + 1, later, [c.laneIndex]), x = later.slice(0, m).find((q) => q.id === c.id);
        if (!x || Math.abs(x.offset - c.offset) < 2.6) continue;
        const to = OUR_LANE_INDEXES.map((l) => LANES[l].offset).reduce((a, b) => (Math.abs(b - x.offset) < Math.abs(a - x.offset) ? b : a)); mine.add(`${c.id}`);
        const car = (['swift', 'm8', 'fortuner'] as const)[done % 3], along = [0, 3, 4.2, -3][done % 4], v = c.velocity / sim.road.tangent(c.z).z, what = ['hold', 'slower', 'brake'][done % 3]; done++;
        sim.restartRun(SEED, 0, car); sim.syncRunTime(T); const near: TrafficCar[] = []; for (let t = T; t < T + 16; t += 0.5) { const k = carsInRange(sim.trafficSeed, t, c.z - 900, c.z + 1900, near, OUR_LANE_INDEXES); for (let q = 0; q < k; q++) if (near[q].id !== c.id) sim.traffic.claim(near[q].id); }
        put(c.z + along, to, 0, v); let most = 0, at = '', inside = 0, touches = 0, hits = 0, out = 0; const s = SHAPES[car], mo = MODELS[c.model];
        for (let j = 0; j < 12 * 60; j++) {
          sim.step(touches > 0 && what === 'brake' ? { ...hold(v, to), throttle: 0, brake: sim.snapshot.speed > 0.5 ? 1 : 0, handbrake: sim.snapshot.speed <= 0.5 } : hold(what === 'slower' ? v - 1.5 : v, to)); const q = sim.snapshot, e = sim.traffic.entries.get(c.id); if (q.newHitCount) hits++; if (q.touchCount) touches++;
          out = Math.max(out, Math.abs(sim.road.offsetAt(q.carCurr.x, sim.worldZ()) - to));
          if (!e || e.mode === 'hit') continue;
          const k = carsInRange(sim.trafficSeed, q.runTime, c.z - 100, c.z + 900, now, [c.laneIndex]), y = now.slice(0, k).find((w) => w.id === c.id); if (!y) continue;
          const p = sim.road.pointAt(y.z, y.offset), off = Math.hypot(p.x - e.curr.x, p.z - e.curr.z - q.originZ); if (off > most) { most = off; at = `${f(j / 60)} s ${e.mode[0]} along ${f(e.curr.z + q.originZ - p.z, 2)} across ${f(e.curr.x - p.x, 2)}`; }
          const g = sim.road.tangent(y.z), dx = q.carCurr.x - p.x, dz = q.carCurr.z + q.originZ - p.z, l = Math.hypot(g.x, g.z), a = Math.abs((dx * g.x + dz * g.z) / l), b = Math.abs((dx * g.z - dz * g.x) / l), A = (s.length + mo.length) / 2 - a, B = (s.width + mo.width) / 2 - b; if (A > 0 && B > 0) inside = Math.max(inside, Math.min(A, B));
        }
        say(`D ${car} ${mo.name} lane ${LANES[c.laneIndex].lane} to ${f(to)} along ${along} ${what}: touch ${touches} hits ${hits}, box from picture at most ${f(most, 2)} m (${at}), we in the drawn car ${f(inside, 2)} m, pushed aside ${f(out, 2)} m, speed ${f(v)} -> ${f(sim.snapshot.speed)}`);
      }
    }
  }, 600_000);
  it('W our wreck lies in the lane, straight or across, and they come', () => {
    for (const model of [0, 1, 4, 5]) for (const turn of [0, 0.8, 1.57]) for (const side of [0, 1.2, 1.9]) {
      const car: CarId = 'swift', c = targets(model, 1)[0]; alone(car, c); const at = c.z + 260; put(at, c.offset + side, turn, 0);
      // A crash of our own first (thrown sideways at a wall is not needed: the simulation is told that it crashed by a hard stop).
      sim.car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); for (let i = 0; i < 30; i++) sim.step(stop); (sim as unknown as { crashed: boolean }).crashed = true; sim.car.locked = true;
      const z0 = sim.worldZ(); let touches = 0, hits = 0, most = 0, high = 0, wall = 0; for (let i = 0; i < 60 * 22; i++) { sim.step(stop); touches += sim.snapshot.touchCount; hits += sim.snapshot.newHitCount; most = Math.max(most, sim.snapshot.speed); high = Math.max(high, sim.snapshot.carCurr.y - sim.road.elevation(sim.worldZ()) - BODY_ORIGIN_HEIGHT); wall = Math.min(wall, sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ())); }
      say(`W ${MODELS[model].name} turn ${turn} side ${side}: touch ${touches} hits ${hits} pushed ${f(sim.worldZ() - z0)} m, at the end ${f(sim.snapshot.speed)} m/s, high ${f(high, 2)}, out ${f(wall, 2)}`);
    }
  }, 600_000);
  it('K a ghost with a bus in it: solid again when', () => {
    for (const model of [1, 5]) for (const dv of [0, 0.3, 1, 3]) {
      const car: CarId = 'swift', c = targets(model, 1)[0], v = c.velocity / sim.road.tangent(c.z).z; alone(car, c); put(c.z, c.offset, 0, v); sim.setPaused(true); sim.setPaused(false); put(c.z, c.offset, 0, v); let solid = Number.NaN, touches = 0, hits = 0;
      for (let i = 0; i < 60 * 40; i++) { sim.step(hold(v + dv, c.offset)); if (!sim.snapshot.ghost && Number.isNaN(solid)) solid = i / 60; touches += sim.snapshot.touchCount; hits += sim.snapshot.newHitCount; }
      say(`K ${MODELS[model].name} we ${dv} m/s faster: solid after ${f(solid)} s, touch ${touches} hits ${hits}`);
    }
  }, 300_000);
});
