import { describe, expect, it } from 'vitest';
import { ASPHALT_INNER, CHUNK, createChunkBuffers, writeChunk, writeChunkCollider, terrainHeight, woodland, TERRAIN_FROM, TERRAIN_OFFSETS } from '../src/world/chunkGeometry';
import { CANYON, COAST, kindOf, MOUNTAIN, REGION, regionAt, regionEnd, regionStart, seaLevel, seaSide, shareOf } from '../src/world/regions';
import { Road, ROAD, roadSeedOf } from '../src/world/road';
import { workNear } from '../src/world/works';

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
    // The last point of each side in the first row: 100 m outside the rail.
    const perRow = buf.collider.vertices.length / 3 / CHUNK.rows, side = (perRow - 4) / 2;
    for (const v of [3 + side, 3 + 2 * side]) { expect(used.has(v)).toBe(true); expect(Math.abs(buf.collider.vertices[v * 3] - road.lateral(0))).toBeGreaterThan(100); }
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
    for (const z0 of [0, 600, 1300, 2300, 3000, 3700, 4800]) { writeChunk(road, z0, buf); for (const mesh of [buf.road, buf.decor]) {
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
    } }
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
  /** Height of the ground against the road, `d` metres outside the rail. */
  const h = (z: number, side: number, d: number) => terrainHeight(road, z, side * (ROAD.outerEdge + 0.2 + d)) - road.elevation(z);
  it('is level right beside the road in every country, and has hills beyond', () => {
    let near = 0, lo = Infinity, hi = -Infinity;
    for (let z = 0; z < 12000; z += 15) for (const side of [-1, 1]) { if (!workNear(road.seed, z, 5)) near = Math.max(near, Math.abs(h(z, side, 3))); if (z < 500) { const far = h(z, side, 160); lo = Math.min(lo, far); hi = Math.max(hi, far); } }
    expect(near).toBeLessThan(0.9); expect(hi - lo).toBeGreaterThan(6); expect(lo).toBeGreaterThan(-6);
  });
  it('is the same ground on screen and in physics, as far as anyone flies', () => {
    const buf = createChunkBuffers(); let checked = 0;
    for (const z0 of [0, 600, 1200, 2300, 3700, 4800]) {
      writeChunk(road, z0, buf);
      const v = buf.collider.vertices, perRow = v.length / 3 / CHUNK.rows, points = (perRow - 4) / 2, d = buf.decor.positions, seen = TERRAIN_OFFSETS.length;
      for (let row = 0; row < CHUNK.rows; row++) for (const side of [0, 1]) for (let i = 1; i <= points; i++) {
        const a = (row * perRow + 4 + side * points + i - 1) * 3, b = (row * CHUNK.decorVertsPerRow + TERRAIN_FROM + side * seen + i) * 3;
        for (let k = 0; k < 3; k++) if (Math.abs(v[a + k] - d[b + k]) > 1e-3) throw new Error(`apart at ${z0} row ${row} point ${i}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(2000);
  });
  it('has slopes, not steps: neighbouring rows differ little, but for the rock', () => {
    let worst = 0, rock = 0, peaks = 0;
    for (let z = 0; z < 12000; z += 5) for (const side of [-1, 1]) { const step = Math.abs(h(z + 5, side, 187) - h(z, side, 187)); if (workNear(road.seed, z, 135)) continue; /* (a gorge) */ if (shareOf(road.seed, z, MOUNTAIN) > 0) peaks = Math.max(peaks, step); else if (shareOf(road.seed, z, CANYON) + shareOf(road.seed, z, COAST) > 0) rock = Math.max(rock, step); else worst = Math.max(worst, step); }
    expect(worst).toBeLessThan(2); expect(rock).toBeLessThan(5); expect(peaks).toBeLessThan(8);
  });
  it('is another country every kilometre: rock walls in the canyon, the sea along the coast', () => {
    let wall = 0, n = 0;
    for (let z = REGION.first; z < 30000; z += 10) {
      const k = regionAt(z), kind = kindOf(road.seed, k), inside = Math.min(z - regionStart(k), regionEnd(k) - z) > 100;
      if (!inside) continue;
      if (kind === CANYON) { n++; if (Math.min(h(z, -1, 17), h(z, 1, 17)) > 6) wall++; }
      if (kind === COAST) { const side = seaSide(road.seed, k), sea = seaLevel(road, k) - road.elevation(z); expect(sea).toBeLessThan(-6); expect(h(z, side, 60)).toBeLessThan(sea - 1); expect(h(z, side, 200)).toBeLessThan(sea - 1); expect(h(z, side, 4)).toBeGreaterThan(sea + 4); }
    }
    expect(wall / n).toBeGreaterThan(0.9);
  });
  it('on every road the sea stays under the road and in its place, and the land beside the road is level', () => {
    for (let run = 1; run <= 40; run++) {
      const r = new Road(roadSeedOf(run * 7717)), at = (z: number, side: number, d: number) => terrainHeight(r, z, side * (ROAD.outerEdge + 0.2 + d)) - r.elevation(z); let near = 0;
      for (let z = -200; z < 6000; z += 40) {
        const k = regionAt(z), kind = kindOf(r.seed, k), inside = Math.min(z - regionStart(k), regionEnd(k) - z) > 100;
        for (const side of [-1, 1]) if (!workNear(r.seed, z, 5)) near = Math.max(near, Math.abs(at(z, side, 3))); // (beside a high bridge there is nothing)
        if (kind !== COAST || !inside) continue;
        const side = seaSide(r.seed, k), sea = seaLevel(r, k) - r.elevation(z);
        expect(sea, `run ${run} at ${z}`).toBeLessThan(-6); expect(at(z, side, 60), `run ${run} at ${z}`).toBeLessThan(sea - 1); expect(at(z, side, 4)).toBeGreaterThan(sea + 4);
      }
      expect(near, `run ${run}`).toBeLessThan(1.2); // (the bank down to the sea where the road runs high above it; everywhere else it is less)
    }
  });
  it('has woods and open land', () => {
    let wood = 0, open = 0, n = 0;
    for (let z = 0; z < 20000; z += 40) for (const o of [-80, 60, 200]) { const w = woodland(3, z, o); n++; if (w > 0.8) wood++; if (w < 0.05) open++; }
    expect(wood / n).toBeGreaterThan(0.15); expect(open / n).toBeGreaterThan(0.15);
  });
});
