import { describe, expect, it } from 'vitest';
import { ASPHALT_INNER, CHUNK, createChunkBuffers, writeChunk, writeChunkCollider, terrainHeight, woodland } from '../src/world/chunkGeometry';
import { Road, ROAD } from '../src/world/road';

/** How far (x, z) lies to the left of the median, square to the road at z0. */
function across(road: Road, z0: number, x: number, z: number): number {
  const t = road.tangent(z0);
  return (x - road.lateral(z0)) * t.z - (z - 0) * t.x;
}

describe('chunk geometry', () => {
  const road = new Road(42);

  it('allocates fixed-size buffers that every chunk reuses', () => {
    const a = createChunkBuffers();
    const sizes = [a.road.positions.length, a.decor.positions.length, a.collider.vertices.length];
    writeChunk(road, 0, a);
    writeChunk(road, 5000, a);
    expect([a.road.positions.length, a.decor.positions.length, a.collider.vertices.length]).toEqual(sizes);
  });

  it('joins neighbouring chunks without gaps (last row of one = first row of the next)', () => {
    const a = createChunkBuffers();
    const b = createChunkBuffers();
    const z0 = 1200;
    writeChunk(road, z0, a);
    writeChunk(road, z0 + CHUNK.length, b);
    const perRow = CHUNK.roadVertsPerRow;
    const lastRow = (CHUNK.rows - 1) * perRow;
    for (let v = 0; v < perRow; v++) {
      const ax = a.road.positions[(lastRow + v) * 3];
      const ay = a.road.positions[(lastRow + v) * 3 + 1];
      const az = a.road.positions[(lastRow + v) * 3 + 2] + z0;
      const bx = b.road.positions[v * 3];
      const by = b.road.positions[v * 3 + 1];
      const bz = b.road.positions[v * 3 + 2] + z0 + CHUNK.length;
      // Positions are stored as float32 relative to each chunk's origin: 0.1 mm is far below visible.
      expect(Math.abs(ax - bx)).toBeLessThan(1e-4);
      expect(Math.abs(ay - by)).toBeLessThan(1e-4);
      expect(Math.abs(az - bz)).toBeLessThan(1e-4);
    }
  });

  it('places the asphalt at the road elevation, relative to the chunk origin', () => {
    const buf = createChunkBuffers();
    const z0 = 3000;
    writeChunk(road, z0, buf);
    const row = 4;
    const z = z0 + row * CHUNK.step;
    const y = buf.road.positions[row * CHUNK.roadVertsPerRow * 3 + 1];
    expect(y).toBeCloseTo(road.elevation(z), 6);
  });

  it('covers both carriageways out to the paved shoulder edge', () => {
    const buf = createChunkBuffers();
    writeChunk(road, 0, buf);
    let minX = Infinity, maxX = -Infinity;
    for (let v = 0; v < CHUNK.roadVertsPerRow; v++) {
      const x = across(road, 0, buf.road.positions[v * 3], buf.road.positions[v * 3 + 2]);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    expect(minX).toBeCloseTo(-ROAD.outerEdge, 3);
    expect(maxX).toBeCloseTo(ROAD.outerEdge, 3);
  });

  it('runs the asphalt right up to the median barrier foot (no see-through gap)', () => {
    const buf = createChunkBuffers();
    writeChunk(road, 0, buf);
    const innerX = across(road, 0, buf.road.positions[1 * 3], buf.road.positions[1 * 3 + 2]);
    expect(innerX).toBeCloseTo(-ASPHALT_INNER, 3);
  });

  it('includes the far terrain on both sides in the collider (a car thrown over the rail lands on ground)', () => {
    const buf = createChunkBuffers();
    writeChunk(road, 0, buf);
    const used = new Set(buf.collider.indices);
    // Row 0 vertices 14 and 15 are the far terrain points on each side.
    expect(used.has(14)).toBe(true);
    expect(used.has(15)).toBe(true);
  });

  it('starts the terrain exactly at the asphalt edge on both sides (no sky gap)', () => {
    const buf = createChunkBuffers();
    writeChunk(road, 0, buf);
    const asphaltOuterLeft = buf.road.positions[0];
    const asphaltOuterRight = buf.road.positions[3 * 3];
    const xs: number[] = [];
    for (let v = 0; v < CHUNK.decorVertsPerRow; v++) xs.push(buf.decor.positions[v * 3]);
    const nearest = (x: number) => Math.min(...xs.map((d) => Math.abs(d - x)));
    expect(nearest(asphaltOuterLeft)).toBeLessThan(1e-3);
    expect(nearest(asphaltOuterRight)).toBeLessThan(1e-3);
  });

  it('winds every visible triangle to face the same way as its lighting normal (nothing back-face culled)', () => {
    const buf = createChunkBuffers();
    writeChunk(road, 0, buf);
    for (const mesh of [buf.road, buf.decor]) {
      const p = mesh.positions, n = mesh.normals, idx = mesh.indices;
      let wrong = 0;
      for (let t = 0; t < idx.length; t += 3) {
        const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
        const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
        const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
        const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
        const dot = gx * n[a * 3] + gy * n[a * 3 + 1] + gz * n[a * 3 + 2];
        if (dot <= 0) wrong++;
      }
      expect(wrong).toBe(0);
    }
  });

  it('writes the same collider vertices on the collision-only path as the full path', () => {
    const full = createChunkBuffers();
    const lean = createChunkBuffers();
    writeChunk(road, 4200, full);
    writeChunkCollider(road, 4200, lean);
    expect(Array.from(lean.collider.vertices)).toEqual(Array.from(full.collider.vertices));
  });

  it('produces collider indices that stay inside the vertex array', () => {
    const buf = createChunkBuffers();
    writeChunk(road, 777, buf);
    const nVerts = buf.collider.vertices.length / 3;
    for (const i of buf.collider.indices) expect(i).toBeLessThan(nVerts);
  });
});

describe('the land beside the road', () => {
  const road = new Road(11);
  it('falls gently beside the road, and has hills beyond', () => {
    let near = 0, lo = Infinity, hi = -Infinity;
    for (let z = 0; z < 6000; z += 45) for (const side of [-1, 1]) {
      near = Math.max(near, Math.abs(terrainHeight(road, z, side * (ROAD.outerEdge + 10)) - road.elevation(z)));
      const far = terrainHeight(road, z, side * (ROAD.outerEdge + 160)) - road.elevation(z); lo = Math.min(lo, far); hi = Math.max(hi, far);
    }
    expect(near).toBeLessThan(1.3); expect(hi - lo).toBeGreaterThan(12); expect(lo).toBeGreaterThan(-6);
  });
  it('lies where a thrown body comes to rest: the ground on screen is the ground of physics, as far as anyone flies', () => {
    const buf = createChunkBuffers(); let worst = 0;
    for (const z0 of [0, 700, 5300]) {
      writeChunk(road, z0, buf);
      const v = buf.collider.vertices, perRow = v.length / 3 / CHUNK.rows;
      for (let r = 0; r < CHUNK.rows; r++) for (const [side, near, far] of [[-1, 12, 14], [1, 13, 15]]) {
        const h = (k: number) => v[(r * perRow + k) * 3 + 1], z = z0 + r * CHUNK.step;
        for (let d = 1; d <= 34; d += 0.5) worst = Math.max(worst, Math.abs(terrainHeight(road, z, side * (ROAD.outerEdge + 0.2 + d)) - (h(near) + ((h(far) - h(near)) * (d - 1)) / 129)));
      }
    }
    expect(worst).toBeLessThan(0.06);
  });
  it('has slopes, not steps: neighbouring rows differ little', () => {
    let worst = 0;
    for (let z = 0; z < 4000; z += 5) worst = Math.max(worst, Math.abs(terrainHeight(road, z + 5, 200) - terrainHeight(road, z, 200)));
    expect(worst).toBeLessThan(1.6);
  });
  it('has woods and open land', () => {
    let wood = 0, open = 0, n = 0;
    for (let z = 0; z < 20000; z += 40) for (const o of [-80, 60, 200]) { const w = woodland(3, z, o); n++; if (w > 0.8) wood++; if (w < 0.05) open++; }
    expect(wood / n).toBeGreaterThan(0.15); expect(open / n).toBeGreaterThan(0.15);
  });
});
