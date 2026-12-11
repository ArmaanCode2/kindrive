export interface StepStats {
  median: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
}

/** Summary statistics of step timings in milliseconds. Does not modify the input. */
export function summarize(samples: readonly number[]): StepStats {
  if (samples.length === 0) return { median: 0, p95: 0, p99: 0, max: 0, mean: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const mean = sorted.reduce((s, x) => s + x, 0) / sorted.length;
  return { median: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted[sorted.length - 1], mean };
}

export type EngineVerdict = 'switch-to-jolt' | 'keep-rapier';

/**
 * Plan rule (P1 first task): switch to Jolt only if it is at least 30% faster
 * than Rapier on the ragdoll scene, measured on the floor laptop.
 */
export function engineVerdict(rapierMedianMs: number, joltMedianMs: number): { verdict: EngineVerdict; joltFasterBy: number } {
  const joltFasterBy = rapierMedianMs > 0 ? 1 - joltMedianMs / rapierMedianMs : 0;
  return { verdict: joltFasterBy >= 0.3 ? 'switch-to-jolt' : 'keep-rapier', joltFasterBy };
}
