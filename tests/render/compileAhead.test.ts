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
    const all = compileAhead(renderer, [[new THREE.Scene(), new THREE.Camera()]], true);
    await Promise.resolve(); expect(log).toEqual(['compile']); // (asked now, the page would wait)
    made(); await all;
    expect(log).toEqual(['compile', 'used', 'never used']);
  });
  it('makes them for the canvas and for the mirrors where the picture goes straight to the canvas (Low), the second ones when the first are ready', async () => {
    const log: string[] = [], made: (() => void)[] = []; let to: unknown = null;
    const renderer = {
      info: { programs: [] }, getRenderTarget: () => to, setRenderTarget: (t: unknown) => { to = t; },
      compileAsync: () => { log.push(to === null ? 'canvas' : 'target'); return new Promise<void>((r) => { made.push(r); }); },
    } as unknown as THREE.WebGLRenderer;
    const all = compileAhead(renderer, [[new THREE.Scene(), new THREE.Camera()], [new THREE.Scene(), new THREE.Camera()]]);
    expect(log).toEqual(['canvas', 'canvas']); expect(to).toBeNull();
    for (const go of made.splice(0)) go();
    await new Promise((r) => setTimeout(r, 0)); expect(log).toEqual(['canvas', 'canvas', 'target', 'target']); expect(to).toBeNull();
    for (const go of made) go();
    await all;
  });
});
