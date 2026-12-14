// The startup benchmark's result rules (BUG-007). The benchmark renders the real scene with dense traffic for
// a couple of seconds while the start menu is up; if the player starts solo or joins a room meanwhile it ends
// early. Its result is the p90 frame work without the first frames (shader compiles); with too few frames
// left it is NaN, which chooseTierFromBenchmark turns into the GPU hint. Afterwards only the idle menu scene
// is restarted (to clear the dense traffic): never a run the player started.
import { percentile } from '../render/governor';

/** Frames at the start that only measure shader compiles. */
export const BENCH_SKIP_FRAMES = 10;
/** Fewer measured frames than this say nothing about the GPU. */
export const BENCH_MIN_SAMPLES = 20;

export function benchmarkP90(works: readonly number[]): number {
  if (works.length - BENCH_SKIP_FRAMES < BENCH_MIN_SAMPLES) return Number.NaN;
  return percentile(works.slice(BENCH_SKIP_FRAMES), 0.9);
}

/** Restart the scene once the benchmark is over? Only the start menu's idle car, and not when it ended early. */
export function benchmarkRestartsScene(mode: 'menu' | 'solo' | 'multi', endedEarly: boolean): boolean {
  return mode === 'menu' && !endedEarly;
}
