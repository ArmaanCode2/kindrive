// What is built in a tunnel and on a high bridge, one mesh for each 100 m of them. Both are a cross-section drawn along the
// road's 5 m rows, so they follow every bend and slope without a gap: the lining of a tunnel (gutter, wall panels, vault, two
// rows of lamps) or the deck of a bridge (its edge with a railing, a hollow girder below). Then what stands at single places:
// the stone round a tunnel's mouths, the piers of a bridge. Written into fixed arrays, like the chunks; the shader
// (worldShading.ts, KD_WORKS) gives each part its surface.
import { CHUNK, underDeck } from './chunkGeometry';
import { ROAD, type Road } from './road';
import { TUNNEL, workNear } from './works';

/** What a surface is made of (the third number of `built`). */
export const CONCRETE = 0, PANEL = 1, VAULT = 2, LAMP = 3, STONE = 4, RAILING = 5, DARK = 6;
/** Lamps hang in two rows this far from the middle of the road, so high, one every so many metres (a whole number of them in 1000 m, by which the origin moves). */
export const TUBE_LAMP = { x: 6, y: 7.66, spacing: 12.5 } as const;

const WALL = ROAD.outerEdge + 0.2;
/** The opening: wall and vault of the left half, from the foot up to the middle. The faces of the walls lie on the line of the rail, which collides. */
const OPENING: readonly (readonly [number, number])[] = [[WALL, 0.9], [WALL, 3.6], [WALL - 0.6, 5.25], [WALL - 2.15, 6.6], [WALL - 4.45, 7.45], [5.6, 8], [0, 8.2]];
/** The highest point of the vault. */
export const VAULT_HEIGHT = 8.2;
/** How high the vault is `off` metres beside the middle of the road (0 beyond the wall). */
export function vaultAt(off: number): number {
  const x = Math.abs(off);
  if (x > WALL) return 0;
  for (let i = OPENING.length - 1; i > 1; i--) {
    const [x1, y1] = OPENING[i], [x0, y0] = OPENING[i - 1];
    if (x <= x0) return y1 + ((y0 - y1) * (x - x1)) / (x0 - x1);
  }
  return OPENING[1][1];
}

/** One strip of a cross-section, from a to b (metres to the left, up). It faces the left of the way from a to b, seen along the road. `soft`: which way it faces at both ends, where it goes over into the next strip. */
interface Strip { ax: number; ay: number; bx: number; by: number; part: number; soft?: readonly [number, number, number, number] }

/** The left half and its mirror image. */
function both(half: readonly Strip[]): readonly Strip[] {
  return [...half, ...half.map(({ ax, ay, bx, by, part, soft }): Strip => ({ ax: -bx, ay: by, bx: -ax, by: ay, part, soft: soft && [-soft[2], soft[3], -soft[0], soft[1]] }))];
}
const strip = (ax: number, ay: number, bx: number, by: number, part: number): Strip => ({ ax, ay, bx, by, part });

const LINING = both([
  // (The gutter begins below the edge of the asphalt: from above it, one would look in under it.)
  strip(WALL - 0.23, -0.02, WALL, 0.01, CONCRETE), strip(WALL, 0.01, WALL, 0.9, CONCRETE), strip(WALL, 0.9, WALL, 3.6, PANEL),
  // The vault is round: each edge faces between its two neighbours.
  ...OPENING.slice(1, -1).map(([ax, ay], i): Strip => {
    const face = (k: number): [number, number] => {
      const a = OPENING[Math.max(1, k - 1)], b = OPENING[Math.min(OPENING.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return k === OPENING.length - 1 ? [0, -1] : [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    };
    const [bx, by] = OPENING[i + 2];
    return { ax, ay, bx, by, part: VAULT, soft: [...face(i + 1), ...face(i + 2)] };
  }),
  strip(TUBE_LAMP.x + 0.35, 7.95, TUBE_LAMP.x + 0.35, TUBE_LAMP.y, CONCRETE), strip(TUBE_LAMP.x + 0.35, TUBE_LAMP.y, TUBE_LAMP.x - 0.35, TUBE_LAMP.y, LAMP), strip(TUBE_LAMP.x - 0.35, TUBE_LAMP.y, TUBE_LAMP.x - 0.35, 8, CONCRETE),
]);

/** Half the width of a bridge's deck, how high its railing is, and how deep the girder under it. */
export const DECK = { half: ROAD.outerEdge + 1.45, railing: 1.25, deep: 3.2 } as const;
const BRIDGE_SECTION = both([
  strip(ROAD.outerEdge - 0.03, -0.02, DECK.half, 0.005, CONCRETE),
  strip(DECK.half - 0.1, 0, DECK.half - 0.1, DECK.railing, RAILING), strip(DECK.half - 0.08, DECK.railing, DECK.half - 0.08, 0, RAILING),
  strip(DECK.half, 0.005, DECK.half, -1, CONCRETE), strip(DECK.half, -1, 9.2, -1.55, CONCRETE), strip(9.2, -1.55, 8.2, -DECK.deep, CONCRETE), strip(8.2, -DECK.deep, 0, -DECK.deep, CONCRETE),
]);

/** The stone round a mouth: half its width, its height over the road, how far it stands out before the lining. */
export const PORTAL = { half: ROAD.outerEdge + 9.15, top: 12.9, foot: -0.6, thick: 1.2 } as const;
/** A bridge stands on a pier every 50 m, but not at its ends. Half its size at the top, across and along the road; it grows wider downwards. */
const PIER = { spacing: 50, x: 3.4, z: 1.1, wider: 0.02 } as const;

const ROWS = CHUNK.rows;
/** Faces of a mouth: front (the block at the side and 5 pieces over the opening), the inside of the opening (6), the end and the step at its foot, on both sides; and the top. */
const PORTAL_QUADS = 2 * (6 + 6 + 1 + 1) + 1, PIER_QUADS = 4;
const QUADS = Math.max(2 * PORTAL_QUADS, 2 * PIER_QUADS + 4), STRIPS = Math.max(LINING.length, BRIDGE_SECTION.length);
const VERTICES = STRIPS * 2 * ROWS + QUADS * 4, INDICES = (STRIPS * (ROWS - 1) + QUADS) * 6;

/** `built`: metres along the cross-section (or across the stone), metres above the road, and what it is made of. */
export interface WorksBuffers { positions: Float32Array; normals: Float32Array; built: Float32Array; roadX: Float32Array; indices: Uint16Array; /** So many of the indices count. */ count: number }
export const createWorksBuffers = (): WorksBuffers => ({
  positions: new Float32Array(VERTICES * 3), normals: new Float32Array(VERTICES * 3), built: new Float32Array(VERTICES * 3), roadX: new Float32Array(VERTICES), indices: new Uint16Array(INDICES), count: 0,
});

/** The road at one distance: its middle, the way to the left, and along. */
const at = { x: 0, y: 0, z: 0, left: 1, back: 0 };
function stand(road: Road, z: number, z0: number): void {
  const s = road.lateralSlope(z), inv = 1 / Math.sqrt(1 + s * s);
  at.x = road.lateral(z); at.y = road.elevation(z); at.z = z - z0; at.left = inv; at.back = -s * inv;
}
let v = 0, n = 0;
/** A point `x` to the left, `y` up and `ahead` along the road from where we stand, facing the same way round. */
function point(b: WorksBuffers, x: number, y: number, ahead: number, nx: number, ny: number, nz: number, u: number, part: number): void {
  const o = v * 3, { left, back } = at;
  b.positions[o] = at.x + x * left - ahead * back; b.positions[o + 1] = at.y + y; b.positions[o + 2] = at.z + x * back + ahead * left;
  b.normals[o] = nx * left - nz * back; b.normals[o + 1] = ny; b.normals[o + 2] = nx * back + nz * left;
  b.built[o] = u; b.built[o + 1] = y; b.built[o + 2] = part;
  b.roadX[v++] = x;
}
/** A face with four corners, given round it as [left, up, ahead]; it faces along (nx, ny, nz), whichever way round they come. */
function quad(b: WorksBuffers, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, part: number, flat = false): void {
  const first = v, ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
  const turn = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz > 0 ? 1 : 0;
  // Across the stone its courses go by the way to the side, or along the road where it faces sideways.
  point(b, ax, ay, az, nx, ny, nz, flat ? az : ax, part); point(b, bx, by, bz, nx, ny, nz, flat ? bz : bx, part); point(b, cx, cy, cz, nx, ny, nz, flat ? cz : cx, part); point(b, dx, dy, dz, nx, ny, nz, flat ? dz : dx, part);
  const i = b.indices;
  i[n++] = first; i[n++] = first + (turn ? 1 : 2); i[n++] = first + (turn ? 2 : 1);
  i[n++] = first; i[n++] = first + (turn ? 2 : 3); i[n++] = first + (turn ? 3 : 2);
}

/** The step at the outer edge of the road where the open land ends, a hand lower than what is built: from the asphalt to `out`. One would look in under it. */
function step(b: WorksBuffers, way: number, out: number, high: number, part: number): void {
  for (let side = -1; side <= 1; side += 2) quad(b, side * (WALL - 0.23), -0.6, 0, side * out, -0.6, 0, side * out, high, 0, side * (WALL - 0.23), -0.02, 0, 0, 0, way, part);
}

/** The stone round the mouth where we stand; `way`: 1 when the open road lies ahead, -1 when behind. */
function portal(b: WorksBuffers, way: number): void {
  const { half, top, foot, thick } = PORTAL, front = way * thick;
  for (let side = -1; side <= 1; side += 2) {
    quad(b, side * WALL, foot, front, side * half, foot, front, side * half, top, front, side * WALL, top, front, 0, 0, way, STONE);
    for (let k = 0; k + 1 < OPENING.length; k++) {
      const [x0, y0] = OPENING[k], [x1, y1] = OPENING[k + 1], low = k === 0 ? foot : y0, l = Math.hypot(x1 - x0, y1 - low);
      if (k > 0) quad(b, side * x0, y0, front, side * x1, y1, front, side * x1, top, front, side * x0, top, front, 0, 0, way, STONE);
      quad(b, side * x0, low, front, side * x1, y1, front, side * x1, y1, 0, side * x0, low, 0, (side * -(y1 - low)) / l, (x1 - x0) / l, 0, STONE, true);
    }
    quad(b, side * half, foot, front, side * half, top, front, side * half, top, -front, side * half, foot, -front, side, 0, 0, STONE, true);
  }
  quad(b, -half, top, front, half, top, front, half, top, -front, -half, top, -front, 0, 1, 0, STONE);
  step(b, way, WALL, 0.01, STONE);
}

/** A pier where we stand, from the girder down into a ground that lies `down` metres below the road. */
function pier(b: WorksBuffers, down: number): void {
  const top = -DECK.deep, foot = -down - 2, x0 = PIER.x, z0 = PIER.z, x1 = x0 + PIER.wider * down, z1 = z0 + PIER.wider * down;
  for (let s = -1; s <= 1; s += 2) {
    quad(b, -x1, foot, s * z1, x1, foot, s * z1, x0, top, s * z0, -x0, top, s * z0, 0, 0, s, CONCRETE);
    quad(b, s * x1, foot, -z1, s * x1, foot, z1, s * x0, top, z0, s * x0, top, -z0, s, 0, 0, CONCRETE, true);
  }
}

/** Fill the buffers for the 100 m from `z0` on, which lie in a tunnel or on a bridge. */
export function writeWorks(road: Road, z0: number, b: WorksBuffers): void {
  const w = workNear(road.seed, z0 + CHUNK.length / 2, 0);
  v = n = 0;
  b.count = 0;
  if (w === null) return;
  const { kind, from, to } = w, section = kind === TUNNEL ? LINING : BRIDGE_SECTION, S = section.length;
  for (let r = 0; r < ROWS; r++) {
    stand(road, z0 + r * CHUNK.step, z0);
    let along = 0;
    for (let k = 0; k < S; k++) {
      const { ax, ay, bx, by, part, soft } = section[k], l = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / l, ny = (bx - ax) / l;
      if (k === S / 2) along = 0;
      point(b, ax, ay, 0, soft ? soft[0] : nx, soft ? soft[1] : ny, 0, along, part);
      point(b, bx, by, 0, soft ? soft[2] : nx, soft ? soft[3] : ny, 0, (along += l), part);
    }
  }
  const i = b.indices, row = S * 2;
  for (let r = 0; r + 1 < ROWS; r++) for (let k = 0; k < S; k++) {
    const a = r * row + k * 2;
    i[n++] = a; i[n++] = a + row; i[n++] = a + 1;
    i[n++] = a + 1; i[n++] = a + row; i[n++] = a + row + 1;
  }
  if (kind === TUNNEL) {
    if (from === z0) { stand(road, from, z0); portal(b, -1); }
    if (to === z0 + CHUNK.length) { stand(road, to, z0); portal(b, 1); }
  } else {
    if (from === z0) { stand(road, from, z0); step(b, -1, DECK.half, 0.005, CONCRETE); }
    if (to === z0 + CHUNK.length) { stand(road, to, z0); step(b, 1, DECK.half, 0.005, CONCRETE); }
    for (let z = z0 + PIER.spacing; z <= z0 + CHUNK.length; z += PIER.spacing) {
      if (z >= to) break;
      const down = road.elevation(z) - underDeck(road, z);
      stand(road, z, z0);
      pier(b, down);
    }
  }
  b.count = n;
}

/** A dark wall across a tunnel, seen from both sides: where the road built so far ends inside one, one would look out of the mountain. */
export function endWall(): { positions: Float32Array; normals: Float32Array; built: Float32Array; roadX: Float32Array; indices: Uint16Array } {
  const x = WALL + 0.2, y = VAULT_HEIGHT + 0.3, wide = 13.9; // (13.9: inside the tunnel, for the shader)
  return {
    positions: new Float32Array([-x, -0.5, 0, x, -0.5, 0, x, y, 0, -x, y, 0]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    built: new Float32Array([0, 0, DARK, 0, 0, DARK, 0, 8, DARK, 0, 8, DARK]), roadX: new Float32Array([-wide, wide, wide, -wide]), indices: new Uint16Array([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]),
  };
}
