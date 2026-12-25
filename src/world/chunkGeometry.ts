// Builds the vertex data for one 100 m road chunk into preallocated typed arrays.
// Positions are relative to the chunk origin (0, 0, z0) so precision stays good far
// from the start. No allocation happens in writeChunk, so recycled chunks cost no garbage.
import { hashInts, unit } from '../core/prng';
import { CANYON, COAST, FOREST, MOUNTAIN, newPlace, passOf, placeAt, regionEnd, regionStart, seaLevel, seaSide, TOWN } from './regions';
import { landSquare, Road, ROAD } from './road';
import { BRIDGE, chunkKind, OPEN, TUNNEL, workNear } from './works';

const ROWS_STEP = 5;
const LENGTH = 100;
const ROWS = LENGTH / ROWS_STEP + 1;

// Asphalt: one strip per carriageway from the outer shoulder edge to the median barrier foot.
// Vertex order per row: [our outer, our inner, oncoming inner, oncoming outer].
const ROAD_VERTS_PER_ROW = 4;

const BARRIER_HALF = 0.3;
const BARRIER_HEIGHT = 0.8;
const RAIL_OFFSET = 0.2; // guardrail sits this far outside the paved edge
const RAIL_COLLIDER_TOP = 1.1;
/**
 * The guardrail's steel beam in section, two waves as real ones have: height above the road, and how far it lies back
 * from the line that collides. Seen from both sides.
 */
const BEAM: readonly (readonly [number, number])[] = [[0.42, 0.07], [0.455, 0.005], [0.51, 0], [0.56, 0.075], [0.605, 0.075], [0.655, 0], [0.71, 0.005], [0.745, 0.07]];
const BEAM_NORMALS = BEAM.map((_, i) => { const a = BEAM[Math.max(0, i - 1)], b = BEAM[Math.min(BEAM.length - 1, i + 1)], dy = b[0] - a[0], dx = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, dx / l] as const; }); // toward the road, and up
/** How dark the corners are where the sky hardly reaches: the foot of the middle wall, the guard rails from behind and below, the road beside both, the foot of a house (worldShading.ts). 0: not at all. */
export const CORNERS = 1;
/** The concrete barrier in section, from the foot up: a step, a slope a wheel climbs, and the steep wall. Distance from the middle, height. */
const JERSEY: readonly (readonly [number, number])[] = [[BARRIER_HALF, 0], [BARRIER_HALF, 0.08], [0.17, 0.33], [0.1, BARRIER_HEIGHT]];
const JERSEY_LIGHT = [0.62, 0.74, 0.95, 1].map((v) => 1 - CORNERS * (1 - v));
const JERSEY_NORMALS: readonly (readonly [number, number])[] = [[1, 0], [0.92, 0.39], [0.94, 0.34], [0.99, 0.14]];

// Metres beyond the guardrail line. The first point sits exactly on the asphalt edge so no sky shows through.
export const TERRAIN_OFFSETS = [-RAIL_OFFSET, 0.6, 4, 8, 12, 17, 24, 34, 60, 100, 160, 250, 380] as const;
/** Physics has the same ground as the screen, up to this point of the profile: further out nobody is thrown. */
const COLLIDER_POINTS = 9;
const plane = (d: number) => -0.15 - (5.85 * (d - 1)) / 129;
/**
 * The land beside the road in each country: height against the road at each of those points, and how much of the hills
 * shows there. Rock walls and banks stand outside the reach of a car that stays on the road.
 */
const LAND: Record<number, { base: readonly number[]; hills: readonly number[]; rough: readonly number[] }> = {
  0: { base: [-0.02, plane(0.6), plane(4), plane(8), plane(12), plane(17), plane(24), plane(34), -1.7, -1, 0, 2, 5], hills: [0, 0, 0, 0, 0, 0, 0, 0.05, 0.3, 0.7, 1, 1.35, 1.8], rough: [] },
  [FOREST]: { base: [-0.02, -0.17, -0.25, 0.3, 1.1, 2, 2.9, 3.7, 4.8, 6.5, 9, 13, 17], hills: [0, 0, 0, 0, 0.05, 0.08, 0.1, 0.15, 0.35, 0.6, 0.9, 1.2, 1.5], rough: [0, 0, 0, 0.2, 0.3, 0.4, 0.4, 0.5, 0, 0, 0, 0, 0] },
  // (the side away from the sea)
  [COAST]: { base: [-0.02, -0.17, -0.1, 0.8, 3.4, 7, 10, 13, 17, 22, 27, 32, 36], hills: [0, 0, 0, 0.02, 0.08, 0.15, 0.2, 0.3, 0.5, 0.8, 1, 1.2, 1.4], rough: [0, 0, 0.1, 0.8, 1.8, 2.2, 2, 1.6, 1.4, 1, 0, 0, 0] },
  [CANYON]: { base: [-0.02, -0.17, -0.1, 1.1, 7, 13.5, 17.5, 20, 23, 28, 34, 40, 44], hills: [0, 0, 0, 0.05, 0.2, 0.32, 0.36, 0.4, 0.5, 0.6, 0.8, 1, 1], rough: [0, 0, 0.15, 1.4, 2.6, 3, 2.6, 2.2, 2, 1.5, 0, 0, 0] },
  [TOWN]: { base: [-0.02, -0.15, -0.15, -0.15, -0.15, -0.15, -0.15, -0.15, -0.15, -0.1, 0, 2, 5], hills: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.05, 0.3, 1, 1.6], rough: [] },
};
/**
 * Mountains: a face of rock going up on one side while the land falls away on the other; which side is which changes along
 * the road. Where they begin and end they are foothills on both sides, so no slope goes down below a sea next to them.
 */
/** (The last point is behind the ridge: seen from far down the road a mountain has two sides.) */
const RISES = [-0.02, -0.17, -0.1, 2.2, 9, 17, 24, 31, 44, 64, 92, 116, 78] as const;
const FALLS = [-0.02, -0.17, -0.45, -2.4, -5.5, -10, -16, -23, -36, -46, -44, -12, 45] as const;
const FOOTHILL = [-0.02, -0.17, -0.2, 0.3, 1.2, 2.6, 4.5, 7, 12, 19, 28, 40, 50] as const;
const PEAKS = { hills: [0, 0, 0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.8, 1.2, 1.7, 2.2], rough: [0, 0, 0.1, 0.8, 2, 2.6, 2.8, 2.8, 2.6, 2.4, 1.4, 1, 1] } as const;
/** Before a tunnel the road runs into a cutting: these heights at its mouth, less the further away, and from there the mountain goes up over it. */
const CUTTING = [-0.02, -0.17, -0.1, 11.6, 13.5, 17, 21, 26, 38, 55, 80, 102, 72] as const;
const CUTTING_LONG = 90;
/** What lies on top of a tunnel: over its edge (point 2 of the land), and in the middle. The vault inside is 8.2 m high. */
const ROOF = { edge: 9.4, half: 10.4, middle: 11, rise: 0.5, most: 22 } as const;
/** The valley under a high bridge: it goes down over this many metres from the bridge's ends, and further out it opens this much earlier. */
const VALLEY_SLOPE = 60;
const VALLEY_WIDER = [0, 0, 0, 2, 5, 8, 12, 18, 30, 55, 80, 100, 110] as const;
/** Far out it turns: its floor goes up into the slope that closes it (from a bridge one would look out over the end of the land). A river is seen up to there. */
const VALLEY_END = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 14, 52] as const;
const RIVER_POINTS = 11;
/** Tunnels and bridges shape the land up to this far before them, m. */
const WORK_REACH = 130;
/** Toward the sea: how far each point has gone down from the road to the sea bed, this far under water. */
const SHORE = [0, 0.012, 0.035, 0.11, 0.26, 0.48, 0.76, 0.97, 1, 1, 1, 1, 1] as const;
const SEA_BED = 3.5;

// Decor per row: barrier (4 left, 2 top, 4 right) + 2 rails x 2 faces + the terrain of both sides.
const RAIL_VERTS = BEAM.length * 2;
/** Where the terrain's points begin in a row: first our side (offset < 0), then the other. */
export const TERRAIN_FROM = 10 + 2 * RAIL_VERTS;
/** The land goes on from one side of the road to the other over a tunnel and under a high bridge: from point 2 of our side to that of the other. */
const EDGE = ROAD.outerEdge + RAIL_OFFSET + TERRAIN_OFFSETS[2];
export const MIDDLE_OFFSETS = [-EDGE, -8, 0, 8, EDGE] as const;
export const MIDDLE_FROM = TERRAIN_FROM + TERRAIN_OFFSETS.length * 2;
/** `roadX` of these points is their offset and this: for the shader they lie far from the road, where the land is. */
const MIDDLE_LANE = 40;
const DECOR_VERTS_PER_ROW = MIDDLE_FROM + MIDDLE_OFFSETS.length;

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
  /** OPEN, TUNNEL or BRIDGE (works.ts). The last two are drawn, and collide, with the triangles of CLOSED. */
  kind: number;
  road: { positions: Float32Array; normals: Float32Array; uvs: Float32Array; roadX: Float32Array; indices: Uint16Array };
  /** `ground`: 0 grass, steel and concrete, 1 bare rock (the shader draws its layers), 2 snow, -1 sand, -2 the water of a river. */
  decor: { positions: Float32Array; normals: Float32Array; colors: Float32Array; roadX: Float32Array; ground: Float32Array; indices: Uint16Array };
  collider: { vertices: Float32Array; indices: Uint32Array };
  /** Barrier boxes (see BARRIER_WALLS): WALL_FLOATS numbers per box, box (row segment r, wall k) at r * 3 + k. */
  walls: Float32Array;
  /** The same for a tunnel: TUBE_WALLS, then the four jambs of its mouths (no rotation at all: not in this chunk). Only written in a tunnel. */
  tube: Float32Array;
}

// Collider per row: 4 asphalt + the terrain of both sides, from just outside the rail. (Walls are the smooth blocks below: a car
// scraping a wall made of mesh triangles snags on their edges.)
const COLLIDER_VERTS_PER_ROW = 4 + 2 * COLLIDER_POINTS;

/**
 * The median barrier and both guardrails collide as one convex block per 5 m row segment, so neighbours
 * overlap (also across chunk seams) and a scraping car slides along. A wall made of mesh triangles
 * snagged a scraping car on its internal edges, and plain overlapping boxes on their end faces (a car
 * pressed a few millimetres into one face meets the next box's end face edge-on): any glancing contact
 * read as a crash. So each block's full-width part runs a little past its segment at both ends and
 * then narrows by WALL_NARROWS over WALL_TAPER, hidden inside its neighbour, and closes there: where a car passes from one
 * block to the next, the face it meets turns away from it by only atan(WALL_NARROWS / WALL_TAPER).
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
/**
 * And by how much each side of it comes in there, metres. In the tightest bend (radius 196 m, road.ts) two blocks stand 1.5 degrees
 * askew, and this one's end would come out of its neighbour's face with less than 0.13.
 */
export const WALL_NARROWS = 0.14;
/** From there it closes to an edge within this length. */
export const WALL_TIP = 0.4;
/** Barrier boxes per chunk. */
export const WALL_BOXES = (ROWS - 1) * BARRIER_WALLS.length;
/** In a tunnel, on top of those: walls from the height of the rail up, their faces on its line, and the vault as a flat ceiling. Nothing gets out. */
export const TUBE_WALLS: readonly { offset: number; height: number; halfWidth: number; halfHeight: number }[] = [
  { offset: -(ROAD.outerEdge + RAIL_OFFSET + 0.5), height: 4.8, halfWidth: 0.5, halfHeight: 3.9 },
  { offset: ROAD.outerEdge + RAIL_OFFSET + 0.5, height: 4.8, halfWidth: 0.5, halfHeight: 3.9 },
  { offset: 0, height: 8.5, halfWidth: ROAD.outerEdge + 1, halfHeight: 0.3 },
];
export const TUBE_BOXES = (ROWS - 1) * TUBE_WALLS.length;
/** The stone at both sides of a mouth, from the wall out to the rock: who comes along beside the rail does not get behind the lining.
 * Its edge lies 0.4 m inside the wall: flush with it, it stopped a car that slid along. Half its size. */
export const JAMB = { x: 4.4, y: 6.4, z: 0.6, offset: ROAD.outerEdge + RAIL_OFFSET + 4.8, height: 6 } as const;
export const JAMBS = 4;
/** Per box: centre x, y, z (relative to the chunk origin), rotation x, y, z, w (box +Z along the segment). */
export const WALL_FLOATS = 7;

export function createChunkBuffers(): ChunkBuffers {
  const roadQuadsPerRow = 2; // one per carriageway
  const decorQuads = decorQuadsPerSegment();
  const colliderQuads = 2 + 2 * COLLIDER_POINTS;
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
    ground: new Float32Array(ROWS * DECOR_VERTS_PER_ROW),
    indices: new Uint16Array(segs * decorQuads * 6),
  };
  const collider = {
    vertices: new Float32Array(ROWS * COLLIDER_VERTS_PER_ROW * 3),
    indices: new Uint32Array(segs * colliderQuads * 6),
  };
  writeIndices(road.indices, ROAD_VERTS_PER_ROW, [[0, 1], [2, 3]]);
  writeIndices(decor.indices, DECOR_VERTS_PER_ROW, decorQuadPairs());
  // Every pair runs right to left, so all triangles face up (the mesh is oriented: FIX_INTERNAL_EDGES).
  const land: [number, number][] = [];
  for (let i = 0; i < COLLIDER_POINTS; i++) land.push([4 + i, i === 0 ? 0 : 3 + i], [i === 0 ? 3 : 3 + COLLIDER_POINTS + i, 4 + COLLIDER_POINTS + i]);
  writeIndices(collider.indices, COLLIDER_VERTS_PER_ROW, [[0, 1], [2, 3], ...land]);
  const walls = new Float32Array(WALL_BOXES * WALL_FLOATS), tube = new Float32Array((TUBE_BOXES + JAMBS) * WALL_FLOATS);
  return { kind: OPEN, road, decor, collider, walls, tube };
}

/** Triangles of the chunks where the land goes on over or under the road, the same in all of them: no strip next to the road, one across it; and no guardrail in a tunnel. */
export const CLOSED: { readonly tunnel: Uint16Array<ArrayBuffer>; readonly bridge: Uint16Array<ArrayBuffer>; readonly collider: Uint32Array<ArrayBuffer> } = (() => {
  const size = (pairs: readonly unknown[]): number => (ROWS - 1) * pairs.length * 6, inTube = decorQuadPairs(TUNNEL), onBridge = decorQuadPairs(BRIDGE);
  const right = 4, left = 4 + COLLIDER_POINTS, ground: [number, number][] = [[0, 1], [2, 3], [right, 0], [3, left], [right + 1, left + 1]];
  for (let i = 2; i < COLLIDER_POINTS; i++) ground.push([right + i, right + i - 1], [left + i - 1, left + i]);
  const tunnel = new Uint16Array(size(inTube)), bridge = new Uint16Array(size(onBridge)), collider = new Uint32Array(size(ground));
  writeIndices(tunnel, DECOR_VERTS_PER_ROW, inTube); writeIndices(bridge, DECOR_VERTS_PER_ROW, onBridge); writeIndices(collider, COLLIDER_VERTS_PER_ROW, ground);
  return { tunnel, bridge, collider };
})();

// Column pairs are ordered so each quad's winding faces the same way as its vertex normal.
// Vertices on the right-hand side (offset < 0) are written outward, i.e. toward -x, so their
// pairs are reversed relative to the left-hand side.
function decorQuadPairs(kind: number = OPEN): [number, number][] {
  const pairs: [number, number][] = [
    [0, 1], [1, 2], [2, 3], [4, 5], [6, 7], [7, 8], [8, 9], // median barrier: right side, top, left side
  ];
  const B = BEAM.length, r0 = 10, l0 = 10 + RAIL_VERTS;
  if (kind !== TUNNEL) for (let i = 0; i + 1 < B; i++) pairs.push([r0 + i + 1, r0 + i], [r0 + B + i, r0 + B + i + 1], [l0 + i, l0 + i + 1], [l0 + B + i + 1, l0 + B + i]); // guardrails: toward the road, and their backs
  const n = TERRAIN_OFFSETS.length, first = kind === OPEN ? 0 : 2;
  for (let i = first; i < n - 1; i++) pairs.push([TERRAIN_FROM + i + 1, TERRAIN_FROM + i]); // right terrain
  for (let i = first; i < n - 1; i++) pairs.push([TERRAIN_FROM + n + i, TERRAIN_FROM + n + i + 1]); // left terrain
  if (kind !== OPEN) for (let i = 0; i + 1 < MIDDLE_OFFSETS.length; i++) pairs.push([MIDDLE_FROM + i, MIDDLE_FROM + i + 1]); // and across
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

const POINTS = TERRAIN_OFFSETS.length;
/** Heights of both sides for a chunk's rows and one more at each end (the slope along the road needs them): row, side, point. */
const heights = new Float64Array((ROWS + 2) * 2 * POINTS);
/** The same for the points across the road, where they are drawn. */
const middles = new Float64Array((ROWS + 2) * MIDDLE_OFFSETS.length);
/** What all points of a row share, for the row asked for last: height of the road, country, the tunnel or bridge near by, which side of the mountains goes up. */
const at = { seed: Number.NaN, z: Number.NaN, y: 0, place: newPlace(), work: OPEN as number, from: 0, to: 0, floor: 0, river: 0, up: 0, foot: 0 };
const COLOR: [number, number, number] = [0, 0, 0];
const CONCRETE: [number, number, number] = [0.62, 0.62, 0.6];
const METAL: [number, number, number] = [0.6, 0.62, 0.65];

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

function toRow(road: Road, z: number): void {
  if (at.z === z && at.seed === road.seed) return;
  const seed = (at.seed = road.seed), p = placeAt(seed, (at.z = z), at.place), w = workNear(seed, z, WORK_REACH);
  at.y = road.elevation(z);
  at.work = w === null ? OPEN : w.kind;
  if (w !== null) {
    const { from, to, depth, river } = w, middle = (from + to) / 2;
    at.from = from; at.to = to;
    if (w.kind === BRIDGE) { at.floor = road.elevation(middle) - depth; at.river = river ? 1 - smooth((Math.abs(z - middle) - 8) / 10) : 0; }
  }
  if (p.a !== MOUNTAIN && p.b !== MOUNTAIN) return;
  const pass = passOf(seed, p.a === MOUNTAIN ? p.na : p.nb);
  at.foot = 1 - smooth((Math.min(z - regionStart(pass), regionEnd(pass + 1) - z) - 100) / 260);
  at.up = smooth((smoothNoise(seed, 861, z, 380) - 0.28) / 0.44);
}

/** How far the valley has opened at point `i` of the row (0: the land as it is, 1: the floor). */
const valley = (i: number): number => smooth((Math.min(at.z - at.from, at.to - at.z) + VALLEY_WIDER[i]) / (VALLEY_SLOPE + 0.4 * VALLEY_WIDER[i]));
/** How uneven rock is at a point of a row, -1..1. */
const jagged = (seed: number, z: number, i: number, side: number): number => unit(hashInts(seed, 97, Math.round(z / ROWS_STEP), i, side)) + unit(hashInts(seed, 96, Math.floor(z / 15), i, side)) - 1;
/** Height of what lies on a tunnel over its edge, inside its mouths: it goes on rising. */
const roofRise = (): number => Math.min(ROOF.most, ROOF.rise * Math.max(0, Math.min(at.z - at.from, at.to - at.z)));

/** Height of point `i` of one side's profile above the road, in country `kind` (region `n`). */
function landHeight(road: Road, z: number, i: number, side: number, kind: number, n: number): number {
  if (kind === COAST && side === seaSide(road.seed, n)) {
    const drop = road.elevation(z) - seaLevel(road, n) + SEA_BED;
    return i < 2 ? -0.02 - 0.15 * i : -SHORE[i] * drop + (i < 7 ? (unit(hashInts(road.seed, 98, Math.round(z / ROWS_STEP), i)) - 0.5) * 0.5 * i * 0.2 : 0);
  }
  if (kind === MOUNTAIN) {
    const up = side < 0 ? at.up : 1 - at.up, h = FALLS[i] + (RISES[i] - FALLS[i]) * up;
    return h + (FOOTHILL[i] - h) * at.foot + (i < 2 ? 0 : PEAKS.hills[i] * hills(road.seed, z, TERRAIN_OFFSETS[i], side) + PEAKS.rough[i] * (1 - 0.7 * at.foot) * jagged(road.seed, z, i, side));
  }
  const l = LAND[kind], w = l.hills[i], rough = l.rough.length ? l.rough[i] : 0;
  let h = l.base[i];
  if (w > 0) h += w * hills(road.seed, z, TERRAIN_OFFSETS[i], side);
  if (rough > 0) h += rough * jagged(road.seed, z, i, side);
  // Rock walls come and go along the road: lower here, higher there.
  if ((kind === CANYON || kind === COAST) && i > 2) h *= 0.55 + 0.75 * smoothNoise(road.seed, 88 + side, z, 110);
  return h;
}

/**
 * Height of one terrain profile point (index i on one side) at row z. The same whichever chunk asks, so chunks meet without
 * a gap; but for point 2 at the mouth of a tunnel, which lies beside the road before it and on the roof in it (`roofed`):
 * the stone of the mouth stands in that gap.
 */
function profileHeight(road: Road, z: number, i: number, side: number, roofed: boolean): number {
  toRow(road, z);
  const p = at.place, a = landHeight(road, z, i, side, p.a, p.na);
  const h = p.t > 0 ? a + (landHeight(road, z, i, side, p.b, p.nb) - a) * p.t : a;
  if (at.work === OPEN || i < 2) return at.y + h;
  if (at.work === TUNNEL) {
    if (i === 2) return at.y + (roofed ? ROOF.edge + roofRise() : h);
    const over = 1 - smooth(Math.max(at.from - z, z - at.to) / CUTTING_LONG);
    return at.y + h + Math.max(0, CUTTING[i] + roofRise() + 0.7 * PEAKS.rough[i] * jagged(road.seed, z, i, side) - h) * over;
  }
  const v = valley(i);
  if (v === 0) return at.y + h;
  // (Where the valley closes, hills stand and no river runs: from the bridge that is the skyline.)
  const end = i >= RIVER_POINTS, wet = end ? 0 : at.river;
  const ground = (1 - wet) * (1.4 + 0.02 * TERRAIN_OFFSETS[i] + 0.3 * PEAKS.rough[i] * jagged(road.seed, z, i, side)) + (end ? 0.6 * PEAKS.hills[i] * hills(road.seed, z, TERRAIN_OFFSETS[i], side) : 0);
  return at.y + h + (at.floor + VALLEY_END[i] + ground - at.y - h) * v;
}

/** Height of a point across the road at row z of a tunnel's or a bridge's chunk: the roof, or the floor of the valley. */
function middleHeight(road: Road, z: number, j: number): number {
  if (j === 0) return profileHeight(road, z, 2, -1, true);
  if (j === MIDDLE_OFFSETS.length - 1) return profileHeight(road, z, 2, 1, true);
  toRow(road, z);
  if (at.work === TUNNEL) return at.y + (j === 2 ? ROOF.middle : ROOF.half) + roofRise() + 1.2 * unit(hashInts(road.seed, 97, Math.round(z / ROWS_STEP), j, 0));
  const under = at.y - 1.5; // (at the ends of a bridge the earth comes up to its deck)
  return under + (at.floor + (1 - at.river) * (1.4 + jagged(road.seed, z, j, 0)) - under) * valley(2);
}
/** Height of the ground under the middle of a bridge, for its piers. */
export const underDeck = (road: Road, z: number): number => middleHeight(road, z, 2);

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/**
 * Colour of the ground in one country, into COLOR; returns what it is (ChunkBuffers `ground`). `steep`: rise per metre;
 * `above`: metres above the sea (coast), above the road (mountains).
 */
function groundColor(kind: number, i: number, wood: number, steep: number, lift: number, above: number): number {
  const dry = i < 3 ? 1 : i === 3 ? 0.5 : 0, c = COLOR, bare = smooth((steep - 0.38) / 0.3);
  let ground = 0;
  if (kind === CANYON) {
    c[0] = 0.4 + 0.07 * dry; c[1] = 0.235 + 0.05 * dry; c[2] = 0.14 + 0.05 * dry; // dust
    c[0] += (0.43 - c[0]) * bare; c[1] += (0.19 - c[1]) * bare; c[2] += (0.105 - c[2]) * bare; // red rock
    ground = Math.max(bare, i > 3 ? 0.55 : 0);
  } else if (kind === COAST) {
    c[0] = 0.25 + 0.1 * dry; c[1] = 0.32; c[2] = 0.12 + 0.05 * dry;
    const sand = above < 90 ? smooth((3.2 - above) / 2) : 0;
    c[0] += (0.36 - c[0]) * bare; c[1] += (0.33 - c[1]) * bare; c[2] += (0.29 - c[2]) * bare;
    c[0] += (0.62 - c[0]) * sand; c[1] += (0.52 - c[1]) * sand; c[2] += (0.36 - c[2]) * sand;
    ground = bare * (1 - sand) - sand;
  } else if (kind === MOUNTAIN) {
    // Thin grass and scree low down, grey rock where it is steep, snow high up wherever it can lie.
    const rock = smooth((steep - 0.45) / 0.35), snow = smooth((above - 38 - (lift - 1) * 160) / 14) * (1 - 0.85 * smooth((steep - 1.15) / 0.7));
    c[0] = 0.17 + 0.13 * dry; c[1] = 0.195 + 0.09 * dry; c[2] = 0.09 + 0.1 * dry;
    c[0] += (0.33 - c[0]) * rock; c[1] += (0.325 - c[1]) * rock; c[2] += (0.32 - c[2]) * rock;
    c[0] += (0.8 - c[0]) * snow; c[1] += (0.84 - c[1]) * snow; c[2] += (0.9 - c[2]) * snow;
    ground = Math.max(rock, i > 3 ? 0.5 : 0);
    ground += (2 - ground) * snow;
  } else if (kind === FOREST) {
    c[0] = 0.115 + 0.1 * dry; c[1] = 0.135 + 0.085 * dry; c[2] = 0.05 + 0.045 * dry; // moss and needles
  } else if (kind === TOWN) {
    const paved = i > 3 && i < 9 ? 0.75 : 0;
    c[0] = 0.23 + 0.1 * dry; c[1] = 0.31; c[2] = 0.12 + 0.04 * dry;
    c[0] += (0.3 - c[0]) * paved; c[1] += (0.3 - c[1]) * paved; c[2] += (0.29 - c[2]) * paved;
  } else {
    c[0] = 0.2 + 0.15 * dry - 0.06 * wood; c[1] = 0.31 + 0.02 * dry - 0.08 * wood; c[2] = 0.1 + 0.06 * dry - 0.02 * wood;
  }
  c[0] *= lift; c[1] *= lift; c[2] *= lift;
  return ground;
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
  const u = (z - z0) / ROWS_STEP, roofed = chunkKind(road.seed, Math.floor(z / LENGTH) * LENGTH) === TUNNEL;
  const row = (zr: number) => profileHeight(road, zr, i, side, roofed) * (1 - t) + profileHeight(road, zr, i + 1, side, roofed) * t;
  return row(z0) * (1 - u) + row(z0 + ROWS_STEP) * u;
}


/** The collider's points of the row at z: the asphalt, then the land of our side and of the other. `at`: height of point i on a side, against the road. */
function writeColliderRow(road: Road, r: number, z0: number, cv: Float32Array, roofed: boolean): void {
  const z = z0 + r * ROWS_STEP, y0 = road.elevation(z), s = road.lateralSlope(z), inv = 1 / Math.sqrt(1 + s * s), nx = inv, nz = -s * inv, cx = road.lateral(z);
  let c = r * COLLIDER_VERTS_PER_ROW;
  const put = (off: number, y: number) => {
    const k = landSquare(off);
    cv[c * 3] = cx + off * (nx * k + 1 - k);
    cv[c * 3 + 1] = y;
    cv[c * 3 + 2] = z + off * nz * k - z0;
    c++;
  };
  put(-ROAD.outerEdge, y0); put(-BARRIER_HALF, y0); put(BARRIER_HALF, y0); put(ROAD.outerEdge, y0);
  for (let side = -1; side <= 1; side += 2) for (let i = 1; i <= COLLIDER_POINTS; i++) put(side * (ROAD.outerEdge + RAIL_OFFSET + TERRAIN_OFFSETS[i]), profileHeight(road, z, i, side, roofed));
}

/** Fill only the collider (indices are fixed) for the chunk at z0: for the physics-side streamer that does not need render data. */
export function writeChunkCollider(road: Road, z0: number, buf: ChunkBuffers): void {
  buf.kind = chunkKind(road.seed, z0);
  for (let r = 0; r < ROWS; r++) writeColliderRow(road, r, z0, buf.collider.vertices, buf.kind === TUNNEL);
  writeBarrierWalls(road, z0, buf.walls);
  if (buf.kind === TUNNEL) writeTube(road, z0, buf.tube);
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
  writeBoxes(road, z0, BARRIER_WALLS, out);
}

/** The walls and the ceiling of a tunnel's chunk, and the jambs of the mouths that lie at its ends. */
function writeTube(road: Road, z0: number, out: Float32Array): void {
  writeBoxes(road, z0, TUBE_WALLS, out);
  toRow(road, z0 + LENGTH / 2);
  const first = at.from === z0, last = at.to === z0 + LENGTH;
  for (let k = 0; k < JAMBS; k++) {
    const o = (TUBE_BOXES + k) * WALL_FLOATS, end = k < 2 ? 0 : 1, here = end ? last : first, z = z0 + end * LENGTH, turn = Math.atan(road.lateralSlope(z)) / 2;
    if (!here) { out[o + 3] = out[o + 4] = out[o + 5] = out[o + 6] = 0; continue; }
    roadPoint(road, z, (k % 2 ? 1 : -1) * JAMB.offset, JAMB.height, z0, wallA);
    out[o] = wallA.x; out[o + 1] = wallA.y; out[o + 2] = wallA.z + (end ? 1 : -1) * JAMB.z;
    out[o + 3] = 0; out[o + 4] = Math.sin(turn); out[o + 5] = 0; out[o + 6] = Math.cos(turn);
  }
}

function writeBoxes(road: Road, z0: number, list: readonly { offset: number; height: number }[], out: Float32Array): void {
  for (let r = 0; r < ROWS - 1; r++) {
    const za = z0 + r * ROWS_STEP, zb = za + ROWS_STEP;
    for (let k = 0; k < list.length; k++) {
      const w = list[k];
      roadPoint(road, za, w.offset, w.height, z0, wallA);
      roadPoint(road, zb, w.offset, w.height, z0, wallB);
      const dx = wallB.x - wallA.x, dy = wallB.y - wallA.y, dz = wallB.z - wallA.z;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, Math.hypot(dx, dz)); // +X rotation tips +Z down
      const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
      const o = (r * list.length + k) * WALL_FLOATS;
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

/** Fill buffers for the chunk starting at world distance z0. `drawn`: only what is drawn of it (the simulation has buffers of its own). */
export function writeChunk(road: Road, z0: number, buf: ChunkBuffers, drawn = false): void {
  // Asphalt runs right up to the foot of the median barrier so no gap shows.
  const inner = BARRIER_HALF;
  const outer = ROAD.outerEdge;
  const kind = (buf.kind = chunkKind(road.seed, z0)), roofed = kind === TUNNEL, across_ = kind !== OPEN;
  for (let r = -1; r <= ROWS; r++) {
    for (let k = 0; k < 2; k++) for (let i = 0; i < POINTS; i++) heights[((r + 1) * 2 + k) * POINTS + i] = profileHeight(road, z0 + r * ROWS_STEP, i, k * 2 - 1, roofed);
    if (across_) for (let j = 0; j < MIDDLE_OFFSETS.length; j++) middles[(r + 1) * MIDDLE_OFFSETS.length + j] = middleHeight(road, z0 + r * ROWS_STEP, j);
  }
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
    const point = (off: number, h: number) => {
      const k = landSquare(off);
      tmp.x = cx + off * (nx * k + 1 - k);
      tmp.y = y0 + h;
      tmp.z = z + off * nz * k - z0;
      return tmp;
    };
    const vert = (off: number, h: number, nrmX: number, nrmY: number, nrmZ: number, c: [number, number, number], lit = 1) => {
      const p = point(off, h);
      put3(dp, d, p.x, p.y, p.z);
      put3(dn, d, nrmX, nrmY, nrmZ);
      put3(dc, d, c[0] * lit, c[1] * lit, c[2] * lit);
      buf.decor.roadX[d] = off;
      d++;
    };
    // Median barrier: right side (facing our carriageway, normal = -left) from the foot up, top, left side from the top down.
    for (let i = 0; i < 4; i++) vert(-JERSEY[i][0], JERSEY[i][1], -nx * JERSEY_NORMALS[i][0], JERSEY_NORMALS[i][1], -nz * JERSEY_NORMALS[i][0], CONCRETE, JERSEY_LIGHT[i]);
    vert(-JERSEY[3][0], BARRIER_HEIGHT, 0, 1, 0, CONCRETE);
    vert(JERSEY[3][0], BARRIER_HEIGHT, 0, 1, 0, CONCRETE);
    for (let i = 3; i >= 0; i--) vert(JERSEY[i][0], JERSEY[i][1], nx * JERSEY_NORMALS[i][0], JERSEY_NORMALS[i][1], nz * JERSEY_NORMALS[i][0], CONCRETE, JERSEY_LIGHT[i]);
    // Guardrails: the beam from below up, seen from the road, then from behind.
    for (const side of [-1, 1]) for (const back of [0, 1]) for (let i = 0; i < BEAM.length; i++) {
      const toRoad = -side * BEAM_NORMALS[i][0] * (back ? -1 : 1), up = BEAM_NORMALS[i][1] * (back ? -1 : 1);
      vert(side * (outer + RAIL_OFFSET + BEAM[i][1] + 0.005 * back), BEAM[i][0], toRoad * nx, up, toRoad * nz, METAL, 1 - CORNERS * (0.18 * back + 0.22 * Math.max(0, 1 - i / 2)));
    }
    // The land: heights and slopes of its profile, coloured by the country it is in.
    toRow(road, z);
    const p = at.place, water = kind === BRIDGE && at.river > 0.6;
    for (let k = 0; k < 2; k++) {
      const side = k * 2 - 1, row = ((r + 1) * 2 + k) * POINTS;
      for (let i = 0; i < POINTS; i++) {
        const off = side * (outer + RAIL_OFFSET + TERRAIN_OFFSETS[i]);
        // (Next to a roof or a valley the point before lies beside the road, not on the same ground.)
        const lo = across_ && i === 2 ? 2 : Math.max(0, i - 1), hi = Math.min(POINTS - 1, i + 1);
        const across = (side * (heights[row + hi] - heights[row + lo])) / (TERRAIN_OFFSETS[hi] - TERRAIN_OFFSETS[lo]); // rise per metre to the left
        const along = i < (across_ ? 2 : 3) ? 0 : (heights[row + 2 * POINTS + i] - heights[row - 2 * POINTS + i]) / (2 * ROWS_STEP);
        const gx = -(across * nx + along * -nz), gz = -(across * nz + along * nx), len = Math.hypot(gx, 1, gz), steep = Math.hypot(across, along);
        const wood = woodland(road.seed, z, off), lift = 0.92 + 0.16 * smoothNoise(road.seed, 78 + side, z + TERRAIN_OFFSETS[i] * 2, 60);
        const above = (kind: number, n: number) => (kind === MOUNTAIN ? heights[row + i] - y0 : kind === COAST && side === seaSide(road.seed, n) ? heights[row + i] - seaLevel(road, n) : 100);
        // (No gravel on a roof or in a valley: there the points next to the road lie as far from it as the others.)
        const like = across_ && (i === 2 || i === 3) && (roofed || valley(2) > 0.05) ? 5 : i;
        let ground = groundColor(p.a, like, wood, steep, lift, above(p.a, p.na));
        if (p.t > 0) {
          const c0 = COLOR[0], c1 = COLOR[1], c2 = COLOR[2], g = groundColor(p.b, like, wood, steep, lift, above(p.b, p.nb));
          COLOR[0] = c0 + (COLOR[0] - c0) * p.t; COLOR[1] = c1 + (COLOR[1] - c1) * p.t; COLOR[2] = c2 + (COLOR[2] - c2) * p.t;
          ground += (g - ground) * p.t;
        }
        if (water && i > 1 && i < RIVER_POINTS && valley(i) > 0.9) ground = river();
        buf.decor.ground[d] = i === 0 ? 0 : ground;
        vert(off, heights[row + i] - y0, gx / len, 1 / len, gz / len, COLOR, i === 0 ? 1 - 0.16 * CORNERS : 1);
      }
    }
    if (!across_) for (let j = 0; j < MIDDLE_OFFSETS.length; j++) put3(dp, d++, cx, y0, z - z0); // (not drawn: in the middle of the road, where they make nothing larger)
    else for (let j = 0, M = MIDDLE_OFFSETS.length; j < M; j++) {
      const m = (r + 1) * M + j, lo = Math.max(0, j - 1), hi = Math.min(M - 1, j + 1), off = MIDDLE_OFFSETS[j];
      const across = (middles[m - j + hi] - middles[m - j + lo]) / (MIDDLE_OFFSETS[hi] - MIDDLE_OFFSETS[lo]), along = (middles[m + M] - middles[m - M]) / (2 * ROWS_STEP);
      const gx = -(across * nx + along * -nz), gz = -(across * nz + along * nx), len = Math.hypot(gx, 1, gz);
      const ground = water && valley(2) > 0.9 ? river() : groundColor(p.a, 5, 0, Math.hypot(across, along), 1, middles[m] - y0);
      buf.decor.ground[d] = ground;
      vert(off, middles[m] - y0, gx / len, 1 / len, gz / len, COLOR);
      buf.decor.roadX[d - 1] = MIDDLE_LANE + off;
    }
    if (!drawn) writeColliderRow(road, r, z0, buf.collider.vertices, roofed);
  }
  if (drawn) return;
  writeBarrierWalls(road, z0, buf.walls);
  if (roofed) writeTube(road, z0, buf.tube);
}

/** The river in a valley: its colour, into COLOR; the shader makes water of it. */
function river(): number {
  COLOR[0] = 0.045; COLOR[1] = 0.12; COLOR[2] = 0.12;
  return -2;
}
