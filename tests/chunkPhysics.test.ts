import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, RAPIER } from '../src/physics/physics';
import { createChunkBuffers, writeChunk } from '../src/world/chunkGeometry';
import { ChunkCollider } from '../src/world/chunkPhysics';
import { Road, ROAD } from '../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

function dropBoxOnChunk(originZ: number): { restY: number; roadY: number } {
  const road = new Road(42);
  const physics = new PhysicsWorld();
  physics.originZ = originZ;
  const buf = createChunkBuffers();
  const z0 = 2000;
  writeChunk(road, z0, buf);
  const chunk = new ChunkCollider(physics);
  chunk.rebuild(buf, z0);

  const zWorld = z0 + 50;
  const p = road.pointAt(zWorld, ROAD.laneOffset(1, -1));
  const body = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + 3, physics.localZ(p.z)),
  );
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5), body);
  for (let i = 0; i < 180; i++) physics.step();
  const restY = body.translation().y;
  physics.dispose();
  return { restY, roadY: road.elevation(zWorld) };
}

describe('chunk collider', () => {
  it('holds a box up at the road surface', () => {
    const { restY, roadY } = dropBoxOnChunk(0);
    expect(restY).toBeCloseTo(roadY + 0.5, 1);
  });

  it('works the same after a floating-origin shift', () => {
    const { restY, roadY } = dropBoxOnChunk(1500);
    expect(restY).toBeCloseTo(roadY + 0.5, 1);
  });
});
