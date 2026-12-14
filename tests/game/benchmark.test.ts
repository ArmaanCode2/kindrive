// BUG-007: the startup benchmark can end early (the player started solo or a room while it ran). Its
// result is the p90 frame work without the first frames (shader compiles); too few frames to say anything
// give NaN, which leaves the tier at the GPU hint.
import { describe, expect, it } from 'vitest';
import { BENCH_MIN_SAMPLES, BENCH_SKIP_FRAMES, benchmarkP90, benchmarkRestartsScene } from '../../src/game/benchmark';
import { chooseTierFromBenchmark } from '../../src/render/tierDetect';

describe('benchmarkP90', () => {
  it('skips the first frames and takes the 90th percentile of the rest', () => {
    const works = [...new Array<number>(BENCH_SKIP_FRAMES).fill(500), ...Array.from({ length: 100 }, (_, i) => i + 1)];
    expect(benchmarkP90(works)).toBe(91);
  });

  it('is NaN with too few frames after the skip (an early end), which keeps the GPU hint', () => {
    const works = new Array<number>(BENCH_SKIP_FRAMES + BENCH_MIN_SAMPLES - 1).fill(4);
    expect(benchmarkP90(works)).toBeNaN();
    expect(chooseTierFromBenchmark('mid', benchmarkP90(works), true)).toBe('mid');
    expect(benchmarkP90([...works, 4])).toBe(4);
  });
});

describe('benchmarkRestartsScene', () => {
  it('only the idle menu scene is restarted after the benchmark, never a run the player started', () => {
    expect(benchmarkRestartsScene('menu', false)).toBe(true);
    expect(benchmarkRestartsScene('solo', false)).toBe(false);
    expect(benchmarkRestartsScene('multi', false)).toBe(false);
    expect(benchmarkRestartsScene('menu', true)).toBe(false); // ended early: the player is starting something
  });
});
