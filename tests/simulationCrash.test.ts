// P4 exit probes (plan section 7 P4, calibration in 5.5): a wall at 29 km/h does not eject, at 54 km/h it
// does, a 15 degree scrape at 108 km/h does not, a 15 cm curb does nothing. Walls and curbs are static
// colliders built in the test, on the real road, far from the origin (so frame mistakes show).
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../src/game/simulation';
import { CRASH_DETECT_GRACE_MS, isCrashReport } from '../src/net/protocol';
import { GROUP, groups, initPhysics, RAPIER } from '../src/physics/physics';
import { carsInRange, type TrafficCar } from '../src/traffic/conveyor';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../src/vehicle/cars';
import { CRASH_DV, HARD_HIT_DV } from '../src/vehicle/crashDetector';
import { halfLength } from '../src/vehicle/shapes';
import { Road, ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const KMH = 1 / 3.6;
/** The car the probes below drive (P6: the same rules for all of them). */
let which: CarId = DEFAULT_CAR;
/** From the middle of its body to its front bumper. */
const nose = (): number => halfLength(which);
const forEveryCar = (tests: () => void): void => {
  describe.each(CAR_IDS)('%s', (id) => {
    beforeEach(() => { which = id; });
    afterEach(() => { which = DEFAULT_CAR; });
    tests();
  });
};

interface Probe {
  crashed: boolean;
  maxHardHit: number;
  /** Largest horizontal velocity change over 6 steps while the chassis touched the obstacle (as the detector measures it). */
  maxDv: number;
  touched: boolean;
  /** World z of the car at the end. */
  endZ: number;
  sim: Simulation;
}

/**
 * Take every scheduled car near z0 for the next seconds out of this client's schedule (as if someone
 * else had claimed them), so a slow probe car is not rear-ended by traffic that never brakes.
 */
function clearTraffic(sim: Simulation, z0: number): void {
  const cars: TrafficCar[] = [];
  for (let t = sim.runTime; t < sim.runTime + 8; t += 0.5) {
    const n = carsInRange(sim.trafficSeed, t, z0 - 300, z0 + 400, cars);
    for (let i = 0; i < n; i++) sim.applyClaim(cars[i].id);
  }
}

/** A simulation in run time 10 s (past the grace) with the car at world z `z0`, moving at `speed` along lane `lane`, no traffic near. */
function movingCar(z0: number, speed: number, lane: number, seed = 7): { sim: Simulation; yaw: number } {
  const sim = new Simulation(42);
  sim.restartRun(seed, 0, which);
  sim.syncRunTime(10);
  clearTraffic(sim, z0);
  const p = sim.road.pointAt(z0, ROAD.laneOffset(lane, -1));
  const t = sim.road.tangent(z0);
  const yaw = Math.atan2(t.x, t.z);
  sim.restoreCar({
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0,
  });
  return { sim, yaw };
}

/** A fixed box collider in the road's world group (world coordinates; yaw about +Y). */
function staticBox(sim: Simulation, x: number, y: number, zWorld: number, yaw: number, hx: number, hy: number, hz: number): RAPIER.Collider {
  const body = sim.physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(x, y, sim.physics.localZ(zWorld))
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
  );
  return sim.physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz).setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
    body,
  );
}

/** Step until `seconds` pass after the first contact with `obstacle` (or `limit` seconds in all), recording what the detector reported. */
function run(sim: Simulation, obstacle: RAPIER.Collider, seconds: number, limit = 6): Probe {
  const hv: [number, number][] = [];
  let crashed = false, maxHardHit = 0, maxDv = 0, touched = false, after = 0;
  for (let i = 0; i < 60 * limit && (!touched || after < 60 * seconds); i++) {
    sim.step(coast);
    let contact = false;
    sim.physics.world.contactPair(sim.car.chassis, obstacle, (m) => { if (m.numContacts() > 0) contact = true; });
    if (contact) touched = true;
    if (touched) after++;
    const v = sim.snapshot.velocity;
    hv.push([v.x, v.z]);
    if (touched && hv.length > 6) {
      const a = hv[hv.length - 1], b = hv[hv.length - 7];
      maxDv = Math.max(maxDv, Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    if (sim.snapshot.crash) crashed = true;
    maxHardHit = Math.max(maxHardHit, sim.snapshot.hardHit);
  }
  return { crashed, maxHardHit, maxDv, touched, endZ: sim.worldZ(), sim };
}

/** A 2 m tall wall across the road, its face `gap` metres ahead of the bumper. */
function wallProbe(speedKmh: number, gap = 6): Probe & { wallZ: number } {
  const z0 = 2600;
  const { sim, yaw } = movingCar(z0, speedKmh * KMH, 1);
  const zw = z0 + nose() + gap + 0.5;
  const c = sim.road.pointAt(zw, ROAD.laneOffset(1, -1));
  const wall = staticBox(sim, c.x, c.y + 1, c.z, yaw, 12, 2, 0.5);
  const r = run(sim, wall, 1);
  expect(sim.traffic.hits).toBe(0); // the probe hit the wall, not traffic
  return { ...r, wallZ: zw };
}

describe('crash probes (plan P4 exit check)', () => forEveryCar(() => {
  it('29 km/h into a wall: a hard hit, no ejection', () => {
    const r = wallProbe(29);
    console.log(`wall 29 km/h: dv ${r.maxDv.toFixed(2)} m/s, hardHit ${r.maxHardHit.toFixed(2)}, crash ${r.crashed}`);
    expect(r.touched).toBe(true);
    expect(r.crashed).toBe(false);
    expect(r.maxHardHit).toBeGreaterThanOrEqual(HARD_HIT_DV);
    expect(r.maxHardHit).toBeLessThan(CRASH_DV);
    r.sim.dispose();
  });

  it('54 km/h into a wall: a hard crash with the state just before the impact', () => {
    const r = wallProbe(54);
    const crash = r.sim.snapshot.crash!;
    console.log(`wall 54 km/h: dv ${r.maxDv.toFixed(2)} m/s, crash ${r.crashed}`);
    expect(r.crashed).toBe(true);
    expect(isCrashReport(crash)).toBe(true);
    // Pre-impact: moving at about 54 km/h toward the wall, the car still short of it.
    expect(Math.hypot(crash.vx, crash.vz)).toBeGreaterThan(54 * KMH - 1);
    expect(crash.pz + nose()).toBeLessThan(r.wallZ - 0.5 + 0.3);
    expect(crash.pz).toBeGreaterThan(2600);
    // Impact direction: forward, toward the wall.
    const fwd = r.sim.road.tangent(crash.pz);
    expect(crash.dx * fwd.x + crash.dz * fwd.z).toBeGreaterThan(0.9);
    expect(Number.isInteger(crash.runMs)).toBe(true);
    expect(crash.runMs).toBeGreaterThan(10000);
    r.sim.dispose();
  });

  it('a 15 degree scrape along a barrier at 108 km/h: no ejection', () => {
    const z0 = 3300;
    const { sim, yaw } = movingCar(z0, 108 * KMH, 2);
    // A 50 m barrier at 15 degrees to the car's path, coming in from the left and crossing it 12 m ahead.
    const a = (15 * Math.PI) / 180;
    const wy = yaw - a;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const start = sim.road.pointAt(z0, ROAD.laneOffset(2, -1));
    const cx = start.x + fx * 12, cz = start.z + fz * 12;
    const barrier = staticBox(sim, cx, start.y + 1, cz, wy, 0.25, 2, 25);
    const r = run(sim, barrier, 1);
    console.log(`scrape 15 deg at 108 km/h: dv ${r.maxDv.toFixed(2)} m/s, hardHit ${r.maxHardHit.toFixed(2)}, crash ${r.crashed}`);
    expect(r.touched).toBe(true);
    expect(r.maxDv).toBeGreaterThan(1); // it really scraped
    expect(r.crashed).toBe(false);
    expect(sim.traffic.hits).toBe(0);
    sim.dispose();
  });

  it('a 15 cm curb across the road does nothing at 29, 54 or 108 km/h', () => {
    for (const kmh of [29, 54, 108]) {
      const z0 = 1700; // (level road: at 29 km/h a car that rolls stops on a climb)
      const { sim, yaw } = movingCar(z0, kmh * KMH, 1);
      const zc = z0 + 10;
      const c = sim.road.pointAt(zc, ROAD.laneOffset(1, -1));
      // 0.4 m tall box sunk 0.25 m into the road: 0.15 m shows.
      const curb = staticBox(sim, c.x, c.y + 0.15 - 0.2, c.z, yaw, 12, 0.2, 0.3);
      let crashed = false, hardHit = 0;
      for (let i = 0; i < 60 * 3; i++) {
        sim.step(coast);
        if (sim.snapshot.crash) crashed = true;
        hardHit = Math.max(hardHit, sim.snapshot.hardHit);
      }
      console.log(`curb at ${kmh} km/h: crash ${crashed}, hardHit ${hardHit}, end z ${sim.worldZ().toFixed(1)}`);
      expect(sim.worldZ()).toBeGreaterThan(zc + 3); // drove over it
      expect(crashed).toBe(false);
      expect(hardHit).toBe(0);
      void curb;
      sim.dispose();
    }
  });

  it('hard braking from 180 km/h and a handbrake turn, all aids off, are no crash and no hard hit', () => {
    const { sim } = movingCar(placeWhere(0, 2600), 180 * KMH, 1);
    Object.assign(sim.car.assists, { abs: false, traction: false, stability: false, steering: false });
    let hardHit = 0;
    const drive = (seconds: number, input: typeof coast) => { for (let i = 0; i < 60 * seconds; i++) { sim.step(input); hardHit = Math.max(hardHit, sim.snapshot.hardHit); } };
    drive(3, { ...coast, brake: 1 });
    sim.dispose();
    const turn = movingCar(placeWhere(0, 2600), 60 * KMH, 0).sim; // (from the outer lane: it comes 4 m closer to the median)
    Object.assign(turn.car.assists, { abs: false, traction: false, stability: false, steering: false });
    let slid = 0;
    for (let i = 0; i < 90; i++) {
      turn.step({ ...coast, handbrake: true, steer: i < 30 ? 1 : 0 });
      hardHit = Math.max(hardHit, turn.snapshot.hardHit);
      const v = turn.snapshot.velocity, q = turn.snapshot.carCurr;
      slid = Math.max(slid, Math.abs(v.x * (1 - 2 * (q.qy * q.qy + q.qz * q.qz)) + v.z * 2 * (q.qx * q.qz - q.qw * q.qy)));
    }
    expect(slid).toBeGreaterThan(4); // (it really went sideways)
    expect(hardHit).toBe(0);
    expect([sim.snapshot.crash, turn.snapshot.crash]).toEqual([null, null]);
    turn.dispose();
  });
}));

/** The road's own barriers on our carriageway: the median and our guardrail. */
type Barrier = 'median' | 'guardrail';
/** Turning toward the barrier: left (+yaw) for the median, right for the guardrail. */
const TOWARD: Record<Barrier, number> = { median: 1, guardrail: -1 };

/**
 * The car at world z0 on our carriageway, its nearest corner 1 m from the barrier, turned `deg` toward
 * it, at `kmh`; run for 2.5 s coasting. Measures the detector's view (crash, hard hits), the largest
 * horizontal velocity change over 6 steps (any cause), and how close the car body got to the barrier line.
 */
function barrierProbe(barrier: Barrier, deg: number, kmh: number, z0: number, seconds = 2.5) {
  const sim = new Simulation(42);
  sim.restartRun(7, 0, which);
  sim.syncRunTime(10);
  clearTraffic(sim, z0);
  // Barrier line: the median's face at -0.3 m, the guardrail at -(outer edge + 0.2 m); the road is
  // to the right of the median's face and to the left of the guardrail.
  const line = barrier === 'median' ? -0.3 : -(ROAD.outerEdge + 0.2);
  const a = (deg * Math.PI) / 180;
  const reach = 0.9 * Math.cos(a) + nose() * Math.sin(a);
  const p = sim.road.pointAt(z0, line - TOWARD[barrier] * (reach + 1));
  const t = sim.road.tangent(z0);
  const yaw = Math.atan2(t.x, t.z) + TOWARD[barrier] * a;
  const v = kmh * KMH;
  sim.restoreCar({
    px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx: Math.sin(yaw) * v, vy: 0, vz: Math.cos(yaw) * v, wx: 0, wy: 0, wz: 0,
  });
  const hv: [number, number][] = [];
  let crashed = false, maxHardHit = 0, maxDv = 0, closest = Infinity;
  for (let i = 0; i < 60 * seconds; i++) {
    sim.step(coast);
    const vel = sim.snapshot.velocity;
    hv.push([vel.x, vel.z]);
    if (hv.length > 6) {
      const a = hv[hv.length - 1], b = hv[hv.length - 7];
      maxDv = Math.max(maxDv, Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    if (sim.snapshot.crash) crashed = true;
    maxHardHit = Math.max(maxHardHit, sim.snapshot.hardHit);
    // Signed lateral offset of the car body from the median centre (left = +).
    const lat = sim.road.offsetAt(sim.car.currPos.x, sim.worldZ());
    closest = Math.min(closest, Math.abs(lat - line));
  }
  const traffic = sim.traffic.hits;
  sim.dispose();
  return { crashed, maxHardHit, maxDv, closest, traffic };
}

/** Places on the road of these tests: straight for a while from about `from` on (`bend` 0), or a tight bend to one side (1 left, -1 right). */
function placeWhere(bend: number, from: number): number {
  const road = new Road(42);
  for (let z = from; ; z += 5) {
    let fits = true;
    for (let d = 0; d <= 80; d += 10) { const k = road.lateralBend(z + d); if (bend === 0 ? Math.abs(k) > 0.0007 : k * bend < 0.0017) fits = false; }
    if (fits) return z;
  }
}

describe("the road's own barriers (median and guardrail, part of every road chunk)", () => forEveryCar(() => {
  // Chunks are 100 m long: over several straights the contact is in the middle of one, or slides across a seam.
  const straights = [2300, 3300, 5100, 6200].map((z) => placeWhere(0, z));
  it('scrapes in the tightest bends, both ways, do not eject either, also at 180 km/h', () => {
    for (const barrier of ['median', 'guardrail'] as const) for (const bend of [1, -1]) for (const [deg, kmh] of [[3, 180], [6, 180], [10, 108], [15, 108]] as const) for (const from of [2300, 4300]) {
      const z0 = placeWhere(bend, from), r = barrierProbe(barrier, deg, kmh, z0, 1); // (a second later it has crossed the road and hits the other barrier, for real)
      expect([barrier, bend, deg, kmh, z0, r.traffic, r.crashed]).toEqual([barrier, bend, deg, kmh, z0, 0, false]);
    }
  });
  for (const barrier of ['median', 'guardrail'] as const) {
    for (const [deg, kmh] of [[15, 108], [10, 108], [3, 108], [15, 72], [15, 54]] as const) {
      it(`${barrier}: a ${deg} degree scrape at ${kmh} km/h does not eject`, () => {
        for (const z0 of straights) {
          const r = barrierProbe(barrier, deg, kmh, z0);
          console.log(`${barrier} ${deg} deg ${kmh} km/h z0 ${z0}: dv ${r.maxDv.toFixed(2)} m/s, hardHit ${r.maxHardHit.toFixed(2)}, crash ${r.crashed}, closest ${r.closest.toFixed(2)} m`);
          expect(r.traffic).toBe(0);
          expect(r.closest).toBeLessThan(1.5); // the car body (half width 0.9, turned up to 15 deg) reached it
          expect(r.maxDv).toBeGreaterThan(0.5); // and scraped it
          expect(r.crashed).toBe(false);
        }
      });
    }
    it(`${barrier}: hit square-on at 54 km/h ejects`, () => {
      for (const z0 of [2620, 3300, 5194]) {
        const r = barrierProbe(barrier, 90, 54, z0);
        console.log(`${barrier} 90 deg 54 km/h z0 ${z0}: dv ${r.maxDv.toFixed(2)} m/s, crash ${r.crashed}`);
        expect(r.crashed).toBe(true);
      }
    });
    it(`${barrier}: hit square-on at 29 km/h is a hard hit, no ejection`, () => {
      for (const z0 of [2620, 3300, 5194]) {
        const r = barrierProbe(barrier, 90, 29, z0);
        console.log(`${barrier} 90 deg 29 km/h z0 ${z0}: dv ${r.maxDv.toFixed(2)} m/s, hardHit ${r.maxHardHit.toFixed(2)}, crash ${r.crashed}`);
        expect(r.crashed).toBe(false);
        expect(r.maxHardHit).toBeGreaterThanOrEqual(HARD_HIT_DV);
      }
    });
  }
}));

describe('crash detector gating and the wreck', () => {
  it('is off during the first CRASH_DETECT_GRACE_MS of a run', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 0);
    expect(CRASH_DETECT_GRACE_MS).toBe(2000);
    sim.syncRunTime(0.5);
    const z0 = sim.worldZ();
    const p = sim.road.pointAt(z0, ROAD.laneOffset(1, -1));
    const t = sim.road.tangent(z0);
    const yaw = Math.atan2(t.x, t.z);
    sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: t.x * 20, vy: 0, vz: t.z * 20, wx: 0, wy: 0, wz: 0 });
    const c = sim.road.pointAt(z0 + 6, ROAD.laneOffset(1, -1));
    const wall = staticBox(sim, c.x, c.y + 1, c.z, yaw, 12, 2, 0.5);
    const r = run(sim, wall, 0.5, 1.2);
    expect(r.touched).toBe(true);
    expect(sim.runTime * 1000).toBeLessThan(CRASH_DETECT_GRACE_MS);
    expect(r.crashed).toBe(false);
    expect(r.maxHardHit).toBe(0);
    sim.dispose();
  });

  it('is off while the car is a ghost (after resuming from a pause)', () => {
    const { sim, yaw } = movingCar(2600, 20, 1);
    sim.setPaused(true);
    sim.setPaused(false); // ghost for RESUME_GHOST_MS, no braking (no duration)
    expect(sim.snapshot.ghost).toBe(true);
    const c = sim.road.pointAt(2600 + nose() + 4, ROAD.laneOffset(1, -1));
    const wall = staticBox(sim, c.x, c.y + 1, c.z, yaw, 12, 2, 0.5);
    const r = run(sim, wall, 0.5, 2);
    expect(r.touched).toBe(true);
    expect(sim.snapshot.ghost).toBe(true);
    expect(r.crashed).toBe(false);
    sim.dispose();
  });

  it.each(CAR_IDS)('rolling over at speed is a crash: %s', (id) => {
    which = id;
    const { sim } = movingCar(2600, 25, 1);
    which = DEFAULT_CAR;
    // Flip it onto its roof, 1.5 m up, still moving at 25 m/s.
    const t = sim.car.body.translation();
    sim.car.body.setTranslation({ x: t.x, y: t.y + 1.5, z: t.z }, true);
    sim.car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    let crashed = false;
    for (let i = 0; i < 60 && !crashed; i++) {
      sim.step(coast);
      crashed = sim.snapshot.crash !== null;
    }
    expect(crashed).toBe(true);
    expect(isCrashReport(sim.snapshot.crash)).toBe(true);
    sim.dispose();
  });

  it('after a crash the car is a wreck: controls ignored, brakes locked, still dynamic; restartRun clears it', () => {
    const r = wallProbe(54);
    const sim = r.sim;
    expect(sim.snapshot.crash).not.toBeNull();
    const crash = { ...sim.snapshot.crash! };
    for (let i = 0; i < 60 * 3; i++) sim.step({ throttle: 1, brake: 0, steer: 1, handbrake: false });
    expect(Math.abs(sim.snapshot.speed)).toBeLessThan(0.3);
    expect(sim.snapshot.throttle).toBe(0);
    expect(sim.snapshot.steer).toBeCloseTo(0, 3);
    expect(sim.car.body.bodyType()).toBe(RAPIER.RigidBodyType.Dynamic);
    expect(sim.car.locked).toBe(true);
    // The crash stays as it was (one per run).
    expect(sim.snapshot.crash).toEqual(crash);
    sim.restartRun(8, 0);
    expect(sim.snapshot.crash).toBeNull();
    expect(sim.car.locked).toBe(false);
    for (let i = 0; i < 60; i++) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    expect(sim.snapshot.speed).toBeGreaterThan(3);
    sim.dispose();
  });
});
