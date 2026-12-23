// Builds the vertex data for one 100 m road chunk into preallocated typed arrays.
// Positions are relative to the chunk origin (0, 0, z0) so precision stays good far
// from the start. No allocation happens in writeChunk, so recycled chunks cost no garbage.
import { hashInts, unit } from '../core/prng';
import { landSquare, Road, ROAD } from './road';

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
const TERRAIN_OFFSETS = [-RAIL_OFFSET, 0.6, 4, 9, 18, 34, 60, 100, 160, 250, 380];
/** What physics has out there: a plane sloping gently away from the road, this wide and this deep at its end. */
const COLLIDER_NEAR_DROP = 0.15, COLLIDER_FAR = 130, COLLIDER_FAR_DROP = 6;
/** Height of that plane `d` metres outside the rail. */
const plane = (d: number) => -COLLIDER_NEAR_DROP - ((COLLIDER_FAR_DROP - COLLIDER_NEAR_DROP) * (d - 1)) / (COLLIDER_FAR - 1);
/**
 * Height of the ground beside the road, metres against the road. As far as a thrown car or driver can get it is the
 * plane they collide with, or they would lie above or under the grass; the land rises again behind that.
 */
const TERRAIN_BASE = [-0.02, plane(0.6), plane(4), plane(9), plane(18), plane(34), -1.7, -1, 0, 2, 5];
/** How much of the hills shows at each point: none on the ground that collides. */
const TERRAIN_HILLS = [0, 0, 0, 0, 0, 0, 0.3, 0.7, 1, 1.35, 1.8];

// Decor per row: barrier (left face 2, top 2, right face 2) + 2 rails x 2 faces x 2 + the terrain of both sides.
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
 * read as a crash. So each block's full-width part runs a little past its segment at both ends and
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
/**
 * Half length of a block's full-width part. A row is 5 m along z; where the road runs across that, on the outside of a
 * bend, the rail between two rows is up to 6 m long.
 */
export const WALL_HALF_LENGTH = 3.1;
/** Length of the taper past each end of the full-width part (stays inside the neighbour). */
export const WALL_TAPER = 4.5;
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

const heights = new Float64Array(TERRAIN_OFFSETS.length);
const GRASS: [number, number, number] = [0, 0, 0];
const CONCRETE: [number, number, number] = [0.62, 0.62, 0.6];
const METAL: [number, number, number] = [0.75, 0.77, 0.8];

/** Smooth noise along x, 0..1, with a random value every `spacing` metres. */
function smoothNoise(seed: number, id: number, x: number, spacing: number): number {
  const k = Math.floor(x / spacing), t = x / spacing - k;
  const a = unit(hashInts(seed, id, k)), b = unit(hashInts(seed, id, k + 1));
  return a + (b - a) * t * t * (3 - 2 * t);
}

/** Height of the hills at distance z along the road, `d` metres outside its rail, metres above the level land. */
function hills(seed: number, z: number, d: number, side: number): number {
  const id = side < 0 ? 90 : 95;
  // The two layers run slanting to the road, in different directions, so no ridge follows it.
  const wide = smoothNoise(seed, id, z + d * 0.9, 330), small = smoothNoise(seed, id + 1, z - d * 0.6, 85);
  return wide * wide * 24 + small * 6 - 3;
}

/** Height of one terrain profile point (index i on one side) at row z. */
function profileHeight(road: Road, z: number, i: number, side: number): number {
  const w = TERRAIN_HILLS[i];
  return road.elevation(z) + TERRAIN_BASE[i] + (w > 0 ? w * hills(road.seed, z, TERRAIN_OFFSETS[i], side) : 0);
}

/** Where woods stand, 0 (open land) to 1 (dense), beside the road at z, `offset` from its middle. */
export function woodland(seed: number, z: number, offset: number): number {
  const d = Math.abs(offset), id = offset < 0 ? 70 : 74;
  const n = 0.65 * smoothNoise(seed, id, z + d * 0.5, 240) + 0.35 * smoothNoise(seed, id + 1, z - d * 1.3, 70);
  const t = (n - 0.42) / 0.22;
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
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
  const farOff = outer + RAIL_OFFSET + COLLIDER_FAR;
  const cv = buf.collider.vertices;
  const offs = [-outer, -inner, inner, outer, -BARRIER_HALF, -BARRIER_HALF, BARRIER_HALF, BARRIER_HALF,
    -(outer + RAIL_OFFSET), -(outer + RAIL_OFFSET), outer + RAIL_OFFSET, outer + RAIL_OFFSET,
    -(outer + RAIL_OFFSET + 1), outer + RAIL_OFFSET + 1, -farOff, farOff];
  const hs = [0, 0, 0, 0, 0, BARRIER_HEIGHT, BARRIER_HEIGHT, 0, 0, RAIL_COLLIDER_TOP, RAIL_COLLIDER_TOP, 0,
    -COLLIDER_NEAR_DROP, -COLLIDER_NEAR_DROP, -COLLIDER_FAR_DROP, -COLLIDER_FAR_DROP];
  for (let r = 0; r < ROWS; r++) {
    const z = z0 + r * ROWS_STEP;
    const y0 = road.elevation(z);
    const s = road.lateralSlope(z);
    const inv = 1 / Math.sqrt(1 + s * s);
    const nx = inv, nz = -s * inv;
    const cx = road.lateral(z);
    let c = r * COLLIDER_VERTS_PER_ROW;
    for (let i = 0; i < COLLIDER_VERTS_PER_ROW; i++, c++) {
      const k = landSquare(offs[i]);
      cv[c * 3] = cx + offs[i] * (nx * k + 1 - k);
      cv[c * 3 + 1] = y0 + hs[i];
      cv[c * 3 + 2] = z + offs[i] * nz * k - z0;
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
      const k = landSquare(off);
      tmp.x = cx + off * (nx * k + 1 - k);
      tmp.y = y0 + h;
      tmp.z = z + off * nz * k - z0;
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
    // Terrain: hills with the normals of their slope. Colours: dry verge at the road, then grass that turns darker
    // where woods stand (the fine structure comes from the shader).
    for (const side of [-1, 1]) {
      for (let i = 0; i < TERRAIN_OFFSETS.length; i++) heights[i] = profileHeight(road, z, i, side);
      for (let i = 0; i < TERRAIN_OFFSETS.length; i++) {
        const off = side * (outer + RAIL_OFFSET + TERRAIN_OFFSETS[i]);
        const lo = Math.max(0, i - 1), hi = Math.min(TERRAIN_OFFSETS.length - 1, i + 1);
        const across = (side * (heights[hi] - heights[lo])) / (TERRAIN_OFFSETS[hi] - TERRAIN_OFFSETS[lo]); // rise per metre to the left
        const along = i < 4 ? 0 : (profileHeight(road, z + ROWS_STEP, i, side) - profileHeight(road, z - ROWS_STEP, i, side)) / (2 * ROWS_STEP);
        const gx = -(across * nx + along * -nz), gz = -(across * nz + along * nx), len = Math.hypot(gx, 1, gz);
        const wood = woodland(road.seed, z, off), dry = i < 3 ? 1 : i === 3 ? 0.5 : 0, lift = 0.92 + 0.16 * smoothNoise(road.seed, 78 + side, z + TERRAIN_OFFSETS[i] * 2, 60);
        GRASS[0] = (0.2 + 0.15 * dry - 0.06 * wood) * lift;
        GRASS[1] = (0.31 + 0.02 * dry - 0.08 * wood) * lift;
        GRASS[2] = (0.1 + 0.06 * dry - 0.02 * wood) * lift;
        vert(off, heights[i] - y0, gx / len, 1 / len, gz / len, GRASS);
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
    const farOff = outer + RAIL_OFFSET + COLLIDER_FAR;
    cput(-(outer + RAIL_OFFSET + 1), -COLLIDER_NEAR_DROP); // 12 terrain just outside our rail
    cput(outer + RAIL_OFFSET + 1, -COLLIDER_NEAR_DROP); // 13 terrain just outside far rail
    cput(-farOff, -COLLIDER_FAR_DROP); // 14 far terrain, our side
    cput(farOff, -COLLIDER_FAR_DROP); // 15 far terrain, oncoming side
  }
  writeBarrierWalls(road, z0, buf.walls);
}
