import { describe, expect, it } from 'vitest';
import { Governor } from '../src/render/governor';
import { pixelRatioFor, TIERS } from '../src/render/quality';
import { chooseTierFromBenchmark, gpuTierHint } from '../src/render/tierDetect';

describe('gpuTierHint', () => {
  it('starts Intel UHD / HD graphics on Low', () => {
    expect(gpuTierHint('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('low');
    expect(gpuTierHint('ANGLE (Intel, Intel(R) HD Graphics 530 Direct3D11 vs_5_0 ps_5_0)')).toBe('low');
  });
  it('starts Iris Xe and Radeon integrated graphics on Mid', () => {
    expect(gpuTierHint('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('mid');
    expect(gpuTierHint('ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001636) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('mid');
  });
  it('starts discrete GPUs on High', () => {
    expect(gpuTierHint('ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('high');
    expect(gpuTierHint('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('high');
  });
  it('uses Mid when the name is hidden or unknown', () => {
    expect(gpuTierHint('')).toBe('mid');
    expect(gpuTierHint('WebKit WebGL')).toBe('mid');
  });
  it('treats software renderers as Low', () => {
    expect(gpuTierHint('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')).toBe('low');
  });
});

describe('chooseTierFromBenchmark', () => {
  it('drops a tier when the benchmark misses the start tier budget', () => {
    expect(chooseTierFromBenchmark('mid', 22)).toBe('low'); // 60 fps budget is 16.7 ms
    expect(chooseTierFromBenchmark('high', 20)).toBe('mid');
  });
  it('keeps the tier when the benchmark fits', () => {
    expect(chooseTierFromBenchmark('mid', 12)).toBe('mid');
    expect(chooseTierFromBenchmark('low', 30)).toBe('low');
  });
  it('raises Mid to High only with a lot of headroom', () => {
    expect(chooseTierFromBenchmark('mid', 6)).toBe('high');
    expect(chooseTierFromBenchmark('mid', 9)).toBe('mid');
  });
  it('never goes below Low', () => {
    expect(chooseTierFromBenchmark('low', 80)).toBe('low');
  });
  it('moves a Low start up to Mid when the benchmark shows lots of headroom (e.g. Iris Xe reported as "UHD")', () => {
    expect(chooseTierFromBenchmark('low', 4)).toBe('mid');
    expect(chooseTierFromBenchmark('low', 8)).toBe('low');
  });
  it('never promotes without GPU timing, because CPU time alone cannot show GPU load', () => {
    expect(chooseTierFromBenchmark('mid', 3, false)).toBe('mid');
    expect(chooseTierFromBenchmark('low', 3, false)).toBe('low');
    expect(chooseTierFromBenchmark('mid', 40, false)).toBe('low');
  });
});

describe('pixelRatioFor', () => {
  it('renders Low at 720 pixel rows on a 1080p screen at 100% scaling', () => {
    expect(1080 * pixelRatioFor(1080, 1, TIERS.low, 1)).toBeCloseTo(720, 6);
  });
  it('renders Low at 720 pixel rows on a 1080p screen at 125% scaling (864 CSS rows)', () => {
    expect(864 * pixelRatioFor(864, 1.25, TIERS.low, 1)).toBeCloseTo(720, 6);
  });
  it('never renders above the screen\'s native resolution or the tier cap', () => {
    expect(pixelRatioFor(720, 1, TIERS.high, 1)).toBeLessThanOrEqual(1);
    expect(pixelRatioFor(500, 2, TIERS.high, 1)).toBeLessThanOrEqual(TIERS.high.maxPixelRatio);
  });
  it('scales with the governor', () => {
    expect(pixelRatioFor(1080, 1, TIERS.mid, 0.6)).toBeCloseTo(pixelRatioFor(1080, 1, TIERS.mid, 1) * 0.6, 6);
  });
});

describe('Governor', () => {
  const feed = (g: Governor, frames: number, intervalMs: number, workMs: number, startMs = 0) => {
    let t = startMs;
    for (let i = 0; i < frames; i++) {
      t += intervalMs;
      g.sample(t, intervalMs, workMs);
    }
    return t;
  };

  it('lowers the render scale when frames take longer than the budget', () => {
    const g = new Governor(TIERS.mid, true);
    const start = g.scale;
    feed(g, 120, 22, 21);
    expect(g.scale).toBeLessThan(start);
  });

  it('never goes below the tier minimum', () => {
    const g = new Governor(TIERS.low, true);
    feed(g, 2000, 50, 48);
    expect(g.scale).toBeGreaterThanOrEqual(TIERS.low.minRenderScale - 1e-9);
  });

  it('asks for a lower tier after sitting at the minimum while still over budget', () => {
    const g = new Governor(TIERS.mid, true);
    feed(g, 1500, 30, 29);
    expect(g.suggestLowerTier).toBe(true);
  });

  it('raises the scale again when there is plenty of headroom', () => {
    const g = new Governor(TIERS.mid, true);
    const t = feed(g, 300, 25, 24);
    const low = g.scale;
    feed(g, 600, 16.7, 5, t);
    expect(g.scale).toBeGreaterThan(low);
    expect(g.scale).toBeLessThanOrEqual(TIERS.mid.maxRenderScale + 1e-9);
  });

  it('reads a steady half frame rate with low GPU work as Energy Saver, not overload', () => {
    const g = new Governor(TIERS.mid, true);
    const start = g.scale;
    feed(g, 200, 33.3, 6);
    expect(g.energySaverHint).toBe(true);
    expect(g.scale).toBe(start);
  });

  it('does not show the Energy Saver hint on the Low tier, whose own pacing is 30 fps', () => {
    const g = new Governor(TIERS.low, true);
    feed(g, 200, 33.3, 5);
    expect(g.energySaverHint).toBe(false);
  });

  it('without GPU timing, keeps its scale at a steady 60 Hz with light work (vsync jitter is not overload)', () => {
    const g = new Governor(TIERS.mid, false);
    const start = g.scale;
    let t = 0;
    for (let i = 0; i < 1200; i++) {
      const interval = i % 2 === 0 ? 16.6 : 16.8;
      t += interval;
      g.sample(t, interval, 3);
    }
    expect(g.scale).toBeGreaterThanOrEqual(start);
    expect(g.suggestLowerTier).toBe(false);
  });

  it('without GPU timing, keeps its scale with 144 Hz pacing jitter (13.9 / 20.8 ms frames averaging 60 fps)', () => {
    const g = new Governor(TIERS.mid, false);
    const start = g.scale;
    let t = 0;
    for (let i = 0; i < 1200; i++) {
      const interval = i % 2 === 0 ? 13.9 : 20.8;
      t += interval;
      g.sample(t, interval, 3);
    }
    expect(g.scale).toBeGreaterThanOrEqual(start);
  });

  it('without GPU timing, treats long frames as overload (cannot tell Energy Saver apart)', () => {
    const g = new Governor(TIERS.mid, false);
    const start = g.scale;
    feed(g, 200, 33.3, 6);
    expect(g.scale).toBeLessThan(start);
  });
});
