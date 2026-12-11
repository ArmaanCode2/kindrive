import { describe, expect, it } from 'vitest';
import { CHUNK, createChunkBuffers, terrainHeight, writeChunk } from '../src/world/chunkGeometry';
import { laneQuaternion } from '../src/traffic/lanePose';
import { Road } from '../src/world/road';

function rotate(q: { x: number; y: number; z: number; w: number }, v: [number, number, number]): [number, number, number] {
  // v' = q v q*
  const [vx, vy, vz] = v;
  const { x, y, z, w } = q;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

describe('terrainHeight', () => {
  it('matches the terrain mesh at every vertex of a row (trees sit on the ground)', () => {
    const road = new Road(42);
    const buf = createChunkBuffers();
    const z0 = 3000;
    writeChunk(road, z0, buf);
    const row = 7;
    const z = z0 + row * CHUNK.step;
    const base = row * CHUNK.decorVertsPerRow;
    // Terrain vertices are the last 2 * N of the row: first the right side, then the left side.
    const n = (CHUNK.decorVertsPerRow - 14) / 2;
    for (let k = 0; k < 2 * n; k++) {
      const vi = base + 14 + k;
      const x = buf.decor.positions[vi * 3];
      const y = buf.decor.positions[vi * 3 + 1];
      const offset = x - road.lateral(z); // the road runs almost straight here, so offset ~ x - centre
      expect(terrainHeight(road, z, offset)).toBeCloseTo(y, 0);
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
