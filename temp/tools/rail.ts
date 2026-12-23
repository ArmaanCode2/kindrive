// How deep does a car get into the rail and the median, by speed and angle? PROBE=rail
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import { initPhysics } from '../../src/physics/physics';
import { carsInRange, type TrafficCar } from '../../src/traffic/conveyor';
import { ROAD } from '../../src/world/road';
import { CAR_DIMENSIONS } from '../../src/vehicle/playerCar';
it('rail', async () => { await initPhysics(); const out: string[] = [], coast = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  for (const slip of [0, 45, 90, 150]) for (const side of [1, -1]) for (const kmh of [120, 200]) { const row: string[] = [];
    for (const deg of [3, 8, 15, 25]) { let worst = -9, end = 0, crashed = false;
      for (const z0 of [2630]) for (const spin of slip ? [-3, 0, 3] : [0]) {
        const sim = new Simulation(42); sim.restartRun(7, 0, 'sports'); sim.syncRunTime(10); const cars: TrafficCar[] = [];
        for (let t = 10; t < 18; t += 0.5) { const n = carsInRange(sim.trafficSeed, t, z0 - 300, z0 + 500, cars); for (let i = 0; i < n; i++) sim.applyClaim(cars[i].id); }
        const road = sim.road, a = Math.atan(road.lateralSlope(z0)), yaw = a + side * deg / 57.3, p = { x: 0, y: 0, z: 0 };
        // Start so that it arrives at the wall after about 0.25 s.
        const edge = side > 0 ? ROAD.outerEdge + 0.2 : 0, face = side > 0 ? edge : 0.3, v = kmh / 3.6;
        road.pointAt(z0, side > 0 ? edge - 1.2 - v * Math.sin(deg / 57.3) * 0.25 - 2.2 * Math.sin(deg / 57.3) : face + 1.2 + v * Math.sin(deg / 57.3) * 0.25 + 2.2 * Math.sin(deg / 57.3), p);
        sim.restoreCar({ px: p.x, py: p.y + 0.57, pz: p.z, qx: 0, qy: Math.sin((yaw + slip / 57.3) / 2), qz: 0, qw: Math.cos((yaw + slip / 57.3) / 2), vx: v * Math.sin(yaw), vy: 0, vz: v * Math.cos(yaw), wx: 0, wy: spin, wz: 0 });
        for (let i = 0; i < 90; i++) { sim.step(coast); if (sim.snapshot.crash) crashed = true;
          const s = sim.snapshot, c = s.carCurr, q = { x: c.qx, y: c.qy, z: c.qz, w: c.qw }, wz = c.z + s.originZ;
          for (const cx of [-1, 1]) for (const cz of [-1, 0, 1]) { const lx = cx * CAR_DIMENSIONS.halfWidth, lz = cz * CAR_DIMENSIONS.halfLength;
            const X = c.x + (1 - 2 * (q.y * q.y + q.z * q.z)) * lx + 2 * (q.x * q.z + q.w * q.y) * lz, Z = wz + 2 * (q.x * q.z - q.w * q.y) * lx + (1 - 2 * (q.x * q.x + q.y * q.y)) * lz;
            road.pointAt(Z, 0, p); const off = (X - p.x) * Math.cos(Math.atan(road.lateralSlope(Z))); worst = Math.max(worst, side > 0 ? off - edge : face - off); end = off; } }
        sim.dispose(); }
      row.push(`${deg}deg ${worst.toFixed(2)}${crashed ? '!' : ''}`); }
    out.push(`slip ${slip} ${side > 0 ? 'rail  ' : 'median'} ${kmh} km/h: ${row.join('  ')}`); }
  writeFileSync('temp/tools/out/rail.txt', out.join('\n') + '\n'); }, 60000);
