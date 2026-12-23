// Which part of a buffer goes to the graphics card with the next picture.
import type * as THREE from 'three';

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
