import { describe, expect, it } from 'vitest';
import { FramePacer } from '../src/core/framePacer';
import { Governor, raisedTier } from '../src/render/governor';
import { pixelRatioFor, TIERS, withoutHdr, withShadersOf, type Tier } from '../src/render/quality';
import { chooseTierFromBenchmark, gpuTierHint } from '../src/render/tierDetect';

describe('a level lowered in the middle of a drive', () => {
  it('takes the load off but keeps what is compiled into the shaders, also over two steps', () => {
    const mid = withShadersOf(TIERS.mid, TIERS.high), low = withShadersOf(TIERS.low, mid);
    for (const t of [mid, low]) for (const k of ['hdr', 'bloom', 'shadowMapSize', 'rich', 'anisotropy'] as const) expect(t[k]).toBe(TIERS.high[k]);
    expect(low).toMatchObject({ name: 'low', targetFps: 30, targetHeight: 720, samples: 0, reflection: 'off', mirrorEveryNFrames: 0, drawDistance: TIERS.low.drawDistance, plants: TIERS.low.plants });
  });
});

describe('a browser that cannot draw into HDR pictures', () => {
  it('gets no picture that would need one: the road mirrors the plain sky and the rear-view mirror is painted', () => {
    expect(withoutHdr(TIERS.high)).toMatchObject({ hdr: false, samples: 0, bloom: false, reflection: 'off', mirrorEveryNFrames: 0, shadowMapSize: TIERS.high.shadowMapSize });
    expect(withoutHdr(TIERS.low)).toEqual(TIERS.low);
  });
});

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

  it('a machine below 2 fps still adapts; one long gap (a hidden tab) still says nothing', () => {
    for (const gpu of [true, false]) {
      const g = new Governor(TIERS.high, gpu);
      feed(g, 40, 600, 590);
      expect(g.scale).toBeLessThan(TIERS.high.renderScale);
      expect(g.suggestLowerTier).toBe(true);
      const h = new Governor(TIERS.high, gpu);
      let t = 0;
      for (let i = 0; i < 20; i++) {
        t = feed(h, 50, 1000 / 60, 4, t);
        h.sample((t += 5000), 5000, 4);
      }
      expect(h.scale).toBeGreaterThanOrEqual(TIERS.high.renderScale);
    }
  });

  it('counts calm time only while driving, and keeps it (and the suggestion) through a crash, pause or lobby', () => {
    const g = new Governor(TIERS.low, true);
    let t = feed(g, 60 * 60, 1000 / 60, 1);
    expect(g.suggestHigherTier).toBe(true);
    const h = new Governor(TIERS.low, true);
    h.driving = false; // the menu: says little about driving
    t = feed(h, 60 * 60, 1000 / 60, 1);
    expect(h.suggestHigherTier).toBe(false);
    h.driving = true;
    t = feed(h, 60 * 15, 1000 / 60, 1, t);
    h.driving = false; // a wreck comes to rest; the next run is about to start
    t = feed(h, 60 * 10, 1000 / 60, 1, t);
    expect(h.suggestHigherTier).toBe(false);
    h.driving = true;
    t = feed(h, 60 * 10, 1000 / 60, 1, t);
    expect(h.suggestHigherTier).toBe(true);
    h.driving = false;
    t = feed(h, 60 * 5, 1000 / 60, 1, t);
    expect(h.suggestHigherTier).toBe(true); // still there when the run starts
    feed(h, 120, 1000 / 60, 12, t);
    expect(h.suggestHigherTier).toBe(false); // real load clears it, driving or not
  });

  it('lowers the render scale when frames take longer than the budget', () => {
    const g = new Governor(TIERS.mid, true);
    const start = g.scale;
    feed(g, 120, 22, 21);
    expect(g.scale).toBeLessThan(start);
  });

  it('on High spares the shade from the depth first, then every second picture of the mirror, then what the cars mirror, and only then the resolution; they come back the other way round', () => {
    const g = new Governor(TIERS.high, true), seen: string[] = [];
    let t = 0;
    const second = (ms: number): void => { for (let i = 0; i < 62; i++) g.sample((t += 1000 / 60), 1000 / 60, ms); const now = `${g.spared} ${g.scale.toFixed(2)}`; if (seen.at(-1) !== now) seen.push(now); };
    for (let i = 0; i < 6; i++) second(18);
    expect(seen).toEqual(['1 1.00', '2 1.00', '3 1.00', '4 1.00', '4 0.92', '4 0.84']);
    seen.length = 0;
    for (let i = 0; i < 40; i++) second(5);
    expect(seen.at(-1)).toBe('0 1.00');
    expect(seen.indexOf('4 1.00')).toBeGreaterThan(seen.indexOf('4 0.89'));
    expect(seen.slice(-4)).toEqual(['3 1.00', '2 1.00', '1 1.00', '0 1.00']);
    // It does not go to and fro: with the shade back a picture takes a tenth longer, which is no reason to spare it again.
    seen.length = 0;
    for (let i = 0; i < 20; i++) second(9.9 * 1.12);
    expect(seen).toEqual(['0 1.00']);
  });

  it('spares nothing on Medium and Low, which have none of it: the resolution comes down as before', () => {
    for (const tier of [TIERS.mid, TIERS.low]) { const g = new Governor(tier, true), before = g.scale; feed(g, 240, 1000 / 30, 40); expect(g.spared).toBe(0); expect(g.scale).toBeLessThan(before); }
  });

  it('a new tier starts with all it has', () => {
    const g = new Governor(TIERS.high, true);
    feed(g, 200, 1000 / 60, 20);
    expect(g.spared).toBe(3);
    g.setTier(TIERS.high); expect(g.spared).toBe(0);
  });

  it('a new run tries again what was spared where no timer of the card would ever say that there is time for it', () => {
    for (const timed of [true, false]) {
      const g = new Governor(TIERS.high, timed); feed(g, 200, 1000 / 30, 30); const was = g.spared; expect(was).toBeGreaterThan(0);
      g.newRun(); expect(g.spared).toBe(timed ? was : 0);
    }
  });

  it('without reflections there is no live picture to spare', () => {
    const plain = { ...TIERS.high, reflection: 'off' as const }, g = new Governor(plain, true);
    feed(g, 400, 1000 / 60, 20);
    expect(g.spared).toBe(2); expect(g.scale).toBeLessThan(1);
    const h = new Governor(TIERS.high, true);
    feed(h, 400, 1000 / 60, 20);
    expect(h.spared).toBe(4);
    h.setTier(plain, { keepScale: true }); expect(h.spared).toBe(2);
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

  it.each([70, 75, 85])('without GPU timing, keeps its scale and tier on a %i Hz screen paced to 60 fps', (hz) => {
    const g = new Governor(TIERS.high, false);
    const start = g.scale;
    const pacer = new FramePacer(60);
    let last = -1;
    for (let i = 0; i < hz * 20; i++) {
      const t = (i * 1000) / hz;
      if (!pacer.shouldRender(t)) continue;
      if (last >= 0) g.sample(t, t - last, 3);
      last = t;
    }
    expect(g.scale).toBe(start);
    expect(g.suggestLowerTier).toBe(false);
  });

  it('without GPU timing, still lowers the scale when a 60 Hz screen misses one frame in five', () => {
    const g = new Governor(TIERS.mid, false);
    const start = g.scale;
    let t = 0;
    for (let i = 0; i < 600; i++) {
      const interval = i % 5 === 0 ? 33.3 : 16.7;
      t += interval;
      g.sample(t, interval, 3);
    }
    expect(g.scale).toBeLessThan(start);
  });

  it.each([true, false])('one long gap (a hidden tab) costs no resolution (GPU timing: %s)', (gpuTiming) => {
    for (let phase = 0; phase < 60; phase++) {
      const g = new Governor(TIERS.mid, gpuTiming);
      const start = g.scale;
      const t = feed(g, 60 + phase, 16.7, 11);
      g.sample(t + 4000, 4000, 11);
      feed(g, 90, 16.7, 11, t + 4000);
      expect(g.scale).toBeGreaterThanOrEqual(start);
    }
  });

  it('suggests a higher tier only after a long calm spell at full scale with lots of headroom', () => {
    const g = new Governor(TIERS.low, true);
    let t = feed(g, 30 * 10, 33.3, 4); // 10 s calm
    expect(g.suggestHigherTier).toBe(false);
    t = feed(g, 30 * 15, 33.3, 4, t); // 25 s calm
    expect(g.suggestHigherTier).toBe(true);
    feed(g, 60, 33.3, 12, t); // busier: not calm any more
    expect(g.suggestHigherTier).toBe(false);
    const blind = new Governor(TIERS.low, false);
    feed(blind, 30 * 40, 33.3, 4); // no GPU timing: the headroom is unknown
    expect(blind.suggestHigherTier).toBe(false);
  });
});

describe('raisedTier', () => {
  it('climbs one step at a time back to the tier the governor dropped from, never above it', () => {
    expect(raisedTier('low', 'high')).toBe('mid');
    expect(raisedTier('mid', 'high')).toBe('high');
    expect(raisedTier('low', 'mid')).toBe('mid');
    expect(raisedTier('mid', 'mid')).toBeNull();
    expect(raisedTier('low', null)).toBeNull();
  });
});

describe('Mid on a scaled laptop screen', () => {
  it('is at least as sharp as Low and reaches 1080 rows (1080p at 150% scaling: 720 CSS rows)', () => {
    const rows = (tier: Tier, scale: number) => 720 * pixelRatioFor(720, 1.5, tier, scale);
    expect(rows(TIERS.mid, TIERS.mid.renderScale)).toBeGreaterThan(rows(TIERS.low, 1));
    expect(rows(TIERS.mid, 1)).toBeCloseTo(1080, 6);
  });
});
