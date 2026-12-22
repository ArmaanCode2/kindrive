// BUG-012: when the view distance shrinks, chunks past the new range are deactivated; their trees and
// lamp posts (slots in the shared instanced meshes) must disappear with their road, not float in the air.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { PhysicsWorld } from '../src/physics/physics';
import { ChunkManager } from '../src/world/chunks';
import { Road } from '../src/world/road';

const fakePhysics = { localZ: (z: number) => z } as unknown as PhysicsWorld;

function setup() {
  const scene = new THREE.Scene();
  const mgr = new ChunkManager(new Road(7), fakePhysics, scene, new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), false);
  const [trees, lamps] = scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
  return { mgr, scene, trees, lamps };
}

const m = new THREE.Matrix4();
/**
 * World z of every instance with a non-zero scale. Reads the basis columns directly: three's
 * Matrix4.decompose reports scale 1 for a degenerate (zero-scale) matrix.
 */
function shown(im: THREE.InstancedMesh): number[] {
  const out: number[] = [];
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m);
    const e = m.elements;
    const scale = Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[4], e[5], e[6]) + Math.hypot(e[8], e[9], e[10]);
    if (scale !== 0) out.push(e[14]);
  }
  return out;
}

describe('ChunkManager props when the view distance shrinks', () => {
  it('hides the trees and lamps of chunks it deactivates', () => {
    const { mgr, trees, lamps } = setup();
    expect(trees.count).toBe(280); // 10 chunk slots x 28 trees
    expect(lamps.count).toBe(20); // 10 x 2 lamps
    mgr.setAhead(600);
    mgr.update(0); // chunks -2..6
    expect(shown(trees)).toHaveLength(9 * 28);
    expect(shown(lamps)).toHaveLength(9 * 2);
    const treeVersion = trees.instanceMatrix.version, lampVersion = lamps.instanceMatrix.version;

    mgr.setAhead(250);
    mgr.update(0); // chunks -2..2 stay, 3..6 go
    expect(shown(trees)).toHaveLength(5 * 28);
    const lampZ = shown(lamps);
    expect(lampZ).toHaveLength(5 * 2);
    for (const z of lampZ) {
      expect(z).toBeGreaterThanOrEqual(-200);
      expect(z).toBeLessThan(300);
    }
    // The cleared slots reach the GPU.
    expect(trees.instanceMatrix.version).toBeGreaterThan(treeVersion);
    expect(lamps.instanceMatrix.version).toBeGreaterThan(lampVersion);
  });

  it('brings props back when the distance grows again, and recycles slots while driving', () => {
    const { mgr, trees, lamps } = setup();
    mgr.setAhead(250);
    mgr.update(0);
    expect(shown(trees)).toHaveLength(5 * 28);
    mgr.setAhead(600);
    mgr.update(0);
    expect(shown(trees)).toHaveLength(9 * 28);
    // Driving on: chunks fall behind and are rebuilt ahead; the count of shown props never exceeds the active chunks.
    for (let z = 0; z <= 2000; z += 50) {
      mgr.update(z);
      expect(shown(trees).length).toBeLessThanOrEqual(9 * 28);
      expect(shown(lamps).length).toBe(9 * 2);
    }
  });
});

/** World z of the start of every road chunk on screen, sorted. */
function roads(scene: THREE.Scene): number[] {
  return scene.children.filter((o) => !(o as THREE.InstancedMesh).isInstancedMesh && o.visible)
    .map((o) => o.position.z).filter((z, i, a) => a.indexOf(z) === i).sort((a, b) => a - b);
}

describe('ChunkManager when the camera looks back', () => {
  it('covers the view distance behind instead of ahead, a few chunks a call, nearest first', () => {
    const { mgr, scene } = setup();
    mgr.setAhead(600);
    mgr.update(1050);
    expect(roads(scene)).toEqual([800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600]);

    expect(mgr.update(1050, true)).toBeLessThanOrEqual(2); // turning round must not build everything in one frame
    expect(roads(scene)).toContain(700); // next to what is there already
    expect(roads(scene)).not.toContain(400);
    for (let i = 0; i < 6; i++) mgr.update(1050, true);
    expect(roads(scene)).toEqual([400, 500, 600, 700, 800, 900, 1000, 1100, 1200]);

    for (let i = 0; i < 6; i++) mgr.update(1050, false);
    expect(roads(scene)).toEqual([800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600]);
  });

  it('still builds everything at once after a jump, whichever way the camera looks', () => {
    const { mgr, scene } = setup();
    mgr.setAhead(600);
    mgr.update(1050);
    mgr.update(1050, true);
    mgr.update(90_050, true); // another car's view, far away, in the middle of a turn
    expect(roads(scene)).toHaveLength(9);
  });
});
