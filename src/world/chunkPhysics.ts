// Static collision for one road chunk: a fixed body at the chunk origin carrying a trimesh
// collider (asphalt, median barrier walls, guardrails, terrain). Recycling a chunk swaps the
// collider; the body is reused and only moved.
import { GROUP, groups, RAPIER, type PhysicsWorld } from '../physics/physics';
import type { ChunkBuffers } from './chunkGeometry';

export class ChunkCollider {
  readonly body: RAPIER.RigidBody;
  private collider: RAPIER.Collider | null = null;

  constructor(private readonly physics: PhysicsWorld) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  }

  /** Rebuild the collider from freshly written buffers and place the body at the chunk origin. */
  rebuild(buffers: ChunkBuffers, worldZ0: number): void {
    if (this.collider) this.physics.world.removeCollider(this.collider, false);
    this.body.setTranslation({ x: 0, y: 0, z: this.physics.localZ(worldZ0) }, false);
    const desc = RAPIER.ColliderDesc.trimesh(buffers.collider.vertices, buffers.collider.indices)
      .setFriction(1.0)
      .setCollisionGroups(groups(GROUP.WORLD, 0xffff));
    this.collider = this.physics.world.createCollider(desc, this.body);
  }

  /** Move after a floating-origin shift. */
  place(worldZ0: number): void {
    this.body.setTranslation({ x: 0, y: 0, z: this.physics.localZ(worldZ0) }, false);
  }

  dispose(): void {
    this.physics.world.removeRigidBody(this.body);
  }
}
