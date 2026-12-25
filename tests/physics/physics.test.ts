// The world's own step (physics.ts) leaves out the search for bodies that soft bodies would have made: everything we made and removed
// ourselves has to be known all the same.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';

beforeAll(() => initPhysics());

describe('PhysicsWorld', () => {
  it('knows its bodies and colliders without searching for them after every step, and moves them as Rapier does', () => {
    const plain = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), ours = new PhysicsWorld(), events = new RAPIER.EventQueue(true);
    plain.timestep = ours.world.timestep;
    expect(typeof plain.mapNewSoftBodies).toBe('function'); // (another name in a new version: the search would be back)
    const make = (w: RAPIER.World) => {
      w.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 20), w.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
      const boxes = [0, 1, 2, 3].map((i) => { const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0.1 * i, 2 + 1.3 * i, 0).setAngvel({ x: 1, y: 0.3 * i, z: 0 })); w.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5), b); return b; });
      w.createImpulseJoint(RAPIER.JointData.spherical({ x: 0.6, y: 0, z: 0 }, { x: -0.6, y: 0, z: 0 }), boxes[2], boxes[3], true);
      return boxes;
    };
    const a = make(plain), b = make(ours.world), hits = [0, 0];
    for (let i = 0; i < 240; i++) {
      if (i === 90) { plain.removeRigidBody(a[1]); ours.world.removeRigidBody(b[1]); }
      if (i === 120) for (const w of [plain, ours.world]) w.createCollider(RAPIER.ColliderDesc.ball(0.4), w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 6, 0)));
      plain.step(events); ours.step();
      events.drainCollisionEvents(() => { hits[0]++; }); ours.events.drainCollisionEvents(() => { hits[1]++; });
    }
    for (const i of [0, 2, 3]) { expect(b[i].translation()).toEqual(a[i].translation()); expect(b[i].rotation()).toEqual(a[i].rotation()); }
    expect(hits[1]).toBe(hits[0]);
    for (const w of [plain, ours.world]) { expect(w.bodies.len()).toBe(5); expect(w.colliders.len()).toBe(5); expect(w.impulseJoints.len()).toBe(1); }
    let seen = 0; ours.world.forEachCollider((c) => { expect(c.parent()).not.toBeNull(); seen++; }); expect(seen).toBe(5);
    events.free(); plain.free(); ours.dispose();
  });
});
