// A traffic car about to be hit is a dynamic body driven along its lane. It must stay where the schedule
// (what everyone sees) has it: same heading on curves, no steady lead, and a graze must not stop it dead.
import { beforeAll, describe, expect, it } from 'vitest';
import { groups, GROUP, initPhysics, PhysicsWorld, RAPIER } from '../src/physics/physics';
import { carsInRange, LANES, MODELS, type TrafficCar } from '../src/traffic/conveyor';
import { TrafficPhysics } from '../src/traffic/trafficPhysics';
import { CHUNK, createChunkBuffers, writeChunk } from '../src/world/chunkGeometry';
import { ChunkCollider } from '../src/world/chunkPhysics';
import { Road } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const DT = 1 / 60;
const HALF = 2.2;

function world(roadSeed: number, zMax: number) {
  const road = new Road(roadSeed);
  const physics = new PhysicsWorld();
  for (let z0 = 0; z0 <= zMax; z0 += CHUNK.length) {
    const buf = createChunkBuffers();
    writeChunk(road, z0, buf);
    new ChunkCollider(physics).rebuild(buf, z0);
  }
  const chassis = physics.world.createCollider(
    RAPIER.ColliderDesc.ball(0.1).setCollisionGroups(groups(GROUP.CAR, 0)), physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -500, 0)));
  return { road, physics, chassis, traffic: new TrafficPhysics(physics, road) };
}

describe('promoted traffic follows the schedule', () => {
  it('keeps the heading and position of its picture through curves while a player tailgates it', () => {
    const { road, physics, chassis, traffic } = world(20261211, 1500);
    const seed = 11;
    const cars: TrafficCar[] = [];
    let t = 12;
    const n = carsInRange(seed, t, 200, 800, cars, [0]);
    expect(n).toBeGreaterThan(0);
    const { id, slot } = cars[0];
    const lane = LANES[0];
    let worstYaw = 0, worstLead = 0, promotedSteps = 0, leadSum = 0;
    for (let i = 0; i < 60 * 25; i++) {
      const z = slot * lane.spacing + lane.velocity * t;
      const tan = road.tangent(z);
      const p = road.pointAt(z - 12, lane.offset);
      const v = { x: tan.x * (lane.velocity + 4), y: 0, z: tan.z * (lane.velocity + 4) }; // closing at 4 m/s
      t += DT;
      traffic.preStep(seed, t, DT, z - 12, p, v, HALF);
      physics.step();
      traffic.postStep(chassis);
      const e = traffic.entries.get(id)!;
      if (e.mode !== 'promoted' || i < 120) continue;
      promotedSteps++;
      const m = carsInRange(seed, t, z - 5, z + 5, cars, [0]);
      const car = cars.slice(0, m).find((c) => c.id === id)!;
      const at = road.pointAt(car.z, car.offset), dir = road.tangent(car.z);
      const yaw = Math.atan2(2 * (e.curr.qx * e.curr.qz + e.curr.qw * e.curr.qy), 1 - 2 * (e.curr.qx * e.curr.qx + e.curr.qy * e.curr.qy));
      worstYaw = Math.max(worstYaw, Math.abs(yaw - Math.atan2(dir.x, dir.z)));
      const lead = (e.curr.x - at.x) * dir.x + (e.curr.z - at.z) * dir.z;
      leadSum += lead;
      worstLead = Math.max(worstLead, Math.abs(lead));
    }
    expect(promotedSteps).toBeGreaterThan(1000);
    expect((worstYaw * 180) / Math.PI).toBeLessThan(0.5);
    expect(Math.abs(leadSum / promotedSteps)).toBeLessThan(0.05);
    expect(worstLead).toBeLessThan(0.15);
  });

  it('a scheduled car hit without warning keeps its speed (it does not stop dead)', () => {
    const { road, physics, chassis: _unused, traffic } = world(7, 1300);
    void _unused;
    const seed = 3;
    const cars: TrafficCar[] = [];
    let t = 12;
    const n = carsInRange(seed, t, 200, 1100, cars, [1]);
    expect(n).toBeGreaterThan(0);
    const target = { ...cars[0] };
    const spec = MODELS[target.model];
    // A body as heavy as a car that runs into its side. (A light brush would leave it on its way: trafficTouch.test.ts.)
    const lane = LANES[1];
    const p0 = road.pointAt(target.z, target.offset - spec.width / 2 - 0.25);
    const tan = road.tangent(target.z);
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p0.x, p0.y + 1, p0.z).setGravityScale(0)
      .setLinvel(tan.x * lane.velocity + tan.z * 4, 0, tan.z * lane.velocity - tan.x * 4));
    const chassis = physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.2, 0.3, 1).setDensity(3000)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(1)
      .setCollisionGroups(groups(GROUP.CAR, GROUP.TRAFFIC)), body);
    let after = Number.NaN;
    for (let i = 0; i < 60 && Number.isNaN(after); i++) {
      t += DT;
      // `promote = false`: the case of a kinematic car hit before the promotion rule saw it coming.
      traffic.preStep(seed, t, DT, target.z, body.translation(), body.linvel(), HALF, false);
      physics.step();
      traffic.postStep(chassis);
      if (traffic.newHitCount > 0) after = Math.hypot(traffic.newHits[0].state.vx, traffic.newHits[0].state.vz);
    }
    expect(after).toBeGreaterThan(lane.velocity * 0.8);
  });
});
