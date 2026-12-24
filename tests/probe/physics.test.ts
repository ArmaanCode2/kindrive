// Probes for the review of the collision physics: they print numbers and judge nothing. Every line goes to the file OUT
// (probe-out.txt) as well. ONLY=name,name runs some of them.
import { appendFileSync } from 'node:fs';
import { beforeAll, describe, it } from 'vitest';
import { FixedStepper } from '../../src/core/fixedStep';
import { BODY_ORIGIN_HEIGHT, MAX_STEPS_PER_FRAME, Simulation, type SimInput } from '../../src/game/simulation';
import { initPhysics, PHYSICS_DT } from '../../src/physics/physics';
import { carsInRange, LANES, MODELS, OUR_LANE_INDEXES, type TrafficCar } from '../../src/traffic/conveyor';
import { CAR_IDS, specOf, type CarId, type Tune } from '../../src/vehicle/cars';
import { SHAPES } from '../../src/vehicle/shapes';
import { ROAD } from '../../src/world/road';
import { steerToward } from '../../tools/driver';

const OUT = process.env.OUT ?? 'probe-out.txt', ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);
const say = (line: string): void => { appendFileSync(OUT, `${line}\n`); process.stdout.write(`${line}\n`); };
const f = (v: number, d = 1): string => (Number.isFinite(v) ? v.toFixed(d) : String(v));
const probe = (name: string, run: () => void): void => {
  if (ONLY.length > 0 && !ONLY.includes(name)) return;
  it(name, () => {
    const t0 = performance.now();
    say(`== ${name}`);
    try { run(); } catch (e) { say(`FAILED ${name}: ${e instanceof Error ? e.stack : String(e)}`); }
    say(`== end ${name} ${f((performance.now() - t0) / 1000)} s`);
  }, 900_000);
};

const SEED = 7, coast: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
let sim: Simulation;
beforeAll(async () => { await initPhysics(); sim = new Simulation(42); });

const buf: TrafficCar[] = [];
/** A new run at run time `t` with this car. */
function fresh(t: number, car: CarId, tune: Tune = 'own', seed = SEED): void {
  sim.restartRun(seed, 0, car, undefined, 'normal', tune);
  sim.syncRunTime(t);
}
/** Every scheduled car near world z `z` for the next seconds is out of the way, but `keep`. */
function clearRoad(z: number, keep = -1): void {
  const t0 = sim.runTime;
  for (let t = t0; t < t0 + 10; t += 0.5) {
    const n = carsInRange(sim.trafficSeed, t, z - 500, z + 900, buf, OUR_LANE_INDEXES);
    for (let i = 0; i < n; i++) if (buf[i].id !== keep) sim.traffic.claim(buf[i].id);
  }
}
/** Our car at world z `z`, `offset` m from the median, moving `turn` rad to the left of the road's direction at `speed`, its nose `slip` rad further. */
function put(z: number, offset: number, turn: number, speed: number, slip = 0, spin = 0): void {
  const p = sim.road.pointAt(z, offset), g = sim.road.tangent(z), way = Math.atan2(g.x, g.z) + turn, yaw = way + slip;
  sim.restoreCar({
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: Math.sin(way) * speed, vy: sim.road.elevationSlope(z) * Math.cos(way) * speed, vz: Math.cos(way) * speed, wx: 0, wy: spin, wz: 0,
  });
}
/** Hold `speed` (no brakes) and the line `offset` m from the median. */
function hold(speed: number, offset: number): SimInput {
  const s = sim.snapshot, c = s.carCurr, o = s.originZ, a = sim.road.pointAt(c.z + o + Math.max(14, Math.abs(s.speed) * 0.4), offset);
  return { throttle: Math.max(0, Math.min(1, (speed - s.speed) * 0.4 + 0.12)), brake: 0, handbrake: false, steer: steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, a.x, a.z - o, 2) };
}
const heightNow = (): number => { const c = sim.snapshot.carCurr; return c.y - sim.road.elevation(sim.worldZ()) - BODY_ORIGIN_HEIGHT; };
const upNow = (): number => { const c = sim.snapshot.carCurr; return 1 - 2 * (c.qx * c.qx + c.qz * c.qz); };
const flat = (): number => Math.hypot(sim.snapshot.velocity.x, sim.snapshot.velocity.z);
/** How far the nose points to the left of the road's direction, rad. */
function yawNow(): number {
  const c = sim.snapshot.carCurr, g = sim.road.tangent(sim.worldZ());
  let a = Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy)) - Math.atan2(g.x, g.z);
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
/** Largest and smallest offset from the median of the four corners of our box. */
function reach(): { most: number; least: number } {
  const c = sim.snapshot.carCurr, o = sim.snapshot.originZ, s = SHAPES[sim.car.id];
  let most = -Infinity, least = Infinity;
  for (const x of [-s.width / 2, s.width / 2]) for (const z of [-s.length / 2, s.length / 2]) {
    const X = c.x + (1 - 2 * (c.qy * c.qy + c.qz * c.qz)) * x + 2 * (c.qx * c.qz + c.qw * c.qy) * z, Z = c.z + o + 2 * (c.qx * c.qz - c.qw * c.qy) * x + (1 - 2 * (c.qx * c.qx + c.qy * c.qy)) * z;
    const off = sim.road.offsetAt(X, Z);
    most = Math.max(most, off); least = Math.min(least, off);
  }
  return { most, least };
}
/** The horizontal speed changes over six steps, as the crash detector sees them. */
class Changes {
  private readonly vx: number[] = [];
  private readonly vz: number[] = [];
  most = 0;
  step = 0;
  start(): void { this.vx.length = this.vz.length = 0; this.most = this.step = 0; this.push(); }
  push(): number {
    const v = sim.snapshot.velocity, n = this.vx.push(v.x);
    this.vz.push(v.z);
    if (n > 1) this.step = Math.hypot(v.x - this.vx[n - 2], v.z - this.vz[n - 2]);
    const k = Math.max(0, n - 7);
    const dv = Math.hypot(v.x - this.vx[k], v.z - this.vz[k]);
    this.most = Math.max(this.most, dv);
    return dv;
  }
}
/** A straight and fairly level piece of road from `from` on. */
function straight(from: number, long = 160): number {
  for (let z = from; ; z += 10) {
    let ok = true;
    for (let d = -20; d <= long; d += 20) if (Math.abs(sim.road.lateralBend(z + d)) > 0.0008 || Math.abs(sim.road.elevationSlope(z + d)) > 0.02) ok = false;
    if (ok) return z;
  }
}
/** A traffic car of this kind that keeps its lane for the next seconds, on a straight road. */
function target(model: number, t: number, lanes: readonly number[]): TrafficCar {
  const cars: TrafficCar[] = [], later: TrafficCar[] = [];
  for (let from = 2000; from < 90000; from += 1000) {
    const n = carsInRange(SEED, t, from, from + 1000, cars, lanes);
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      if (c.model !== model || c.blink !== 0 || Math.abs(c.offset - LANES[c.laneIndex].offset) > 0.3) continue;
      let ok = true;
      for (let d = 0; d <= 200; d += 20) if (Math.abs(sim.road.lateralBend(c.z + d)) > 0.0009 || Math.abs(sim.road.elevationSlope(c.z + d)) > 0.025) ok = false;
      for (let s = 0.5; ok && s <= 6; s += 0.5) {
        const m = carsInRange(SEED, t + s, c.z + c.velocity * s - 1, c.z + c.velocity * s + 1, later, [c.laneIndex]), x = later.slice(0, m).find((q) => q.id === c.id);
        if (!x || x.blink !== 0 || Math.abs(x.offset - LANES[c.laneIndex].offset) > 0.3) ok = false;
      }
      if (ok) return { ...c };
    }
  }
  throw new Error(`no ${MODELS[model].name}`);
}

interface Touch { hit: number; before: number; dv: number; first: number; crash: boolean; hard: number; hards: number; own: number[]; theirs: number[]; yaw: number; spin: number; high: number; bounce: number; energy: number; sunk: number; gone: number; apart: number }
/** Run until 2 s after the first hit; `drive` before and after it. */
function touch(id: number, before: () => SimInput, after: () => SimInput, limit: number, seconds: number, lane: number): Touch {
  const r: Touch = { hit: -1, before: 0, dv: 0, first: 0, crash: false, hard: 0, hards: 0, own: [], theirs: [], yaw: 0, spin: 0, high: 0, bounce: NaN, energy: NaN, sunk: NaN, gone: NaN, apart: NaN }, ch = new Changes();
  ch.start();
  const m = sim.car.spec.mass;
  let last = { x: sim.snapshot.velocity.x, z: sim.snapshot.velocity.z }, model = 0, closing = 0, energy0 = 0;
  for (let i = 0; i < limit * 60; i++) {
    const e0 = sim.traffic.entries.get(id), vt = e0 ? { x: e0.vx, z: e0.vz } : { x: 0, z: 0 };
    sim.step(r.hit < 0 ? before() : after());
    ch.push();
    const v = sim.snapshot.velocity;
    if (r.hit < 0 && sim.snapshot.newHitCount > 0) {
      r.hit = i; r.before = Math.hypot(last.x, last.z); r.first = ch.step;
      const e = sim.traffic.entries.get(id)!;
      model = e.model;
      closing = Math.hypot(last.x - vt.x, last.z - vt.z);
      const M = MODELS[model].mass, cx = (m * last.x + M * vt.x) / (m + M), cz = (m * last.z + M * vt.z) / (m + M);
      energy0 = m * ((last.x - cx) ** 2 + (last.z - cz) ** 2) + M * ((vt.x - cx) ** 2 + (vt.z - cz) ** 2);
    }
    if (r.hit >= 0) {
      const k = i - r.hit, e = sim.traffic.entries.get(id);
      if (k === 3 && e) {
        const w = e.body.linvel(), M = MODELS[model].mass, cx = (m * v.x + M * w.x) / (m + M), cz = (m * v.z + M * w.z) / (m + M);
        r.bounce = Math.hypot(v.x - w.x, v.z - w.z) / Math.max(1e-6, closing);
        r.energy = (m * ((v.x - cx) ** 2 + (v.z - cz) ** 2) + M * ((w.x - cx) ** 2 + (w.z - cz) ** 2)) / Math.max(1e-6, energy0);
      }
      if (k === 30 || k === 60 || k === 120) {
        r.own.push(flat() - r.before);
        if (e) { const w = e.body.linvel(); r.theirs.push(Math.hypot(w.x, w.z) - lane); } else r.theirs.push(NaN);
      }
      if (e) { r.sunk = e.curr.y + sim.snapshot.originZ * 0 - sim.road.elevation(e.curr.z + sim.physics.originZ) - MODELS[model].height / 2; r.apart = Math.hypot(e.curr.x - sim.snapshot.carCurr.x, e.curr.z - sim.snapshot.carCurr.z); }
      else if (Number.isNaN(r.gone)) r.gone = k / 60;
      r.yaw = Math.max(r.yaw, Math.abs(yawNow()));
      r.spin = Math.max(r.spin, Math.abs(sim.snapshot.angularVelocity.y));
      if (k >= seconds * 60) break;
    }
    if (sim.snapshot.crash) r.crash = true;
    if (sim.snapshot.hardHit > 0) { r.hards++; r.hard = Math.max(r.hard, sim.snapshot.hardHit); }
    r.high = Math.max(r.high, heightNow());
    last = { x: v.x, z: v.z };
  }
  r.dv = ch.most;
  return r;
}
const list = (a: number[]): string => a.map((v) => f(v)).join('/');
const cell = (r: Touch, expect: number): string => (r.hit < 0 ? 'no touch' : `dv ${f(r.dv)} (${f(expect)})${r.crash ? ' CRASH' : ''} hard ${r.hards} own ${list(r.own)} theirs ${list(r.theirs)} yaw ${f((r.yaw * 180) / Math.PI, 0)} up ${f(r.high, 2)} e ${f(r.bounce, 2)} E ${f(r.energy, 2)}`);

describe('probes', () => {
  probe('rear', () => {
    say('From behind, straight. c: how much faster we are, m/s. dv: our largest change in 0.1 s (what two free bodies share). own, theirs: speed against before the hit after 0.5, 1, 2 s, we coast after it. e: speed apart / speed together 3 steps later. E: energy of the hit left.');
    for (const [car, tune] of [['swift', 'own'], ['scorpio', 'own'], ['m8', 'own'], ['m8', 'blind']] as const) for (let model = 0; model < MODELS.length; model++) {
      const t = 60, c0 = target(model, t, [0, 1]), M = MODELS[model].mass;
      for (const c of tune === 'blind' ? [1, 8] : [0.05, 0.2, 0.5, 1, 3, 8, 12, 16, 20, 25]) {
        if (tune === 'own' && car !== 'm8' && [0.05, 12, 20].includes(c)) continue;
        fresh(t, car, tune); clearRoad(c0.z, c0.id);
        const v = c0.velocity / sim.road.tangent(c0.z).z, gap = c * 0.12 + 0.01;
        put(c0.z - (MODELS[model].length + SHAPES[car].length) / 2 - gap, c0.offset, 0, v + c);
        const r = touch(c0.id, () => hold(v + c, c0.offset), () => ({ ...hold(0, c0.offset), throttle: 0 }), 4, 2, v);
        say(`rear ${car}${tune === 'blind' ? '(blind)' : ''} ${MODELS[model].name} c${c}: ${cell(r, (c * M) / (M + specOf(car, tune).mass))}`);
      }
    }
    fresh(60, 'm8'); const z = target(0, 60, [0, 1]).z; clearRoad(z); put(z, LANES[1].offset, 0, 27); for (let i = 0; i < 120; i++) sim.step(coast);
    say(`(coasting 2 s without a touch: ${f(flat() - 27)})`);
  });

  probe('overlap', () => {
    say('From behind, not straight: beside its middle by so many m. Then the yaw is ours, deg.');
    for (const car of ['swift', 'fortuner', 'porsche'] as const) for (const model of [1, 4]) for (const c of [5, 10, 15, 22]) for (const side of [0.7, 1.4, 1.75]) {
      const t = 60, c0 = target(model, t, [0, 1]), M = MODELS[model].mass;
      fresh(t, car); clearRoad(c0.z, c0.id);
      const v = c0.velocity / sim.road.tangent(c0.z).z;
      put(c0.z - (MODELS[model].length + SHAPES[car].length) / 2 - c * 0.12 - 0.01, c0.offset + side, 0, v + c);
      const r = touch(c0.id, () => hold(v + c, c0.offset + side), () => ({ ...coast }), 3, 2, v);
      say(`overlap ${car} ${MODELS[model].name} c${c} side ${side}: ${cell(r, (c * M) / (M + specOf(car).mass))}`);
    }
  });

  probe('side', () => {
    say('Beside it, same speed, we move over to it at c m/s (nose turned by that much); the wheel stays straight until the touch, then we hold our line.');
    for (const car of ['swift', 'fortuner', 'porsche'] as const) for (const model of [0, 2, 5]) for (const c of [0.2, 0.5, 1, 2, 3.5]) {
      const t = 60, c0 = target(model, t, [0, 1]), M = MODELS[model].mass;
      fresh(t, car); clearRoad(c0.z, c0.id);
      const v = c0.velocity / sim.road.tangent(c0.z).z, a = Math.atan(c / v), s = SHAPES[car], out = (s.width * Math.cos(a) + s.length * Math.sin(a) + MODELS[model].width) / 2 + 0.03 + c * 0.1, off = c0.offset + out;
      put(c0.z, off, -a, v);
      const r = touch(c0.id, () => ({ ...hold(v, off), steer: 0 }), () => hold(v, off + 0.3), 4, 2, v);
      say(`side ${car} ${MODELS[model].name} c${c}: ${cell(r, (c * M) / (M + specOf(car).mass))} spin ${f(r.spin)}`);
    }
  });

  probe('behind', () => {
    say('We are slower and hit from behind. s: our speed, m/s; side: beside its middle.');
    for (const car of ['swift', 'fortuner', 'brz'] as const) for (const [model, lane] of [[1, 2], [3, 0], [5, 0]] as const) for (const s of [0, 10, 20]) for (const side of [0, 0.9, 1.6]) {
      const t = 60, c0 = target(model, t, lane === 2 ? [2] : [0, 1]), M = MODELS[model].mass;
      fresh(t, car); clearRoad(c0.z, c0.id);
      const v = c0.velocity / sim.road.tangent(c0.z).z, c = v - s;
      put(c0.z + (MODELS[model].length + SHAPES[car].length) / 2 + c * 0.6, c0.offset + side, 0, s);
      const r = touch(c0.id, () => (s === 0 ? coast : hold(s, c0.offset + side)), () => ({ ...coast }), 4, 2, v);
      say(`behind ${car} ${MODELS[model].name} s${s} side ${side}: ${cell(r, (c * M) / (M + specOf(car).mass))} spin ${f(r.spin)}`);
    }
  });

  probe('sunk', () => {
    say('A hit car at rest: its box over the road, m (0.08 is where the picture has its wheels on the road), when it is gone, s after the hit, and how far from us it was then.');
    for (let model = 0; model < MODELS.length; model++) {
      const t = 60, c0 = target(model, t, [0, 1]);
      fresh(t, 'm8'); clearRoad(c0.z, c0.id);
      const v = c0.velocity / sim.road.tangent(c0.z).z;
      put(c0.z - (MODELS[model].length + SHAPES.m8.length) / 2 - 0.5, c0.offset, 0, v + 4);
      const r = touch(c0.id, () => hold(v + 4, c0.offset), () => ({ ...coast, brake: sim.snapshot.speed > 1 ? 1 : 0, handbrake: sim.snapshot.speed <= 1 }), 20, 16, v);
      say(`sunk ${MODELS[model].name}: over the road ${f(r.sunk, 3)}, gone after ${f(r.gone)} s, ${f(r.apart)} m from us`);
    }
  });

  probe('snap', () => {
    // How long a frame has to be before the run clock jumps.
    for (const ms of [200, 300, 340, 400, 600]) {
      const s = new Simulation(42), st = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME); s.restartRun(SEED, 0);
      let wall = 0;
      for (let i = 0; i < 200; i++) { const dt = i === 120 ? ms / 1000 : 1 / 60; wall += dt; const p = st.advance(dt); for (let k = 0; k < p.steps; k++) s.step(coast); s.syncRunTime(wall); }
      say(`snap: one frame of ${ms} ms among frames of 1/60 s: ${s.clockSnaps} jumps of the clock`); s.dispose();
    }
    for (const fps of [15, 12, 11, 10, 8]) {
      const s = new Simulation(42), st = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME); s.restartRun(SEED, 0);
      let wall = 0;
      for (let i = 0; i < 30 * fps; i++) { wall += 1 / fps; const p = st.advance(1 / fps); for (let k = 0; k < p.steps; k++) s.step(coast); s.syncRunTime(wall); }
      say(`snap: steady ${fps} fps for 30 s: ${s.clockSnaps} jumps`); s.dispose();
    }
    say('One traffic car behind us in our lane, both as fast as the lane; the clock jumps by d s. gap: bumper to bumper before it.');
    for (const model of [1, 4]) for (const d of [0.3, 0.42, 0.7]) {
      const row: string[] = [];
      for (const gap of [1, 3, 5, 7, 9, 11, 13, 16]) {
        const t = 60, c0 = target(model, t, [0, 1]);
        fresh(t, 'm8'); clearRoad(c0.z, c0.id);
        const v = c0.velocity / sim.road.tangent(c0.z).z, ch = new Changes();
        put(c0.z + (MODELS[model].length + SHAPES.m8.length) / 2 + gap, c0.offset, 0, v);
        for (let i = 0; i < 5; i++) sim.step(hold(v, c0.offset));
        ch.start();
        sim.syncRunTime(sim.runTime + d);
        let high = 0, crash = false, up = 1, hard = 0;
        for (let i = 0; i < 90; i++) { sim.step(hold(v, c0.offset)); ch.push(); high = Math.max(high, heightNow()); up = Math.min(up, upNow()); hard = Math.max(hard, sim.snapshot.hardHit); if (sim.snapshot.crash) crash = true; }
        row.push(`${gap}: dv ${f(ch.most)}${crash ? ' CRASH' : hard > 0 ? ' hard' : ''} up ${f(high, 2)}${up < 0.7 ? ' tipped' : ''}`);
      }
      say(`snap ${MODELS[model].name} d${d}: ${row.join(' | ')}`);
    }
    say('Among real traffic: we drive 126 km/h in the middle of a lane, 10 m or more free ahead and 2 m behind; then the clock jumps by d. Crashes and hard hits within 1 s.');
    for (const [d, repaired] of [[0, false], [0.3, false], [0.42, false], [0.7, false], [0.3, true], [0.42, true], [0.7, true]] as const) {
      let crashes = 0, hards = 0, runs = 0, worst = 0, high = 0;
      for (let k = 0; runs < 240 && k < 4000; k++) {
        const t = 40 + (k * 7.31) % 200, z = 2500 + ((k * 997.3) % 24000), li = 1 + (k % 2), n = carsInRange(SEED + (k % 5), t, z - 60, z + 60, buf, OUR_LANE_INDEXES);
        let ok = true;
        for (let i = 0; i < n; i++) { const c = buf[i], gap = Math.abs(c.z - z) - (MODELS[c.model].length + SHAPES.m8.length) / 2; if (Math.abs(c.offset - LANES[li].offset) < 2.2 && gap < (c.z > z ? 10 : 2)) ok = false; }
        if (!ok) continue;
        runs++;
        fresh(t, 'm8', 'own', SEED + (k % 5)); put(z, LANES[li].offset, 0, 35);
        const ch = new Changes(); ch.start();
        if (d > 0) sim.syncRunTime(sim.runTime + d);
        if (repaired) { const own = sim as unknown as { ghostSteps: number; updateGhost(): void }; own.ghostSteps = 2; own.updateGhost(); } // (a ghost until nobody is in its place)
        let hard = false;
        for (let i = 0; i < 60; i++) { sim.step(hold(35, LANES[li].offset)); ch.push(); if (sim.snapshot.hardHit > 0) hard = true; high = Math.max(high, heightNow()); }
        if (sim.snapshot.crash) crashes++; else if (hard) hards++;
        worst = Math.max(worst, ch.most);
      }
      say(`snap traffic d${d}${repaired ? ' with a ghost until it is clear' : ''}: ${runs} runs, ${crashes} crashes, ${hards} hard hits, largest dv ${f(worst)}, highest ${f(high, 2)}`);
    }
  });

  /** The road-side faces of our two walls: which side they are on (1: median, left of us), and where. */
  const WALLS = [{ name: 'median', side: 1, at: -0.3 }, { name: 'rail', side: -1, at: -(ROAD.outerEdge + 0.2) }] as const;
  const deep = (w: (typeof WALLS)[number]): number => { const r = reach(); return w.side > 0 ? r.most - w.at : w.at - r.least; };

  probe('rub', () => {
    say('Along a wall: 3 s full steering into it with the speed held, then full steering away until 0.5 m free. lost: speed after the 3 s. step: largest change in one step after the first 0.2 s of touching. knocks: steps with more than 0.5 m/s then.');
    for (const [car, tune] of [...CAR_IDS.map((c) => [c, 'own'] as const), ['m8', 'blind'] as const]) for (const w of WALLS) for (const kmh of [50, 100, 130, 180]) for (const from of [straight(2300), 2930]) {
      const v = kmh / 3.6, s = SHAPES[car], ch = new Changes();
      if (tune === 'blind' && kmh > 130) continue;
      fresh(60, car, tune); clearRoad(from + 150); put(from, w.at - w.side * (s.width / 2 + 0.6), 0, v); ch.start();
      let touched = -1, worst = 0, knocks = 0, hard = 0, crash = false, high = 0, most = -9, yaw = 0, turns = 0, sign = 0, spin = 0, free = -1, sink = 0;
      for (let i = 0; i < 180; i++) {
        sim.step({ ...hold(v, 0), steer: w.side }); ch.push();
        const d = deep(w); most = Math.max(most, d);
        if (touched < 0 && d > -0.02) touched = i;
        if (touched >= 0 && i > touched + 12) { worst = Math.max(worst, ch.step); if (ch.step > 0.5) knocks++; const y = sim.snapshot.angularVelocity.y; if (Math.abs(y) > 0.15 && Math.sign(y) !== sign) { sign = Math.sign(y); turns++; } }
        if (sim.snapshot.hardHit > 0) hard++; if (sim.snapshot.crash) crash = true;
        high = Math.max(high, heightNow()); sink = Math.min(sink, heightNow()); yaw = Math.max(yaw, Math.abs(yawNow())); spin = Math.max(spin, Math.abs(sim.snapshot.angularVelocity.y));
      }
      const lost = v - flat();
      for (let i = 0; i < 240 && free < 0; i++) { sim.step({ ...hold(v, 0), steer: -w.side }); if (deep(w) < -0.5) free = i / 60; if (sim.snapshot.crash) crash = true; }
      say(`rub ${car}${tune === 'blind' ? '(blind)' : ''} ${w.name} ${kmh} z${from}: lost ${f(lost)} dv ${f(ch.most)} step ${f(worst, 2)} knocks ${knocks} hard ${hard}${crash ? ' CRASH' : ''} deep ${f(most, 2)} up ${f(high, 2)}/${f(sink, 2)} yaw ${f((yaw * 180) / Math.PI, 0)} spin ${f(spin)} turns ${turns} free after ${f(free, 2)} s`);
    }
  });

  probe('angle', () => {
    say('Into a wall at an angle, coasting, 2.5 s. Per angle: dv (C: crash, h: hard hit), highest / speed left / deepest, r: rolled over at the end, ray: shortest spring while touching.');
    for (const car of CAR_IDS) for (const w of WALLS) for (const kmh of [50, 80, 110, 130, 160, 200]) {
      const row: string[] = [];
      for (const deg of [3, 6, 10, 15, 20, 30, 45, 60]) {
        const v = kmh / 3.6, a = (deg * Math.PI) / 180, s = SHAPES[car], z = straight(3300), ch = new Changes();
        fresh(60, car); clearRoad(z + 100);
        put(z, w.at - w.side * ((s.width * Math.cos(a) + s.length * Math.sin(a)) / 2 + 0.8), w.side * a, v); ch.start();
        let crash = false, hard = false, high = 0, most = -9, up = 1, short = 1, spin = 0;
        for (let i = 0; i < 150; i++) {
          sim.step(coast); ch.push();
          const d = deep(w); most = Math.max(most, d);
          if (d > -0.05) for (let k = 0; k < 4; k++) if (sim.car.vehicle.wheelIsInContact(k)) short = Math.min(short, sim.car.vehicle.wheelSuspensionLength(k) ?? 1);
          if (sim.snapshot.crash) crash = true; if (sim.snapshot.hardHit > 0) hard = true;
          high = Math.max(high, heightNow()); up = Math.min(up, upNow()); spin = Math.max(spin, Math.abs(sim.snapshot.angularVelocity.y));
        }
        row.push(`${deg}: ${f(ch.most)}${crash ? 'C' : hard ? 'h' : ''} ${f(high, 2)}/${f(flat(), 0)}/${f(most, 2)}${upNow() < 0.6 ? ' r' : ''} ray ${f(short, 2)} w${f(spin, 0)}`);
      }
      say(`angle ${car} ${w.name} ${kmh}: ${row.join(' | ')}`);
    }
  });

  probe('wild', () => {
    say('Into the walls anyhow (speed 8 to 60 m/s, angle up to 70 deg, nose up to 120 deg off, spin up to 3 rad/s), 5 s. Counted when no crash was called.');
    let u = 12345;
    const rnd = (): number => { u = (Math.imul(u, 1103515245) + 12345) >>> 0; return (u >>> 8) / 16777216; };
    for (const car of ['swift', 'scorpio', 'm8'] as const) {
      let crashes = 0, over = 0, stuck = 0, high = 0, outside = 0, bad = 0; const some: string[] = [];
      for (let k = 0; k < 300; k++) {
        const w = WALLS[k % 2], v = 8 + 52 * rnd(), a = (5 + 65 * rnd()) / 57.3, slip = ((rnd() * 2 - 1) * 120) / 57.3, spin = (rnd() * 2 - 1) * 3, z = straight(2300 + 400 * (k % 9));
        fresh(60, car); clearRoad(z + 100); put(z, w.at - w.side * 3.6, w.side * a, v, slip, spin);
        let crash = false, most = 0;
        for (let i = 0; i < 300; i++) { sim.step(coast); if (sim.snapshot.crash) crash = true; if (!crash) most = Math.max(most, heightNow()); }
        const c = sim.snapshot.carCurr, off = sim.road.offsetAt(c.x, sim.worldZ());
        if (![c.x, c.y, c.z, c.qw, flat()].every(Number.isFinite)) bad++;
        if (off > -0.2 || off < -(ROAD.outerEdge + 0.3)) { outside++; some.push(`outside: ${w.name} ${f(v * 3.6, 0)} km/h ${f(a * 57.3, 0)} deg nose ${f(slip * 57.3, 0)} spin ${f(spin)} crash ${crash} at ${f(off)} m, up ${f(upNow(), 2)}`); }
        if (crash) { crashes++; continue; }
        high = Math.max(high, most);
        if (upNow() < 0.6) { over++; some.push(`over: ${w.name} ${f(v * 3.6, 0)} km/h ${f(a * 57.3, 0)} deg nose ${f(slip * 57.3, 0)} spin ${f(spin)} up ${f(upNow(), 2)} speed ${f(flat())}`); }
        // Can it drive away?
        const z1 = sim.worldZ(); for (let i = 0; i < 240; i++) sim.step(hold(12, -6)); if (Math.abs(sim.worldZ() - z1) < 5 && !sim.snapshot.crash) stuck++;
      }
      say(`wild ${car}: 300 runs, ${crashes} crashes, without one: on side or roof ${over}, cannot drive on ${stuck}, highest ${f(high, 2)}; beyond a wall at the end ${outside}, not a number ${bad}`);
      for (const l of some.slice(0, 14)) say(`  ${l}`);
    }
  });

  probe('back', () => {
    say('Back on the road after a crash as Co-pilot does it (22 m/s, lane by slot), light traffic, the driver holds 22 m/s and the lane for 14 s. Touches after it is solid.');
    for (const lane of [0, 1, 2]) for (const speed of [22, LANES.find((l) => l.side === -1 && l.lane === lane)!.velocity]) {
      let hits = 0, crashes = 0, runs = 0, soon = 0, hard = 0; const when: string[] = [];
      for (let k = 0; k < 60; k++) {
        const seed = 100 + k, t = 40 + k * 3.7, z = straight(2500 + 300 * (k % 20));
        sim.restartRun(seed, 0, 'm8', undefined, 'light', 'blind'); sim.syncRunTime(t); sim.comeBack(z, ROAD.laneOffset(lane, -1), speed);
        let solid = -1, h = 0, b = false; const before = sim.traffic.hits;
        for (let i = 0; i < 14 * 60; i++) {
          sim.step(hold(speed, ROAD.laneOffset(lane, -1)));
          if (solid < 0 && !sim.snapshot.ghost) solid = i;
          if (h === 0 && sim.traffic.hits > before) { h = i; if (h - solid < 120) soon++; when.push(f((h - solid) / 60)); }
          if (sim.snapshot.crash) b = true; if (sim.snapshot.hardHit > 0) hard++;
        }
        runs++; if (h > 0) hits++; if (b) crashes++;
      }
      say(`back lane ${lane} at ${f(speed)} m/s: ${runs} runs, ${hits} touched (${soon} within 2 s of being solid), ${hard} hard hits, ${crashes} crashes; seconds after solid: ${when.slice(0, 16).join(' ')}`);
    }
  });
  // ------------------------------------------------------------------ second round

  /** Only touches that change the speed of the other car by `dv` m/s in a step make it a wreck (0: as it is). Walls are asked the same way, so this is for traffic only. */
  const needs = (model: number, dv: number): void => { sim.car.chassis.setContactForceEventThreshold(dv > 0 ? MODELS[model].mass * dv * 60 : 2000); };

  probe('light', () => {
    say('What if only a push that changes the speed of the other car by 1 m/s in one step makes it a wreck, and lighter ones leave it on its way (it is driven along its lane as before the touch)? Straight on and from the side, 3 s. drift: how far it was pushed from its place at most, m. most: our largest change in 0.1 s, all: ours in 3 s, yaw: ours.');
    for (const dv of [0, 1]) for (const car of ['swift', 'scorpio', 'm8'] as const) for (const model of [0, 1, 2, 5]) for (const how of ['rear', 'side'] as const) for (const c of how === 'rear' ? [0.5, 1, 2, 3, 5] : [0.5, 1, 2, 3.5]) {
      const t = 60, c0 = target(model, t, [0, 1]), s = SHAPES[car];
      fresh(t, car); clearRoad(c0.z, c0.id); needs(model, dv);
      const v = c0.velocity / sim.road.tangent(c0.z).z, a = how === 'side' ? Math.atan(c / v) : 0;
      const off = how === 'side' ? c0.offset + (s.width * Math.cos(a) + s.length * Math.sin(a) + MODELS[model].width) / 2 + 0.03 + c * 0.1 : c0.offset;
      if (how === 'rear') put(c0.z - (MODELS[model].length + s.length) / 2 - c * 0.12 - 0.01, off, 0, v + c); else put(c0.z, off, -a, v);
      const ch = new Changes(); ch.start();
      let drift = 0, yaw = 0, hard = 0, crash = false, high = 0, knocks = 0; const v0 = flat(), later: TrafficCar[] = [];
      for (let i = 0; i < 180; i++) {
        // The driver keeps the throttle and holds the wheel straight for half a second, then goes back to the own line.
        sim.step(how === 'rear' ? hold(v + c, off) : i < 30 ? { ...hold(v, off), steer: 0 } : hold(v, off + 0.3)); ch.push();
        if (ch.step > 0.5) knocks++;
        const e = sim.traffic.entries.get(c0.id);
        if (e && e.mode !== 'hit') { const n = carsInRange(SEED, sim.runTime, sim.worldZ() - 40, sim.worldZ() + 40, later, [c0.laneIndex]), x = later.slice(0, n).find((q) => q.id === c0.id); if (x) { const p = sim.road.pointAt(x.z, x.offset); drift = Math.max(drift, Math.hypot(p.x - e.curr.x, p.z - (e.curr.z + sim.physics.originZ))); } }
        yaw = Math.max(yaw, Math.abs(yawNow())); high = Math.max(high, heightNow());
        if (sim.snapshot.hardHit > 0) hard++; if (sim.snapshot.crash) crash = true;
      }
      const e = sim.traffic.entries.get(c0.id), w = e?.mode === 'hit' ? e.body.linvel() : null;
      say(`light ${dv > 0 ? 'from 1 m/s' : 'now'} ${car} ${MODELS[model].name} ${how} c${c}: ${e?.mode ?? 'gone'}${w ? ` it ${f(Math.hypot(w.x, w.z) - v)}` : ` drift ${f(drift, 2)}`} most ${f(ch.most)} all ${f(flat() - v0)} yaw ${f((yaw * 180) / Math.PI, 0)} knocks ${knocks} hard ${hard}${crash ? ' CRASH' : ''} up ${f(high, 2)}`);
    }
    sim.car.chassis.setContactForceEventThreshold(2000);
  });

  probe('press', () => {
    say('A traffic car moves over into us while the rail or the median is on our other side (light: only pushes from 1 m/s on make it a wreck). Our car holds the line beside the wall.');
    const now: TrafficCar[] = [], later: TrafficCar[] = [];
    for (const dv of [0, 1]) {
      let runs = 0, crashes = 0, hards = 0, wrecks = 0, worst = 0, high = 0, spun = 0; const seen = new Set<number>();
      for (let t = 40; t < 200 && runs < 40; t += 0.5) {
        const n = carsInRange(SEED, t, 1500, 9000, now, OUR_LANE_INDEXES);
        for (let i = 0; i < n && runs < 40; i++) {
          const c = { ...now[i] };
          if (c.blink === 0 || seen.has(c.id)) continue;
          seen.add(c.id);
          const m = carsInRange(SEED, t + 5.5, c.z + c.velocity * 5.5 - 1, c.z + c.velocity * 5.5 + 1, later, [c.laneIndex]), then = later.slice(0, m).find((x) => x.id === c.id);
          if (!then || Math.abs(then.offset - c.offset) < 2.5) continue;
          const to = then.offset, lane2 = to > -5; if (!lane2 && to > -8.5) continue; // (only moves into the lane beside the median or the slow lane)
          runs++;
          const car = CAR_IDS[runs % CAR_IDS.length], s = SHAPES[car], off = lane2 ? -0.3 - s.width / 2 - 0.15 : -(ROAD.outerEdge + 0.2) + s.width / 2 + 0.15;
          fresh(t, car); needs(c.model, dv); const line = lane2 ? off : Math.max(off, to - 1.2);
          put(c.z, line, 0, c.velocity / sim.road.tangent(c.z).z); clearRoad(c.z, c.id);
          const ch = new Changes(); ch.start(); let hard = false;
          for (let k = 0; k < 420; k++) { const at = c.z + c.velocity * k / 60; sim.step({ ...hold(0, line), throttle: sim.worldZ() < at ? 0.7 : 0 }); ch.push(); if (sim.snapshot.hardHit > 0) hard = true; high = Math.max(high, heightNow()); }
          if (sim.snapshot.crash) crashes++; else if (hard) hards++;
          if (sim.traffic.entries.get(c.id)?.mode === 'hit' || sim.traffic.removedIds.has(c.id)) wrecks++;
          worst = Math.max(worst, ch.most); if (Math.abs(yawNow()) > 0.6) spun++;
        }
      }
      say(`press ${dv > 0 ? 'from 1 m/s' : 'now'}: ${runs} runs, traffic car became a wreck ${wrecks}, hard hits ${hards}, crashes ${crashes}, spun ${spun}, largest dv ${f(worst)}, highest ${f(high, 2)}`);
    }
    sim.car.chassis.setContactForceEventThreshold(2000);
  });

  /** Along a wall with the wheel held into it, from the third second on: how it trembles. */
  function tremble(car: CarId, w: (typeof WALLS)[number], kmh: number, steer: number, change: () => void, z: number): string {
    const v = kmh / 3.6, s = SHAPES[car], ch = new Changes(); Object.assign(sim.car.assists, { abs: true, traction: true, stability: true, steering: true }); sim.car.chassis.setFriction(0.4);
    fresh(60, car); change(); clearRoad(z + 150); put(z, w.at - w.side * (s.width / 2 + 0.3), 0, v); ch.start();
    let lo = 9, hi = -9, knocks = 0, turns = 0, sign = 0, inside = -9, off = 9, sum = 0, n = 0, worst = 0;
    for (let i = 0; i < 240; i++) {
      sim.step({ ...hold(v, 0), steer: w.side * steer }); ch.push();
      if (i < 90) continue;
      const y = (yawNow() * 180) / Math.PI * w.side, r = sim.snapshot.angularVelocity.y, d = deep(w);
      lo = Math.min(lo, y); hi = Math.max(hi, y); inside = Math.max(inside, d); off = Math.min(off, d); if (ch.step > 0.5) knocks++; worst = Math.max(worst, ch.step); sum += r * r; n++;
      if (Math.abs(r) > 0.15 && Math.sign(r) !== sign) { sign = Math.sign(r); turns++; }
    }
    Object.assign(sim.car.assists, { abs: true, traction: true, stability: true, steering: true }); sim.car.chassis.setFriction(0.4);
    return `nose into it ${f(lo)}..${f(hi)} deg, turning ${f(Math.sqrt(sum / n), 2)} rad/s, back and forth ${f(turns / 2 / 2.5)} times/s, corner ${f(-inside, 3)}..${f(-off, 3)} m off, knocks ${knocks}, worst ${f(worst, 2)}`;
  }
  probe('tremble', () => {
    say('Full (or half) steering into a wall for 4 s; from 1.5 s on.');
    const z = straight(2300);
    for (const car of ['swift', 'fortuner', 'brz', 'm8'] as const) for (const w of WALLS) for (const kmh of [60, 100, 130, 180]) for (const steer of [1, 0.4]) say(`tremble ${car} ${w.name} ${kmh} steer ${steer}: ${tremble(car, w, kmh, steer, () => {}, z)}`);
    for (const w of WALLS) for (const [name, change] of [
      ['no stability', () => { sim.car.assists.stability = false; }], ['no steering help', () => { sim.car.assists.steering = false; }], ['neither', () => { sim.car.assists.stability = sim.car.assists.steering = false; }], ['slippery car', () => { sim.car.chassis.setFriction(0); }],
    ] as const) say(`tremble brz ${w.name} 130 steer 1 ${name}: ${tremble('brz', w, 130, 1, change, z)}`);
    say('Step by step (brz, rail, 130 km/h, full steering): nose deg / turning rad/s / speed toward the wall m/s / corner off the wall cm');
    const w = WALLS[1], s = SHAPES.brz, v = 130 / 3.6, row: string[] = []; fresh(60, 'brz'); clearRoad(z + 150); put(z, w.at - w.side * (s.width / 2 + 0.3), 0, v);
    for (let i = 0; i < 170; i++) { sim.step({ ...hold(v, 0), steer: w.side }); if (i < 110) continue; const g = sim.road.tangent(sim.worldZ()), u = sim.snapshot.velocity; row.push(`${f((yawNow() * 180) / Math.PI * w.side)}/${f(sim.snapshot.angularVelocity.y * w.side)}/${f((u.x * g.z - u.z * g.x) * w.side)}/${f(-deep(w) * 100, 0)}`); }
    for (let i = 0; i < row.length; i += 15) say(`  ${row.slice(i, i + 15).join('  ')}`);
  });

  probe('snag', () => {
    say('Along the walls with the wheel held into them, 4 s each at 14 places: steps with a change of 1.5 m/s or more after the first half second. along: along the road (minus: held back), across: away from the wall, at: place within the 5 m of a block, normal: along the road, of the contact that pushes hardest.');
    for (const car of ['swift', 'scorpio', 'porsche'] as const) for (const w of WALLS) for (const kmh of [100, 130, 180]) {
      let count = 0, held = 0, runs = 0, hards = 0, crashes = 0; const some: string[] = [];
      for (let k = 0; k < 14; k++) {
        const z = 2300 + 613 * k, v = kmh / 3.6, s = SHAPES[car], ch = new Changes(); runs++;
        fresh(60, car); clearRoad(z + 150); put(z, w.at - w.side * (s.width / 2 + 0.3), 0, v); ch.start();
        let old = { ...sim.snapshot.velocity };
        for (let i = 0; i < 240; i++) {
          sim.step({ ...hold(v, 0), steer: w.side }); ch.push();
          const u = sim.snapshot.velocity, g = sim.road.tangent(sim.worldZ()), dx = u.x - old.x, dz = u.z - old.z; old = { ...u };
          if (sim.snapshot.hardHit > 0) hards++;
          if (sim.snapshot.crash) { crashes++; break; }
          if (i < 30 || ch.step < 1.5) continue;
          count++; const along = dx * g.x + dz * g.z, across = -(dx * g.z - dz * g.x) * w.side; if (along < -1) held++;
          let most = 0, nn = 0;
          const others: Parameters<typeof sim.physics.world.contactPair>[1][] = []; sim.physics.world.contactPairsWith(sim.car.chassis, (other) => { others.push(other); });
          for (const other of others) sim.physics.world.contactPair(sim.car.chassis, other, (m) => { let j = 0; for (let q = 0; q < m.numContacts(); q++) j += Math.abs(m.contactImpulse(q)); if (j > most) { most = j; const nv = m.normal(); nn = nv.x * g.x + nv.z * g.z; } });
          if (some.length < 5) some.push(`z${z} step ${i}: along ${f(along)} across ${f(across)} at ${f(((sim.worldZ() % 5) + 5) % 5)} nose ${f((yawNow() * 180) / Math.PI * w.side)} bend ${f(sim.road.lateralBend(sim.worldZ()) * 1000)} normal ${f(nn, 2)}`);
        }
      }
      say(`snag ${car} ${w.name} ${kmh}: ${runs} runs, ${count} steps, held back ${held}, hard hits ${hards}, crashes ${crashes}`); for (const l of some) say(`  ${l}`);
    }
  });
});
