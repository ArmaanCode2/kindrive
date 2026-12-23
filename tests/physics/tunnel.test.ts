// Tunnels and high bridges as bodies meet them: nothing leaves a tube, nothing gets behind its lining, the railing of a
// bridge holds what the guardrail holds, and what falls beside a bridge lands in the valley.
import { beforeAll, describe, expect, it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CHUNK, createChunkBuffers, terrainHeight, underDeck, writeChunkCollider } from '../../src/world/chunkGeometry';
import { ChunkCollider } from '../../src/world/chunkPhysics';
import { Road, ROAD } from '../../src/world/road';
import { BRIDGE, firstWorks, TUNNEL, workNear } from '../../src/world/works';
import { VAULT_HEIGHT } from '../../src/world/worksGeometry';

beforeAll(async () => { await initPhysics(); });

const SEED = 4, road = new Road(SEED), RAIL = ROAD.outerEdge + 0.2;

/** The road's colliders from 200 m before `from` to 200 m behind `to`, with the origin at the first of them. */
function built(from: number, to: number): { physics: PhysicsWorld; chunks: ChunkCollider[] } {
  const physics = new PhysicsWorld(), chunks: ChunkCollider[] = [], buf = createChunkBuffers();
  physics.originZ = from - 200;
  for (let z0 = from - 200; z0 < to + 200; z0 += CHUNK.length) { const c = new ChunkCollider(physics); writeChunkCollider(road, z0, buf); c.rebuild(buf, z0); chunks.push(c); }
  return { physics, chunks };
}

/** A box of 0.6 m at a place beside the road, thrown sideways (left positive), up and along it, m/s. It meets the road only, not the others. */
function thrown(physics: PhysicsWorld, z: number, offset: number, up: number, side: number, rise: number, along: number): RAPIER.RigidBody {
  const p = road.pointAt(z, offset), t = road.tangent(z);
  const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setTranslation(p.x, p.y + up, physics.localZ(p.z)).setLinvel(side * t.z + along * t.x, rise, -side * t.x + along * t.z));
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.3, 0.3, 0.3).setCollisionGroups(groups(GROUP.CAR, GROUP.WORLD)), body);
  return body;
}
/** `along`: how far along the road (a tunnel's mouth is square to it), `off`: beside its middle, `up`: above it. */
const where = (physics: PhysicsWorld, b: RAPIER.RigidBody): { along: number; off: number; up: number } => {
  const t = b.translation(), z = t.z + physics.originZ, off = road.offsetAt(t.x, z), s = road.lateralSlope(z), along = z + (off * s) / Math.sqrt(1 + s * s);
  return { along, off, up: t.y - road.elevation(along) };
};

describe('a tunnel', () => {
  const w = { ...workNear(SEED, firstWorks(SEED).tunnel + 50, 0)! }, { from, to } = w; // (a copy: the original is filled anew)

  it('is closed all round: whatever flies about in it stays between its walls and under its vault', () => {
    expect(w.kind).toBe(TUNNEL);
    const { physics } = built(from, to), bodies: RAPIER.RigidBody[] = [];
    for (let z = from + 30; z < to - 30; z += 17) for (const [side, rise] of [[25, 0], [-25, 0], [0, 25], [18, 18], [-18, 18], [22, 8], [-22, 8]]) bodies.push(thrown(physics, z, side < 0 ? -5 : 5, 1.5, side, rise, 0));
    for (let i = 0; i < 240; i++) {
      physics.step();
      for (const b of bodies) {
        const p = where(physics, b);
        if (p.along < from + 2 || p.along > to - 2) continue; // (on its way out through a mouth)
        if (Math.abs(p.off) > RAIL + 0.3 || p.up > VAULT_HEIGHT + 0.6 || p.up < -0.3) throw new Error(`out of the tunnel after ${i} steps: ${JSON.stringify(p)}`);
      }
    }
    physics.dispose();
  });

  it('has jambs: nothing slides along beside the rail into the space behind the lining', () => {
    const { physics } = built(from, to), bodies = [-1, 1].flatMap((side) => [1.2, 2.4, 4].map((out) => thrown(physics, from - 12, side * (RAIL + 0.3 + out), 0.8, 0, 0, 22)));
    for (let i = 0; i < 180; i++) physics.step();
    for (const b of bodies) expect(where(physics, b).along).toBeLessThan(from + 1);
    physics.dispose();
  });

  it('leaves nothing behind when its chunk goes on to stand in the open', () => {
    const physics = new PhysicsWorld(), buf = createChunkBuffers(), c = new ChunkCollider(physics);
    writeChunkCollider(road, 1000, buf); c.rebuild(buf, 1000); expect(c.tube).toHaveLength(0);
    writeChunkCollider(road, from, buf); c.rebuild(buf, from); expect(c.tube.filter((x) => x.isEnabled()).length).toBe((CHUNK.rows - 1) * 3 + 2); // (one mouth of two jambs)
    writeChunkCollider(road, 1000, buf); c.rebuild(buf, 1000); expect(c.tube.some((x) => x.isEnabled())).toBe(false);
    physics.dispose();
  });
});

describe('a high bridge', () => {
  const w = { ...workNear(SEED, firstWorks(SEED).bridge + 50, 0)! }, middle = (w.from + w.to) / 2;

  it('its railing holds a body thrown against it, on both sides, all along', () => {
    expect(w.kind).toBe(BRIDGE);
    const { physics } = built(w.from, w.to), bodies: RAPIER.RigidBody[] = [];
    for (let z = w.from + 3; z < w.to; z += 11) for (const side of [-1, 1]) { const b = thrown(physics, z, side * 9, 0.5, side * 12, 0, 20); b.lockRotations(true, true); b.collider(0).setFriction(0); bodies.push(b); }
    for (let i = 0; i < 180; i++) physics.step();
    for (const b of bodies) { const p = where(physics, b); expect(Math.abs(p.off)).toBeLessThan(RAIL); expect(p.up).toBeGreaterThan(0); expect(p.up).toBeLessThan(1.2); }
    physics.dispose();
  });

  it('what goes over it falls to the floor of the valley and lies there', () => {
    const { physics } = built(w.from, w.to), bodies = [-1, 1].flatMap((side) => [19, 30, 60].map((off) => thrown(physics, middle + 25, side * off, 0, 0, 0, 0)));
    for (let i = 0; i < 480; i++) physics.step();
    for (const b of bodies) {
      const p = where(physics, b), under = Math.abs(p.off) < RAIL + 4; // (some roll under the bridge)
      const ground = (under ? underDeck(road, p.along) : terrainHeight(road, p.along, p.off)) - road.elevation(p.along);
      expect(ground).toBeLessThan(-25); expect(p.up).toBeGreaterThan(ground - 0.6); expect(p.up).toBeLessThan(ground + 1.5);
    }
    physics.dispose();
  });
});
