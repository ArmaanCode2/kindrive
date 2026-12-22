// Builds the vertex data for one 100 m road chunk into preallocated typed arrays.
// Positions are relative to the chunk origin (0, 0, z0) so precision stays good far
// from the start. No allocation happens in writeChunk, so recycled chunks cost no garbage.
import { hashInts, unit } from '../core/prng';
import { Road, ROAD } from './road';

const ROWS_STEP = 5;
const LENGTH = 100;
const ROWS = LENGTH / ROWS_STEP + 1;

// Asphalt: one strip per carriageway from the outer shoulder edge to the median barrier foot.
// Vertex order per row: [our outer, our inner, oncoming inner, oncoming outer].
const ROAD_VERTS_PER_ROW = 4;

const BARRIER_HALF = 0.3;
const BARRIER_HEIGHT = 0.8;
const RAIL_OFFSET = 0.2; // guardrail sits this far outside the paved edge
const RAIL_BOTTOM = 0.35;
const RAIL_TOP = 0.75;
const RAIL_COLLIDER_TOP = 1.1;
// Metres beyond the guardrail line. The first point sits exactly on the asphalt edge so no sky shows through.
const TERRAIN_OFFSETS = [-RAIL_OFFSET, 0.6, 12, 40, 80, 130];
const TERRAIN_DROP = [0.02, 0.15, 0.6, 0.0, 2.5, 6.0]; // base shape below/above road level

// Decor per row: barrier (left face 2, top 2, right face 2) + 2 rails x 2 faces x 2 + terrain 2 sides x 5.
const DECOR_VERTS_PER_ROW = 6 + 8 + TERRAIN_OFFSETS.length * 2;

/** Asphalt spans from the barrier foot (|d| = BARRIER_HALF) to the outer edge; the texture maps u = 0..1 across it. */
export const ASPHALT_INNER = BARRIER_HALF;

export const CHUNK = {
  length: LENGTH,
  step: ROWS_STEP,
  rows: ROWS,
  roadVertsPerRow: ROAD_VERTS_PER_ROW,
  decorVertsPerRow: DECOR_VERTS_PER_ROW,
  /** Lane-marking texture repeats every this many metres along the road. */
  textureRepeat: 12,
};

/** `roadX`: signed distance of each vertex from the median centre (the street lamps' light depends on it). */
export interface ChunkBuffers {
  road: { positions: Float32Array; normals: Float32Array; uvs: Float32Array; roadX: Float32Array; indices: Uint16Array };
  decor: { positions: Float32Array; normals: Float32Array; colors: Float32Array; roadX: Float32Array; indices: Uint16Array };
  collider: { vertices: Float32Array; indices: Uint32Array };
  /** Barrier boxes (see BARRIER_WALLS): WALL_FLOATS numbers per box, box (row segment r, wall k) at r * 3 + k. */
  walls: Float32Array;
}

// Collider per row: 4 asphalt + barrier 4 (two walls) + 2 rails x 2 + 2 terrain edges x 2 outer points.
// The barrier and rail vertices stay in the buffer, but no triangle uses them: the walls collide as the
// smooth boxes below, so a car scraping them slides instead of snagging on mesh edges.
const COLLIDER_VERTS_PER_ROW = 4 + 4 + 4 + 4;

/**
 * The median barrier and both guardrails collide as one convex block per 5 m row segment, so neighbours
 * overlap (also across chunk seams) and a scraping car slides along. A wall made of mesh triangles
 * snagged a scraping car on its internal edges, and plain overlapping boxes on their end faces (a car
 * pressed a few millimetres into one face meets the next box's end face edge-on): any glancing contact
 * read as a crash. So each block's full-width part runs WALL_OVERLAP past its segment at both ends and
 * then tapers to a point over WALL_TAPER, hidden inside its neighbour: where a car passes from one block
 * to the next, the face it meets turns away from it by only atan(halfWidth / WALL_TAPER).
 * Offsets from the median centre (our side negative), heights above the road at the block centre.
 */
export const BARRIER_WALLS: readonly { offset: number; height: number; halfWidth: number; halfHeight: number }[] = [
  { offset: 0, height: BARRIER_HEIGHT / 2, halfWidth: BARRIER_HALF, halfHeight: BARRIER_HEIGHT / 2 },
  // Guardrails: the face toward the road on the rail line, 0.3 m thick outward.
  { offset: -(ROAD.outerEdge + RAIL_OFFSET + 0.15), height: RAIL_COLLIDER_TOP / 2, halfWidth: 0.15, halfHeight: RAIL_COLLIDER_TOP / 2 },
  { offset: ROAD.outerEdge + RAIL_OFFSET + 0.15, height: RAIL_COLLIDER_TOP / 2, halfWidth: 0.15, halfHeight: RAIL_COLLIDER_TOP / 2 },
];
/** Extra full-width length at each end of a barrier block. */
export const WALL_OVERLAP = 0.1;
/** Half length of a block's full-width part (a row segment is 5 m long, a little more on curves and slopes). */
export const WALL_HALF_LENGTH = ROWS_STEP / 2 + WALL_OVERLAP;
/** Length of the taper past each end of the full-width part (stays inside the neighbour). */
export const WALL_TAPER = 2.5;
/** Barrier boxes per chunk. */
export const WALL_BOXES = (ROWS - 1) * BARRIER_WALLS.length;
/** Per box: centre x, y, z (relative to the chunk origin), rotation x, y, z, w (box +Z along the segment). */
export const WALL_FLOATS = 7;

export function createChunkBuffers(): ChunkBuffers {
  const roadQuadsPerRow = 2; // one per carriageway
  const decorQuads = decorQuadsPerSegment();
  const colliderQuads = 6; // asphalt x2, near terrain x2, far terrain x2 (walls are boxes)
  const segs = ROWS - 1;
  const road = {
    positions: new Float32Array(ROWS * ROAD_VERTS_PER_ROW * 3),
    normals: new Float32Array(ROWS * ROAD_VERTS_PER_ROW * 3),
    uvs: new Float32Array(ROWS * ROAD_VERTS_PER_ROW * 2),
    roadX: new Float32Array(ROWS * ROAD_VERTS_PER_ROW),
    indices: new Uint16Array(segs * roadQuadsPerRow * 6),
  };
  const decor = {
    positions: new Float32Array(ROWS * DECOR_VERTS_PER_ROW * 3),
    normals: new Float32Array(ROWS * DECOR_VERTS_PER_ROW * 3),
    colors: new Float32Array(ROWS * DECOR_VERTS_PER_ROW * 3),
    roadX: new Float32Array(ROWS * DECOR_VERTS_PER_ROW),
    indices: new Uint16Array(segs * decorQuads * 6),
  };
  const collider = {
    vertices: new Float32Array(ROWS * COLLIDER_VERTS_PER_ROW * 3),
    indices: new Uint32Array(segs * colliderQuads * 6),
  };
  writeIndices(road.indices, ROAD_VERTS_PER_ROW, [[0, 1], [2, 3]]);
  writeIndices(decor.indices, DECOR_VERTS_PER_ROW, decorQuadPairs());
  // Every pair runs right to left, so all triangles face up (the mesh is oriented: FIX_INTERNAL_EDGES).
  writeIndices(collider.indices, COLLIDER_VERTS_PER_ROW, [[0, 1], [2, 3], [12, 0], [3, 13], [14, 12], [13, 15]]);
  const walls = new Float32Array(WALL_BOXES * WALL_FLOATS);
  return { road, decor, collider, walls };
}

// Column pairs are ordered so each quad's winding faces the same way as its vertex normal.
// Vertices on the right-hand side (offset < 0) are written outward, i.e. toward -x, so their
// pairs are reversed relative to the left-hand side.
function decorQuadPairs(): [number, number][] {
  const pairs: [number, number][] = [
    [0, 1], [2, 3], [4, 5], // median barrier: right face, top, left face
    [7, 6], [9, 8], // right guardrail: road-facing face, outer face
    [10, 11], [12, 13], // left guardrail: road-facing face, outer face
  ];
  const t0 = 14;
  const n = TERRAIN_OFFSETS.length;
  for (let i = 0; i < n - 1; i++) pairs.push([t0 + i + 1, t0 + i]); // right terrain
  for (let i = 0; i < n - 1; i++) pairs.push([t0 + n + i, t0 + n + i + 1]); // left terrain
  return pairs;
}

function decorQuadsPerSegment(): number {
  return decorQuadPairs().length;
}

/** For each column pair (a, b), connect row r to row r+1 with two triangles. */
function writeIndices(out: Uint16Array | Uint32Array, perRow: number, pairs: [number, number][]): void {
  let k = 0;
  for (let r = 0; r < ROWS - 1; r++) {
    const base = r * perRow;
    const next = base + perRow;
    for (const [a, b] of pairs) {
      out[k++] = base + a;
      out[k++] = next + a;
      out[k++] = base + b;
      out[k++] = base + b;
      out[k++] = next + a;
      out[k++] = next + b;
    }
  }
}

const tmp = { x: 0, y: 0, z: 0 };

function put3(arr: Float32Array, i: number, x: number, y: number, z: number): void {
  arr[i * 3] = x;
  arr[i * 3 + 1] = y;
  arr[i * 3 + 2] = z;
}

const CONCRETE: [number, number, number] = [0.62, 0.62, 0.6];
const METAL: [number, number, number] = [0.75, 0.77, 0.8];

/** Height of one terrain profile point (index i on one side) at row z, including its seeded bump. */
function profileHeight(road: Road, z: number, i: number, side: number): number {
  const bump = i >= 3 ? (unit(hashInts(road.seed, 77, Math.floor(z / 20), i * side)) - 0.5) * 2.0 * i : 0;
  return road.elevation(z) - TERRAIN_DROP[i] + bump;
}

/**
 * Ground height beside the road at distance z and signed offset from the median centre, matching the
 * terrain mesh (linear between profile points and between 5 m rows). Used to plant trees on the ground.
 */
export function terrainHeight(road: Road, z: number, offset: number): number {
  const side = offset < 0 ? -1 : 1;
  const d = Math.abs(offset) - (ROAD.outerEdge + RAIL_OFFSET);
  const last = TERRAIN_OFFSETS.length - 1;
  let i = 0;
  while (i < last - 1 && d > TERRAIN_OFFSETS[i + 1]) i++;
  const t = Math.min(1, Math.max(0, (d - TERRAIN_OFFSETS[i]) / (TERRAIN_OFFSETS[i + 1] - TERRAIN_OFFSETS[i])));
  const z0 = Math.floor(z / ROWS_STEP) * ROWS_STEP;
  const u = (z - z0) / ROWS_STEP;
  const at = (zr: number) => profileHeight(road, zr, i, side) * (1 - t) + profileHeight(road, zr, i + 1, side) * t;
  return at(z0) * (1 - u) + at(z0 + ROWS_STEP) * u;
}

/**
 * Fill only the collider vertices (indices are fixed) for the chunk at z0. About a quarter of the work
 * of writeChunk, for the physics-side streamer that does not need render data.
 */
export function writeChunkCollider(road: Road, z0: number, buf: ChunkBuffers): void {
  const outer = ROAD.outerEdge;
  const inner = BARRIER_HALF;
  const farOff = outer + RAIL_OFFSET + TERRAIN_OFFSETS[TERRAIN_OFFSETS.length - 1];
  const cv = buf.collider.vertices;
  const offs = [-outer, -inner, inner, outer, -BARRIER_HALF, -BARRIER_HALF, BARRIER_HALF, BARRIER_HALF,
    -(outer + RAIL_OFFSET), -(outer + RAIL_OFFSET), outer + RAIL_OFFSET, outer + RAIL_OFFSET,
    -(outer + RAIL_OFFSET + 1), outer + RAIL_OFFSET + 1, -farOff, farOff];
  const hs = [0, 0, 0, 0, 0, BARRIER_HEIGHT, BARRIER_HEIGHT, 0, 0, RAIL_COLLIDER_TOP, RAIL_COLLIDER_TOP, 0,
    -TERRAIN_DROP[1], -TERRAIN_DROP[1], -TERRAIN_DROP[TERRAIN_DROP.length - 1], -TERRAIN_DROP[TERRAIN_DROP.length - 1]];
  for (let r = 0; r < ROWS; r++) {
    const z = z0 + r * ROWS_STEP;
    const y0 = road.elevation(z);
    const s = road.lateralSlope(z);
    const inv = 1 / Math.sqrt(1 + s * s);
    const nx = inv, nz = -s * inv;
    const cx = road.lateral(z);
    let c = r * COLLIDER_VERTS_PER_ROW;
    for (let i = 0; i < COLLIDER_VERTS_PER_ROW; i++, c++) {
      cv[c * 3] = cx + offs[i] * nx;
      cv[c * 3 + 1] = y0 + hs[i];
      cv[c * 3 + 2] = z + offs[i] * nz - z0;
    }
  }
  writeBarrierWalls(road, z0, buf.walls);
}

const wallA = { x: 0, y: 0, z: 0 };
const wallB = { x: 0, y: 0, z: 0 };

/** World point (minus z0) at offset `off` and height `h` above the road on row distance z. */
function roadPoint(road: Road, z: number, off: number, h: number, z0: number, out: { x: number; y: number; z: number }): void {
  const s = road.lateralSlope(z);
  const inv = 1 / Math.sqrt(1 + s * s);
  out.x = road.lateral(z) + off * inv;
  out.y = road.elevation(z) + h;
  out.z = z - off * s * inv - z0;
}

/** Fill the barrier box poses of the chunk at z0 (see BARRIER_WALLS). No allocation. */
export function writeBarrierWalls(road: Road, z0: number, out: Float32Array): void {
  for (let r = 0; r < ROWS - 1; r++) {
    const za = z0 + r * ROWS_STEP, zb = za + ROWS_STEP;
    for (let k = 0; k < BARRIER_WALLS.length; k++) {
      const w = BARRIER_WALLS[k];
      roadPoint(road, za, w.offset, w.height, z0, wallA);
      roadPoint(road, zb, w.offset, w.height, z0, wallB);
      const dx = wallB.x - wallA.x, dy = wallB.y - wallA.y, dz = wallB.z - wallA.z;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, Math.hypot(dx, dz)); // +X rotation tips +Z down
      const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
      const o = (r * BARRIER_WALLS.length + k) * WALL_FLOATS;
      out[o] = (wallA.x + wallB.x) / 2;
      out[o + 1] = (wallA.y + wallB.y) / 2;
      out[o + 2] = (wallA.z + wallB.z) / 2;
      // yaw (about Y) then pitch (about the box's X)
      out[o + 3] = cy * sp;
      out[o + 4] = sy * cp;
      out[o + 5] = -sy * sp;
      out[o + 6] = cy * cp;
    }
  }
}

/** Fill buffers for the chunk starting at world distance z0. */
export function writeChunk(road: Road, z0: number, buf: ChunkBuffers): void {
  // Asphalt runs right up to the foot of the median barrier so no gap shows.
  const inner = BARRIER_HALF;
  const outer = ROAD.outerEdge;
  for (let r = 0; r < ROWS; r++) {
    const z = z0 + r * ROWS_STEP;
    const y0 = road.elevation(z);
    const s = road.lateralSlope(z);
    const inv = 1 / Math.sqrt(1 + s * s);
    const nx = inv; // left normal x
    const nz = -s * inv; // left normal z
    const cx = road.lateral(z);
    const v = z / CHUNK.textureRepeat;

    // --- asphalt
    const offsets = [-outer, -inner, inner, outer];
    const us = [0, 1, 1, 0]; // u = 0 at the outer edge, 1 at the median, mirrored on the oncoming side
    for (let i = 0; i < 4; i++) {
      const vi = r * ROAD_VERTS_PER_ROW + i;
      put3(buf.road.positions, vi, cx + offsets[i] * nx, y0, z + offsets[i] * nz - z0);
      put3(buf.road.normals, vi, 0, 1, 0);
      buf.road.roadX[vi] = offsets[i];
      buf.road.uvs[vi * 2] = us[i] * 1;
      buf.road.uvs[vi * 2 + 1] = v;
    }

    // --- decor
    let d = r * DECOR_VERTS_PER_ROW;
    const dp = buf.decor.positions, dn = buf.decor.normals, dc = buf.decor.colors;
    const at = (off: number, h: number) => {
      tmp.x = cx + off * nx;
      tmp.y = y0 + h;
      tmp.z = z + off * nz - z0;
      return tmp;
    };
    const vert = (off: number, h: number, nrmX: number, nrmY: number, nrmZ: number, c: [number, number, number]) => {
      const p = at(off, h);
      put3(dp, d, p.x, p.y, p.z);
      put3(dn, d, nrmX, nrmY, nrmZ);
      put3(dc, d, c[0], c[1], c[2]);
      buf.decor.roadX[d] = off;
      d++;
    };
    // Median barrier: right face (facing our carriageway, normal = -left), top, left face.
    vert(-BARRIER_HALF, 0, -nx, 0, -nz, CONCRETE);
    vert(-BARRIER_HALF, BARRIER_HEIGHT, -nx, 0, -nz, CONCRETE);
    vert(-BARRIER_HALF * 0.6, BARRIER_HEIGHT, 0, 1, 0, CONCRETE);
    vert(BARRIER_HALF * 0.6, BARRIER_HEIGHT, 0, 1, 0, CONCRETE);
    vert(BARRIER_HALF, BARRIER_HEIGHT, nx, 0, nz, CONCRETE);
    vert(BARRIER_HALF, 0, nx, 0, nz, CONCRETE);
    // Guardrails (two faces each so they are visible from both sides).
    for (const side of [-1, 1]) {
      const off = side * (outer + RAIL_OFFSET);
      vert(off, RAIL_BOTTOM, -side * nx, 0, -side * nz, METAL);
      vert(off, RAIL_TOP, -side * nx, 0, -side * nz, METAL);
      vert(off, RAIL_TOP, side * nx, 0, side * nz, METAL);
      vert(off, RAIL_BOTTOM, side * nx, 0, side * nz, METAL);
    }
    // Terrain strips with gentle seeded bumps; vertex colours vary the grass.
    for (const side of [-1, 1]) {
      for (let i = 0; i < TERRAIN_OFFSETS.length; i++) {
        const off = side * (outer + RAIL_OFFSET + TERRAIN_OFFSETS[i]);
        const g = 0.32 + 0.12 * unit(hashInts(road.seed, 78, Math.floor(z / 10), i * side));
        vert(off, profileHeight(road, z, i, side) - y0, 0, 1, 0, [0.24 * g / 0.4, g, 0.14 * g / 0.4]);
      }
    }

    // --- collider
    let c = r * COLLIDER_VERTS_PER_ROW;
    const cv = buf.collider.vertices;
    const cput = (off: number, h: number) => {
      const p = at(off, h);
      put3(cv, c++, p.x, p.y, p.z);
    };
    cput(-outer, 0); cput(-inner, 0); cput(inner, 0); cput(outer, 0); // 0-3 asphalt
    cput(-BARRIER_HALF, 0); cput(-BARRIER_HALF, BARRIER_HEIGHT); // 4-5 barrier wall facing us
    cput(BARRIER_HALF, BARRIER_HEIGHT); cput(BARRIER_HALF, 0); // 6-7 barrier wall facing oncoming
    cput(-(outer + RAIL_OFFSET), 0); cput(-(outer + RAIL_OFFSET), RAIL_COLLIDER_TOP); // 8-9 our rail
    cput(outer + RAIL_OFFSET, RAIL_COLLIDER_TOP); cput(outer + RAIL_OFFSET, 0); // 10-11 far rail
    const farOff = outer + RAIL_OFFSET + TERRAIN_OFFSETS[TERRAIN_OFFSETS.length - 1];
    cput(-(outer + RAIL_OFFSET + 1), -TERRAIN_DROP[1]); // 12 terrain just outside our rail
    cput(outer + RAIL_OFFSET + 1, -TERRAIN_DROP[1]); // 13 terrain just outside far rail
    // Far terrain follows the visual profile's last point (it sinks toward the edge of the world).
    cput(-farOff, -TERRAIN_DROP[TERRAIN_DROP.length - 1]); // 14 far terrain, our side
    cput(farOff, -TERRAIN_DROP[TERRAIN_DROP.length - 1]); // 15 far terrain, oncoming side
  }
  writeBarrierWalls(road, z0, buf.walls);
}
