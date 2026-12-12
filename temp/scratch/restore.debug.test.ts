import { beforeAll, it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import { initPhysics } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';
beforeAll(async () => { await initPhysics(); });
it('debug', () => {
  const a = new Simulation(42);
  a.restartRun(7, 1);
  const steer = { throttle: 1, brake: 0, steer: 0, handbrake: false, analog: true };
  for (let i = 0; i < 60 * 120 && a.worldZ() < 2500; i++) {
    const z = a.worldZ();
    const target = a.road.pointAt(z + 15, ROAD.laneOffset(2, -1));
    const p = a.car.body.translation();
    steer.steer = Math.max(-1, Math.min(1, (target.x - p.x) * 0.15));
    a.step(steer);
  }
  console.log('A hits', a.traffic.hits, 'speed', a.car.speed.toFixed(1), 'z', a.worldZ().toFixed(1));
  const s = a.snapshot;
  const rec = { px: s.carCurr.x, py: s.carCurr.y, pz: s.carCurr.z + s.originZ, qx: s.carCurr.qx, qy: s.carCurr.qy, qz: s.carCurr.qz, qw: s.carCurr.qw,
    vx: s.velocity.x, vy: s.velocity.y, vz: s.velocity.z, wx: s.angularVelocity.x, wy: s.angularVelocity.y, wz: s.angularVelocity.z };
  const b = new Simulation(42);
  b.restartRun(7, 1);
  b.syncRunTime(a.runTime);
  b.restoreCar(rec);
  for (let i = 0; i < 60; i++) {
    b.step({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    if (i % 6 === 0) { const t = b.car.body.translation(); console.log(i, 'z', b.worldZ().toFixed(2), 'y', t.y.toFixed(2), 'speed', b.car.speed.toFixed(1), 'hits', b.traffic.hits, 'run', b.runTime.toFixed(2)); }
  }
});
