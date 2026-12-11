// Streams road collision around the player, independently of rendering: two chunks behind (wrecks
// despawn 150 m back and must not fall through the road before then) and three ahead (300 m). Keeping this separate from the render chunks lets the whole simulation run without
// three.js (tests, and later a Web Worker if the main thread runs out of time).
import type { PhysicsWorld } from '../physics/physics';
import { CHUNK, createChunkBuffers, writeChunk } from './chunkGeometry';
import { ChunkCollider } from './chunkPhysics';
import type { Road } from './road';

const BEHIND = 2;
const AHEAD = 3;

interface Slot { collider: ChunkCollider; z0: number; active: boolean }

export class ColliderStreamer {
  private readonly slots: Slot[] = [];
  // One shared scratch buffer: Rapier copies the trimesh when the collider is created.
  private readonly buffers = createChunkBuffers();

  constructor(private readonly road: Road, physics: PhysicsWorld) {
    for (let i = 0; i < BEHIND + AHEAD + 2; i++) this.slots.push({ collider: new ChunkCollider(physics), z0: 0, active: false });
  }

  update(worldZ: number): void {
    const first = Math.floor(worldZ / CHUNK.length) - BEHIND;
    const last = Math.floor(worldZ / CHUNK.length) + AHEAD;
    for (const s of this.slots) {
      const idx = Math.round(s.z0 / CHUNK.length);
      if (s.active && (idx < first || idx > last)) s.active = false;
    }
    for (let idx = first; idx <= last; idx++) {
      const z0 = idx * CHUNK.length;
      if (this.slots.some((s) => s.active && s.z0 === z0)) continue;
      const free = this.slots.find((s) => !s.active);
      if (!free) break;
      writeChunk(this.road, z0, this.buffers);
      free.collider.rebuild(this.buffers, z0);
      free.z0 = z0;
      free.active = true;
    }
  }

  rebase(): void {
    for (const s of this.slots) if (s.active) s.collider.place(s.z0);
  }
}
