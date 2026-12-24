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
  it('A nudges from behind, soft ones', () => {
    for (const car of ['swift', 'm8', 'fortuner'] as const) for (const model of [0, 1, 2, 3, 4, 5]) for (const closing of [0.3, 0.6, 1, 1.5, 2, 3, 4]) {
      const c = targets(model, 1)[0]; if (!c) { say(`A no ${MODELS[model].name}`); break; }
      const v = c.velocity / sim.road.tangent(c.z).z; alone(car, c); put(c.z - (MODELS[model].length + SHAPES[car].length) / 2 - closing * 0.12 - 0.01, c.offset, 0, v + closing);
      const L = watch(car, c, 3, () => hold(v + closing, c.offset)); say(`A ${car} ${MODELS[model].name} +${closing}: touch ${L.touches} hits ${L.hits} hard ${f(L.hard)} ${L.modes} speed ${f(v + closing)} -> ${f(sim.snapshot.speed)}`);
    }
  }, 300_000);
  it('B rear-end the heavy ones', () => {
    for (const car of ['swift', 'm8'] as const) for (const model of [4, 5]) for (const closing of [6, 8, 9, 10, 11, 12, 13, 17]) {
      const c = targets(model, 1)[0], v = c.velocity / sim.road.tangent(c.z).z; alone(car, c); put(c.z - (MODELS[model].length + SHAPES[car].length) / 2 - closing * 0.3, c.offset, 0, v + closing);
      const L = watch(car, c, 6, () => hold(v + closing, c.offset)); say(`B ${car} ${MODELS[model].name} +${closing}: ${row(L)} v ${f(sim.snapshot.speed)}`);
    }
  }, 300_000);
  it('C hit from behind by a heavy one and braking with all we have; and our wreck before it', () => {
    for (const car of ['swift', 'm8'] as const) for (const model of [4, 5]) for (const v of [11, 12, 13, 14, 16, 18]) for (const what of ['brake', 'hold'] as const) {
      const c = targets(model, 1)[0]; alone(car, c); put(c.z + 45, c.offset, 0, v); let hit = false; const from = c.z + 45;
      const L = watch(car, c, 25, () => { hit ||= sim.snapshot.touchCount > 0; return hit && what === 'brake' ? { throttle: 0, brake: 1, handbrake: true, steer: 0 } : hold(v, c.offset); });
      say(`C ${car} ${MODELS[model].name} v${v} ${what}: touch ${L.touches} hits ${L.hits} crash ${Number.isNaN(L.crash) ? '-' : f(L.crash, 2)} hard ${f(L.hard)} high ${f(L.high, 2)} out ${f(L.far, 2)} in ${f(L.near, 2)} ${L.modes} speed at the end ${f(sim.snapshot.speed)}, way ${f(sim.worldZ() - from)} m, crashed ${sim.snapshot.crash !== null}`);
    }
  }, 300_000);
  it('D squeezed by one who changes lanes', () => {
    const cars: TrafficCar[] = [], later: TrafficCar[] = [], mine = new Set<string>(); let done = 0;
    for (let T = AT; T < AT + 200 && done < 48; T += 1.7) for (let from = 3000 + 40 * T; from < 40_000 && done < 48; from += 4000) {
      const n = carsInRange(SEED, T, from, from + 4000, cars, OUR_LANE_INDEXES);
      for (let i = 0; i < n && done < 48; i++) {
        const c = { ...cars[i] }; if (c.blink === 0 || Math.abs(c.offset - LANES[c.laneIndex].offset) > 0.25 || !straight(c.z, 0.0014) || mine.has(`${c.id}`)) continue;
        const m = carsInRange(SEED, T + 4.5, c.z + c.velocity * 4.5 - 1, c.z + c.velocity * 4.5 + 1, later, [c.laneIndex]), x = later.slice(0, m).find((q) => q.id === c.id);
        if (!x || Math.abs(x.offset - c.offset) < 2.6) continue;
        const to = OUR_LANE_INDEXES.map((l) => LANES[l].offset).reduce((a, b) => (Math.abs(b - x.offset) < Math.abs(a - x.offset) ? b : a)); mine.add(`${c.id}`);
        if (to === LANES[1].offset && mine.size % 5 !== 0) continue; // (mostly those who come to a wall)
        const car = (['swift', 'm8', 'fortuner'] as const)[done % 3], at = to + Math.sign(to - c.offset) * [0, 0.5, 0.9, 0.3][done % 4], v = c.velocity / sim.road.tangent(c.z).z; done++;
        sim.restartRun(SEED, 0, car); sim.syncRunTime(T); const near: TrafficCar[] = []; for (let t = T; t < T + 12; t += 0.5) { const k = carsInRange(sim.trafficSeed, t, c.z - 700, c.z + 1700, near, OUR_LANE_INDEXES); for (let q = 0; q < k; q++) if (near[q].id !== c.id) sim.traffic.claim(near[q].id); }
        put(c.z, at, 0, v); const L = watch(car, c, 9, () => hold(v, at)); say(`D ${car} ${MODELS[c.model].name} lane ${LANES[c.laneIndex].lane} to ${f(to)} we ${f(at)}: ${row(L)} v ${f(v)} -> ${f(sim.snapshot.speed)}`);
      }
    }
  }, 600_000);
  it('F back on the road where the wreck of a heavy one stands', () => {
    let k = 0;
    for (const model of [4, 5]) for (const c of targets(model, 4, 0)) for (const v of [36]) for (const lane of [0, 1]) {
      const car: CarId = 'swift'; alone(car, c); put(c.z - 60, c.offset, 0, v); let crashed = Number.NaN, i = 0;
      for (; i < 900 && Number.isNaN(crashed); i++) { sim.step(hold(v, c.offset)); if (sim.snapshot.crash) crashed = sim.snapshot.crash.pz; }
      if (Number.isNaN(crashed)) { say(`F ${MODELS[model].name} ${v}: no crash`); continue; }
      for (let j = 0; j < 300; j++) sim.step(stop);
      const e = sim.traffic.entries.get(c.id), ahead = e ? e.curr.z + sim.physics.originZ - crashed : Number.NaN, off = e ? sim.road.offsetAt(e.curr.x, e.curr.z + sim.physics.originZ) : Number.NaN, mode = e?.mode, sp = e ? Math.hypot(e.body.linvel().x, e.body.linvel().z) : 0;
      const lo = ROAD.laneOffset(lane, -1); sim.comeBack(crashed, lo, 22.8); let hard = 0, again = Number.NaN, ghost = 0;
      for (let j = 0; j < 60 * 14; j++) { sim.step(hold(27, lo)); if (sim.snapshot.ghost) ghost = j; hard = Math.max(hard, sim.snapshot.hardHit); if (sim.snapshot.crash && Number.isNaN(again)) again = j / 60; }
      const w = sim.traffic.entries.get(c.id); say(`F${k++} ${MODELS[model].name} lane ${lane}: ${mode} ${f(ahead)} m ahead at ${f(off, 2)} (we come at ${f(lo, 2)}) still ${f(sp)} m/s; ghost till ${f(ghost / 60)} s, hard ${f(hard)}, crash again ${Number.isNaN(again) ? '-' : f(again)}, wreck still there ${!!w}`);
    }
  }, 300_000);
  it('G pulling over into one beside us', () => {
    for (const car of ['swift', 'fortuner'] as const) for (const model of [0, 1, 4]) for (const closing of [1, 1.5, 2, 3, 4, 5]) {
      const c = targets(model, 1)[0], s = SHAPES[car], v = c.velocity / sim.road.tangent(c.z).z, a = Math.atan(closing / v); alone(car, c);
      put(c.z, c.offset + (s.width * Math.cos(a) + s.length * Math.sin(a) + MODELS[model].width) / 2 + 0.03 + closing * 0.1, -a, v);
      const L = watch(car, c, 4, (i) => (i < 30 ? { ...hold(v, c.offset), steer: 0 } : hold(v, c.offset + 3.3))); say(`G ${car} ${MODELS[model].name} ${closing}: touch ${L.touches} hits ${L.hits} hard ${f(L.hard)} crash ${Number.isNaN(L.crash) ? '-' : f(L.crash, 2)} ${L.modes} speed ${f(v)} -> ${f(sim.snapshot.speed)}`);
    }
  }, 300_000);
  it('J a jump of the clock that puts a car of the schedule into us', () => {
    // Where the road runs most to the side, and where it is straight; how far the other one stands in us.
    const cars: TrafficCar[] = []; let done = 0;
    for (const steep of [true, false]) for (let from = 2000; from < 60_000 && done < (steep ? 16 : 24); from += 1000) {
      const n = carsInRange(SEED, AT, from, from + 1000, cars, OUR_LANE_INDEXES);
      for (let i = 0; i < n && done < (steep ? 16 : 24); i++) {
        const c = { ...cars[i] }, g = sim.road.tangent(c.z), side = Math.abs(g.x / g.z); if (steep ? side < 0.25 : side > 0.03) continue;
        for (const along of [1, 2.5, 4, -2.5, -4]) {
          const car: CarId = 'swift'; alone(car, c); sim.syncRunTime(AT + 1); put(c.z, c.offset, 0, c.velocity);
          // Our middle so far before or behind the other's, along the road.
          const e0 = sim.road.pointAt(c.z, c.offset), l = Math.hypot(g.x, g.z), x = e0.x + (g.x / l) * along, z = e0.z + (g.z / l) * along, yaw = Math.atan2(g.x, g.z);
          sim.restoreCar({ px: x, py: e0.y + BODY_ORIGIN_HEIGHT, pz: z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: Math.sin(yaw) * c.velocity, vy: 0, vz: Math.cos(yaw) * c.velocity, wx: 0, wy: 0, wz: 0 });
          const v0 = c.velocity; sim.syncRunTime(AT); const ghost = sim.snapshot.ghost; let high = 0, far = 0, crash = false, hits = 0;
          for (let j = 0; j < 90; j++) { sim.step(hold(v0, c.offset)); high = Math.max(high, sim.snapshot.carCurr.y - sim.road.elevation(sim.worldZ()) - BODY_ORIGIN_HEIGHT); far = Math.max(far, Math.abs(Math.hypot(sim.snapshot.velocity.x, sim.snapshot.velocity.z) - v0)); crash ||= sim.snapshot.crash !== null; hits += sim.snapshot.newHitCount; }
          const deep = (MODELS[c.model].length + SHAPES[car].length) / 2 - Math.abs(along);
          say(`J side ${f(side, 2)} ${MODELS[c.model].name} at ${f(c.offset)} along ${along} deep ${f(deep)}: ghost ${ghost} hits ${hits} crash ${crash} high ${f(high, 2)} speed off by ${f(far)}`);
        }
        done++;
      }
    }
  }, 600_000);
});
