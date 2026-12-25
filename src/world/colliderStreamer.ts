// Streams road collision around the player, independently of rendering: two chunks behind (wrecks
// despawn 150 m back and must not fall through the road before then) and three ahead (300 m). Keeping this separate from the render chunks lets the whole simulation run without
// three.js (tests, and later a Web Worker if the main thread runs out of time).
import type { PhysicsWorld } from '../physics/physics';
import { CHUNK, createChunkBuffers, writeChunkCollider } from './chunkGeometry';
import { ChunkCollider } from './chunkPhysics';
import type { Road } from './road';

const BEHIND = 2;
const AHEAD = 3;
/** This far before the next chunk's collision is needed its numbers are worked out, metres: then the step that builds it has only that to do. */
const EARLY = 30;

interface Slot { collider: ChunkCollider; z0: number; active: boolean }

export class ColliderStreamer {
  private readonly slots: Slot[] = [];
  // One shared scratch buffer: Rapier copies the trimesh when the collider is created.
  private readonly buffers = createChunkBuffers();
  /** The chunk whose numbers are in there. */
  private written = Number.NaN;

  constructor(private readonly road: Road, physics: PhysicsWorld) {
    for (let i = 0; i < BEHIND + AHEAD + 2; i++) this.slots.push({ collider: new ChunkCollider(physics), z0: 0, active: false });
  }

  /**
   * Make sure collision covers the window around worldZ, building at most `maxBuilds` chunks per call
   * (nearest first) so a frame never pays for several at once. Returns the number built.
   */
  update(worldZ: number, maxBuilds = Infinity): number {
    const here = Math.floor(worldZ / CHUNK.length);
    const first = here - BEHIND;
    const last = here + AHEAD;
    for (const s of this.slots) {
      const idx = Math.round(s.z0 / CHUNK.length);
      if (s.active && (idx < first || idx > last)) s.active = false;
    }
    let built = 0;
    // Nearest chunks first: the one under the car, then ahead, then behind.
    for (let k = 0; k <= Math.max(AHEAD, BEHIND) && built < maxBuilds; k++) {
      for (const idx of k === 0 ? [here] : [here + k, here - k]) {
        if (idx < first || idx > last || built >= maxBuilds) continue;
        const z0 = idx * CHUNK.length;
        if (this.has(z0)) continue;
        const free = this.freeSlot();
        if (!free) return built;
        this.write(z0);
        free.collider.rebuild(this.buffers, z0);
        free.z0 = z0;
        free.active = true;
        built++;
      }
    }
    const next = (last + 1) * CHUNK.length;
    if (built === 0 && next - worldZ < AHEAD * CHUNK.length + EARLY) this.write(next);
    return built;
  }

  private write(z0: number): void {
    if (this.written === z0) return;
    writeChunkCollider(this.road, z0, this.buffers);
    this.written = z0;
  }

  /** Whether road collision exists at world z (its chunk is built). */
  covers(worldZ: number): boolean {
    return Number.isFinite(worldZ) && this.has(Math.floor(worldZ / CHUNK.length) * CHUNK.length);
  }

  private has(z0: number): boolean {
    for (const s of this.slots) if (s.active && s.z0 === z0) return true;
    return false;
  }

  private freeSlot(): Slot | null {
    for (const s of this.slots) if (!s.active) return s;
    return null;
  }

  /** Another road: nothing of the old one is left standing. The next update builds the new one. */
  clear(): void {
    this.written = Number.NaN;
    for (const s of this.slots) { s.active = false; s.collider.hide(); }
  }

  rebase(): void {
    for (const s of this.slots) if (s.active) s.collider.place(s.z0);
  }
}
