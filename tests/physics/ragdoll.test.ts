import { beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_PARTS } from '../../src/game/body';
import { SHAPES } from '../../src/vehicle/shapes';
import { ejectLaunch, newLaunchVector } from '../../src/game/eject';
import { createSnapshot, MAX_RAGDOLLS } from '../../src/game/snapshot';
import type { CrashReport } from '../../src/net/protocol';
import { GROUP, groups, initPhysics, interacts, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import {
  RAGDOLL_CAP_LOW, RAGDOLL_FALL_LIMIT, RAGDOLL_IGNORE_CAR_STEPS, RAGDOLL_JOINTS, RAGDOLL_PARTS, RAGDOLL_POOL_SIZE, RagdollPool,
} from '../../src/physics/ragdoll';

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
function rot(q: Q, v: [number, number, number]): [number, number, number] {
  const p = mul(mul(q, { x: v[0], y: v[1], z: v[2], w: 0 }), conj(q));
  return [p.x, p.y, p.z];
}

/** A world with a flat ground (top at y = 0) and a ragdoll pool. */
function setup(gravity = -9.81, ground = true) {
  const physics = new PhysicsWorld();
  physics.world.gravity = { x: 0, y: gravity, z: 0 };
  if (ground) {
    const g = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 400).setCollisionGroups(groups(GROUP.WORLD, 0xffff)), g);
  }
  const pool = new RagdollPool(physics, { elevation: () => 0 });
  const step = () => { pool.preStep(); physics.step(); pool.postStep(); };
  return { physics, pool, step };
}

function crashAt(pz: number, yaw = 0, speed = 15): CrashReport {
  const s = Math.sin(yaw / 2), c = Math.cos(yaw / 2);
  return {
    px: 1.5, py: 0.57, pz, qx: 0, qy: s, qz: 0, qw: c,
    vx: Math.sin(yaw) * speed, vy: 0, vz: Math.cos(yaw) * speed, wx: 0, wy: 0.4, wz: 0,
    dx: Math.sin(yaw), dy: 0, dz: Math.cos(yaw),
  };
}

describe('ragdoll rig', () => {
  it('has one part per AVATAR_PARTS entry, boxes matching the avatar boxes, about 78 kg', () => {
    expect(RAGDOLL_PARTS.length).toBe(AVATAR_PARTS.length);
    let mass = 0;
    for (let i = 0; i < AVATAR_PARTS.length; i++) {
      const p = AVATAR_PARTS[i], f = RAGDOLL_PARTS[i];
      const q = { x: f.qx, y: f.qy, z: f.qz, w: f.qw };
      const len = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]);
      const u = [(p.b[0] - p.a[0]) / len, (p.b[1] - p.a[1]) / len, (p.b[2] - p.a[2]) / len];
      const z = rot(q, [0, 0, f.hz]);
      // Box ends: a - pad*u and b + pad*u.
      expect(f.x + z[0]).toBeCloseTo(p.b[0] + p.pad * u[0], 9);
      expect(f.y + z[1]).toBeCloseTo(p.b[1] + p.pad * u[1], 9);
      expect(f.z - z[2]).toBeCloseTo(p.a[2] - p.pad * u[2], 9);
      // Cross section w (part X) x h (part Y); part X has no component along the box axis.
      expect(f.hx * 2).toBeCloseTo(p.w, 9);
      expect(f.hy * 2).toBeCloseTo(p.h, 9);
      const x = rot(q, [1, 0, 0]);
      expect(x[0] * u[0] + x[1] * u[1] + x[2] * u[2]).toBeCloseTo(0, 9);
      expect(x[0]).toBeGreaterThan(0.5); // seat X made perpendicular
      mass += f.mass;
    }
    expect(mass).toBeGreaterThan(70);
    expect(mass).toBeLessThan(90);
  });

  it('joints: revolute knees and elbows, spherical waist, neck, shoulders and hips, each at a part end', () => {
    const kinds = Object.fromEntries(RAGDOLL_JOINTS.map((j) => [j.name, j.revolute ? 'revolute' : 'spherical']));
    expect(kinds).toEqual({
      waist: 'spherical', neck: 'spherical', shoulderL: 'spherical', shoulderR: 'spherical',
      elbowL: 'revolute', elbowR: 'revolute', hipL: 'spherical', hipR: 'spherical', kneeL: 'revolute', kneeR: 'revolute',
    });
    for (const j of RAGDOLL_JOINTS) {
      expect(j.x[0]).toBeLessThan(0);
      expect(j.x[1]).toBeGreaterThan(0); // the seated pose is inside every limit
      if (j.y) expect(j.y[0] < 0 && j.y[1] > 0).toBe(true);
      if (j.z) expect(j.z[0] < 0 && j.z[1] > 0).toBe(true);
    }
  });

  it('spawned at rest in zero gravity, nothing snaps: joint frames and limits agree with the seated pose, and the muscles move it gently from there', () => {
    const { physics, pool, step } = setup(0, false);
    const id = pool.spawnOne(crashAt(10, 0.3), 1, newLaunchVector());
    expect(id).toBeGreaterThan(0);
    const start = pool.bodies(id)!.map((b) => ({ ...b.translation(), q: b.rotation() })), moved = () => Math.max(...pool.bodies(id)!.map((b, i) => { const t = b.translation(); return Math.hypot(t.x - start[i].x, t.y - start[i].y, t.z - start[i].z); }));
    step(); expect(moved()).toBeLessThan(0.02);
    let fastest = 0; for (let i = 0; i < 50; i++) { const before = moved(); step(); fastest = Math.max(fastest, Math.abs(moved() - before)); }
    expect(fastest).toBeLessThan(0.05); expect(pool.tension(id)).toBe('tense');
    // The arms have come up before the head.
    const hand = pool.bodies(id)![5].translation(), head = pool.bodies(id)![2].translation(); expect(hand.y).toBeGreaterThan(head.y - 0.45);
    physics.dispose();
  });
  it('never whirls: the trunk stays under 8 rad/s, the limbs under 13, however hard it lands', () => {
    for (const speed of [25, 50]) { const { physics, pool, step } = setup(), [id] = pool.eject(crashAt(0, 0, speed), 5 + speed, [0], []), b = pool.bodies(id)!; for (let s = 0; s < 240; s++) { step(); b.forEach((x, i) => { const w = x.angvel(); expect(Math.hypot(w.x, w.y, w.z)).toBeLessThan(i < 3 ? 8.01 : 13.01); }); } physics.dispose(); }
  });

  it('spawns in the seat of the car at the crash pose (physics coordinates: world z minus the origin)', () => {
    const { physics, pool } = setup();
    physics.originZ = 2000;
    const crash = crashAt(2510, 0.5);
    const id = pool.spawnOne(crash, 2, newLaunchVector());
    const qCar = { x: crash.qx, y: crash.qy, z: crash.qz, w: crash.qw };
    pool.bodies(id)!.forEach((b, i) => {
      const f = RAGDOLL_PARTS[i];
      const hip = SHAPES.brz.seats[2];
      const off = rot(qCar, [hip[0] + f.x, hip[1] + f.y, hip[2] + f.z]);
      const t = b.translation();
      expect(t.x).toBeCloseTo(crash.px + off[0], 5);
      expect(t.y).toBeCloseTo(crash.py + off[1], 5);
      expect(t.z).toBeCloseTo(crash.pz - 2000 + off[2], 4);
      const want = mul(qCar, { x: f.qx, y: f.qy, z: f.qz, w: f.qw });
      const q = b.rotation();
      expect(Math.abs(q.x * want.x + q.y * want.y + q.z * want.z + q.w * want.w)).toBeGreaterThan(0.999999);
    });
    physics.dispose();
  });

  it('every part gets the seeded launch: the pelvis its velocity, all parts its spin, as one rigid body', () => {
    const { physics, pool } = setup();
    const crash = crashAt(0, -0.2, 20);
    const ids = pool.eject(crash, 12345, [0, 3], []);
    expect(ids.length).toBe(2);
    const launch = ejectLaunch(12345, 3, crash, newLaunchVector());
    const bodies = pool.bodies(ids[1])!;
    const pel = bodies[0].translation();
    const lv = bodies[0].linvel();
    expect(lv.x).toBeCloseTo(launch.vx, 4);
    expect(lv.y).toBeCloseTo(launch.vy, 4);
    expect(lv.z).toBeCloseTo(launch.vz, 4);
    for (const b of bodies) {
      const w = b.angvel();
      expect([w.x, w.y, w.z].map((v) => +v.toFixed(4))).toEqual([launch.wx, launch.wy, launch.wz].map((v) => +v.toFixed(4)));
      const t = b.translation(), v = b.linvel();
      const r = [t.x - pel.x, t.y - pel.y, t.z - pel.z];
      expect(v.x).toBeCloseTo(launch.vx + launch.wy * r[2] - launch.wz * r[1], 4);
      expect(v.z).toBeCloseTo(launch.vz + launch.wx * r[1] - launch.wy * r[0], 4);
    }
    physics.dispose();
  });

  it('is deterministic: the same seed, crash and seats give identical initial part velocities in another world', () => {
    const run = (seats: number[]) => {
      const { physics, pool } = setup();
      const ids = pool.eject(crashAt(40, 0.1, 25), 0xdeadbeef, seats, []);
      const out = ids.map((id) => pool.bodies(id)!.map((b) => [b.translation(), b.linvel(), b.angvel()].map((v) => [v.x, v.y, v.z])));
      physics.dispose();
      return out;
    };
    const a = run([0, 1, 2, 3]);
    const b = run([0, 1, 2, 3]);
    expect(b).toEqual(a);
    expect(a[0][0][1]).not.toEqual(a[1][0][1]); // each seat flies its own way
  });

  it('creates nothing at crash time: body, collider and joint counts never change', () => {
    const { physics, pool, step } = setup();
    const w = physics.world;
    const counts = () => [w.bodies.len(), w.colliders.len(), w.impulseJoints.len()];
    const before = counts();
    expect(before[2]).toBe(RAGDOLL_POOL_SIZE * RAGDOLL_JOINTS.length);
    pool.eject(crashAt(0), 1, [0, 1, 2, 3], []);
    pool.eject(crashAt(0), 2, [0, 1, 2, 3], []);
    for (let i = 0; i < 10; i++) step();
    pool.releaseAll();
    pool.eject(crashAt(0), 3, [0, 1], []);
    expect(counts()).toEqual(before);
    physics.dispose();
  });

  it('ids increase and are never reused; releasing a stale id does nothing', () => {
    const { physics, pool } = setup();
    const a = [...pool.eject(crashAt(0), 1, [0, 1], [])];
    expect(pool.release(a[0])).toBe(true);
    expect(pool.release(a[0])).toBe(false);
    const b = [...pool.eject(crashAt(0), 2, [2], [])];
    expect(b[0]).toBeGreaterThan(a[1]);
    expect(pool.activeCount()).toBe(2);
    physics.dispose();
  });

  it('Low cap: at most 4; the oldest unfollowed goes first, the followed one never, nor ones from the same crash', () => {
    const { physics, pool } = setup();
    pool.setCap(RAGDOLL_CAP_LOW);
    const a = [...pool.eject(crashAt(0), 1, [0, 1, 2, 3], [])];
    expect(a.length).toBe(4);
    pool.followed = a[2];
    const b = [...pool.eject(crashAt(50), 2, [0, 1, 2, 3], [])];
    // A0, A1, A3 recycled for B0..B2; B3 would need a ragdoll from its own crash or the followed one.
    expect(b.length).toBe(3);
    expect(pool.activeCount()).toBe(4);
    expect(pool.bodies(a[2])).not.toBeNull();
    for (const id of [a[0], a[1], a[3]]) expect(pool.bodies(id)).toBeNull();
    // Back to 8, then down to 4 again: extra ones go at once, oldest first, followed kept.
    pool.setCap(RAGDOLL_POOL_SIZE);
    const c = [...pool.eject(crashAt(90), 3, [0, 1, 2, 3], [])];
    expect(pool.activeCount()).toBe(8);
    pool.setCap(RAGDOLL_CAP_LOW);
    expect(pool.activeCount()).toBe(4);
    expect(pool.bodies(a[2])).not.toBeNull();
    const snap = createSnapshot(new Set());
    const n = pool.fill(snap.ragdolls);
    expect(n).toBe(4);
    expect(snap.ragdolls.slice(0, n).map((r) => r.id).sort((x, y) => x - y)).toEqual([a[2], c[1], c[2], c[3]]);
    expect(snap.ragdolls.length).toBe(MAX_RAGDOLLS);
    physics.dispose();
  });

  it("own car's occupants ignore cars for EJECT_IGNORE_CAR_MS (they spawn inside the chassis), then collide with them", () => {
    const { physics, pool, step } = setup();
    const [id] = pool.eject(crashAt(0), 7, [0], [], true);
    const car = groups(GROUP.CAR, GROUP.WORLD | GROUP.TRAFFIC | GROUP.RAGDOLL);
    const touchesCar = () => pool.bodies(id)!.every((b) => interacts(b.collider(0).collisionGroups(), car));
    const touchesRoad = () => pool.bodies(id)!.every((b) => interacts(b.collider(0).collisionGroups(), groups(GROUP.WORLD, 0xffff)));
    expect(RAGDOLL_IGNORE_CAR_STEPS).toBe(18);
    expect(touchesCar()).toBe(false);
    expect(touchesRoad()).toBe(true);
    for (let i = 0; i < RAGDOLL_IGNORE_CAR_STEPS; i++) step();
    expect(touchesCar()).toBe(false);
    step();
    expect(touchesCar()).toBe(true);
    // Never other ragdolls (nor its own parts).
    const other = pool.bodies(id)![0].collider(0).collisionGroups();
    expect(interacts(other, other)).toBe(false);
    physics.dispose();
  });

  it("a remote crash's ragdolls never touch cars (they cannot shove the local car), only road and traffic", () => {
    const { physics, pool, step } = setup();
    const [id] = pool.eject(crashAt(0), 7, [0], []); // own defaults to false
    const car = groups(GROUP.CAR, GROUP.WORLD | GROUP.TRAFFIC | GROUP.RAGDOLL);
    const traffic = groups(GROUP.TRAFFIC, GROUP.CAR | GROUP.RAGDOLL);
    const all = (g: number) => pool.bodies(id)!.every((b) => interacts(b.collider(0).collisionGroups(), g));
    for (let i = 0; i < RAGDOLL_IGNORE_CAR_STEPS * 3; i++) {
      step();
      expect(pool.bodies(id)!.some((b) => interacts(b.collider(0).collisionGroups(), car))).toBe(false);
    }
    expect(all(traffic)).toBe(true);
    expect(all(groups(GROUP.WORLD, 0xffff))).toBe(true);
    // A recycled rig spawned for the own car gets the car back after the ignore time.
    pool.releaseAll();
    const [mine] = pool.eject(crashAt(0), 8, [1], [], true);
    for (let i = 0; i <= RAGDOLL_IGNORE_CAR_STEPS; i++) step();
    expect(pool.bodies(mine)!.every((b) => interacts(b.collider(0).collisionGroups(), car))).toBe(true);
    physics.dispose();
  });

  it('flung at 108 km/h, it lands and stays in one piece; knees and elbows bend only their own way', () => {
    const { physics, pool, step } = setup();
    const ids = pool.eject(crashAt(0, 0, 30), 99, [0, 1, 2, 3], []);
    const hingeJoints = RAGDOLL_JOINTS.filter((j) => j.revolute);
    const jointGap = (bodies: readonly RAPIER.RigidBody[], j: (typeof RAGDOLL_JOINTS)[number]) => {
      // World position of the joint seen from each side.
      const side = (k: number) => {
        const f = RAGDOLL_PARTS[k], b = bodies[k];
        const local = rot(conj({ x: f.qx, y: f.qy, z: f.qz, w: f.qw }), [j.at[0] - f.x, j.at[1] - f.y, j.at[2] - f.z]);
        const w = rot(b.rotation(), local), t = b.translation();
        return [t.x + w[0], t.y + w[1], t.z + w[2]];
      };
      const p = side(j.parent), c = side(j.child);
      return Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
    };
    /** How far a hinge is past straight and past fully bent (positive = beyond the limit), radians. */
    const hingePast = (bodies: readonly RAPIER.RigidBody[], j: (typeof RAGDOLL_JOINTS)[number]) => {
      const fp = RAGDOLL_PARTS[j.parent], fc = RAGDOLL_PARTS[j.child];
      const framep = mul(bodies[j.parent].rotation(), conj({ x: fp.qx, y: fp.qy, z: fp.qz, w: fp.qw }));
      const framec = mul(bodies[j.child].rotation(), conj({ x: fc.qx, y: fc.qy, z: fc.qz, w: fc.qw }));
      const rel = mul(conj(framep), framec);
      const angle = 2 * Math.atan2(rel.x, rel.w);
      // Straight is the knee's min (-X straightens it) and the elbow's max (+X straightens it).
      const knee = j.name.startsWith('knee');
      return { straight: knee ? j.x[0] - angle : angle - j.x[1], bent: knee ? angle - j.x[1] : j.x[0] - angle };
    };
    let gapSum = 0, gapN = 0, wideGaps = 0, worstGap = 0, hinges = 0, hyper = 0;
    for (let s = 0; s < 60 * 10; s++) {
      step();
      for (const id of ids) {
        const bodies = pool.bodies(id)!;
        for (const j of RAGDOLL_JOINTS) {
          const gap = jointGap(bodies, j);
          worstGap = Math.max(worstGap, gap);
          gapSum += gap; gapN++;
          if (gap > 0.05) wideGaps++;
        }
        for (const j of hingeJoints) {
          hinges++;
          if (hingePast(bodies, j).straight > 0.15) hyper++;
        }
      }
    }
    // Joints hold: a mean gap of millimetres. Sliding at ~30 m/s the road's CCD can hold one part back
    // for a step (see ragdoll.ts), opening a joint by at most speed x 1/60 s for a frame or two.
    expect(gapSum / gapN).toBeLessThan(0.015);
    expect(wideGaps / gapN).toBeLessThan(0.08);
    expect(worstGap).toBeLessThan(40 / 60);
    // Hyperextension only in rare one-frame blips (same cause).
    expect(hyper / hinges).toBeLessThan(0.02);
    for (const id of ids) {
      const bodies = pool.bodies(id)!;
      // At rest: joints closed (within the 2-4 cm the boxes overlap at a joint), hinges within their
      // limits, nothing sunk into the ground.
      for (const j of RAGDOLL_JOINTS) expect(jointGap(bodies, j)).toBeLessThan(0.03);
      for (const j of hingeJoints) {
        const past = hingePast(bodies, j);
        expect(past.straight).toBeLessThan(0.05);
        expect(past.bent).toBeLessThan(0.05);
      }
      for (const b of bodies) {
        expect(b.translation().y).toBeGreaterThan(-0.05);
        expect(b.translation().y).toBeLessThan(1);
        const v = b.linvel();
        expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(0.5);
      }
    }
    physics.dispose();
  });

  // P6: what is drawn (the simulation itself lets a joint open for a frame when a part is held back at speed).
  it('is drawn in one piece at any speed: joints closed, the body as a whole where the simulation has it', () => {
    for (const speed of [15, 30, 45]) {
      const { physics, pool, step } = setup();
      const [id] = pool.eject(crashAt(0, 0, speed), 99 + speed, [0], []);
      const snap = createSnapshot(new Set());
      let apart = 0;
      for (let s = 0; s < 60 * 6; s++) {
        step();
        pool.fill(snap.ragdolls);
        const parts = snap.ragdolls[0].parts, bodies = pool.bodies(id)!;
        for (const j of RAGDOLL_JOINTS) {
          const side = (k: number) => {
            const f = RAGDOLL_PARTS[k], q = parts[k];
            const local = rot(conj({ x: f.qx, y: f.qy, z: f.qz, w: f.qw }), [j.at[0] - f.x, j.at[1] - f.y, j.at[2] - f.z]);
            const w = rot({ x: q.qx, y: q.qy, z: q.qz, w: q.qw }, local);
            return [q.x + w[0], q.y + w[1], q.z + w[2]];
          };
          const p = side(j.parent), c = side(j.child);
          apart = Math.max(apart, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
        }
        let drawn = 0, real = 0, mass = 0;
        bodies.forEach((b, i) => { drawn += parts[i].z * b.mass(); real += b.translation().z * b.mass(); mass += b.mass(); });
        expect(Math.abs(drawn - real) / mass).toBeLessThan(1e-3);
      }
      expect(apart).toBeLessThan(1e-3);
      physics.dispose();
    }
  });

  it('holds itself together in the air and goes limp when it hits the road', () => {
    const calm: number[] = [], loose: number[] = [];
    for (let c = 0; c < 6; c++) {
      const { physics, pool, step } = setup();
      const [id] = pool.eject({ ...crashAt(0, 0, 30), py: 1.5, vy: 2 }, 40 + c, [c % 4], []);
      const bodies = pool.bodies(id)!;
      let hit = -1;
      for (let s = 0; s < 120; s++) {
        const before = bodies[0].linvel().y;
        step();
        if (hit < 0 && Math.abs(bodies[0].linvel().y - before) > 2) hit = s;
        let bend = 0;
        for (const j of RAGDOLL_JOINTS) {
          const a = bodies[j.parent].angvel(), b = bodies[j.child].angvel();
          bend += Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / RAGDOLL_JOINTS.length;
        }
        if (hit < 0 && s > 5) calm.push(bend);
        else if (hit >= 0 && s < hit + 30) loose.push(bend);
      }
      expect(hit).toBeGreaterThan(20);
      expect(pool.tension(id)).toBe('limp');
      physics.dispose();
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(mean(calm)).toBeLessThan(2);
    expect(mean(loose)).toBeGreaterThan(2 * mean(calm));
  });

  it('comes to lie completely still, every one of them, and stirs again when something pushes it', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { physics, pool, step } = setup(), ids = pool.eject({ ...crashAt(0, 0, 30), py: 0.57 + 0.12 * seed }, seed * 31, [0, 1, 2, 3], []);
      for (let i = 0; i < 60 * 9; i++) step();
      for (const id of ids) { expect(pool.tension(id), `seed ${seed}`).toBe('still'); for (const b of pool.bodies(id)!) { const v = b.linvel(); expect(Math.hypot(v.x, v.y, v.z), `seed ${seed}`).toBeLessThan(0.12); } }
      const b = pool.bodies(ids[0])!; for (const x of b) x.setLinvel({ x: 0, y: 1, z: 6 }, true); step(); expect(pool.tension(ids[0])).toBe('limp');
      physics.dispose();
    }
  });

  it('a recycled one starts tense again', () => {
    const { physics, pool, step } = setup();
    const [a] = pool.eject(crashAt(0), 1, [0], []);
    expect(pool.tension(a)).toBe('tense');
    for (let i = 0; i < 150; i++) step();
    expect(['limp', 'still']).toContain(pool.tension(a));
    pool.releaseAll();
    const [b] = pool.eject(crashAt(0), 2, [0], []);
    expect(pool.tension(b)).toBe('tense');
    physics.dispose();
  });

  it('a ragdoll that falls out of the world (no road under it) is released', () => {
    const { physics, pool, step } = setup(-9.81, false);
    pool.eject(crashAt(0), 1, [0], []);
    let steps = 0;
    while (pool.activeCount() > 0 && steps < 600) { step(); steps++; }
    expect(pool.activeCount()).toBe(0);
    // Free fall to RAGDOLL_FALL_LIMIT below the road takes about sqrt(2 * 30 / 9.81) = 2.5 s.
    expect(steps).toBeGreaterThan(60 * 2);
    expect(RAGDOLL_FALL_LIMIT).toBe(30);
    physics.dispose();
  });

  it('a floating-origin shift moves bodies and both poses', () => {
    const { physics, pool, step } = setup();
    const [id] = pool.eject(crashAt(0), 1, [0], []);
    step();
    const snap = createSnapshot(new Set());
    pool.fill(snap.ragdolls);
    const before = { prev: snap.ragdolls[0].prev[0].z, curr: snap.ragdolls[0].parts[0].z, body: pool.bodies(id)![0].translation().z };
    pool.shiftZ(-1000);
    pool.fill(snap.ragdolls);
    expect(snap.ragdolls[0].prev[0].z).toBeCloseTo(before.prev - 1000, 6);
    expect(snap.ragdolls[0].parts[0].z).toBeCloseTo(before.curr - 1000, 6);
    expect(pool.bodies(id)![0].translation().z).toBeCloseTo(before.body - 1000, 3);
    physics.dispose();
  });
});
