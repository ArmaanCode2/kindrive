// Graphics settings -> what the renderer uses: frame-rate target, render-scale limits, draw distance
// (with the fog that hides its edge) and shadows.
import * as THREE from 'three';
import { Sky } from '../../src/render/sky';
import { describe, expect, it } from 'vitest';
import { FramePacer, frameRateTarget } from '../../src/core/framePacer';
import { Governor } from '../../src/render/governor';
import {
  MAX_DRAW_DISTANCE, shadowsOn, TIERS, tierWithOptions, viewDistanceMetres, type TierName,
} from '../../src/render/quality';
import { applyLight, applyTierToScene, type RenderContext } from '../../src/render/scene';
import { lightOf, newLight } from '../../src/render/atmosphere';
import { conditionsAt, newConditions, WEATHERS } from '../../src/world/conditions';
import { SCREEN_RATE } from '../../src/game/settings';

const NAMES: TierName[] = ['low', 'mid', 'high'];

function paced(pacer: FramePacer, refreshHz: number, seconds: number): number {
  let n = 0;
  for (let t = 0; t < seconds * 1000; t += 1000 / refreshHz) if (pacer.shouldRender(t)) n++;
  return n / seconds;
}

describe('frame-rate cap -> pacer target', () => {
  it('0 keeps the tier target; 30 and 60 replace it', () => {
    expect(frameRateTarget(30, 0)).toBe(30);
    expect(frameRateTarget(60, 0)).toBe(60);
    expect(frameRateTarget(60, 30)).toBe(30);
    expect(frameRateTarget(30, 60)).toBe(60);
  });

  it('a 30 fps cap paces a 60 fps tier at 30 on a 144 Hz display', () => {
    const pacer = new FramePacer(60);
    pacer.setCap(30);
    expect(pacer.targetFps).toBe(30);
    const fps = paced(pacer, 144, 10);
    expect(fps).toBeGreaterThan(28.5);
    expect(fps).toBeLessThan(31);
  });

  it('keeps the player cap when the tier changes (setMaxFps), and drops it at 0', () => {
    const pacer = new FramePacer(60);
    pacer.setCap(30);
    pacer.setMaxFps(60); // Game.applyTier on Mid/High
    expect(pacer.targetFps).toBe(30);
    pacer.setCap(0);
    expect(pacer.targetFps).toBe(60);
    pacer.setMaxFps(30); // Low
    expect(pacer.targetFps).toBe(30);
    pacer.setCap(60);
    expect(paced(pacer, 60, 10)).toBeGreaterThan(59);
  });
});

describe('view distance -> metres and fog', () => {
  it('normal is each tier\'s own distance (no change for players who never open settings)', () => {
    for (const n of NAMES) expect(viewDistanceMetres(TIERS[n], 'normal')).toBe(TIERS[n].drawDistance);
  });

  it('near is shorter and far longer, never past what the world streams (700 m ahead)', () => {
    for (const n of NAMES) {
      const t = TIERS[n];
      expect(viewDistanceMetres(t, 'near')).toBeLessThan(t.drawDistance);
      expect(viewDistanceMetres(t, 'far')).toBeGreaterThan(t.drawDistance);
      expect(viewDistanceMetres(t, 'far')).toBeLessThanOrEqual(MAX_DRAW_DISTANCE);
    }
    expect(MAX_DRAW_DISTANCE).toBe(700); // ChunkManager.setAhead: (MAX_CHUNKS 10 - 3) * CHUNK.length 100
    expect(viewDistanceMetres(TIERS.high, 'far')).toBe(MAX_DRAW_DISTANCE);
  });

  it('fog closes exactly at the draw distance, so the road never visibly ends', () => {
    for (const n of NAMES) {
      for (const v of ['near', 'normal', 'far'] as const) {
        const tier = tierWithOptions(TIERS[n], { shadows: true, viewDistance: v });
        const ctx = fakeRenderContext();
        applyTierToScene(ctx, tier);
        const fog = ctx.scene.fog as THREE.Fog;
        for (const weather of WEATHERS) {
          const c = conditionsAt(1, { weather, time: 'day' }, 0, newConditions());
          applyLight(ctx, lightOf(c, newLight()), c, tier.drawDistance, true);
          if (weather === 'clear') expect(fog.far).toBe(viewDistanceMetres(TIERS[n], v));
          expect(fog.far).toBeLessThanOrEqual(Math.min(tier.drawDistance, MAX_DRAW_DISTANCE));
          expect(fog.near).toBeLessThan(fog.far);
        }
      }
    }
  });
});

describe('shadows', () => {
  it('the setting can turn shadow maps off but never adds them to Low', () => {
    expect(shadowsOn(TIERS.mid, true)).toBe(true);
    expect(shadowsOn(TIERS.high, false)).toBe(false);
    expect(shadowsOn(TIERS.low, true)).toBe(false);
    expect(tierWithOptions(TIERS.mid, { shadows: false, viewDistance: 'normal' }).shadowMapSize).toBe(0);
    expect(tierWithOptions(TIERS.low, { shadows: true, viewDistance: 'normal' }).shadowMapSize).toBe(0);
  });

  it('default options leave every tier exactly as it was', () => {
    for (const n of NAMES) expect(tierWithOptions(TIERS[n], { shadows: true, viewDistance: 'normal' })).toEqual(TIERS[n]);
  });
});

describe('Governor with player caps', () => {
  const feed = (g: Governor, frames: number, intervalMs: number, workMs: number, startMs = 0) => {
    let t = startMs;
    for (let i = 0; i < frames; i++) {
      t += intervalMs;
      g.sample(t, intervalMs, workMs);
    }
    return t;
  };

  it('a render-scale cap limits the start, the maximum and the minimum', () => {
    const g = new Governor(TIERS.high, true);
    g.setScaleCap(0.8);
    expect(g.scale).toBe(0.8);
    const t = feed(g, 1200, 16.7, 3); // lots of headroom: would raise to 1 without the cap
    expect(g.scale).toBeLessThanOrEqual(0.8 + 1e-9);
    // A cap below the tier's own minimum (0.7 on High) is the new floor, not overridden by lower().
    g.setScaleCap(0.5);
    expect(g.scale).toBe(0.5);
    feed(g, 600, 30, 29, t);
    expect(g.scale).toBe(0.5);
  });

  it('keeps the caps across a tier change, and lifts the scale back when the cap is raised', () => {
    const g = new Governor(TIERS.mid, false); // no GPU timing: it never raises the scale by itself
    g.setScaleCap(0.5);
    g.setTier(TIERS.high);
    expect(g.scale).toBe(0.5);
    g.setScaleCap(1);
    expect(g.scale).toBe(TIERS.high.renderScale);
  });

  it('an option-only change (keepScale) keeps the scale the governor adapted to, clamped to the new range', () => {
    const g = new Governor(TIERS.low, true); // Low starts at its maximum, 1.0
    const t = feed(g, 300, 50, 45); // overloaded: steps down
    const adapted = g.scale;
    expect(adapted).toBeLessThan(1);
    g.setTier(TIERS.low, { keepScale: true }); // e.g. view distance changed: same tier, new draw distance
    expect(g.scale).toBe(adapted);
    g.setTier(TIERS.low); // a real tier change still starts from the tier's own scale
    expect(g.scale).toBe(TIERS.low.renderScale);

    const m = new Governor(TIERS.mid, true);
    feed(m, 900, 30, 29, t); // down to Mid's floor, 0.6
    expect(m.scale).toBeCloseTo(TIERS.mid.minRenderScale, 9);
    m.setTier(TIERS.high, { keepScale: true }); // clamped up into High's range (min 0.7)
    expect(m.scale).toBe(TIERS.high.minRenderScale);
  });

  it('changing the render-scale cap keeps an adapted scale: clamps it when lowered, lifts it only if the cap was the limit', () => {
    const g = new Governor(TIERS.low, true);
    feed(g, 50, 50, 45); // two decisions over budget: 1 -> 0.84
    const adapted = g.scale;
    expect(adapted).toBeCloseTo(0.84, 9);
    g.setScaleCap(0.95); // still above the adapted scale: unchanged
    expect(g.scale).toBe(adapted);
    g.setScaleCap(0.75); // below it: clamped
    expect(g.scale).toBe(0.75);
    g.setScaleCap(0.8); // the cap was the limit: follows it up, one step at a time like the slider
    expect(g.scale).toBe(0.8);
    expect(g.setScaleCap(0.8)).toBe(false); // same cap: no change, no resize
  });

  it('defends the capped frame rate: 30 fps on Mid is not mistaken for Energy Saver', () => {
    const g = new Governor(TIERS.mid, true);
    g.setFpsCap(30);
    const start = g.scale;
    const t = feed(g, 200, 33.3, 6);
    expect(g.energySaverHint).toBe(false);
    expect(g.scale).toBeGreaterThanOrEqual(start);
    g.setTier(TIERS.high);
    feed(g, 200, 33.3, 6, t);
    expect(g.energySaverHint).toBe(false);
  });

  it('with a 30 fps cap, 22 ms frames are within budget (no resolution drop)', () => {
    const g = new Governor(TIERS.mid, true);
    g.setFpsCap(30);
    const start = g.scale;
    const t = feed(g, 300, 33.3, 22);
    expect(g.scale).toBe(start);
    g.setFpsCap(0); // back to Mid's 60 fps: the same work is now over budget
    feed(g, 300, 22, 22, t);
    expect(g.scale).toBeLessThan(start);
  });
});

function fakeRenderContext(): RenderContext {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 1, 2);
  scene.background = new THREE.Color();
  const renderer = { shadowMap: { enabled: false, type: THREE.PCFShadowMap } } as unknown as THREE.WebGLRenderer;
  return { renderer, scene, sun: new THREE.DirectionalLight(), ambient: new THREE.HemisphereLight(), sky: new Sky(), far: 0 };
}

describe('picture choices (P7)', () => {
  const all = { shadows: true, viewDistance: 'normal' as const, reflections: true, glow: true, smoothEdges: true, weather: 'full' as const };
  it('leave every level as it is when nothing is switched off', () => {
    for (const n of NAMES) expect(tierWithOptions(TIERS[n], all)).toEqual(TIERS[n]);
  });
  it('take their part of the picture away', () => {
    const bare = tierWithOptions(TIERS.high, { ...all, reflections: false, glow: false, smoothEdges: false, weather: 'less' });
    expect([bare.reflection, bare.bloom, bare.samples]).toEqual(['off', false, 0]);
    expect(bare.rainDrops).toBeGreaterThan(300); expect(bare.rainDrops).toBeLessThan(TIERS.high.rainDrops / 2); expect(bare.puffs).toBeLessThan(TIERS.high.puffs / 2);
  });
  it('never give a level something it does not have', () => {
    const low = tierWithOptions(TIERS.low, all);
    expect([low.reflection, low.bloom, low.samples, low.hdr]).toEqual(['off', false, 0, false]);
  });
});

describe("the screen's frame rate", () => {
  it('draws every refresh of a 144 Hz screen, and still defends 60', () => {
    const pacer = new FramePacer(60); pacer.setCap(SCREEN_RATE);
    let drawn = 0; for (let i = 0; i < 288; i++) if (pacer.shouldRender((i * 1000) / 144)) drawn++;
    expect(drawn).toBeGreaterThan(280);
    const g = new Governor(TIERS.high, true); g.setFpsCap(SCREEN_RATE);
    expect(g.targetFps).toBe(60);
  });
  it('does not lower the resolution of a game that runs at 100 fps', () => {
    const g = new Governor(TIERS.high, true); g.setFpsCap(SCREEN_RATE); const start = g.scale;
    for (let t = 0; t < 8000; t += 10) g.sample(t, 10, 9.4);
    expect(g.scale).toBe(start); expect(g.suggestLowerTier).toBe(false);
  });
});
