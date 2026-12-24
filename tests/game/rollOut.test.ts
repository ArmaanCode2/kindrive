// While the picture shows the finish, the car drives by itself: it keeps its lane, joins the traffic in a gap, touches nothing, and is
// solid again as soon as one has the wheel.
import { beforeAll, describe, expect, it } from 'vitest';
import { FINISH } from '../../src/game/finishShow';
import { RollOut } from '../../src/game/rollOut';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../../src/game/simulation';
import { initPhysics, PHYSICS_DT } from '../../src/physics/physics';
import { LANES, OUR_LANE_INDEXES } from '../../src/traffic/conveyor';
import { ROAD } from '../../src/world/road';
import { gateZ } from '../../src/game/race';

beforeAll(async () => { await initPhysics(); });

const STEPS = Math.round(FINISH.back / 1000 / PHYSICS_DT);

describe('the car after the gate', () => {
  // (`turned`: how far it points away from the road at the gate, rad. To the left is where the barrier is.)
  it.each([[5, 60, 0.6, 0.02, 'brz', 'own'], [10, 66, -1.5, 0, 'brz', 'runner'], [20, 40, 0.4, 0.03, 'swift', 'own'], [3, 12, 0, 0.1, 'fortuner', 'own'], [5, 55, 0, 0.03, 'brz', 'runner'], [10, 50, 0, -0.04, 'fortuner', 'own'], [5, 50, -0.4, -0.03, 'swift', 'own']] as const)('of a race of %d km keeps its lane at %d m/s, %d m beside its middle and turned by %d (%s, %s), and nothing stops it', (km, speed, beside, turned, car, tune) => {
    const times: number[] = [];
    for (const seed of [3, 11, 27, 40, 55, 68]) {
      const sim = new Simulation(seed); sim.restartRun(seed, 0, car, undefined, 'normal', tune); sim.syncRunTime(100 + seed);
      const z = gateZ(km), lane = seed % ROAD.lanes, p = sim.road.levelAt(z, ROAD.laneOffset(lane, -1) + beside), t = sim.road.tangent(z), yaw = Math.atan2(t.x, t.z) + turned, climb = (sim.road.elevation(z + 1) - sim.road.elevation(z - 1)) / 2;
      sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: speed * Math.sin(yaw), vy: speed * climb, vz: speed * Math.cos(yaw), wx: 0, wy: 0, wz: 0 });
      const roll = new RollOut(), input: SimInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
      sim.coast(true); expect(sim.snapshot.ghost).toBe(true);
      roll.begin(sim);
      let widest = 0, near = 9, rail = 9;
      for (let i = 0; i < STEPS; i++) {
        roll.drive(sim, PHYSICS_DT, input); sim.step(input);
        expect(sim.snapshot.ghost).toBe(true); expect(sim.snapshot.crash).toBeNull();
        near = Math.min(near, -ROAD.medianHalfWidth - sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ())); // (to the barrier in the middle, from the middle of the car)
        rail = Math.min(rail, ROAD.outerEdge + sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ())); // (and to the one beside the road)
        if (i > STEPS - 90) widest = Math.max(widest, Math.abs(sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ()) - ROAD.laneOffset(lane, -1)));
      }
      expect(near, `seed ${seed}, to the barrier`).toBeGreaterThan(1.05); expect(rail, `seed ${seed}, to the rail`).toBeGreaterThan(1.05); expect(widest, `seed ${seed}`).toBeLessThan(0.7); expect(sim.traffic.hits).toBe(0);
      expect(Math.abs(sim.snapshot.speed - LANES[OUR_LANE_INDEXES[lane]].velocity), `seed ${seed}: ${sim.snapshot.speed.toFixed(1)} m/s`).toBeLessThan(14); // about as fast as its lane
      // Then it is the player's again: solid within some seconds (mostly at once, as there is room), and nobody is hit.
      sim.coast(false);
      let solid = -1; for (let i = 0; i < 300 && solid < 0; i++) { roll.drive(sim, PHYSICS_DT, input); sim.step(input); if (!sim.snapshot.ghost) solid = i; }
      expect(solid, `seed ${seed}: still a ghost`).toBeGreaterThanOrEqual(0); expect(sim.snapshot.crash).toBeNull(); times.push(solid);
      sim.dispose();
    }
    expect(times.filter((n) => n < 60).length, times.join()).toBeGreaterThanOrEqual(4); // of six
  });
  it('through the gate sideways or backwards, it points along the road again before anybody has the wheel', () => {
    for (const turned of [Math.PI, 2.6, -1.8, 1.3]) for (const speed of [15, 45]) {
      const sim = new Simulation(11); sim.restartRun(11, 0, 'brz'); sim.syncRunTime(111);
      const z = gateZ(5), p = sim.road.levelAt(z, ROAD.laneOffset(1, -1)), t = sim.road.tangent(z), way = Math.atan2(t.x, t.z), yaw = way + turned;
      sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: speed * Math.sin(way), vy: 0, vz: speed * Math.cos(way), wx: 0, wy: 0, wz: 0 });
      const roll = new RollOut(), input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }; sim.coast(true); roll.begin(sim);
      for (let i = 0; i < STEPS; i++) { roll.drive(sim, PHYSICS_DT, input); sim.step(input); }
      const c = sim.snapshot.carCurr, road = sim.road.tangent(sim.worldZ()), along = 2 * (c.qx * c.qz + c.qw * c.qy) * road.x + (1 - 2 * (c.qx * c.qx + c.qy * c.qy)) * road.z;
      expect(along, `turned by ${turned} at ${speed} m/s`).toBeGreaterThan(0.99); expect(sim.snapshot.speed).toBeGreaterThan(8); expect(sim.snapshot.crash).toBeNull(); expect(sim.worldZ()).toBeGreaterThan(z + 20);
      expect(Math.abs(sim.road.offsetAt(c.x, sim.worldZ()))).toBeLessThan(ROAD.outerEdge); sim.dispose();
    }
  });
  it('a new run begins with an ordinary car', () => {
    const sim = new Simulation(5); sim.restartRun(5, 0); sim.coast(true); sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false }); expect(sim.snapshot.ghost).toBe(true);
    sim.restartRun(6, 0); sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false }); expect(sim.snapshot.ghost).toBe(false); sim.dispose();
  });
});
