import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { speedBlur } from '../../src/render/fullscreen';
import { shadedPart, shadeStrength } from '../../src/render/depthShade';
import type { DepthOfField } from '../../src/render/depthOfField';
import { Picture } from '../../src/render/picture';
import { TIERS } from '../../src/render/quality';

/** Only what Picture asks of a renderer; remembers where each pass was drawn. */
function fakeRenderer(hdr = true) {
  let target: THREE.WebGLRenderTarget | null = null;
  const passes: (THREE.WebGLRenderTarget | null)[] = [];
  const r = {
    toneMapping: THREE.NoToneMapping, autoClear: true, extensions: { has: () => hdr },
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; }, getRenderTarget: () => target,
    properties: { get: () => ({}) }, // (no card: no texture behind any target)
    render: () => { passes.push(target); },
    getScissor: (v: THREE.Vector4) => v, setScissor: () => {}, getScissorTest: () => false, setScissorTest: () => {},
  };
  return { renderer: r as unknown as THREE.WebGLRenderer, passes, target: () => target };
}
const HD = { width: 1920, height: 1080, scale: 1 };

describe('Picture', () => {
  it('uses the game\'s tone curve on every level', () => {
    const { renderer } = fakeRenderer(); new Picture(renderer);
    expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain('kdFilm');
  });

  it('draws straight to the canvas on Low', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.low); p.setSize(HD);
    p.beginWorld(); expect(f.target()).toBeNull();
    expect(p.beginCabin()).toBe(false); expect(f.target()).toBeNull();
    p.finish(true); expect(f.passes).toEqual([]);
  });

  it('gives world and cockpit a target each, and ends on the canvas', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.high); p.setSize(HD);
    p.beginWorld(); const world = f.target()!; expect(world.samples).toBe(TIERS.high.samples); expect(p.worldTexture).toBe(world.texture);
    expect(p.beginCabin()).toBe(true); expect(f.target()).not.toBe(world);
    p.finish(true); expect(f.passes.at(-1)).toBeNull(); expect(f.passes.length).toBeGreaterThan(1);
  });

  it('takes targets as big as what is drawn, keeps them when less is drawn, and takes bigger ones only when more is', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.mid); p.setSize({ ...HD, scale: 0.8 });
    p.beginWorld(); const before = f.target()!;
    expect([before.width, before.height]).toEqual([1536, 864]); expect(p.used.toArray()).toEqual([1, 1]); expect(p.whole.toArray()).toEqual([1.25, 1.25]); expect(before.scissorTest).toBe(false);
    p.setSize({ ...HD, scale: 0.6 }); p.beginWorld();
    expect(f.target()).toBe(before); expect(before.width).toBe(1536);
    expect([before.viewport.z, before.viewport.w]).toEqual([1152, 648]); expect(before.scissorTest).toBe(true);
    expect(p.used.x).toBeCloseTo(0.75); expect(p.used.y).toBeCloseTo(0.75);
    p.setSize({ ...HD, scale: 0.8 }); p.beginWorld(); expect(f.target()).toBe(before); expect(p.used.toArray()).toEqual([1, 1]);
    p.setSize({ ...HD, scale: 0.85 }); p.beginWorld(); const all = f.target()!; expect(all).not.toBe(before); expect(all.width).toBe(1920); expect(p.used.x).toBeCloseTo(0.85);
    p.setSize(HD); p.beginWorld(); expect(f.target()).toBe(all); expect(p.used.toArray()).toEqual([1, 1]);
    p.setSize({ ...HD, height: 900 }); p.beginWorld(); expect(f.target()).not.toBe(before);
  });

  it('asks of every pixel that is spread over the picture whether it is a number, before anything else is done with it', () => {
    const f = fakeRenderer(), p = new Picture(f.renderer) as unknown as Record<'bloom' | 'shafts', object>, texts: string[] = [];
    for (const part of [p.bloom, p.shafts]) for (const v of Object.values(part)) if (v instanceof THREE.ShaderMaterial && v.fragmentShader.includes('vec3 tap(')) texts.push(v.fragmentShader);
    expect(texts.length).toBeGreaterThanOrEqual(2);
    for (const t of texts) { expect(t).toContain('x > 0.0 ? min( x, 40.0 ) : 0.0'); expect(t).toMatch(/vec3 tap\( vec2 uv \) \{ return kdCounts\( texture2D\(/); }
    // (The same in the numbers of this language, which are the card's: false in every comparison.)
    const counts = (x: number): number => (x > 0 ? Math.min(x, 40) : 0);
    expect([NaN, -1, 0, 3, 90, Infinity].map(counts)).toEqual([0, 0, 0, 3, 40, 40]);
  });

  it('works out the shade in corners on High only, and only while it is strong enough to be seen', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer), camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 600); p.setOptions(TIERS.high); p.setSize(HD);
    const asked: number[] = []; (p as unknown as { depthShade: { render: (...a: unknown[]) => void } }).depthShade.render = (...a) => { asked.push(a[5] as number); };
    p.beginWorld(); expect(f.target()!.depthTexture).not.toBeNull(); expect(f.target()!.resolveDepthBuffer).toBe(false); // (three would do all of it: depthShade.ts does what is needed)
    p.endWorld(camera); p.shade = 0.01; p.endWorld(camera); expect(asked).toEqual([]);
    p.shade = 0.6; p.endWorld(camera); expect(asked).toEqual([0.6]);
    p.setOptions(TIERS.mid); p.beginWorld(); expect(f.target()!.resolveDepthBuffer).toBe(false); p.endWorld(camera); expect(asked).toHaveLength(1); // (Medium has the depth for the menu's soft background, and nobody asks for it in a drive)
  });

  it('blurs what is not in focus only while there is something in focus, from outside, and never together with the blur of a finish', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer), camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.25, 480), seen: number[][] = []; let fitted = 0, freed = 0; p.setOptions(TIERS.mid); p.setSize(HD);
    p.focus.set(5, 10, 0.01); p.finish(false); // (its file is still on the way)
    p.takeField({ fit: () => { fitted++; }, release: () => { freed++; }, render: (_w: unknown, planes: THREE.Vector3, _u: unknown, w: number, h: number, focus: THREE.Vector3) => { seen.push([planes.x, planes.y, w, h, ...focus.toArray()]); } } as unknown as DepthOfField);
    p.endWorld(camera); p.finish(false); expect(seen).toEqual([[0.25, 480, 1920, 1080, 5, 10, 0.01]]);
    p.finish(true); p.mood.x = 0.3; p.finish(false); p.mood.x = 0; p.focus.z = 0; p.finish(false); expect(seen).toHaveLength(1);
    expect(fitted).toBe(4); // (its targets are made with those of the world, not when they are first needed)
    p.setSize({ ...HD, height: 900 }); expect(freed).toBeGreaterThan(0);
  });

  it('shades the picture up to a little over the horizon, whichever way the camera looks', () => {
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 600), part = (degrees: number): number => { camera.rotation.set((degrees * Math.PI) / 180, Math.PI, 0, 'YXZ'); camera.updateMatrixWorld(); return shadedPart(camera); };
    expect(part(0)).toBeGreaterThan(0.55); expect(part(0)).toBeLessThan(0.6);
    expect(part(-10)).toBeGreaterThan(part(0)); expect(part(10)).toBeLessThan(part(0)); // (looking down there is more ground in it)
    expect(part(-40)).toBe(1); expect(part(-89)).toBe(1); expect(part(80)).toBeCloseTo(0.1, 6);
  });

  it('shades corners most under clouds, less where the sun shines into them, a little in rain, not at night and not in thick fog', () => {
    const clouds = shadeStrength(0.05, 0, 0), sun = shadeStrength(1, 0, 0), rain = shadeStrength(0, 0, 0.3);
    expect(clouds).toBeGreaterThan(sun); expect(clouds).toBeGreaterThan(rain);
    for (const s of [clouds, sun, rain]) { expect(s).toBeGreaterThan(0.4); expect(s).toBeLessThanOrEqual(1); }
    expect(shadeStrength(0.8, 1, 0)).toBe(0); expect(shadeStrength(0.05, 0, 1)).toBe(0);
  });

  it('takes memory for the glow only while the glow is on', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer);
    const levels = () => (p as unknown as { bloom: { levels: unknown[] } }).bloom.levels.length;
    p.setOptions({ ...TIERS.high, bloom: false }); p.setSize(HD); expect(levels()).toBe(0);
    p.setOptions({ ...TIERS.high, bloom: true }); expect(levels()).toBeGreaterThan(0);
    p.finish(false); expect(f.passes.at(-1)).toBeNull();
    p.setOptions({ ...TIERS.high, bloom: false }); expect(levels()).toBe(0);
    p.setOptions({ ...TIERS.high, bloom: true }); p.setOptions(TIERS.low); expect(levels()).toBe(0);
  });

  it('falls back to the canvas in a browser that cannot draw into HDR colour', () => {
    const f = fakeRenderer(false); const p = new Picture(f.renderer); p.setOptions(TIERS.high); p.setSize(HD);
    expect(p.hdr).toBe(false); p.beginWorld(); expect(f.target()).toBeNull();
  });

  it('out of focus: the smaller pictures are made only while they are needed, as many as it takes, and their memory goes with the blur', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions({ ...TIERS.high, bloom: false }); p.setSize(HD);
    const soft = () => (p as unknown as { soft: { levels: THREE.WebGLRenderTarget[] } }).soft.levels, u = () => (p as unknown as { material: THREE.ShaderMaterial }).material.uniforms;
    p.finish(false); expect(f.passes).toHaveLength(1); expect(soft()).toHaveLength(0);
    p.mood.set(0.2, 0.5, 1, 0); f.passes.length = 0; p.finish(false);
    expect(f.passes).toHaveLength(2); expect(soft().map((t) => t.width)).toEqual([960, 480, 240, 120]); expect(u().uMood.value.toArray()).toEqual([0.8, 0.5, 1, 0]); expect(u().tSoft.value[3]).toBe(soft()[3].texture);
    p.mood.x = 0.74; f.passes.length = 0; p.finish(true); expect(f.passes).toHaveLength(4); // three steps are enough for this
    p.setSize({ ...HD, height: 900 }); p.finish(false); expect(soft()[0].height).toBe(450);
    p.mood.set(0, 1, 0, 0); f.passes.length = 0; p.finish(false); expect(f.passes).toHaveLength(1); expect(soft()).toHaveLength(0); expect(u().tSoft.value).toEqual([null, null, null, null]);
    p.warm(); expect(soft()).toHaveLength(0); expect(f.target()).toBeNull();
  });

  it('the shader of an ordinary picture knows nothing of the finish: it would cost time in every picture', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.high); p.setSize(HD); const last = () => (p as unknown as { last: { material: THREE.ShaderMaterial } }).last.material, has = (name: string) => Object.hasOwn(last().defines, name);
    p.finish(false); expect([has('MOOD'), has('BLOOM')]).toEqual([false, true]); for (const m of [[0.1, 1, 0], [0, 0.9, 0], [0, 1, 0.2]]) { p.mood.set(m[0], m[1], m[2], 0); p.finish(false); expect([has('MOOD'), has('BLOOM')]).toEqual([true, true]); }
    p.mood.set(0, 1, 0, 0); p.warm(); expect(has('MOOD')).toBe(false); p.finish(true); expect(has('MOOD')).toBe(false);
    const used = last().fragmentShader.replace(/#ifdef MOOD[\s\S]*?#endif/g, ''); expect(used).not.toMatch(/uMood|tSoft|kdSoft/);
  });

  it('streaks of speed: none in town traffic, longer the faster, never without end; from inside only the world has them', () => {
    expect(speedBlur(0)).toBe(0); expect(speedBlur(8)).toBe(0); expect(speedBlur(28)).toBeGreaterThan(0.015); expect(speedBlur(60)).toBeGreaterThan(speedBlur(28)); expect(speedBlur(-28)).toBe(speedBlur(28)); expect(speedBlur(500)).toBe(0.075);
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.high); p.setSize(HD); p.rush.set(0.5, 0.6, 0.03);
    const blur = () => (p as unknown as { material: THREE.ShaderMaterial }).material.uniforms.uBlur.value as THREE.Vector4;
    p.finish(false); expect(blur().toArray()).toEqual([0.5, 0.6, 0.03, 1]); p.finish(true); expect(blur().z).toBe(0);
  });
});
