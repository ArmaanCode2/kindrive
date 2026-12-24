// While the picture shows the finish, the car drives by itself: it keeps its lane, slows down, touches nothing, and is solid again
// only when that is safe.
import { beforeAll, describe, expect, it } from 'vitest';
import { FINISH } from '../../src/game/finishShow';
import { RollOut } from '../../src/game/rollOut';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../../src/game/simulation';
import { RESUME_GHOST_MOST_MS } from '../../src/net/protocol';
import { initPhysics, PHYSICS_DT } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';
import { gateZ } from '../../src/game/race';

beforeAll(async () => { await initPhysics(); });

const STEPS = Math.round(FINISH.back / 1000 / PHYSICS_DT);

describe('the car after the gate', () => {
  it.each([[5, 60, 1.2], [10, 70, -1.5], [20, 40, 0.4], [3, 12, 0]])('of a race of %d km keeps its lane at %d m/s, %d m beside its middle, and nothing stops it', (km, speed, beside) => {
    for (const seed of [3, 11, 27]) {
      const sim = new Simulation(seed); sim.restartRun(seed, 0); sim.syncRunTime(100 + seed);
      const z = gateZ(km), lane = seed % ROAD.lanes, p = sim.road.levelAt(z, ROAD.laneOffset(lane, -1) + beside), t = sim.road.tangent(z), yaw = Math.atan2(t.x, t.z), climb = (sim.road.elevation(z + 1) - sim.road.elevation(z - 1)) / 2;
      sim.restoreCar({ px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: speed * t.x, vy: speed * climb, vz: speed * t.z, wx: 0, wy: 0, wz: 0 });
      const roll = new RollOut(), input: SimInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
      sim.coast(true); expect(sim.snapshot.ghost).toBe(true);
      roll.begin(sim);
      let widest = 0;
      for (let i = 0; i < STEPS; i++) {
        roll.drive(sim, PHYSICS_DT, input); sim.step(input);
        expect(sim.snapshot.ghost).toBe(true); expect(sim.snapshot.crash).toBeNull();
        if (i > 90) widest = Math.max(widest, Math.abs(sim.road.offsetAt(sim.snapshot.carCurr.x, sim.worldZ()) - ROAD.laneOffset(lane, -1)));
      }
      expect(widest, `seed ${seed}`).toBeLessThan(1.4); expect(sim.traffic.hits).toBe(0);
      expect(sim.snapshot.speed).toBeLessThan(Math.max(speed - 4, 26)); expect(sim.snapshot.speed).toBeGreaterThan(10);
      // Then it is the player's again, solid within the time a pause may take, and nobody is hit at that moment.
      sim.coast(false);
      let solid = -1; for (let i = 0; i < (RESUME_GHOST_MOST_MS / 1000) * 60 + 120 && solid < 0; i++) { roll.drive(sim, PHYSICS_DT, input); sim.step(input); if (!sim.snapshot.ghost) solid = i; }
      expect(solid).toBeGreaterThanOrEqual(0); expect(sim.snapshot.crash).toBeNull();
      sim.dispose();
    }
  });
  it('a new run begins with an ordinary car', () => {
    const sim = new Simulation(5); sim.restartRun(5, 0); sim.coast(true); sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false }); expect(sim.snapshot.ghost).toBe(true);
    sim.restartRun(6, 0); sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false }); expect(sim.snapshot.ghost).toBe(false); sim.dispose();
  });
});
