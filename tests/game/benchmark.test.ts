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

describe('benchmarkP90 on a very slow machine', () => {
  it('judges the few frames a full-length benchmark got (10 fps or less), so the tier drops', () => {
    const works = new Array<number>(12).fill(210); // 5 fps for 2.5 s
    expect(benchmarkP90(works)).toBeNaN(); // ended early: too few to judge
    expect(benchmarkP90(works, works)).toBe(210);
    expect(chooseTierFromBenchmark('high', benchmarkP90(works, works), true)).toBe('mid');
    expect(benchmarkP90([900, 210], [900, 210])).toBeNaN(); // two frames are only the shader compiles
  });

  it('judges by the time between frames: without GPU timing the work is only the CPU part', () => {
    expect(benchmarkP90(new Array<number>(12).fill(6), new Array<number>(12).fill(200))).toBe(200);
  });

  it('a fast machine whose tab was hidden meanwhile is not slow: the hint stands', () => {
    const works = [900, 60, 35, 20, 9, 6, 6, 6];
    expect(benchmarkP90(works, [900, 60, 35, 20, 16.7, 16.7, 16.7, 1500])).toBeNaN();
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
