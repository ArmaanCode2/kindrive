// P4 traffic claims: the simulation reports the traffic cars its car hit (snapshot.newHits, world
// coordinates) and drops cars someone else claimed from its schedule (applyClaim).
import { beforeAll, describe, expect, it } from 'vitest';
import { COME_BACK_M, speedBack } from '../src/game/lives';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../src/game/simulation';
import { isBodyState } from '../src/net/protocol';
import { initPhysics, RAPIER } from '../src/physics/physics';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

/** Steer toward a point 15 m ahead on a lane centre. */
function laneKeep(sim: Simulation, lane: number): number {
  const z = sim.worldZ();
  const p = sim.road.pointAt(z + 15, ROAD.laneOffset(lane, -1));
  const t = sim.car.body.translation();
  const q = sim.car.body.rotation();
  const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  let d = Math.atan2(p.x - t.x, sim.physics.localZ(p.z) - t.z) - Math.atan2(fx, fz);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.max(-1, Math.min(1, d * 4));
}

/** A run with the car at world z 2300 in a lane (default the slow lane, 0) at 30 m/s, run time 10 s. */
function fastInSlowLane(lane = 0, speed = 30): Simulation {
  const sim = new Simulation(42);
  sim.restartRun(1, 0);
  sim.syncRunTime(10);
  const z0 = 2300;
  const p = sim.road.pointAt(z0, ROAD.laneOffset(lane, -1));
  const t = sim.road.tangent(z0);
  const yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0,
  });
  return sim;
}

describe('back on the road after a crash', () => {
  it('nothing of the own accident is met again: the cars hit are gone and stay off the schedule, those the wreck slid into drive on', () => {
    let after = 0;
    for (const v of [48, 55, 62]) {
      const sim = fastInSlowLane(0, v);
      for (let i = 0; i < 60 * 20 && !sim.snapshot.crash; i++) sim.step({ throttle: 1, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true });
      const crash = { ...sim.snapshot.crash! }, before = new Set(sim.snapshot.removedIds);
      expect(before.size).toBeGreaterThan(0);
      for (let i = 0; i < 3.5 * 60; i++) sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
      after += sim.snapshot.removedIds.size - before.size;
      expect([...sim.traffic.entries.values()].some((e) => e.mode === 'hit')).toBe(true);
      const speed = speedBack(Math.hypot(crash.vx, crash.vz));
      expect(speed).toBeGreaterThan(v / 2 - 1);
      sim.comeBack(crash.pz - COME_BACK_M, ROAD.laneOffset(0, -1), speed);
      expect(sim.snapshot.wreckCount).toBe(0);
      expect([...sim.snapshot.removedIds].sort()).toEqual([...before].sort());
      let hard = 0;
      for (let i = 0; i < 4 * 60; i++) { sim.step({ throttle: 0.15, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true }); hard += sim.snapshot.hardHit; }
      expect(sim.worldZ()).toBeGreaterThan(crash.pz + 30);
      expect([sim.snapshot.crash, hard]).toEqual([null, 0]);
      sim.dispose();
    }
    expect(after).toBeGreaterThanOrEqual(0);
  });
});

describe('traffic claims', () => {
  it('reports each traffic car its car hits, on the hit step, with the wreck state in world coordinates', () => {
    const sim = fastInSlowLane();
    let hitStep = -1;
    for (let i = 0; i < 60 * 20 && hitStep < 0; i++) {
      sim.step({ throttle: 1, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true });
      if (sim.snapshot.newHitCount > 0) hitStep = i;
    }
    expect(hitStep).toBeGreaterThanOrEqual(0);
    const snap = sim.snapshot;
    expect(snap.newHitCount).toBe(1);
    const hit = snap.newHits[0];
    expect(snap.removedIds.has(hit.id)).toBe(true);
    expect(isBodyState(hit.state)).toBe(true);
    const e = sim.traffic.entries.get(hit.id)!;
    expect(e.mode).toBe('hit');
    const t = e.body.translation();
    expect(hit.state.pz).toBeCloseTo(t.z + sim.physics.originZ, 3);
    expect(hit.state.px).toBeCloseTo(t.x, 3);
    expect(hit.state.pz).toBeGreaterThan(2000); // world z, not physics z
    // Pushed forward by the impact.
    expect(hit.state.vz).toBeGreaterThan(5);
    // Only on that step.
    sim.step({ throttle: 0, brake: 1, steer: 0, handbrake: false });
    expect(sim.snapshot.newHitCount).toBe(0);
    sim.dispose();
  });

  it('applyClaim drops a car with a body from the schedule and never brings it back', () => {
    const sim = new Simulation(42);
    sim.restartRun(3, 0);
    sim.syncRunTime(30); // (the first cars come by the start after sixteen seconds)
    for (let i = 0; i < 600 && sim.traffic.activeCount() === 0; i++) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    const [id] = sim.traffic.entries.keys();
    expect(id).toBeDefined();
    sim.applyClaim(id);
    expect(sim.traffic.entries.has(id)).toBe(false);
    expect(sim.snapshot.removedIds.has(id)).toBe(true);
    for (let i = 0; i < 60 * 3; i++) {
      sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
      expect(sim.traffic.entries.has(id)).toBe(false);
    }
    sim.dispose();
  });

  it('applyClaim on a car not near yet: it never spawns when the car gets there', () => {
    const run = (claim: number) => {
      const sim = fastInSlowLane(2); // lane 2 (fast lane) at 30 m/s, 2.3 km from the start's cleared zone
      if (claim >= 0) sim.applyClaim(claim);
      const firstSeen = new Map<number, number>();
      for (let i = 0; i < 60 * 14; i++) {
        sim.step({ throttle: 1, brake: 0, steer: laneKeep(sim, 2), handbrake: false, analog: true });
        for (const id of sim.traffic.entries.keys()) if (!firstSeen.has(id)) firstSeen.set(id, i);
      }
      const removed = sim.snapshot.removedIds.has(claim);
      sim.dispose();
      return { firstSeen, removed };
    };
    // Same run twice (deterministic): pick a car that only got a body after a few seconds, claim it up front.
    const dry = run(-1);
    const late = [...dry.firstSeen].find(([, step]) => step > 120);
    expect(late).toBeDefined();
    const claimed = run(late![0]);
    expect(claimed.firstSeen.has(late![0])).toBe(false);
    expect(claimed.removed).toBe(true);
  });

  it('applyClaim releases even a local wreck (someone else claimed it first)', () => {
    const sim = fastInSlowLane();
    let id = -1;
    for (let i = 0; i < 60 * 20 && id < 0; i++) {
      sim.step({ throttle: 1, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true });
      if (sim.snapshot.newHitCount > 0) id = sim.snapshot.newHits[0].id;
    }
    expect(sim.snapshot.wreckCount).toBeGreaterThan(0);
    sim.applyClaim(id);
    expect(sim.traffic.entries.has(id)).toBe(false);
    for (let i = 0; i < sim.snapshot.wreckCount; i++) expect(sim.snapshot.wrecks[i].id).not.toBe(id);
    sim.dispose();
  });
});

describe('the own accident lies ahead of the place one comes back at', () => {
  /** A crash, then its wrecks are moved to `ahead` metres in front of the place the car comes back at; `across`: a lorry over two lanes. */
  function back(kmh: number, ahead: number, across = false): Simulation {
    const sim = fastInSlowLane(0, 55);
    for (let i = 0; i < 60 * 20 && !sim.snapshot.crash; i++) sim.step({ throttle: 1, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true });
    for (let i = 0; i < 3.5 * 60; i++) sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    const z = sim.snapshot.crash!.pz - COME_BACK_M, hit = [...sim.traffic.entries.values()].filter((e) => e.mode === 'hit');
    expect(hit.length).toBeGreaterThan(0);
    const e = hit[0], at = sim.road.pointAt(z + ahead, ROAD.laneOffset(0, -1) + (across ? ROAD.laneWidth / 2 : 0)), turn = across ? Math.PI / 4 : 0;
    if (across) e.collider.setShape(new RAPIER.Cuboid(1.25, 1.5, 6));
    e.body.setTranslation({ x: at.x, y: sim.road.elevation(z + ahead) + 0.8, z: sim.physics.localZ(z + ahead) }, true);
    e.body.setRotation({ x: 0, y: Math.sin(turn), z: 0, w: Math.cos(turn) }, true);
    e.body.setLinvel({ x: 0, y: 0, z: 0 }, true); e.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    sim.comeBack(z, ROAD.laneOffset(0, -1), kmh / 3.6);
    return sim;
  }

  it.each([[82, 80, false], [82, 110, false], [120, 80, false], [120, 110, false], [82, 80, true], [120, 110, true]] as const)('at %i km/h, %i m ahead (a lorry across two lanes: %s): nothing is met', (kmh, ahead, across) => {
    const sim = back(kmh, ahead, across), from = sim.worldZ(); let hard = 0;
    expect([...sim.traffic.entries.values()].some((e) => e.mode === 'hit')).toBe(false);
    for (let i = 0; i < 8 * 60 && sim.worldZ() < from + ahead + 25; i++) { sim.step({ throttle: 0.2, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true }); hard += sim.snapshot.hardHit; }
    expect(sim.worldZ()).toBeGreaterThan(from + ahead + 20);
    expect([sim.snapshot.crash, hard]).toEqual([null, 0]);
    sim.dispose();
  });

  it('there is road behind the start for whoever comes back there with others in front of them', () => {
    for (const seed of [1, 2, 3]) {
      const sim = new Simulation(42); sim.restartRun(seed, 0); sim.syncRunTime(30); sim.comeBack(-280, ROAD.laneOffset(1, -1), 23);
      for (let i = 0; i < 5 * 60; i++) sim.step({ throttle: 0.3, brake: 0, steer: laneKeep(sim, 1), handbrake: false, analog: true });
      expect(sim.worldZ()).toBeGreaterThan(-200);
      expect(Math.abs(sim.snapshot.carCurr.y - sim.road.elevation(sim.worldZ()))).toBeLessThan(1.5);
      sim.dispose();
    }
  });

  it('the car does not get solid right behind a slower one', () => {
    let held = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = new Simulation(42); sim.restartRun(seed, 0); sim.syncRunTime(30); sim.comeBack(2300, ROAD.laneOffset(0, -1), 45);
      let was = true, steps = 0;
      for (let i = 0; i < 9 * 60; i++) {
        sim.step({ throttle: 0.4, brake: 0, steer: laneKeep(sim, 0), handbrake: false, analog: true }); steps++;
        if (was && !sim.snapshot.ghost) {
          if (steps > 3.2 * 60) held++;
          const z = sim.worldZ(), v = sim.car.body.linvel().z, t = sim.car.currPos;
          if (steps < 7.9 * 60) expect(sim.traffic.closingIn(sim.trafficSeed, sim.snapshot.runTime, sim.road.alongAt(t.x, z), sim.road.offsetAt(t.x, z), v, 2.1, 0.8, 1, 0.9), `seed ${seed}`).toBe(false);
          break;
        }
        was = sim.snapshot.ghost;
      }
      sim.dispose();
    }
    expect(held).toBeGreaterThan(0); // (somebody was in the way at least once)
  });
});
