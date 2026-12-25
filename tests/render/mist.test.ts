// The fog in the driver's windows (Co-pilot): when it comes and goes, what the wipe does, and that nothing of the sharp picture is left beside it.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PEEK_MS } from '../../src/game/copilot';
import type { Cockpit } from '../../src/render/cockpit';
import { backAt, handAt, Mist } from '../../src/render/mist';

/** The parts of the cockpit and of the renderer it works with. */
function stage() {
  const mirrorMat = new THREE.MeshBasicMaterial(), mirrorSurfaces = [0, 1, 2].map(() => new THREE.Mesh(new THREE.PlaneGeometry(), mirrorMat)), root = new THREE.Group();
  const seen = { wipers: true, copies: 0, targets: [] as (THREE.WebGLRenderTarget | null)[] };
  const cockpit = { root, mirrorMat, mirrorSurfaces, rainGlass: { hide: (on: boolean) => { seen.wipers = !on; } } } as unknown as Cockpit;
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    domElement: { width: 1280, height: 720 }, autoClear: true, getRenderTarget: () => target, setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    render: () => { seen.targets.push(target); }, copyFramebufferToTexture: () => { seen.copies++; },
  } as unknown as THREE.WebGLRenderer;
  const mist = new Mist(cockpit), camera = new THREE.PerspectiveCamera(72, 16 / 9), rot = new THREE.Quaternion();
  const lay = (world: THREE.Texture | null = null) => mist.lay(renderer, { worldTexture: world, used: new THREE.Vector2(1, 1) }, camera, rot);
  return { mist, renderer, seen, mirrorSurfaces, mirrorMat, lay, glass: root.children[0] as THREE.Mesh, target: () => target };
}

describe('the wipe', () => {
  it('is quick, stays open, and is over when the peek is', () => {
    expect(handAt(Number.NaN)).toBe(0); expect(handAt(-1)).toBe(0); expect(handAt(0)).toBe(0); expect(handAt(200)).toBe(1); expect(handAt(PEEK_MS - 1)).toBe(1); expect(handAt(PEEK_MS)).toBe(0);
    expect(backAt(900)).toBe(0); expect(backAt(PEEK_MS - 1)).toBeGreaterThan(0.99); expect(backAt(1e9)).toBe(1);
  });
});

describe('the fog', () => {
  it('fills the windows in under half a second, and takes mirrors, drops and wipers with it', () => {
    const s = stage(); let t = 1000;
    s.mist.update(false, 'normal', t); s.lay(); expect(s.glass.visible).toBe(false); expect(s.seen.wipers).toBe(true); expect(s.seen.targets).toEqual([]);
    for (; t < 1500; t += 16) { s.mist.update(true, 'normal', t); s.lay(); }
    expect(s.mist.full).toBe(true); expect(s.glass.visible).toBe(true); expect(s.seen.wipers).toBe(false); expect(s.mirrorSurfaces.every((m) => m.material !== s.mirrorMat)).toBe(true);
    expect(s.target()).toBe(null); // (the inside is drawn where it was to be drawn)
    for (; t < 2600; t += 16) s.mist.update(false, 'normal', t); // (out of the driver's seat nothing is laid any more)
    expect(s.mist.amount).toBe(0); expect(s.glass.visible).toBe(false); expect(s.seen.wipers).toBe(true); expect(s.mirrorSurfaces.every((m) => m.material === s.mirrorMat)).toBe(true);
  });
  it('has its mirrors\' shader made ahead with a shape like theirs: without normals, or three.js makes another one, late', () => {
    const s = stage(), ahead = s.glass.parent!.children.filter((o) => o !== s.glass) as THREE.Mesh[];
    expect(ahead).toHaveLength(1); expect(Object.keys(ahead[0].geometry.attributes).sort()).toEqual(['position', 'uv']);
  });
  it('is drawn once ahead, all of it as it will be, and leaves nothing behind; not when it is needed at once', () => {
    const s = stage(), during: boolean[] = [];
    expect(s.mist.fresh).toBe(true);
    s.mist.rehearse(() => { s.lay(); during.push(s.glass.visible, s.mirrorSurfaces.every((m) => m.material !== s.mirrorMat)); });
    expect(during).toEqual([true, true]); expect(s.seen.targets).toHaveLength(1); expect(s.target()).toBe(null);
    expect(s.mist.fresh).toBe(false); expect(s.mist.amount).toBe(0); expect(s.glass.visible).toBe(false); expect(s.seen.wipers).toBe(true); expect(s.mirrorSurfaces.every((m) => m.material === s.mirrorMat)).toBe(true);
    const late = stage(); late.mist.update(true, 'normal', 0); late.mist.update(true, 'normal', 100); late.lay();
    const amount = late.mist.amount; late.mist.rehearse(() => { throw new Error('not now'); });
    expect(late.mist.amount).toBe(amount); expect(late.glass.visible).toBe(true); expect(late.mist.fresh).toBe(false);
  });
  it('works from the canvas on Low and from the picture elsewhere, in a target that fits, taken once', () => {
    const s = stage(); for (let t = 0; t < 600; t += 16) { s.mist.update(true, 'thick', t); s.lay(); }
    const small = new Set(s.seen.targets); expect(small.size).toBe(1); expect([...small][0]!.width).toBe(320); expect([...small][0]!.texture.type).toBe(THREE.UnsignedByteType); expect(s.seen.copies).toBe(s.seen.targets.length);
    Object.assign(s.renderer.domElement, { width: 1920, height: 1080 }); // (the picture may be smaller than the canvas: the fog is as fine all the same)
    const world = new THREE.Texture(); world.image = { width: 1632, height: 918 }; const before = s.seen.copies; s.lay(world);
    expect(s.seen.copies).toBe(before); expect(s.seen.targets.at(-1)!.width).toBe(480); expect(s.seen.targets.at(-1)!.texture.type).toBe(THREE.UnsignedInt101111Type);
  });
});
