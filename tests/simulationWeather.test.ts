import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, type SimInput } from '../src/game/simulation';
import { initPhysics } from '../src/physics/physics';
import { conditionsAt, newConditions, wetGrip, type SkyChoice } from '../src/world/conditions';

const input = (over: Partial<SimInput> = {}): SimInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true, shift: 0, ...over });
const clear: SkyChoice = { weather: 'clear', time: 'day' }, storm: SkyChoice = { weather: 'storm', time: 'night' };

function drive(sky: SkyChoice): Simulation {
  const sim = new Simulation(1);
  sim.restartRun(5, 0, 'fortuner', sky);
  for (let i = 0; i < 900 && sim.snapshot.speed < 27.8; i++) sim.step(input({ throttle: 1 }));
  return sim;
}
/** Metres to a stop from the speed it has. */
function stop(sim: Simulation): number {
  const from = sim.worldZ();
  for (let i = 0; i < 900 && sim.snapshot.speed > 0.3; i++) sim.step(input({ brake: 1 }));
  return sim.worldZ() - from;
}

beforeAll(() => initPhysics());

describe('driving in the rain', () => {
  it('needs clearly more road to stop from 100 km/h than on a dry road, but still stops', () => {
    const dry = stop(drive(clear)), wet = stop(drive(storm));
    expect(dry).toBeLessThan(40);
    expect(wet / dry).toBeGreaterThan(1.2); expect(wet / dry).toBeLessThan(1.6);
  });

  it('takes the grip from the weather of the run at its run time', () => {
    const sim = new Simulation(1);
    const random: SkyChoice = { weather: 'random', time: 'random' }, c = newConditions(); let whole = 0;
    for (let seed = 0; seed < 12; seed++) {
      sim.restartRun(seed, 0, 'fortuner', random);
      sim.syncRunTime(400); // joined late
      for (let i = 0; i < 24; i++) sim.step(input());
      if (sim.snapshot.crash) continue; // (it stands on the road: somebody has run into it. A wreck slides as on a dry road.)
      whole++;
      expect(sim.car.roadGrip).toBeCloseTo(wetGrip(conditionsAt(seed, random, sim.runTime, c), sim.car.speed), 2);
    }
    expect(whole).toBeGreaterThan(8);
  });

  it('solo runs differ from one visit to the next, and are repeatable with a fixed number', () => {
    const seeds = (visit: number) => { const sim = new Simulation(1); sim.soloSeed = visit; return [1, 2, 3].map(() => { sim.restart(); return sim.trafficSeed; }); };
    expect(seeds(11)).toEqual(seeds(11)); expect(new Set([...seeds(11), ...seeds(12)]).size).toBe(6);
  });

  it('leaves the traffic and the start as they are', () => {
    const places = (sky: SkyChoice) => { const sim = new Simulation(1); sim.restartRun(9, 3, 'fortuner', sky); for (let i = 0; i < 60; i++) sim.step(input()); const p = sim.snapshot.carCurr; return [p.x, p.z, sim.traffic.activeCount()]; };
    const a = places(clear), b = places(storm);
    a.forEach((v, i) => expect(b[i]).toBeCloseTo(v, 2));
  });

  it('a wreck slides as on a dry road, as the other screens draw it', () => {
    const sim = drive(storm);
    expect(sim.car.roadGrip).toBeLessThan(0.8);
    const p = sim.snapshot.carCurr;
    sim.restoreCar({ px: p.x, py: p.y, pz: sim.worldZ(), qx: 0, qy: Math.sin(0.6), qz: 0, qw: Math.cos(0.6), vx: 26, vy: 0, vz: 10, wx: 0, wy: 0, wz: 0 }); // into the median
    for (let i = 0; i < 300 && !sim.snapshot.crash; i++) sim.step(input({ throttle: 1 }));
    expect(sim.snapshot.crash).not.toBeNull();
    expect(sim.car.roadGrip).toBe(1); // from the very step of the crash
    for (let i = 0; i < 24; i++) sim.step(input());
    expect(sim.car.roadGrip).toBe(1);
  });
});
