// Brushing the traffic and hitting it: a brush leaves the other car on its way, a hit makes it a wreck. Both count as a touch.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../src/game/simulation';
import { ClosePasses } from '../src/game/closePass';
import { initPhysics } from '../src/physics/physics';
import { carsInRange, LANES, MODELS, OUR_LANE_INDEXES, scheduledCar, type TrafficCar } from '../src/traffic/conveyor';
import type { CarId } from '../src/vehicle/cars';
import { SHAPES } from '../src/vehicle/shapes';
import { steerToward } from '../tools/driver';

const SEED = 7, AT = 60;
let sim: Simulation;
beforeAll(async () => { await initPhysics(); sim = new Simulation(42); });

const targets = new Map<number, TrafficCar>();
/** A car of this kind that keeps its lane and its speed for the next seconds, on a straight and level road. */
function target(model: number): TrafficCar {
  const cars: TrafficCar[] = [], known = targets.get(model);
  if (known) return known;
  for (let from = 2000; from < 4_000_000; from += 1000) {
    const n = carsInRange(SEED, AT, from, from + 1000, cars, OUR_LANE_INDEXES);
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      if (c.model !== model || c.laneIndex > 1 || c.blink !== 0 || Math.abs(c.offsetSpeed) > 0.1 || Math.abs(c.offset - LANES[c.laneIndex].offset) > 0.3) continue;
      let ok = true;
      for (let d = 0; d <= 200; d += 20) if (Math.abs(sim.road.lateralBend(c.z + d)) > 0.0009 || Math.abs(sim.road.elevationSlope(c.z + d)) > 0.025) ok = false;
      for (let s = 0.5; ok && s <= 6; s += 0.5) {
        const x = scheduledCar(SEED, c.id, AT + s)!;
        if (Math.abs(x.velocity - c.velocity) > 0.15 || x.blink !== 0 || Math.abs(x.offset - LANES[c.laneIndex].offset) > 0.3) ok = false;
      }
      if (ok) { targets.set(model, { ...c }); return targets.get(model)!; }
    }
  }
  throw new Error(`no ${MODELS[model].name}`);
}
/** Only that car is left on the road around it. */
function alone(car: CarId, c: TrafficCar): void {
  sim.restartRun(SEED, 0, car); sim.syncRunTime(AT);
  const near: TrafficCar[] = [];
  for (let t = AT; t < AT + 20; t += 0.5) { const n = carsInRange(sim.trafficSeed, t, c.z - 500, c.z + 1200, near, OUR_LANE_INDEXES); for (let i = 0; i < n; i++) if (near[i].id !== c.id) sim.traffic.claim(near[i].id); }
}
/** Our car at world z, `offset` from the median, moving `turn` rad to the left of the road at `speed`. */
function put(z: number, offset: number, turn: number, speed: number): void {
  const p = sim.road.pointAt(z, offset), g = sim.road.tangent(z), yaw = Math.atan2(g.x, g.z) + turn;
  sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: Math.sin(yaw) * speed, vy: sim.road.elevationSlope(z) * Math.cos(yaw) * speed, vz: Math.cos(yaw) * speed, wx: 0, wy: 0, wz: 0 });
}
function hold(speed: number, offset: number): SimInput {
  const s = sim.snapshot, c = s.carCurr, o = s.originZ, a = sim.road.pointAt(c.z + o + Math.max(14, Math.abs(s.speed) * 0.4), offset);
  return { throttle: Math.max(0, Math.min(1, (speed - s.speed) * 0.4 + 0.12)), brake: 0, handbrake: false, steer: steerToward(c.x, c.z, c.qx, c.qy, c.qz, c.qw, a.x, a.z - o, 2) };
}
/** Beside it (`side`) or behind it, coming nearer at `closing` m/s, for `seconds`. */
function meet(car: CarId, model: number, how: 'side' | 'rear', closing: number, seconds: number): { id: number; touches: number; hits: number; lost: number; mode: string } {
  const c = target(model), s = SHAPES[car], v = c.velocity / sim.road.tangent(c.z).z, a = how === 'side' ? Math.atan(closing / v) : 0;
  const off = how === 'side' ? c.offset + (s.width * Math.cos(a) + s.length * Math.sin(a) + MODELS[model].width) / 2 + 0.03 + closing * 0.1 : c.offset;
  alone(car, c);
  if (how === 'side') put(c.z, off, -a, v); else put(c.z - (MODELS[model].length + s.length) / 2 - closing * 0.12 - 0.01, off, 0, v + closing);
  let touches = 0, hits = 0; const v0 = Math.hypot(sim.snapshot.velocity.x, sim.snapshot.velocity.z);
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(how === 'rear' ? hold(v + closing, off) : i < 30 ? { ...hold(v, off), steer: 0 } : hold(v, off + 0.3));
    hits += sim.snapshot.newHitCount;
    for (let k = 0; k < sim.snapshot.touchCount; k++) if (sim.snapshot.touches[k] === c.id) touches++;
  }
  return { id: c.id, touches, hits, lost: v0 - Math.hypot(sim.snapshot.velocity.x, sim.snapshot.velocity.z), mode: sim.traffic.entries.get(c.id)?.mode ?? 'gone' };
}

describe('touching the traffic', () => {
  it('a brush from the side leaves the other car on its way, and counts as a touch', () => {
    for (const [car, model] of [['swift', 0], ['m8', 1], ['scorpio', 2]] as const) for (const closing of [0.5, 1, 2]) {
      const r = meet(car, model, 'side', closing, 3), what = `${car} ${MODELS[model].name} ${closing}`;
      expect(r.hits, what).toBe(0); expect(r.mode, what).not.toBe('hit'); expect(r.touches, what).toBeGreaterThan(0); expect(sim.snapshot.removedIds.has(r.id), what).toBe(false);
      expect(sim.snapshot.crash, what).toBeNull(); expect(r.lost, what).toBeLessThan(4);
    }
  });

  it('nudging a bus from behind does not drag us down with it', () => {
    const r = meet('m8', 5, 'rear', 0.5, 3); expect(r.hits).toBe(0); expect(r.lost).toBeLessThan(3);
  });

  it('nudging a small car from behind leaves it on its way at every small difference of speed, not by chance', () => {
    for (const [car, model] of [['swift', 0], ['swift', 1], ['fortuner', 0], ['fortuner', 1]] as const) {
      for (const closing of [0.5, 0.8, 1, 1.2, 1.4]) {
        const r = meet(car, model, 'rear', closing, 2), what = `${car} behind a ${MODELS[model].name}, ${closing} m/s faster`;
        expect(r.touches, what).toBeGreaterThan(0); expect(r.hits, what).toBe(0); expect(r.lost, what).toBeLessThan(2.5);
      }
      expect(meet(car, model, 'rear', 4, 1).hits, `${car} into a ${MODELS[model].name}`).toBe(1);
    }
  });

  it('leaning on the front corner of a car beside us stops it only once we are turned across its nose', () => {
    for (const [car, model] of [['swift', 0], ['swift', 1], ['m8', 1], ['fortuner', 2]] as const) for (const lean of [0.02, 0.05]) for (const before of [0.2, 0.5, 1]) {
      const c = target(model), v = c.velocity / sim.road.tangent(c.z).z; alone(car, c); let touches = 0, at = Number.NaN, turned = 0;
      put(c.z + MODELS[model].length / 2 + before, c.offset + (SHAPES[car].width + MODELS[model].width) / 2 + 0.03, 0, v);
      for (let i = 0; i < 180 && Number.isNaN(at); i++) {
        const h = hold(v, c.offset); sim.step({ ...h, steer: Math.max(-lean, Math.min(lean, h.steer)) }); touches += sim.snapshot.touchCount;
        const q = sim.snapshot.carCurr, g = sim.road.tangent(sim.worldZ()); turned = Math.abs(Math.atan2(2 * (q.qx * q.qz + q.qw * q.qy), 1 - 2 * (q.qx * q.qx + q.qy * q.qy)) - Math.atan2(g.x, g.z));
        if (sim.snapshot.newHitCount > 0) at = i / 60;
      }
      const what = `${car} leans on a ${MODELS[model].name}, ${before} m before its nose, steering ${lean}`;
      console.log(`${what}: ${touches} touches, hit after ${at.toFixed(2)} s, turned ${((turned * 180) / Math.PI).toFixed(1)} degrees`);
      expect(touches, what).toBeGreaterThan(0); if (!Number.isNaN(at)) expect(turned, what).toBeGreaterThan(0.1);
    }
  });

  it('who runs into us from behind brakes, and does not push us along with our brakes held down', () => {
    for (const car of ['swift', 'm8'] as const) for (const model of [1, 4, 5]) for (const closing of [0.5, 2, 6]) {
      const c = target(model), v = c.velocity / sim.road.tangent(c.z).z, what = `${car}, ${MODELS[model].name} from behind at ${closing}`;
      alone(car, c); put(c.z + (MODELS[model].length + SHAPES[car].length) / 2 + closing * 0.12 + 0.01, c.offset, 0, v - closing);
      let from = Number.NaN, hits = 0;
      for (let i = 0; i < 60 * 9; i++) {
        sim.step(Number.isNaN(from) ? hold(v - closing, c.offset) : { ...hold(0, c.offset), throttle: 0, brake: sim.snapshot.speed > 0.5 ? 1 : 0, handbrake: sim.snapshot.speed <= 0.5 });
        hits += sim.snapshot.newHitCount; if (Number.isNaN(from) && sim.snapshot.touchCount > 0) from = sim.worldZ();
      }
      console.log(`${what}: ${(sim.worldZ() - from).toFixed(0)} m to a stop, ${sim.snapshot.speed.toFixed(1)} m/s in the end, ${hits} hit`);
      expect(from, what).not.toBeNaN(); expect(hits, what).toBe(1); expect(Math.abs(sim.snapshot.speed), what).toBeLessThan(1); expect(sim.worldZ() - from, what).toBeLessThan(90);
    }
  }, 30_000);

  it('a hit from behind still makes a wreck, which stands on the road and does not vanish before our eyes', () => {
    const r = meet('fortuner', 1, 'rear', 8, 0.6); expect(r.hits).toBe(1); expect(r.touches).toBeGreaterThan(0); expect(sim.snapshot.removedIds.has(r.id)).toBe(true);
    for (let i = 0; i < 60 * 16; i++) { const slow = sim.snapshot.speed <= 1; sim.step({ throttle: 0, brake: slow ? 0 : 1, handbrake: slow, steer: 0 }); }
    const e = sim.traffic.entries.get(r.id)!; expect(e).toBeDefined(); expect(e.restSeconds).toBeGreaterThan(6);
    const over = e.curr.y - MODELS[1].height / 2 - sim.road.elevation(e.curr.z + sim.physics.originZ); expect(over).toBeGreaterThan(0.05); expect(over).toBeLessThan(0.11);
  });

  /** Drive on for `seconds` beside car `id`: how far its body was from its place in the schedule at most, m, also in height; and that the picture stands where the body is, and never jumps. */
  function beside(id: number, seconds: number, input: (i: number) => SimInput, what: string): { off: number; high: number; mode: string } {
    let off = 0, high = 0, wasX = Number.NaN, wasZ = 0;
    for (let i = 0; i < seconds * 60; i++) {
      sim.step(input(i));
      const e = sim.traffic.entries.get(id), s = sim.snapshot; if (!e || e.mode === 'hit') break;
      const c = scheduledCar(SEED, id, s.runTime)!, at = sim.road.pointAt(c.z, c.offset), x = e.curr.x - at.x, z = e.curr.z + s.originZ - at.z;
      let drawnX = 0, drawnZ = 0; // from its place in the schedule, as Game.drawTraffic has it
      for (let k = 0; k < s.drivenCount; k++) if (s.driven[k].id === id) { drawnX = s.driven[k].curr.x - at.x; drawnZ = s.driven[k].curr.z + s.originZ - at.z; }
      expect(Math.hypot(drawnX - x, drawnZ - z), `${what}, ${i / 60} s: picture and body`).toBeLessThan(0.05);
      if (!Number.isNaN(wasX)) expect(Math.hypot(drawnX - wasX, drawnZ - wasZ), `${what}, ${i / 60} s: a jump`).toBeLessThan(0.2);
      wasX = drawnX; wasZ = drawnZ; off = Math.max(off, Math.hypot(x, z)); high = Math.max(high, Math.abs(e.curr.y - at.y - MODELS[e.model].height / 2 - 0.08));
    }
    return { off, high, mode: sim.traffic.entries.get(id)?.mode ?? 'gone' };
  }

  it('whoever leans on a car sees it where they have pushed it to, and it goes back to its place without a jump', () => {
    let most = 0;
    for (const [car, model] of [['swift', 0], ['m8', 1], ['fortuner', 2], ['fortuner', 4]] as const) {
      const c = target(model), v = c.velocity / sim.road.tangent(c.z).z, off = c.offset + (SHAPES[car].width + MODELS[model].width) / 2 + 0.05, what = `${car} leans on a ${MODELS[model].name}`;
      alone(car, c); put(c.z, off, 0, v);
      const leant = beside(c.id, 4, () => { const h = hold(v, c.offset); return { ...h, steer: Math.max(-0.12, Math.min(0.12, h.steer)) }; }, what);
      const after = leant.mode === 'hit' ? leant : beside(c.id, 8, () => ({ ...hold(v - 8, off + 2.5), brake: sim.snapshot.speed > v - 8 ? 0.4 : 0 }), what);
      console.log(`${what}: ${leant.off.toFixed(2)} m from its place, ${leant.high.toFixed(2)} m in height, then ${after.mode}`);
      most = Math.max(most, leant.off); if (leant.mode !== 'hit') { expect(after.mode, what).toBe('kinematic'); expect(leant.high, what).toBeLessThan(0.01); }
    }
    expect(most).toBeGreaterThan(0.3); // (else this shows nothing)
  });

  it('nor is a car that moves over into our lane drawn in us', () => {
    const cars: TrafficCar[] = []; let done = 0;
    for (let from = 2000; from < 400_000 && done < 5; from += 1000) for (let i = 0, n = carsInRange(SEED, AT, from, from + 1000, cars, OUR_LANE_INDEXES); i < n && done < 5; i++) {
      const c = { ...cars[i] }, over = scheduledCar(SEED, c.id, AT + 5)!.offset - c.offset;
      if (Math.abs(over) < 3 || c.blink !== 0 || Math.abs(sim.road.lateralBend(c.z + 60)) > 0.001) continue;
      const v = c.velocity / sim.road.tangent(c.z).z, mid = c.offset + Math.sign(over) * 3.6, what = `a ${MODELS[c.model].name} at ${c.z.toFixed(0)} m`;
      alone('fortuner', c); put(c.z, mid, 0, v); done++;
      const r = beside(c.id, 8, () => hold(v, mid), what);
      console.log(`${what} moves over into us: ${r.off.toFixed(2)} m from its place, ${r.high.toFixed(2)} m in height, then ${r.mode}`);
      expect(r.high, what).toBeLessThan(0.04);
    }
    expect(done).toBe(5);
  });

  it('a car that is hit stands on the road from the first moment: it does not hop out of it', () => {
    for (const [car, model, closing] of [['swift', 1, 4], ['m8', 1, 5], ['fortuner', 2, 5], ['fortuner', 0, 6]] as const) {
      const c = target(model), v = c.velocity / sim.road.tangent(c.z).z, what = `${car} into a ${MODELS[model].name} at ${closing} m/s`;
      alone(car, c); put(c.z - (MODELS[model].length + SHAPES[car].length) / 2 - closing * 0.6, c.offset, 0, v + closing);
      let hit = -1, at = Number.NaN, up = -9, low = 9;
      for (let i = 0; i < 150 && (hit < 0 || i < hit + 40); i++) {
        sim.step(hold(v + closing, c.offset));
        const e = sim.traffic.entries.get(c.id)!, z = e.curr.z + sim.physics.originZ, over = e.curr.y - sim.road.elevation(z) - MODELS[model].height / 2 - 0.08;
        if (hit < 0 && e.mode === 'hit') { hit = i; at = over; }
        if (hit >= 0) { up = Math.max(up, over); low = Math.min(low, over); }
      }
      console.log(`${what}: ${(at * 100).toFixed(1)} cm over its place when it is hit, then from ${(low * 100).toFixed(1)} to ${(up * 100).toFixed(1)} cm`);
      expect(hit, what).toBeGreaterThan(0); expect(Math.abs(at), what).toBeLessThan(0.01); expect(up, what).toBeLessThan(0.04);
    }
  });

  it('driving past a car one has touched is no close pass', () => {
    const run = (touch: boolean): boolean => {
      const p = new ClosePasses(); let got = false;
      for (let i = 0; i < 60; i++) { p.begin(i / 60, i, 0, 2.2, 0.9, 30); if (i === 20 && touch) p.touch(5); got = p.car(5, 20, 1.95, 20, 4.4, 1.8) || got; }
      return got;
    };
    expect(run(false)).toBe(true); expect(run(true)).toBe(false);
  });

  it('after a jump of the clock we find who stands in us also where the road runs at an angle', () => {
    const cars: TrafficCar[] = []; let done = 0;
    for (let from = 2000; from < 200_000 && done < 6; from += 1000) for (let i = 0, n = carsInRange(SEED, AT, from, from + 1000, cars, [0]); i < n && done < 6; i++) {
      const c = { ...cars[i] }; if (Math.abs(sim.road.lateralSlope(c.z)) < 0.22) continue;
      for (const side of [-1, 1]) {
        for (const apart of [3, -1.4]) {
          alone('swift', c); put(c.z + side * ((MODELS[c.model].length + SHAPES.swift.length) / 2 + apart), c.offset, 0, c.velocity);
          sim.syncRunTime(AT + 3); sim.syncRunTime(AT); expect(sim.snapshot.ghost, `${MODELS[c.model].name} at ${c.z.toFixed(0)}, ${side * apart} m`).toBe(apart < 0);
        }
      }
      done++;
    }
    expect(done).toBe(6);
  });

  it('after a jump of the clock a car that stands across the road finds who is in its nose', () => {
    const c = target(1), side = c.offset + (SHAPES.swift.length + MODELS[1].width) / 2 - 0.5;
    for (const [turn, ghost] of [[Math.PI / 2, true], [0, false]] as const) {
      alone('swift', c); put(c.z, side, turn, 0); sim.syncRunTime(AT + 3); sim.syncRunTime(AT); expect(sim.snapshot.ghost, `turned ${turn}`).toBe(ghost);
    }
  });

  it('after a jump of the clock we are solid again only when nobody is in us', () => {
    const c = target(1); alone('swift', c); put(c.z, c.offset, 0, c.velocity);
    sim.syncRunTime(AT + 0.6); sim.syncRunTime(AT); expect(sim.snapshot.ghost).toBe(true); let high = 0;
    for (let i = 0; i < 90; i++) { sim.step(hold(c.velocity, c.offset)); high = Math.max(high, sim.snapshot.carCurr.y - sim.road.elevation(sim.worldZ()) - BODY_ORIGIN_HEIGHT); }
    expect(high).toBeLessThan(0.15); expect(sim.snapshot.newHitCount).toBe(0);
  });
});
