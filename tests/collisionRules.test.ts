import { beforeAll, describe, expect, it } from 'vitest';
import { GROUP, groups, initPhysics, interacts, RAPIER } from '../src/physics/physics';
import { TRAFFIC_FILTERS } from '../src/traffic/trafficPhysics';
import { Simulation } from '../src/game/simulation';
import { ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const traffic = (filter: number) => groups(GROUP.TRAFFIC, filter);
const car = groups(GROUP.CAR, GROUP.WORLD | GROUP.TRAFFIC | GROUP.RAGDOLL);
const world = groups(GROUP.WORLD, 0xffff);

describe('collision rules', () => {
  it('kinematic traffic touches the player but not the road or other traffic', () => {
    expect(interacts(traffic(TRAFFIC_FILTERS.kinematic), car)).toBe(true);
    expect(interacts(traffic(TRAFFIC_FILTERS.kinematic), world)).toBe(false);
    expect(interacts(traffic(TRAFFIC_FILTERS.kinematic), traffic(TRAFFIC_FILTERS.kinematic))).toBe(false);
  });

  it('a promoted car (still driven along its lane) passes through wrecks instead of shoving them', () => {
    expect(interacts(traffic(TRAFFIC_FILTERS.promoted), traffic(TRAFFIC_FILTERS.wreck))).toBe(false);
    expect(interacts(traffic(TRAFFIC_FILTERS.promoted), car)).toBe(true);
    expect(interacts(traffic(TRAFFIC_FILTERS.promoted), world)).toBe(true);
  });

  it('wrecks collide with the road, the player and each other', () => {
    expect(interacts(traffic(TRAFFIC_FILTERS.wreck), world)).toBe(true);
    expect(interacts(traffic(TRAFFIC_FILTERS.wreck), car)).toBe(true);
    expect(interacts(traffic(TRAFFIC_FILTERS.wreck), traffic(TRAFFIC_FILTERS.wreck))).toBe(true);
  });
});

describe('road collision behind the player', () => {
  it('still exists 150 m behind the car, where wrecks may still be lying', () => {
    const sim = new Simulation(42);
    while (sim.worldZ() < 700) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    const zBehind = sim.worldZ() - 150;
    const p = sim.road.pointAt(zBehind, ROAD.laneOffset(1, -1));
    const ray = new RAPIER.Ray({ x: p.x, y: p.y + 5, z: sim.physics.localZ(p.z) }, { x: 0, y: -1, z: 0 });
    const hit = sim.physics.world.castRay(ray, 20, true, undefined, groups(GROUP.TRAFFIC, GROUP.WORLD));
    expect(hit).not.toBeNull();
    sim.dispose();
  });
});
