// Allocation probe for hot-path tests: warms the function up (unoptimised code boxes numbers), then
// runs it many times inside a v8.GCProfiler window. A function that allocates even 16 bytes per call
// fills the young generation within a million calls and triggers scavenges; one that does not leaves
// both the GC count at zero and the used heap flat.

// Node built-ins, typed locally: the project's tsconfig carries browser types only.
interface GcProfiler { start(): void; stop(): { statistics: unknown[] } | undefined }
const nodeV8 = (await import('node:' + 'v8')) as { GCProfiler: new () => GcProfiler };
const nodeProcess = (globalThis as unknown as { process: { memoryUsage(): { heapUsed: number } } }).process;

export interface AllocationResult {
  gcEvents: number;
  heapDeltaBytes: number;
}

/** Heap growth over a run that is noise. */
const CLEAN_BYTES = 64 * 1024;

export function measureAllocations(fn: () => void, calls = 1_000_000, warmup = 200_000): AllocationResult {
  for (let i = 0; i < warmup; i++) fn();
  let best: AllocationResult | null = null;
  // A scavenge can be left over from earlier work, and the engine itself may take memory during a run (compiling
  // on a busy machine, which can last longer than three runs: seen twice among some forty of the whole suite): retry
  // and keep the cleanest run. A function that allocates does so every time.
  for (let attempt = 0; attempt < 10; attempt++) {
    const profiler = new nodeV8.GCProfiler();
    const before = nodeProcess.memoryUsage().heapUsed;
    profiler.start();
    for (let i = 0; i < calls; i++) fn();
    const stats = profiler.stop();
    const after = nodeProcess.memoryUsage().heapUsed;
    const result = { gcEvents: stats?.statistics.length ?? 0, heapDeltaBytes: after - before };
    if (!best || result.gcEvents < best.gcEvents || (result.gcEvents === best.gcEvents && result.heapDeltaBytes < best.heapDeltaBytes)) best = result;
    if (best.gcEvents === 0 && best.heapDeltaBytes < CLEAN_BYTES) break;
  }
  return best!;
}
