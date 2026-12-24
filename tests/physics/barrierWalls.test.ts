// The road's barrier collision (median and guardrails): tapered convex blocks per 5 m that overlap their
// neighbours, also across chunk seams, line up with the drawn barriers, and a one-sided (oriented) road mesh.
import { beforeAll, describe, expect, it } from 'vitest';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import {
  BARRIER_WALLS, CHUNK, createChunkBuffers, WALL_BOXES, WALL_FLOATS, WALL_HALF_LENGTH, WALL_NARROWS, WALL_TAPER, writeChunkCollider,
} from '../../src/world/chunkGeometry';
import { ChunkCollider, wallBlockPoints } from '../../src/world/chunkPhysics';
import { Road, ROAD } from '../../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

interface Q { x: number; y: number; z: number; w: number }
function rot(q: Q, v: [number, number, number]): [number, number, number] {
  const tx = 2 * (q.y * v[2] - q.z * v[1]), ty = 2 * (q.z * v[0] - q.x * v[2]), tz = 2 * (q.x * v[1] - q.y * v[0]);
  return [v[0] + q.w * tx + (q.y * tz - q.z * ty), v[1] + q.w * ty + (q.z * tx - q.x * tz), v[2] + q.w * tz + (q.x * ty - q.y * tx)];
}

/** Every block of the chunk at z0 as world-space centre, axis (unit, along the road) and side (unit, left). */
function blocks(road: Road, z0: number) {
  const buf = createChunkBuffers();
  writeChunkCollider(road, z0, buf);
  const out: { c: [number, number, number]; axis: [number, number, number]; left: [number, number, number]; k: number; r: number }[] = [];
  for (let i = 0; i < WALL_BOXES; i++) {
    const o = i * WALL_FLOATS, b = buf.walls;
    const q = { x: b[o + 3], y: b[o + 4], z: b[o + 5], w: b[o + 6] };
    out.push({
      c: [b[o], b[o + 1], b[o + 2] + z0], axis: rot(q, [0, 0, 1]), left: rot(q, [1, 0, 0]),
      k: i % BARRIER_WALLS.length, r: Math.floor(i / BARRIER_WALLS.length),
    });
  }
  return { out, buf };
}

describe('barrier collision blocks', () => {
  const road = new Road(42);

  it('follow the drawn barriers: the median faces at ±0.3 m, the guardrail faces on the rail line', () => {
    for (const z0 of [0, 3300, 12800]) {
      for (const b of blocks(road, z0).out) {
        const w = BARRIER_WALLS[b.k];
        const zc = b.c[2];
        const centre = road.pointAt(zc, 0), t = road.tangent(zc);
        const lat = (b.c[0] - centre.x) * t.z - (b.c[2] - centre.z) * t.x;
        // (Square to the road at the block's own z, which is up to 6 m along the road from its row: a little more in a bend.)
        expect(Math.abs(lat - w.offset)).toBeLessThan(0.12);
        expect(Math.abs(b.c[1] - road.elevation(zc) - w.height)).toBeLessThan(0.3); // (at another z than its row on a slope)
        // Axis along the road, side axis horizontal and to the left.
        expect(b.axis[0] * t.x + b.axis[2] * t.z).toBeGreaterThan(0.999);
        expect(Math.abs(b.left[1])).toBeLessThan(0.01);
      }
    }
    expect(BARRIER_WALLS[0].offset - BARRIER_WALLS[0].halfWidth).toBeCloseTo(-0.3, 6);
    expect(BARRIER_WALLS[1].offset + BARRIER_WALLS[1].halfWidth).toBeCloseTo(-(ROAD.outerEdge + 0.2), 6);
  });

  it("overlap their neighbours' full-width faces, also across a chunk seam, with no step between faces", () => {
    const all = Array.from({ length: 24 }, (_, i) => blocks(road, 2000 + 100 * i).out).flat();
    for (let k = 0; k < BARRIER_WALLS.length; k++) {
      const line = all.filter((x) => x.k === k);
      expect(line.length).toBe(24 * (CHUNK.rows - 1));
      for (let i = 0; i + 1 < line.length; i++) {
        const p = line[i], n = line[i + 1];
        const front = p.c.map((v, j) => v + p.axis[j] * WALL_HALF_LENGTH);
        const back = n.c.map((v, j) => v - n.axis[j] * WALL_HALF_LENGTH);
        // The next block's full-width part starts before this one's ends (at least 0.1 m of overlap).
        const d = [front[0] - back[0], front[1] - back[1], front[2] - back[2]];
        expect(d[0] * p.axis[0] + d[1] * p.axis[1] + d[2] * p.axis[2]).toBeGreaterThan(0.1);
        // And sideways the faces line up within two centimetres, which the long taper turns into a slope of 1 in 30.
        expect(Math.abs(d[0] * p.left[0] + d[2] * p.left[2])).toBeLessThan(0.02);
      }
    }
  });

  it("no block's end comes out of its neighbour's face, not in the tightest bend either", () => {
    const end = WALL_HALF_LENGTH + WALL_TAPER; let most = -1, bend = 0;
    for (const seed of [42, 7, 99]) for (let z0 = 0; z0 < 24_000; z0 += 100) {
      const r = new Road(seed); let tight = 0; for (let d = 0; d < 100; d += 10) tight = Math.max(tight, Math.abs(r.lateralBend(z0 + d)));
      if (tight < 0.003) continue;
      bend = Math.max(bend, tight);
      const line = [blocks(r, z0).out, blocks(r, z0 + 100).out].flat();
      for (let k = 0; k < BARRIER_WALLS.length; k++) {
        const row = line.filter((x) => x.k === k);
        for (let i = 0; i + 1 < row.length; i++) for (const [p, n, way] of [[row[i], row[i + 1], 1], [row[i + 1], row[i], -1]] as const) {
          // The end of p, seen from its neighbour: how far it stands beside the neighbour's middle, against its own half width there.
          const at = p.c.map((v, j) => v + p.axis[j] * end * way), beside = Math.abs((at[0] - n.c[0]) * n.left[0] + (at[2] - n.c[2]) * n.left[2]);
          most = Math.max(most, beside - WALL_NARROWS);
        }
      }
    }
    expect(bend).toBeGreaterThan(0.0045); expect(most).toBeLessThan(0);
  });

  it('a block is a full-width prism that narrows a little and closes to an edge at both ends', () => {
    const pts = wallBlockPoints(0.3, 0.4);
    expect(pts.length).toBe(20 * 3);
    let maxZ = 0;
    for (let i = 0; i < pts.length; i += 3) maxZ = Math.max(maxZ, pts[i + 2]);
    expect(maxZ).toBeGreaterThan(WALL_HALF_LENGTH + 1);
  });

  it('the road mesh is one-sided with every triangle facing up, and holds a box on asphalt and terrain', () => {
    const buf = createChunkBuffers();
    writeChunkCollider(road, 3300, buf);
    const p = buf.collider.vertices, idx = buf.collider.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
      const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
      const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
      expect(uz * vx - ux * vz).toBeGreaterThan(0); // normal's y
      void uy; void vy;
    }
    const physics = new PhysicsWorld();
    physics.originZ = 3000;
    const chunk = new ChunkCollider(physics);
    chunk.rebuild(buf, 3300);
    const bodies: [RAPIER.RigidBody, number][] = [];
    for (const off of [ROAD.laneOffset(1, -1), -(ROAD.outerEdge + 5), ROAD.laneOffset(2, 1)]) {
      const q = road.pointAt(3350, off);
      const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(q.x, q.y + 2, physics.localZ(q.z)));
      physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.3, 0.3, 0.3).setCollisionGroups(groups(GROUP.CAR, 0xffff)), body);
      bodies.push([body, q.y]);
    }
    for (let i = 0; i < 120; i++) physics.step();
    for (const [body, y] of bodies) expect(body.translation().y).toBeGreaterThan(y - 0.6);
    physics.dispose();
  });
});
