import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sendPart } from '../../src/render/uploads';

describe('sendPart', () => {
  it('sends the parts that changed, and everything once too many wait (a window without a size draws nothing)', () => {
    const data = new THREE.InstancedBufferAttribute(new Float32Array(4000), 4);
    const version = data.version;
    sendPart(data, 8, 4);
    sendPart(data, 40, 12);
    expect(data.updateRanges).toEqual([{ start: 8, count: 4 }, { start: 40, count: 12 }]);
    expect(data.version).toBeGreaterThan(version);
    for (let i = 0; i < 10_000; i++) sendPart(data, (i % 900) * 4, 4);
    expect(data.updateRanges.length).toBeLessThanOrEqual(64);
    expect(data.updateRanges[0]).toEqual({ start: 0, count: 4000 }); // and with it whatever waited before
  });
});
