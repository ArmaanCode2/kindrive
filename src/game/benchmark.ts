// The startup benchmark's result rules (BUG-007). The benchmark renders the real scene with dense traffic for
// a couple of seconds while the start menu is up; if the player starts solo or joins a room meanwhile it ends
// early. Its result is the p90 frame work without the first frames (shader compiles); with too few frames
// left it is NaN, which chooseTierFromBenchmark turns into the GPU hint. Few frames in a full-length benchmark,
// all of them far apart, mean the opposite: a machine so slow that it must be judged on them (by the time
// between frames: without GPU timing the work is only its CPU part). Afterwards only the idle menu scene
// is restarted (to clear the dense traffic): never a run the player started.
import { percentile } from '../render/governor';

/** Frames at the start that only measure shader compiles. */
export const BENCH_SKIP_FRAMES = 10;
/** Fewer measured frames than this say nothing about the GPU. */
export const BENCH_MIN_SAMPLES = 20;

/** Frames skipped, and needed after them, when a full-length benchmark drew too few for the usual rule. */
export const BENCH_SLOW_SKIP = 2;
export const BENCH_SLOW_SAMPLES = 3;
/** Few frames closer together than this: the tab was hidden for part of the time, the machine is not slow. */
export const BENCH_SLOW_INTERVAL_MS = 50;

/** `intervals`: time before each frame, given only when the benchmark ran its full time (not ended early). */
export function benchmarkP90(works: readonly number[], intervals: readonly number[] | null = null): number {
  if (works.length - BENCH_SKIP_FRAMES >= BENCH_MIN_SAMPLES) return percentile(works.slice(BENCH_SKIP_FRAMES), 0.9);
  if (intervals === null || intervals.length - BENCH_SLOW_SKIP < BENCH_SLOW_SAMPLES) return Number.NaN;
  const typical = percentile(intervals.slice(BENCH_SLOW_SKIP), 0.5);
  return typical >= BENCH_SLOW_INTERVAL_MS ? typical : Number.NaN;
}

/** Restart the scene once the benchmark is over? Only the start menu's idle car, and not when it ended early. */
export function benchmarkRestartsScene(mode: 'menu' | 'solo' | 'multi', endedEarly: boolean): boolean {
  return mode === 'menu' && !endedEarly;
}
