import { describe, expect, it } from 'vitest';
import { CHUNK, createChunkBuffers, TERRAIN_FROM, TERRAIN_OFFSETS, terrainHeight, writeChunk } from '../src/world/chunkGeometry';
import { laneQuaternion } from '../src/traffic/lanePose';
import { Road, ROAD } from '../src/world/road';

function rotate(q: { x: number; y: number; z: number; w: number }, v: [number, number, number]): [number, number, number] {
  // v' = q v q*
  const [vx, vy, vz] = v;
  const { x, y, z, w } = q;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

describe('terrainHeight', () => {
  it('matches the terrain mesh at every vertex of a row (trees sit on the ground)', () => {
    const road = new Road(42), buf = createChunkBuffers(), n = TERRAIN_OFFSETS.length;
    for (const z0 of [200, 1500, 2300, 3700, 5000]) {
      writeChunk(road, z0, buf);
      for (const row of [0, 7, 20]) for (const side of [0, 1]) for (let i = 0; i < n; i++) {
        const y = buf.decor.positions[(row * CHUNK.decorVertsPerRow + TERRAIN_FROM + side * n + i) * 3 + 1];
        expect(terrainHeight(road, z0 + row * CHUNK.step, (side * 2 - 1) * (ROAD.outerEdge + 0.2 + TERRAIN_OFFSETS[i])), `${z0} ${row} ${i}`).toBeCloseTo(y, 2);
      }
    }
  });
});

describe('laneQuaternion', () => {
  it('is the identity for a straight, flat lane toward +Z', () => {
    const q = laneQuaternion(0, 1, 0, false, { x: 0, y: 0, z: 0, w: 1 });
    expect(q.w).toBeCloseTo(1, 9);
  });
  it('points the nose along the lane direction', () => {
    const t = { x: 0.15, z: Math.sqrt(1 - 0.15 * 0.15) };
    const f = rotate(laneQuaternion(t.x, t.z, 0, false, { x: 0, y: 0, z: 0, w: 1 }), [0, 0, 1]);
    expect(f[0]).toBeCloseTo(t.x, 6);
    expect(f[2]).toBeCloseTo(t.z, 6);
  });
  it('tilts the nose up on an uphill grade, for both directions of travel', () => {
    const up = rotate(laneQuaternion(0, 1, 0.05, false, { x: 0, y: 0, z: 0, w: 1 }), [0, 0, 1]);
    expect(up[1]).toBeCloseTo(0.05 / Math.sqrt(1 + 0.0025), 6);
    // Oncoming car on the same slope (road rising toward +Z) drives downhill toward -Z: nose down.
    const on = rotate(laneQuaternion(0, 1, 0.05, true, { x: 0, y: 0, z: 0, w: 1 }), [0, 0, 1]);
    expect(on[2]).toBeLessThan(0);
    expect(on[1]).toBeCloseTo(-0.05 / Math.sqrt(1 + 0.0025), 6);
  });
});
