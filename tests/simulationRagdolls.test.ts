// P4 ragdolls in the simulation: ejection from a crash, the same launch on every client, viewers hosting
// ragdolls with no car, origin changes, the Low cap, and the physics cost of 8 ragdolls.
import { beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_PARTS } from '../src/game/body';
import { SHAPES } from '../src/vehicle/shapes';
import { ejectSeed } from '../src/game/eject';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../src/game/simulation';
import { MAX_RAGDOLLS, newPose } from '../src/game/snapshot';
import type { CrashReport } from '../src/net/protocol';
import { GROUP, groups, initPhysics, RAPIER } from '../src/physics/physics';
import { RAGDOLL_CAP_LOW, RAGDOLL_PARTS } from '../src/physics/ragdoll';
import { seatedPartPoses } from '../src/render/ragdollView';
import { carsInRange, type TrafficCar } from '../src/traffic/conveyor';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false };

function clearTraffic(sim: Simulation, z0: number): void {
  const cars: TrafficCar[] = [];
  for (let t = sim.runTime; t < sim.runTime + 12; t += 0.5) {
    const n = carsInRange(sim.trafficSeed, t, z0 - 300, z0 + 500, cars);
    for (let i = 0; i < n; i++) sim.applyClaim(cars[i].id);
  }
}

/** A run at 10 s with the car at world z, moving along lane 1. */
function movingCar(z0: number, speed: number, clear = true): Simulation {
  const sim = new Simulation(42);
  sim.restartRun(7, 0);
  sim.syncRunTime(10);
  if (clear) clearTraffic(sim, z0);
  const p = sim.road.pointAt(z0, ROAD.laneOffset(1, -1));
  const t = sim.road.tangent(z0);
  const yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0,
  });
  return sim;
}

/** Drive into a wall at 54 km/h until the crash is detected. */
function crashedSim(): Simulation {
  const sim = movingCar(2600, 15);
  const t = sim.road.tangent(2600);
  const yaw = Math.atan2(t.x, t.z);
  const c = sim.road.pointAt(2611, ROAD.laneOffset(1, -1));
  const body = sim.physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, c.y + 1, sim.physics.localZ(c.z)).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
  );
  sim.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(12, 2, 0.5).setCollisionGroups(groups(GROUP.WORLD, 0xffff)), body);
  for (let i = 0; i < 120 && !sim.snapshot.crash; i++) sim.step(coast);
  expect(sim.snapshot.crash).not.toBeNull();
  return sim;
}

/** World-coordinate state of every part of a ragdoll right now. */
function partStates(sim: Simulation, id: number) {
  return sim.ragdolls.bodies(id)!.map((b) => {
    const t = b.translation(), v = b.linvel(), w = b.angvel();
    return [t.x, t.y, t.z + sim.physics.originZ, v.x, v.y, v.z, w.x, w.y, w.z];
  });
}

const RUN_SEED = 0x1234abcd;

describe('ejection from a crash', () => {
  it('spawns one ragdoll per occupant at its seat in the car as it was just before the impact, at once and without allocating', () => {
    const sim = crashedSim();
    const crash = sim.snapshot.crash!;
    const w = sim.physics.world;
    const counts = [w.bodies.len(), w.colliders.len(), w.impulseJoints.len()];
    const t0 = performance.now();
    const ids = [...sim.ejectOccupants(crash, ejectSeed(RUN_SEED, 0, crash.runMs), [0, 1, 2, 3])];
    const ms = performance.now() - t0;
    console.log(`ejectOccupants (4 occupants): ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(50);
    expect(ids.length).toBe(4);
    expect([w.bodies.len(), w.colliders.len(), w.impulseJoints.len()]).toEqual(counts);
    const snap = sim.snapshot;
    expect(snap.ragdollCount).toBe(4);
    for (let k = 0; k < 4; k++) {
      const r = snap.ragdolls[k];
      expect(r.seat).toBe(k);
      expect(r.parts.length).toBe(RAGDOLL_PARTS.length);
      // Pelvis centre = crash pose * (seat hip + pelvis centre), physics coordinates.
      const hip = SHAPES.brz.seats[k], f = RAGDOLL_PARTS[0];
      const q = { x: crash.qx, y: crash.qy, z: crash.qz, w: crash.qw };
      const lx = hip[0] + f.x, ly = hip[1] + f.y, lz = hip[2] + f.z;
      // Rotate (lx, ly, lz) by q.
      const tx = 2 * (q.y * lz - q.z * ly), ty = 2 * (q.z * lx - q.x * lz), tz = 2 * (q.x * ly - q.y * lx);
      const wx = lx + q.w * tx + (q.y * tz - q.z * ty), wy = ly + q.w * ty + (q.z * tx - q.x * tz), wz = lz + q.w * tz + (q.x * ty - q.y * tx);
      expect(r.parts[0].x).toBeCloseTo(crash.px + wx, 4);
      expect(r.parts[0].y).toBeCloseTo(crash.py + wy, 4);
      expect(r.parts[0].z + snap.originZ).toBeCloseTo(crash.pz + wz, 3);
      expect(r.prev[0]).toEqual(r.parts[0]);
    }
    // They fly on (pre-impact speed plus the kick), interpolation poses advance.
    for (let i = 0; i < 20; i++) sim.step(coast);
    for (let k = 0; k < 4; k++) {
      const r = snap.ragdolls[k];
      expect(r.parts[0]).not.toEqual(r.prev[0]);
    }
    sim.dispose();
  });

  it("part poses use the renderer's convention: a fresh ragdoll matches seatedPartPoses (ragdollView) within millimetres", () => {
    const sim = crashedSim();
    const crash = sim.snapshot.crash!;
    const ids = [...sim.ejectOccupants(crash, 9, [0, 1, 2, 3])];
    expect(ids.length).toBe(4);
    const car = { x: crash.px, y: crash.py, z: crash.pz - sim.snapshot.originZ, qx: crash.qx, qy: crash.qy, qz: crash.qz, qw: crash.qw };
    for (let k = 0; k < 4; k++) {
      const r = sim.snapshot.ragdolls[k];
      const want = seatedPartPoses(car, r.seat, AVATAR_PARTS.map(newPose));
      for (let i = 0; i < AVATAR_PARTS.length; i++) {
        const a = r.parts[i], b = want[i];
        expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.003);
        expect(Math.abs(a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw)).toBeGreaterThan(0.99999);
      }
    }
    sim.dispose();
  });

  it('every client starts the ragdolls identically: a viewer hosting at the crash gets the same parts and velocities', () => {
    const a = crashedSim();
    const crash: CrashReport = { ...a.snapshot.crash! };
    const seed = ejectSeed(RUN_SEED, 3, a.snapshot.crash!.runMs);
    const idsA = [...a.ejectOccupants(crash, seed, [0, 2, 3])];
    // A spectator elsewhere: no car physics, hosting ragdolls around the crash.
    const b = new Simulation(42);
    b.restartRun(7, 2);
    b.hostRagdolls(crash.pz + 30);
    const idsB = [...b.ejectOccupants(crash, seed, [0, 2, 3])];
    expect(idsB.length).toBe(3);
    for (let k = 0; k < 3; k++) {
      const sa = partStates(a, idsA[k]), sb = partStates(b, idsB[k]);
      for (let i = 0; i < sa.length; i++) {
        for (let j = 0; j < 9; j++) expect(sb[i][j]).toBeCloseTo(sa[i][j], 3);
      }
    }
    a.dispose();
    b.dispose();
  });

  it('spawns nothing where there is no road collision', () => {
    const sim = movingCar(2600, 10);
    const crash: CrashReport = {
      px: 0, py: 1, pz: 50000, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
    };
    expect(sim.ejectOccupants(crash, 1, [0, 1])).toEqual([]);
    expect(sim.snapshot.ragdollCount).toBe(0);
    sim.dispose();
  });

  it('Low cap: setRagdollCap(4) keeps at most 4, the followed one survives; restartRun clears them all', () => {
    const sim = crashedSim();
    sim.setRagdollCap(RAGDOLL_CAP_LOW);
    const crash = sim.snapshot.crash!;
    const first = [...sim.ejectOccupants(crash, 1, [0, 1, 2, 3])];
    sim.setFollowedRagdoll(first[0]);
    const second = [...sim.ejectOccupants({ ...crash, pz: crash.pz + 5 }, 2, [0, 1, 2, 3])];
    expect(sim.snapshot.ragdollCount).toBe(4);
    expect(second.length).toBe(3);
    const alive = sim.snapshot.ragdolls.slice(0, 4).map((r) => r.id);
    expect(alive).toContain(first[0]);
    sim.releaseRagdoll(first[0]);
    expect(sim.snapshot.ragdollCount).toBe(3);
    sim.setRagdollCap(MAX_RAGDOLLS);
    expect(sim.ejectOccupants(crash, 3, [0, 1, 2, 3]).length).toBe(4);
    expect(sim.snapshot.ragdollCount).toBe(7);
    sim.restartRun(9, 0);
    expect(sim.snapshot.ragdollCount).toBe(0);
    sim.dispose();
  });

  it('ragdolls move with the floating origin when the car rebases', () => {
    const sim = movingCar(2950, 25);
    const crash: CrashReport = {
      ...{ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 },
      dx: 0, dy: 0, dz: 1,
    };
    const t = sim.car.body.translation(), q = sim.car.body.rotation();
    Object.assign(crash, { px: t.x, py: t.y, pz: t.z + sim.physics.originZ, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
    const [id] = sim.ejectOccupants(crash, 5, [1]);
    let last = partStates(sim, id)[0][2];
    let rebased = false;
    for (let i = 0; i < 120; i++) {
      sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
      if (sim.lastShift !== 0) rebased = true;
      if (!sim.ragdolls.bodies(id)) break;
      const z = partStates(sim, id)[0][2];
      expect(Math.abs(z - last)).toBeLessThan(1); // no 1000 m jump in world z
      last = z;
    }
    expect(rebased).toBe(true);
    sim.dispose();
  });
});

describe('viewers host ragdolls (riders and spectators run no car physics)', () => {
  it('hostRagdolls moves the origin, builds road collision there and disables the own car; stepRagdolls lands them on the road', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 1);
    for (let i = 0; i < 10; i++) sim.step(coast);
    const carWorld = sim.worldZ();
    sim.takeShift();
    sim.hostRagdolls(5200);
    expect(sim.physics.originZ).toBe(5000);
    expect(sim.snapshot.originZ).toBe(5000);
    expect(sim.takeShift()).toBe(5000); // the renderer follows like a rebase
    expect(sim.car.body.isEnabled()).toBe(false);
    expect(sim.traffic.activeCount()).toBe(0);
    expect(sim.worldZ()).toBeCloseTo(carWorld, 6);
    const p = sim.road.pointAt(5200, ROAD.laneOffset(2, -1));
    const crash: CrashReport = { px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 18, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    const ids = [...sim.ejectOccupants(crash, 77, [0, 1])];
    expect(ids.length).toBe(2);
    for (let i = 0; i < 60 * 6; i++) {
      sim.hostRagdolls(5200 + i * 0.05); // following a slow watched car
      sim.stepRagdolls();
    }
    expect(sim.snapshot.ragdollCount).toBe(2);
    for (let k = 0; k < 2; k++) {
      const pel = sim.snapshot.ragdolls[k].parts[0];
      const road = sim.road.elevation(pel.z + sim.snapshot.originZ);
      expect(pel.y - road).toBeGreaterThan(-0.1);
      expect(pel.y - road).toBeLessThan(0.6);
    }
    // Back to driving: the car is where it was, enabled, on its road.
    sim.step(coast);
    expect(sim.car.body.isEnabled()).toBe(true);
    expect(sim.worldZ()).toBeCloseTo(carWorld, 1);
    for (let i = 0; i < 30; i++) sim.step(coast);
    const road = sim.road.elevation(sim.worldZ());
    expect(Math.abs(sim.car.body.translation().y - BODY_ORIGIN_HEIGHT - road)).toBeLessThan(0.3);
    sim.dispose();
  });

  it('follows a view origin the game moved itself (shiftViewOrigin), and the car comes back after settleViewOrigin', () => {
    const sim = crashedSim();
    const crash = sim.snapshot.crash!;
    const [id] = sim.ejectOccupants(crash, 3, [0]);
    for (let i = 0; i < 30; i++) sim.step(coast);
    const carWorld = sim.worldZ();
    const ragWorld = partStates(sim, id)[0][2];
    const own = sim.physics.originZ;
    // The game moves the view origin while watching, without touching the bodies.
    sim.physics.originZ = own + 1000;
    sim.hostRagdolls(crash.pz);
    expect(Math.abs(partStates(sim, id)[0][2] - ragWorld)).toBeLessThan(0.02); // (32-bit numbers, 2.6 km out)
    expect(sim.takeShift()).toBe(0); // the game already moved its view
    sim.stepRagdolls();
    const pel = sim.snapshot.ragdolls[0].parts[0];
    expect(Math.abs(pel.z + sim.snapshot.originZ - partStates(sim, id)[0][2])).toBeLessThan(0.02);
    // A frame without a physics step after the origin moved: what is drawn has moved with it.
    const shown = () => sim.snapshot.ragdolls[0].parts[0].z + sim.snapshot.originZ, was = shown(), at = sim.physics.originZ;
    sim.hostRagdolls(at + 1000 + 5); expect(sim.physics.originZ).toBe(at + 1000); expect(Math.abs(shown() - was)).toBeLessThan(0.05);
    sim.hostRagdolls(crash.pz); expect(Math.abs(shown() - was)).toBeLessThan(0.05); sim.takeShift();
    // settleViewOrigin puts the old origin back; the next step moves the bodies back with it.
    sim.physics.originZ = own;
    sim.step(coast);
    expect(sim.worldZ()).toBeCloseTo(carWorld, 1);
    expect(partStates(sim, id)[0][2]).toBeCloseTo(ragWorld, 0);
    sim.dispose();
  });
});

describe('physics cost of 8 ragdolls (plan P4 exit: p99 <= 8 ms on the floor laptop)', () => {
  const stats = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const at = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { median: at(0.5), p99: at(0.99), max: s[s.length - 1] };
  };
  const fmt = (o: { median: number; p99: number; max: number }) => `median ${o.median.toFixed(3)} ms, p99 ${o.p99.toFixed(3)} ms, max ${o.max.toFixed(3)} ms`;

  it('measures sim.step with and without 8 active ragdolls, and the ragdoll-only step', () => {
    const STEPS = 600;
    const drive = (sim: Simulation) => {
      const times: number[] = [];
      for (let i = 0; i < STEPS; i++) {
        sim.step({ throttle: 0.6, brake: 0, steer: 0, handbrake: false });
        times.push(sim.lastStepMs);
      }
      return times;
    };
    // Warm up the JIT and wasm once.
    const warm = movingCar(2600, 25, false);
    drive(warm);
    warm.dispose();

    const base = movingCar(2600, 25, false);
    const baseTimes = drive(base);
    base.dispose();

    const sim = movingCar(2600, 25, false);
    const t = sim.car.body.translation(), q = sim.car.body.rotation(), v = sim.car.body.linvel();
    const crash: CrashReport = {
      px: t.x, py: t.y, pz: t.z + sim.physics.originZ, qx: q.x, qy: q.y, qz: q.z, qw: q.w,
      vx: v.x, vy: v.y, vz: v.z, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
    };
    expect(sim.ejectOccupants(crash, 11, [0, 1, 2, 3]).length).toBe(4);
    expect(sim.ejectOccupants({ ...crash, px: crash.px - 3.5, pz: crash.pz + 8 }, 12, [0, 1, 2, 3]).length).toBe(4);
    expect(sim.snapshot.ragdollCount).toBe(8);
    const ragTimes = drive(sim);
    const alive = sim.snapshot.ragdollCount;

    // Ragdolls only (a viewer): 8 fresh ones flung at 25 m/s, stepped for 10 s.
    const viewer = new Simulation(42);
    viewer.restartRun(7, 0);
    const th = performance.now();
    viewer.hostRagdolls(2600); // a lane point here is at z 2599.9, in the chunk behind: built too
    console.log(`first hostRagdolls (builds the collision window): ${(performance.now() - th).toFixed(2)} ms`);
    const p = viewer.road.pointAt(2600, ROAD.laneOffset(1, -1));
    const vc: CrashReport = { px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    viewer.ejectOccupants(vc, 21, [0, 1, 2, 3]);
    viewer.ejectOccupants({ ...vc, px: vc.px + 3.5 }, 22, [0, 1, 2, 3]);
    expect(viewer.snapshot.ragdollCount).toBe(8);
    const onlyTimes: number[] = [];
    let awakeAt4s = 0;
    for (let i = 0; i < STEPS; i++) {
      viewer.hostRagdolls(2600 + i * 0.4);
      viewer.stepRagdolls();
      onlyTimes.push(viewer.lastStepMs);
      if (i === 239) {
        for (let k = 0; k < viewer.snapshot.ragdollCount; k++) {
          if (!viewer.ragdolls.bodies(viewer.snapshot.ragdolls[k].id)![0].isSleeping()) awakeAt4s++;
        }
      }
    }
    console.log(`viewer: ${viewer.snapshot.ragdollCount} ragdolls after 10 s, ${awakeAt4s} awake at 4 s`);
    const b = stats(baseTimes), r = stats(ragTimes), o = stats(onlyTimes);
    // The first 4 s: all 8 flying, landing and sliding (none asleep yet).
    const r4 = stats(ragTimes.slice(0, 240)), o4 = stats(onlyTimes.slice(0, 240));
    console.log(`step, no ragdolls (10 s):              ${fmt(b)}`);
    console.log(`step, 8 ragdolls (10 s, ${alive} left):       ${fmt(r)}`);
    console.log(`step, 8 ragdolls (first 4 s):          ${fmt(r4)}`);
    console.log(`ragdolls only, viewer (10 s):          ${fmt(o)}`);
    console.log(`ragdolls only, viewer (first 4 s):     ${fmt(o4)}`);
    // Loose bound for this PC: the target (p99 <= 8 ms) is for the floor laptop. Only with `npm run test:perf`
    // (nothing else running): in the full suite this shares the CPU with every other test file, so the time
    // says how busy the machine is, not how fast the code is.
    if (import.meta.env.MODE === 'perf') expect(r.p99).toBeLessThan(30);
    sim.dispose();
    viewer.dispose();
  });
});
