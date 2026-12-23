// Do thrown bodies come to rest? PROBE=rest (as in tests/physics/ragdoll.test.ts)
import { appendFileSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { RAGDOLL_PARTS, RagdollPool } from '../../src/physics/ragdoll';
it('rest', async () => { await initPhysics(); const out: string[] = [];
  for (const py of [0.57, 0.6, 0.65, 1.2]) for (const seed of [99, 7, 8]) {
  const physics = new PhysicsWorld(); physics.world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 2000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
  const pool = new RagdollPool(physics), ids = pool.eject({ px: 0, py, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 30, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1, runMs: 0 } as never, seed, [0, 1, 2, 3], []);
  for (let s = 1; s <= 60 * 10; s++) { pool.preStep(); physics.step(); pool.postStep(); }
  out.push(`${py} ${seed}: ` + ids.map((id) => { const b = pool.bodies(id)!, v = b.map((x) => { const v = x.linvel(); return Math.hypot(v.x, v.y, v.z); }), k = v.indexOf(Math.max(...v)); return `${v[k].toFixed(2)} ${k} y${b[0].translation().y.toFixed(2)}`; }).join('  | ')); physics.dispose(); }
  appendFileSync('temp/tools/out/rest.txt', out.join('\n') + '\n'); });
