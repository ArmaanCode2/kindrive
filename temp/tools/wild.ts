// How wild a thrown body moves. PROBE=wild npx vitest run --config temp/tools/feel.config.ts
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { RAGDOLL_JOINTS, RagdollPool } from '../../src/physics/ragdoll';
it('probe', async () => {
  await initPhysics(); const line: string[] = [];
  for (const kmh of [90, 160]) {
    let trunk = 0, trunkMax = 0, bend = 0, bendMax = 0, n = 0, rest = 0, runs = 0, slid = 0, limbs = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const physics = new PhysicsWorld(); physics.world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 900).setTranslation(0, -0.5, 300).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
      const pool = new RagdollPool(physics), v = kmh / 3.6, [id] = pool.eject({ px: 0, py: 0.57, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: v, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 } as never, seed * 977, [0], []);
      const b = pool.bodies(id)!; let still = 0, at = 0;
      for (let s = 0; s < 60 * 9; s++) {
        pool.preStep(); physics.step(); pool.postStep();
        const w = b[1].angvel(), t = Math.hypot(w.x, w.y, w.z), p = b[0].linvel(), sp = Math.hypot(p.x, p.y, p.z);
        if (sp < 0.4) { if (++still === 20) { at = s / 60; break; } } else still = 0;
        let q = 0; for (const j of RAGDOLL_JOINTS) { const x = b[j.parent].angvel(), y = b[j.child].angvel(), d = Math.hypot(x.x - y.x, x.y - y.y, x.z - y.z); q += d / RAGDOLL_JOINTS.length; bendMax = Math.max(bendMax, d); if (d > 20) limbs++; }
        trunk += t; trunkMax = Math.max(trunkMax, t); bend += q; n++;
      }
      rest += at || 9; slid += b[0].translation().z; runs++; physics.dispose();
    }
    line.push(`${kmh} km/h: trunk turns ${(trunk / n).toFixed(1)} rad/s (most ${trunkMax.toFixed(0)}), joints ${(bend / n).toFixed(1)} (most ${bendMax.toFixed(0)}), whips over 20 rad/s: ${((100 * limbs) / (n * 10)).toFixed(1)}%, lies still after ${(rest / runs).toFixed(1)} s, ${(slid / runs).toFixed(0)} m on`);
  }
  appendFileSync('temp/tools/out/wild.txt', `${process.env.NOTE ?? ''}\n${line.join('\n')}\n`);
});
