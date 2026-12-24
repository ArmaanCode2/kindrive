// The road one drives on is built ahead of the car, its numbers a moment before the step that needs them (colliderStreamer.ts):
// what physics gets must be the same as if all of it were worked out in that step, or two players would not drive on the same road.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../src/physics/physics';
import { createChunkBuffers, writeChunkCollider } from '../../src/world/chunkGeometry';
import { ChunkCollider } from '../../src/world/chunkPhysics';
import { ColliderStreamer } from '../../src/world/colliderStreamer';
import { Road } from '../../src/world/road';

beforeAll(() => initPhysics());

describe('ColliderStreamer', () => {
  it('gives physics the same road whether its numbers were ready or not, also after a jump, a turn back and on another road', () => {
    const road = new Road(5), streamer = new ColliderStreamer(road, new PhysicsWorld()), fresh = createChunkBuffers(); let built = 0;
    const rebuild = vi.spyOn(ChunkCollider.prototype, 'rebuild').mockImplementation((b, z0) => {
      writeChunkCollider(road, z0, fresh); built++;
      expect(b.kind).toBe(fresh.kind); expect(b.collider.vertices).toEqual(fresh.collider.vertices); expect(b.walls).toEqual(fresh.walls);
      if (fresh.kind === 1) expect(b.tube).toEqual(fresh.tube);
    });
    try {
      streamer.update(1000); expect(built).toBe(6);
      for (let z = 1000; z < 1400; z += 0.7) expect(streamer.update(z, 1)).toBeLessThan(2);
      expect(built).toBe(10);
      for (let z = 1400; z > 1150; z -= 0.7) streamer.update(z, 1);
      streamer.update(9480); streamer.update(9490, 1); // (the next one's numbers are ready)
      road.reseed(99); streamer.clear(); streamer.update(9490);
      for (let z = 9490; z < 9800; z += 1.2) streamer.update(z, 1);
      expect(streamer.covers(9800)).toBe(true); expect(built).toBeGreaterThan(24);
    } finally { rebuild.mockRestore(); }
  });
});
