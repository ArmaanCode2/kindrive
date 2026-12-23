import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { speedBlur } from '../../src/render/fullscreen';
import { Picture } from '../../src/render/picture';
import { TIERS } from '../../src/render/quality';

/** Only what Picture asks of a renderer; remembers where each pass was drawn. */
function fakeRenderer(hdr = true) {
  let target: THREE.WebGLRenderTarget | null = null;
  const passes: (THREE.WebGLRenderTarget | null)[] = [];
  const r = {
    toneMapping: THREE.NoToneMapping, autoClear: true, extensions: { has: () => hdr },
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; }, getRenderTarget: () => target,
    render: () => { passes.push(target); },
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

  it('keeps its targets when only the render scale changes, and uses a part of them', () => {
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.mid); p.setSize(HD);
    p.beginWorld(); const before = f.target()!;
    p.setSize({ ...HD, scale: 0.6 }); p.beginWorld();
    expect(f.target()).toBe(before); expect(before.width).toBe(1920);
    expect([before.viewport.z, before.viewport.w]).toEqual([1152, 648]); expect(before.scissorTest).toBe(true);
    expect(p.used.x).toBeCloseTo(0.6); expect(p.used.y).toBeCloseTo(0.6);
    p.setSize({ ...HD, height: 900 }); p.beginWorld(); expect(f.target()).not.toBe(before);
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

  it('streaks of speed: none in town traffic, longer the faster, never without end; from inside only the world has them', () => {
    expect(speedBlur(0)).toBe(0); expect(speedBlur(8)).toBe(0); expect(speedBlur(28)).toBeGreaterThan(0.015); expect(speedBlur(60)).toBeGreaterThan(speedBlur(28)); expect(speedBlur(-28)).toBe(speedBlur(28)); expect(speedBlur(500)).toBe(0.075);
    const f = fakeRenderer(); const p = new Picture(f.renderer); p.setOptions(TIERS.high); p.setSize(HD); p.rush.set(0.5, 0.6, 0.03);
    const blur = () => (p as unknown as { material: THREE.ShaderMaterial }).material.uniforms.uBlur.value as THREE.Vector4;
    p.finish(false); expect(blur().toArray()).toEqual([0.5, 0.6, 0.03, 1]); p.finish(true); expect(blur().z).toBe(0);
  });
});
