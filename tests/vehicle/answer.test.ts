// Steering sensitivity in the car itself: every step of the slider turns it sooner than the one before, and none makes it slide, lean over or
// come out of a lane change askew. One car of each kind, runner and police, dry and in a storm.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Simulation, type SimInput } from '../../src/game/simulation';
import { answerAt, AS_BUILT, setKeyboardSteerRate, setSteering, smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import type { CarId, Tune } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
import { conditionsAt, newConditions, wetGrip } from '../../src/world/conditions';

beforeAll(async () => { await initPhysics(); });
afterEach(() => setKeyboardSteerRate(1));

const DT = 1 / 60, DEG = 180 / Math.PI, storm = conditionsAt(1, { weather: 'storm', time: 'day' }, 60, newConditions());
const CARS: readonly [CarId, Tune, readonly number[]][] = [['swift', 'own', [60, 100, 150]], ['fortuner', 'own', [60, 100, 150]], ['brz', 'own', [60, 100, 150, 200, 240]], ['brz', 'runner', [150, 230]], ['brz', 'police', [150, 270]]];
const STEPS = Array.from({ length: 31 }, (_, i) => 50 + 5 * i);

interface Move { lane: number; slide: number; askew: number; lean: number }
/** At `kmh`: seconds to the next lane with the key held; then left, right, left, right with full throttle and let go. `percent` null: the car as it is built. */
function move(id: CarId, tune: Tune, kmh: number, wet: boolean, percent: number | null): Move {
  const answer = percent === null ? AS_BUILT : answerAt(percent / 100), out: Move = { lane: 9, slide: 0, askew: 0, lean: 0 };
  setKeyboardSteerRate((percent ?? 100) / 100);
  for (const fright of [false, true]) {
    const physics = new PhysicsWorld(); let steer = 0, slide = 0, lean = 0;
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
    const car = new PlayerCar(physics, { x: 0, y: 0.6, z: -8000 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar(id, tune); car.turnIn = answer.turnIn; car.bite = answer.bite;
    const heading = (): number => { const q = car.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); };
    const go = (throttle: number, to: number, seconds: number, done?: (i: number) => boolean): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        steer = smoothSteer(steer, to, DT, car.speed); car.roadGrip = wet ? wetGrip(storm, car.speed) : 1; car.prePhysics({ throttle, brake: 0, steer, handbrake: false }, DT); physics.step(); car.postPhysics();
        const v = car.body.linvel(), q = car.body.rotation(), a = Math.atan2(v.x, v.z) - heading(); if (car.speed > 3) slide = Math.max(slide, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
        lean = Math.max(lean, Math.acos(Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z)))); if (done?.(i)) return;
      }
    };
    go(0, 0, 0.8); car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true); car.syncWheels(); go(0.6, 0, 0.3); slide = lean = 0;
    if (!fright) { const x = car.body.translation().x; go(0.6, 1, 2, (i) => { out.lane = (i + 1) * DT; return car.body.translation().x - x > 3.4; }); }
    else { for (const to of [1, -1, 1, -1]) go(1, to, 0.3); go(1, 0, 1.5); out.slide = slide * DEG; out.lean = lean * DEG; out.askew = Math.abs(heading()) * DEG; }
    physics.dispose();
  }
  return out;
}

describe.each([['dry', false], ['in a storm', true]] as const)('every step of the steering sensitivity, %s', (_name, wet) => {
  it.each(CARS)('%s, %s', (id, tune, speeds) => {
    for (const kmh of speeds) {
      const built = move(id, tune, kmh, wet, null); let before = 9;
      for (const percent of STEPS) {
        const m = move(id, tune, kmh, wet, percent), at = `${kmh} km/h, ${percent} %`;
        expect(m.lane, `${at}: later than the step below`).toBeLessThanOrEqual(before + 1.01 * DT); before = Math.min(before, m.lane);
        expect(m.slide, `${at}: slides`).toBeLessThan(4);
        expect(m.askew, `${at}: askew afterwards`).toBeLessThan(10);
        expect(m.lean, `${at}: leans`).toBeLessThan(built.lean + 1);
        if (percent === 100) expect(m.lane, `${at}: no sooner than built`).toBeLessThan(built.lane - 0.02);
        if (percent === 200) expect(m.lane, at).toBeLessThan(0.82 * built.lane);
      }
    }
  });
});

describe('whose answer it is', () => {
  it('the player\'s with keys and with the stick; as built for whatever steers by numbers', () => {
    const sim = new Simulation(3), keys: SimInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    sim.step(keys); expect([sim.car.turnIn, sim.car.bite]).toEqual([1, 1]); // (no settings yet: bots, tests)
    setSteering(2);
    sim.step(keys); expect(sim.car.bite).toBe(answerAt(2).bite); expect(sim.car.turnIn).toBe(answerAt(2).turnIn);
    sim.step({ ...keys, analog: true }); expect([sim.car.turnIn, sim.car.bite]).toEqual([1, 1]);
    sim.step({ ...keys, analog: true, stick: true }); expect(sim.car.bite).toBe(answerAt(2).bite);
    sim.restartRun(5, 0, 'fortuner'); sim.step(keys); expect(sim.car.bite).toBe(answerAt(2).bite); // (a new run, another car)
    setSteering(1);
    sim.step(keys); expect(sim.car.bite).toBe(answerAt(1).bite);
    sim.dispose();
  });
});
