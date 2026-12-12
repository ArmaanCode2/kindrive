// Impact sound (P4): the shape (a hard hit is a quieter, shorter, duller thud that grows with Δv; a crash
// is the full bang), and what each impact costs: the noise buffer and the filter/gain chain are built once
// (at audio unlock or the crash-effect warm-up), an impact makes only its one-shot buffer source.
import { describe, expect, it } from 'vitest';
import { ImpactAudio, impactShape, type ImpactShape } from '../../src/game/impactAudio';

const shape = (): ImpactShape => ({ level: 0, seconds: 0, cutoff: 0 });

describe('impactShape', () => {
  it('grows with Δv across the hard-hit range and stays inside it', () => {
    const low = { ...impactShape(4, false, shape()) };
    const high = { ...impactShape(9, false, shape()) };
    expect(low.level).toBeCloseTo(0.35, 9);
    expect(high.level).toBeCloseTo(0.75, 9);
    expect(high.seconds).toBeGreaterThan(low.seconds);
    expect(high.cutoff).toBeGreaterThan(low.cutoff);
    expect(impactShape(2, false, shape()).level).toBeCloseTo(0.35, 9);
    expect(impactShape(40, false, shape()).level).toBeCloseTo(0.75, 9);
    expect(impactShape(Number.NaN, false, shape()).level).toBeCloseTo(0.35, 9);
  });

  it('a crash is louder, longer and brighter than any hard hit', () => {
    const crash = impactShape(0, true, shape());
    const hit = impactShape(9, false, shape());
    expect(crash.level).toBe(1);
    expect(crash.seconds).toBeGreaterThan(hit.seconds);
    expect(crash.cutoff).toBeGreaterThan(hit.cutoff);
  });
});

/** Just enough of an AudioContext to count what gets made. */
function fakeContext() {
  const made = { buffers: 0, sources: 0, filters: 0, gains: 0, started: 0 };
  const param = () => ({
    value: 0,
    setValueAtTime() { return this; }, linearRampToValueAtTime() { return this; },
    exponentialRampToValueAtTime() { return this; }, cancelScheduledValues() { return this; },
  });
  const node = () => ({ connect() {}, disconnect() {} });
  const ctx = {
    state: 'running', currentTime: 1, sampleRate: 8000, destination: node(),
    createBuffer: (_c: number, n: number) => { made.buffers++; const d = new Float32Array(n); return { getChannelData: () => d }; },
    createBufferSource: () => { made.sources++; return { ...node(), buffer: null, start() { made.started++; }, stop() {} }; },
    createBiquadFilter: () => { made.filters++; return { ...node(), type: '', frequency: param(), Q: param() }; },
    createGain: () => { made.gains++; return { ...node(), gain: param() }; },
  };
  return { ctx: ctx as unknown as AudioContext, made };
}

describe('ImpactAudio', () => {
  it('builds the noise and the chain once when prepared; each impact makes only its buffer source', () => {
    const { ctx, made } = fakeContext();
    const audio = new ImpactAudio(() => ctx);
    audio.prepare();
    audio.prepare(); // again (warm-up after unlock): nothing new
    expect(made).toEqual({ buffers: 1, sources: 0, filters: 1, gains: 1, started: 0 });
    audio.play(6, false);
    audio.play(0, true);
    audio.play(0, true, 0.5);
    expect(made).toEqual({ buffers: 1, sources: 3, filters: 1, gains: 1, started: 3 });
  });

  it('stays silent without a running context, and at zero volume makes nothing', () => {
    const { ctx, made } = fakeContext();
    let live: AudioContext | null = null;
    const audio = new ImpactAudio(() => live);
    audio.prepare();
    audio.play(0, true);
    expect(made.sources).toBe(0);
    live = ctx;
    audio.prepare();
    audio.volume = 0;
    audio.play(0, true);
    expect(made.sources).toBe(0);
  });
});
