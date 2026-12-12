import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPHICS_OPTIONS, effectiveTier, VIEW_DISTANCE_FACTOR } from '../../src/game/graphicsOptions';
import { TIERS } from '../../src/render/quality';

describe('effective tier (graphics settings over the quality tier)', () => {
  it('changes nothing with the default settings (a new player sees no difference)', () => {
    for (const t of Object.values(TIERS)) expect(effectiveTier(t, DEFAULT_GRAPHICS_OPTIONS)).toEqual(t);
  });

  it('caps the frame rate, so the governor budgets for the cap instead of the tier target', () => {
    expect(effectiveTier(TIERS.mid, { ...DEFAULT_GRAPHICS_OPTIONS, fpsCap: 30 }).targetFps).toBe(30);
    expect(effectiveTier(TIERS.low, { ...DEFAULT_GRAPHICS_OPTIONS, fpsCap: 60 }).targetFps).toBe(60);
    expect(effectiveTier(TIERS.high, { ...DEFAULT_GRAPHICS_OPTIONS, fpsCap: 0 }).targetFps).toBe(60);
  });

  it('turns shadow maps off; "on" keeps the tier\'s own (none on Low)', () => {
    expect(effectiveTier(TIERS.mid, { ...DEFAULT_GRAPHICS_OPTIONS, shadows: false }).shadowMapSize).toBe(0);
    expect(effectiveTier(TIERS.mid, { ...DEFAULT_GRAPHICS_OPTIONS, shadows: true }).shadowMapSize).toBe(TIERS.mid.shadowMapSize);
    expect(effectiveTier(TIERS.low, { ...DEFAULT_GRAPHICS_OPTIONS, shadows: true }).shadowMapSize).toBe(0);
  });

  it('scales the draw distance by the view distance', () => {
    expect(VIEW_DISTANCE_FACTOR.normal).toBe(1);
    const near = effectiveTier(TIERS.high, { ...DEFAULT_GRAPHICS_OPTIONS, viewDistance: 'near' }).drawDistance;
    const far = effectiveTier(TIERS.high, { ...DEFAULT_GRAPHICS_OPTIONS, viewDistance: 'far' }).drawDistance;
    expect(near).toBeLessThan(TIERS.high.drawDistance);
    expect(far).toBeGreaterThan(TIERS.high.drawDistance);
  });

  it('clamps every render scale to the cap (start, maximum and minimum)', () => {
    const t = effectiveTier(TIERS.mid, { ...DEFAULT_GRAPHICS_OPTIONS, renderScaleCap: 0.7 });
    expect(t.maxRenderScale).toBe(0.7);
    expect(t.renderScale).toBe(0.7);
    expect(t.minRenderScale).toBe(0.6);
    const low = effectiveTier(TIERS.mid, { ...DEFAULT_GRAPHICS_OPTIONS, renderScaleCap: 0.5 });
    expect(low.minRenderScale).toBe(0.5);
    expect(low.renderScale).toBe(0.5);
    // Out-of-range caps are clamped to 0.5..1.
    expect(effectiveTier(TIERS.mid, { ...DEFAULT_GRAPHICS_OPTIONS, renderScaleCap: 0.1 }).maxRenderScale).toBe(0.5);
  });

  it('keeps the tier name and its other fields', () => {
    const t = effectiveTier(TIERS.low, { shadows: false, viewDistance: 'far', renderScaleCap: 0.8, fpsCap: 60 });
    expect(t.name).toBe('low');
    expect(t.maxTraffic).toBe(TIERS.low.maxTraffic);
    expect(t.mirrorEveryNFrames).toBe(TIERS.low.mirrorEveryNFrames);
  });
});
