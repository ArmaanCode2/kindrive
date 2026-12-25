import { beforeAll, describe, expect, it } from 'vitest';
import { CARS_KNOWN } from '../src/game/runEvents';
import { initPhysics, PhysicsWorld } from '../src/physics/physics';
import { LANES, scheduledCar } from '../src/traffic/conveyor';
import { TrafficPhysics } from '../src/traffic/trafficPhysics';
import { PlayerCar } from '../src/vehicle/playerCar';
import { CHUNK, createChunkBuffers, writeChunk } from '../src/world/chunkGeometry';
import { ChunkCollider } from '../src/world/chunkPhysics';
import { Road, ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const DT = 1 / 60;

function setup(roadSeed: number) {
  const road = new Road(roadSeed);
  const physics = new PhysicsWorld();
  for (let z0 = 0; z0 <= 1400; z0 += CHUNK.length) {
    const buf = createChunkBuffers();
    writeChunk(road, z0, buf);
    new ChunkCollider(physics).rebuild(buf, z0);
  }
  return { road, physics };
}

/** Steer toward a point 15 m ahead on the lane centre (a simple lane keeper for tests). */
function laneKeep(road: Road, car: PlayerCar, worldZ: number, offset: number): number {
  const p = road.pointAt(worldZ + 15, offset);
  const t = car.body.translation();
  const q = car.body.rotation();
  const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  const desired = Math.atan2(p.x - t.x, p.z - t.z);
  const heading = Math.atan2(fx, fz);
  let diff = desired - heading;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.max(-1, Math.min(1, diff * 4));
}

describe('traffic physics', () => {
  it('of the cars that have left the schedule it remembers the newest ones', () => {
    const { road, physics } = setup(77), traffic = new TrafficPhysics(physics, road);
    for (let id = 0; id < 3 * CARS_KNOWN; id++) traffic.claim(id);
    expect([traffic.removedIds.size, traffic.removedIds.has(3 * CARS_KNOWN - 1)]).toEqual([CARS_KNOWN, true]);
  });

  it('promotes every traffic car before the player rear-ends it, so hits are car-like, not wall-like', () => {
    const { road, physics } = setup(77);
    const lane0 = LANES.findIndex((l) => l.side === -1 && l.lane === 0);
    const seed = 1;
    const spawn = road.pointAt(60, ROAD.laneOffset(0, -1));
    const t0 = road.tangent(60);
    const yaw = Math.atan2(t0.x, t0.z);
    const car = new PlayerCar(physics, { x: spawn.x, y: spawn.y + 0.75, z: spawn.z }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const traffic = new TrafficPhysics(physics, road);

    let time = 0;
    const speeds: number[] = [];
    const hits: { step: number; wasPromoted: boolean }[] = [];
    for (let step = 0; step < 60 * 25 && hits.length === 0; step++) {
      const p = car.body.translation();
      const v = car.body.linvel();
      const worldZ = p.z + physics.originZ;
      traffic.preStep(seed, time + DT, DT, worldZ, p, v, 2.2);
      const before = new Map([...traffic.entries.values()].map((e) => [e.id, e.mode]));
      const steer = laneKeep(road, car, worldZ, ROAD.laneOffset(0, -1));
      car.prePhysics({ throttle: 1, brake: 0, steer, handbrake: false }, DT);
      physics.step();
      car.postPhysics();
      traffic.postStep(car.chassis);
      time += DT;
      speeds.push(car.speed);
      for (const e of traffic.entries.values()) {
        if (e.mode === 'hit' && before.get(e.id) !== 'hit') hits.push({ step, wasPromoted: before.get(e.id) === 'promoted' });
      }
    }
    // Let the crash play out for 100 ms more.
    for (let i = 0; i < 6; i++) {
      const p = car.body.translation();
      traffic.preStep(seed, time + DT, DT, p.z + physics.originZ, p, car.body.linvel(), 2.2);
      car.prePhysics({ throttle: 0, brake: 0, steer: 0, handbrake: false }, DT);
      physics.step();
      car.postPhysics();
      traffic.postStep(car.chassis);
      time += DT;
      speeds.push(car.speed);
    }

    expect(hits.length).toBeGreaterThan(0);
    const hit = hits[0];
    expect(hit.wasPromoted).toBe(true);
    expect(traffic.activeCount()).toBeLessThanOrEqual(40);
    const before = speeds[Math.max(0, hit.step - 3)];
    const closing = before - LANES[lane0].velocity;
    const after = Math.min(...speeds.slice(hit.step, hit.step + 7));
    expect(closing).toBeGreaterThan(3);
    // A wall (or a late, kinematic promotion) would take about the whole closing speed.
    expect(before - after).toBeLessThan(closing * 0.8);
    physics.dispose();
  });

  it('never brings a hit car back after its wreck despawns', () => {
    const { road, physics } = setup(77);
    const spawn = road.pointAt(60, ROAD.laneOffset(0, -1));
    const t0 = road.tangent(60);
    const yaw = Math.atan2(t0.x, t0.z);
    const car = new PlayerCar(physics, { x: spawn.x, y: spawn.y + 0.6, z: spawn.z }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const traffic = new TrafficPhysics(physics, road);
    let time = 0;
    let hitId = -1;
    for (let step = 0; step < 60 * 25 && hitId < 0; step++) {
      const p = car.body.translation();
      traffic.preStep(1, time + DT, DT, p.z + physics.originZ, p, car.body.linvel(), 2.2);
      car.prePhysics({ throttle: 1, brake: 0, steer: laneKeep(road, car, p.z, ROAD.laneOffset(0, -1)), handbrake: false }, DT);
      physics.step();
      car.postPhysics();
      traffic.postStep(car.chassis);
      time += DT;
      for (const e of traffic.entries.values()) if (e.mode === 'hit') hitId = e.id;
    }
    expect(hitId).toBeGreaterThanOrEqual(0);
    const pos = { x: 0, y: 0, z: 0 };
    const vel = { x: 0, y: 0, z: 0 };
    // Player jumps far ahead: the wreck is now well behind and despawns.
    traffic.preStep(1, time + DT, DT, 100000, pos, vel, 2.2);
    expect(traffic.entries.has(hitId)).toBe(false);
    // Later, the player is right where that slot is scheduled to be: it must not respawn.
    const later = time + 30;
    const slotZ = scheduledCar(1, hitId, later)!.z;
    traffic.preStep(1, later, DT, slotZ, pos, vel, 2.2);
    expect(traffic.entries.has(hitId)).toBe(false);
    expect(traffic.isDetached(hitId)).toBe(true);
    // A new run forgets it.
    traffic.clear();
    expect(traffic.isDetached(hitId)).toBe(false);
    physics.dispose();
  });

  it('keeps only cars near the player as bodies and releases them as the player moves on', () => {
    const { road, physics } = setup(5);
    const traffic = new TrafficPhysics(physics, road);
    const pos = { x: 0, y: 0, z: 0 };
    const vel = { x: 0, y: 0, z: 0 };
    traffic.preStep(3, 10, DT, 500, pos, vel, 2.2);
    const near = traffic.activeCount();
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThanOrEqual(40);
    traffic.preStep(3, 10 + DT, DT, 50000, pos, vel, 2.2);
    for (const e of traffic.entries.values()) expect(e.mode).not.toBe('hit');
    // Everything from the old bubble was released; only cars near z = 50000 remain.
    for (const e of traffic.entries.values()) expect(e.body.translation().z + physics.originZ).toBeGreaterThan(49000);
    physics.dispose();
  });
});

describe('player contact with traffic', () => {
  it('driving blind through a busy lane hits traffic, and untouched promoted cars stay on the road', async () => {
    const { Simulation } = await import('../src/game/simulation');
    const { ROAD } = await import('../src/world/road');
    const { MODELS } = await import('../src/traffic/conveyor');
    const sim = new Simulation(42);
    sim.restartRun(7, 1);
    const input = { throttle: 1, brake: 0, steer: 0, handbrake: false, analog: true };
    let worstLift = 0;
    for (let i = 0; i < 60 * 90 && sim.traffic.hits === 0; i++) {
      const target = sim.road.pointAt(sim.worldZ() + 15, ROAD.laneOffset(2, -1));
      input.steer = Math.max(-1, Math.min(1, (target.x - sim.car.body.translation().x) * 0.15));
      sim.step(input);
      for (const e of sim.traffic.entries.values()) {
        if (e.mode === 'hit') continue;
        const road = sim.road.pointAt(e.curr.z + sim.physics.originZ, 0).y;
        worstLift = Math.max(worstLift, e.curr.y - road - MODELS[e.model].height / 2);
      }
    }
    // Before the fix, promoted cars were lifted over the player (xz velocity forced, so the solver
    // separated them vertically) and the contact never crossed the force threshold: 0 hits in 2.5 km.
    expect(sim.traffic.hits).toBeGreaterThan(0);
    expect(worstLift).toBeLessThan(0.5);
    sim.dispose();
  });
});
