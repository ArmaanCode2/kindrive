// Phase 6: how the people thrown out of a car fly, land and slide, in numbers (flat road, 8 crashes per speed).
// P6=p6ragdoll npx vitest run --config temp/tools/p6car.config.ts
import { it } from 'vitest';
import { createSnapshot } from '../../src/game/snapshot';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { RAGDOLL_JOINTS, RAGDOLL_PARTS, RagdollPool } from '../../src/physics/ragdoll';

const rot = (q: { x: number; y: number; z: number; w: number }, v: number[]) => { const tx = 2 * (q.y * v[2] - q.z * v[1]), ty = 2 * (q.z * v[0] - q.x * v[2]), tz = 2 * (q.x * v[1] - q.y * v[0]); return [v[0] + q.w * tx + q.y * tz - q.z * ty, v[1] + q.w * ty + q.z * tx - q.x * tz, v[2] + q.w * tz + q.x * ty - q.y * tx]; };
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

it('ragdolls', async () => {
  await initPhysics();
  for (const kmh of [50, 108, 160]) {
    const far: number[] = [], time: number[] = [], turns: number[] = [], bendAir: number[] = [], bendGround: number[] = []; let gapMax = 0, gapWide = 0, gapN = 0, stepMs = 0, stepN = 0;
    for (let c = 0; c < 8; c++) {
      const physics = new PhysicsWorld(); physics.world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 2000).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
      const pool = new RagdollPool(physics); const v = kmh / 3.6;
      const [id] = pool.eject({ px: 0, py: 0.58, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: v, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 }, 31 + c, [c % 4], []);
      const snap = createSnapshot(new Set()); let turned = 0, landed = false, rest = 0;
      for (let i = 0; i < 60 * 14; i++) {
        const t = performance.now(); pool.preStep(); physics.step(); pool.postStep(); stepMs += performance.now() - t; stepN++;
        const b = pool.bodies(id)!; const w = b[0].angvel(); turned += Math.hypot(w.x, w.y, w.z) / 60;
        if (!landed && Math.min(...b.map((p) => p.translation().y)) < 0.15) landed = true;
        let bend = 0; for (const j of RAGDOLL_JOINTS) { const a = b[j.parent].angvel(), d = b[j.child].angvel(); bend += Math.hypot(a.x - d.x, a.y - d.y, a.z - d.z) / RAGDOLL_JOINTS.length; }
        const s = Math.hypot(b[0].linvel().x, b[0].linvel().z); if (s > 0.4) { rest = (i + 1) / 60; (landed ? bendGround : bendAir).push(bend); }
        pool.fill(snap.ragdolls); const parts = snap.ragdolls[0].parts;
        for (const j of RAGDOLL_JOINTS) { const side = (k: number) => { const f = RAGDOLL_PARTS[k], q = parts[k]; const l = rot({ x: -f.qx, y: -f.qy, z: -f.qz, w: f.qw }, [j.at[0] - f.x, j.at[1] - f.y, j.at[2] - f.z]); const u = rot({ x: q.qx, y: q.qy, z: q.qz, w: q.qw }, l); return [q.x + u[0], q.y + u[1], q.z + u[2]]; }; const a = side(j.parent), d = side(j.child), g = Math.hypot(a[0] - d[0], a[1] - d[1], a[2] - d[2]); gapMax = Math.max(gapMax, g); if (g > 0.05) gapWide++; gapN++; }
      }
      far.push(pool.bodies(id)![0].translation().z); time.push(rest); turns.push(turned / (2 * Math.PI)); physics.dispose();
    }
    process.stdout.write(`${String(kmh).padStart(3)} km/h: comes to rest after ${med(far).toFixed(0)} m (${Math.min(...far).toFixed(0)}-${Math.max(...far).toFixed(0)}) and ${med(time).toFixed(1)} s, ${med(turns).toFixed(1)} turns; limbs move at ${med(bendAir).toFixed(1)} rad/s in the air, ${med(bendGround).toFixed(1)} on the ground; drawn joint gap up to ${(gapMax * 100).toFixed(0)} cm, over 5 cm in ${((100 * gapWide) / gapN).toFixed(1)}% ; ${(stepMs / stepN).toFixed(3)} ms a step\n`);
  }
});
