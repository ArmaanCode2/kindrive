// Shaders made ahead: three.js asks each for its report at its first use, and the page waits for that. It has to happen when they are made.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { compileAhead } from '../../src/render/glass';

describe('compileAhead', () => {
  it('asks every shader that is ready for its report once all are made, and not one that is still in the making', async () => {
    const log: string[] = [], program = (name: string, ready: boolean) => ({ isReady: () => ready, getUniforms: () => { log.push(name); } });
    let made: () => void = () => {};
    const renderer = {
      info: { programs: [program('used', true), program('never used', true), program('of somebody else, still in the making', false)] },
      getRenderTarget: () => null, setRenderTarget: () => {}, compileAsync: () => { log.push('compile'); return new Promise<void>((r) => { made = r; }); },
    } as unknown as THREE.WebGLRenderer;
    const all = compileAhead(renderer, [[new THREE.Scene(), new THREE.Camera()]]);
    await Promise.resolve(); expect(log).toEqual(['compile']); // (asked now, the page would wait)
    made(); await all;
    expect(log).toEqual(['compile', 'used', 'never used']);
  });
});
