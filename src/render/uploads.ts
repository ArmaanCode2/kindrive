// Which part of a buffer goes to the graphics card with the next picture.
import * as THREE from 'three';

/** More parts than this waiting: the whole buffer goes instead. */
const MOST_PARTS = 64;

/**
 * Send `count` numbers from `start` on. three.js forgets the parts only when it draws, and nothing is drawn while the
 * window has no size: without a limit they would pile up as long as the drive goes on.
 */
export function sendPart(data: THREE.BufferAttribute, start: number, count: number): void {
  data.needsUpdate = true;
  if (data.updateRanges.length < MOST_PARTS) {
    data.addUpdateRange(start, count);
    return;
  }
  data.clearUpdateRanges();
  data.addUpdateRange(0, data.array.length);
}

/**
 * For instances that move, right after they are made (with their colours): their places are new in every picture. Without a word
 * the driver takes them for something that stays, and then writing them waits, on Windows, until the graphics card has done with
 * the picture before: processor and graphics card work one after the other, not side by side.
 */
export function moving<T extends THREE.InstancedMesh>(mesh: T): T {
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

/** One range for each buffer that is sent in every picture: nothing is made for it again. */
const firsts = new WeakMap<THREE.BufferAttribute, { start: number; count: number }>();
/** Send the first `count` numbers, and nothing else that was to be sent. */
export function sendFirst(data: THREE.BufferAttribute, count: number): void {
  let r = firsts.get(data);
  if (!r) firsts.set(data, (r = { start: 0, count: 0 }));
  r.start = 0;
  r.count = count;
  data.updateRanges[0] = r;
  data.updateRanges.length = 1;
  data.needsUpdate = true;
}

/** Show the first `n` instances of a mesh that is filled anew for every picture, and send only those. */
export function showInstances(mesh: THREE.InstancedMesh, n: number): void {
  mesh.count = n;
  mesh.visible = n > 0;
  if (n === 0) return;
  sendFirst(mesh.instanceMatrix, n * 16);
  if (mesh.instanceColor) sendFirst(mesh.instanceColor, n * 3);
}
