import { beforeAll, describe, expect, it } from 'vitest';
import { setAngularLimit, setAngularMotor, setSphericalLimits } from '../../src/physics/joints';
import { initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';

beforeAll(async () => {
  await initPhysics();
});

interface Q { x: number; y: number; z: number; w: number }
const conj = (q: Q): Q => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
function mul(a: Q, b: Q): Q {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

/**
 * A bar hung from a fixed anchor by a spherical joint and spun hard (the research probe). Returns the
 * largest swing (angle of the bar's axis away from rest) and twist (about its own axis) seen.
 */
function spinBar(limit: number | null, kind: 'spherical' | 'revolute' = 'spherical') {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const anchor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const bar = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0, 0.5));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.05, 0.05, 0.5).setDensity(500), bar);
  const data = kind === 'spherical'
    ? RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -0.5 })
    : RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -0.5 }, { x: 1, y: 0, z: 0 });
  const joint = world.createImpulseJoint(data, anchor, bar, true);
  if (limit !== null) {
    if (kind === 'spherical') setSphericalLimits(world, joint, { x: [-limit, limit], y: [-limit, limit], z: [-limit, limit] });
    else setAngularLimit(world, joint, RAPIER.JointAxis.AngX, -limit, limit);
  }
  let swing = 0, twist = 0;
  bar.setAngvel({ x: 25, y: -18, z: 30 }, true);
  for (let i = 0; i < 240; i++) {
    world.step();
    const q = bar.rotation();
    // Bar axis is +Z at rest: swing = angle between the rotated axis and +Z; twist = rotation about it.
    const zz = 1 - 2 * (q.x * q.x + q.y * q.y);
    swing = Math.max(swing, Math.acos(Math.max(-1, Math.min(1, zz))));
    twist = Math.max(twist, Math.abs(2 * Math.atan2(q.z, q.w)));
  }
  // Settled: the bar hangs against the limits (gravity pulls it down about X).
  const q = bar.rotation();
  const settled = { x: 2 * Math.atan2(q.x, q.w), z: 2 * Math.atan2(q.z, q.w) };
  world.free();
  return { swing, twist, settled };
}

describe('joint limits through the raw API (one helper for every ragdoll joint)', () => {
  it('a spherical joint with no limits swings and twists freely when spun', () => {
    const r = spinBar(null);
    expect(r.swing).toBeGreaterThan(1.5);
  });

  it('±0.3 rad on all three angular axes: a bar spun at 30 rad/s overshoots briefly, then rests on the limit', () => {
    const r = spinBar(0.3);
    // Box limits: the swing corner is sqrt(2) x 0.3; the solver lets a violent kick overshoot for a few steps.
    expect(r.swing).toBeLessThan(0.65);
    expect(r.twist).toBeLessThan(0.65);
    expect(Math.abs(r.settled.x)).toBeLessThan(0.33);
    expect(Math.abs(r.settled.z)).toBeLessThan(0.33);
  });

  it('works for a revolute joint too (its free axis is the frame X axis)', () => {
    const free = spinBar(null, 'revolute');
    const limited = spinBar(0.3, 'revolute');
    expect(free.swing).toBeGreaterThan(1.5);
    expect(limited.swing).toBeLessThan(0.5);
    expect(limited.settled.x).toBeCloseTo(0.3, 1);
  });

  it('writes the limits where Rapier reads them back (axis mapping)', () => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const a = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    const j = world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), a, b, true);
    setSphericalLimits(world, j, { x: [-0.1, 0.2], y: [-0.3, 0.4], z: [-0.5, 0.6] });
    const raw = world.impulseJoints.raw;
    const read = (axis: RAPIER.JointAxis) => [
      raw.jointLimitsEnabled(j.handle, axis as never), raw.jointLimitsMin(j.handle, axis as never), raw.jointLimitsMax(j.handle, axis as never),
    ];
    expect(read(RAPIER.JointAxis.AngX)).toEqual([true, expect.closeTo(-0.1, 6), expect.closeTo(0.2, 6)]);
    expect(read(RAPIER.JointAxis.AngY)).toEqual([true, expect.closeTo(-0.3, 6), expect.closeTo(0.4, 6)]);
    expect(read(RAPIER.JointAxis.AngZ)).toEqual([true, expect.closeTo(-0.5, 6), expect.closeTo(0.6, 6)]);
    world.free();
  });

  it('limits are measured from the joint frames, so a child resting at an angle is not snapped', () => {
    // Child at rest 1.2 rad about X from its parent; frames set so that rest is angle 0; limits [-0.2, 0.8].
    const run = (start: number) => {
      const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
      const parent = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const s = Math.sin(0.6), c = Math.cos(0.6);
      const rest: Q = { x: s, y: 0, z: 0, w: c };
      const rel: Q = { x: Math.sin(start / 2), y: 0, z: 0, w: Math.cos(start / 2) };
      const q = mul(rel, rest);
      // Child centre 0.3 m along its own +Z from the joint at the origin.
      const zx = 2 * (q.x * q.z + q.w * q.y), zy = 2 * (q.y * q.z - q.w * q.x), zz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const child = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(zx * 0.3, zy * 0.3, zz * 0.3).setRotation(q));
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.05, 0.05, 0.3), child);
      const j = world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -0.3 }), parent, child, true);
      j.setLocalFrame1({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
      j.setLocalFrame2({ x: 0, y: 0, z: -0.3 }, conj(rest));
      setSphericalLimits(world, j, { x: [-0.2, 0.8], y: [-0.2, 0.2], z: [-0.2, 0.2] });
      for (let i = 0; i < 120; i++) world.step();
      const r = mul(conj(rest), child.rotation()); // rotation from rest, about X
      const angle = 2 * Math.atan2(r.x, r.w);
      world.free();
      return angle;
    };
    expect(run(0.5)).toBeCloseTo(0.5, 2); // inside: stays
    expect(run(1.2)).toBeCloseTo(0.8, 1); // past the max: pulled back to it
    expect(run(-0.6)).toBeCloseTo(-0.2, 1); // past the min: pulled back to it
  });

  it('rejects inverted or non-finite limits', () => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const a = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    const j = world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), a, b, true);
    expect(() => setAngularLimit(world, j, RAPIER.JointAxis.AngX, 0.5, -0.5)).toThrow(RangeError);
    expect(() => setAngularLimit(world, j, RAPIER.JointAxis.AngY, Number.NaN, 1)).toThrow(RangeError);
    expect(() => setAngularLimit(world, j, RAPIER.JointAxis.LinX as never, -1, 1)).toThrow(RangeError);
    world.free();
  });
});

describe('setAngularMotor', () => {
  /** Turning speed between two bars after half a second, spun apart at 5 rad/s about each axis in turn. */
  function left(motor: (world: RAPIER.World, j: RAPIER.ImpulseJoint) => void): number {
    let most = 0;
    for (const axis of ['x', 'y', 'z'] as const) {
      const physics = new PhysicsWorld(), w = physics.world;
      w.gravity = { x: 0, y: 0, z: 0 };
      const bar = (z: number) => {
        const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0, z));
        w.createCollider(RAPIER.ColliderDesc.cuboid(0.1, 0.1, 0.3).setDensity(80).setCollisionGroups(0), b);
        return b;
      };
      const a = bar(0), b = bar(0.8);
      motor(w, w.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0.4 }, { x: 0, y: 0, z: -0.4 }), a, b, true));
      b.setAngvel({ x: 0, y: 0, z: 0, [axis]: 5 }, true);
      for (let i = 0; i < 30; i++) w.step();
      most = Math.max(most, Math.abs(b.angvel()[axis] - a.angvel()[axis]));
      physics.dispose();
    }
    return most;
  }

  it('holds a ball joint still about every axis', () => {
    expect(left((w, j) => { for (const axis of [RAPIER.JointAxis.AngX, RAPIER.JointAxis.AngY, RAPIER.JointAxis.AngZ] as const) setAngularMotor(w, j, axis, 400, 40); })).toBeLessThan(0.1);
  });

  it('Rapier gives a ball joint without its motor methods (if this fails after an update, the detour can go)', () => {
    left((_w, j) => {
      expect(j instanceof RAPIER.SphericalImpulseJoint).toBe(false);
      expect('configureMotorPosition' in j).toBe(false);
    });
  });
});
