// Static collision for one road chunk: a fixed body at the chunk origin carrying a trimesh collider
// (asphalt and terrain) and one tapered convex block per 5 m of median barrier and guardrail
// (BARRIER_WALLS). Recycling a chunk swaps the trimesh and moves the blocks (created once, never
// reallocated); the body is reused and only moved.
//
// The walls are blocks, not mesh triangles, because a car scraping a triangle wall caught on its internal
// edges (a 3 degree scrape at 108 km/h read as a 27 m/s impact and ejected everyone). The mesh is built
// with FIX_INTERNAL_EDGES so bodies sliding over the asphalt (wrecks, ragdolls) don't catch on its edges
// either; that flag makes the mesh one-sided, and chunkGeometry writes every triangle facing up.
import { GROUP, groups, RAPIER, type PhysicsWorld } from '../physics/physics';
import { BARRIER_WALLS, CLOSED, JAMB, JAMBS, TUBE_BOXES, TUBE_WALLS, WALL_BOXES, WALL_FLOATS, WALL_HALF_LENGTH, WALL_NARROWS, WALL_TAPER, WALL_TIP, type ChunkBuffers } from './chunkGeometry';
import { OPEN, TUNNEL } from './works';

/** Friction of the barrier blocks (low: a scraping car slides along). */
export const WALL_FRICTION = 0.3;

/**
 * A barrier block in its own frame: full width (2 hw) and height (2 hh) for |z| <= WALL_HALF_LENGTH, then a little
 * narrower over WALL_TAPER, and closing to an edge on the centre line WALL_TIP further on, at both ends.
 */
export function wallBlockPoints(hw: number, hh: number): Float32Array {
  const L = WALL_HALF_LENGTH, T = L + WALL_TAPER, end = T + WALL_TIP, narrow = hw - WALL_NARROWS;
  const pts: number[] = [];
  for (const y of [-hh, hh]) {
    for (const z of [-L, L]) pts.push(-hw, y, z, hw, y, z);
    for (const z of [-T, T]) pts.push(-narrow, y, z, narrow, y, z);
    pts.push(0, y, -end, 0, y, end);
  }
  return new Float32Array(pts);
}

export class ChunkCollider {
  readonly body: RAPIER.RigidBody;
  private collider: RAPIER.Collider | null = null;
  /** Block i is row segment floor(i / walls) of wall i % walls (BARRIER_WALLS order). */
  readonly walls: RAPIER.Collider[] = [];
  /** The rest of a tunnel (TUBE_WALLS, then the jambs of its mouths): made when the first one comes, switched off in the open. */
  readonly tube: RAPIER.Collider[] = [];
  private closed = false;
  private readonly sv = { x: 0, y: 0, z: 0 };
  private readonly sq = { x: 0, y: 0, z: 0, w: 1 };

  constructor(private readonly physics: PhysicsWorld) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const shapes = BARRIER_WALLS.map((w) => wallBlockPoints(w.halfWidth, w.halfHeight));
    for (let i = 0; i < WALL_BOXES; i++) {
      const desc = RAPIER.ColliderDesc.convexHull(shapes[i % BARRIER_WALLS.length]);
      if (!desc) throw new Error('barrier block hull failed');
      this.walls.push(physics.world.createCollider(
        desc
          .setTranslation(0, -10000, 0) // out of the way until the first rebuild
          .setFriction(WALL_FRICTION)
          .setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
        this.body,
      ));
    }
  }

  /** Walls, vault and mouths of a tunnel, or none of them. */
  private closeTube(poses: Float32Array | null): void {
    if (!poses) {
      if (this.closed) for (const c of this.tube) c.setEnabled(false);
      this.closed = false;
      return;
    }
    if (this.tube.length === 0) {
      const shapes = TUBE_WALLS.map((w) => wallBlockPoints(w.halfWidth, w.halfHeight));
      for (let i = 0; i < TUBE_BOXES + JAMBS; i++) {
        const desc = i < TUBE_BOXES ? RAPIER.ColliderDesc.convexHull(shapes[i % TUBE_WALLS.length]) : RAPIER.ColliderDesc.cuboid(JAMB.x, JAMB.y, JAMB.z);
        if (!desc) throw new Error('tunnel block hull failed');
        this.tube.push(this.physics.world.createCollider(desc.setTranslation(0, -10000, 0).setFriction(WALL_FRICTION).setCollisionGroups(groups(GROUP.WORLD, 0xffff)), this.body));
      }
    }
    this.closed = true;
    for (let i = 0; i < this.tube.length; i++) {
      const o = i * WALL_FLOATS, c = this.tube[i], here = poses[o + 3] !== 0 || poses[o + 4] !== 0 || poses[o + 5] !== 0 || poses[o + 6] !== 0;
      c.setEnabled(here);
      if (here) this.pose(c, poses, o);
    }
  }

  private pose(c: RAPIER.Collider, b: Float32Array, o: number): void {
    this.sv.x = b[o]; this.sv.y = b[o + 1]; this.sv.z = b[o + 2];
    this.sq.x = b[o + 3]; this.sq.y = b[o + 4]; this.sq.z = b[o + 5]; this.sq.w = b[o + 6];
    c.setTranslationWrtParent(this.sv);
    c.setRotationWrtParent(this.sq);
  }

  /** Rebuild the collider from freshly written buffers and place the body at the chunk origin. */
  rebuild(buffers: ChunkBuffers, worldZ0: number): void {
    if (this.collider) this.physics.world.removeCollider(this.collider, false);
    this.body.setTranslation({ x: 0, y: 0, z: this.physics.localZ(worldZ0) }, false);
    const desc = RAPIER.ColliderDesc.trimesh(buffers.collider.vertices, buffers.kind === OPEN ? buffers.collider.indices : CLOSED.collider, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
      .setFriction(1.0)
      .setCollisionGroups(groups(GROUP.WORLD, 0xffff));
    this.collider = this.physics.world.createCollider(desc, this.body);
    for (let i = 0; i < WALL_BOXES; i++) this.pose(this.walls[i], buffers.walls, i * WALL_FLOATS);
    this.closeTube(buffers.kind === TUNNEL ? buffers.tube : null);
  }

  /** Move after a floating-origin shift. */
  place(worldZ0: number): void {
    this.body.setTranslation({ x: 0, y: 0, z: this.physics.localZ(worldZ0) }, false);
  }

  /** Out of the way until the next rebuild: the road it was made for is gone. */
  hide(): void {
    this.body.setTranslation({ x: 0, y: -10000, z: 0 }, false);
  }

  dispose(): void {
    this.physics.world.removeRigidBody(this.body);
  }
}
