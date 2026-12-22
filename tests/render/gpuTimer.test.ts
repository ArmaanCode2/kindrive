// The GPU timer must keep reading results after a slow spell: five queries pending at once used to stop it
// for good (begin() gave up, and results were only read after a begin that had worked).
import { describe, expect, it } from 'vitest';
import { GpuTimer } from '../../src/render/gpuTimer';

/** A WebGL2 context whose query results arrive `latency` frames after the query ended. */
class FakeGl {
  readonly QUERY_RESULT_AVAILABLE = 1;
  readonly QUERY_RESULT = 2;
  frame = 0;
  latency = 2;
  created = 0;
  private open: { endedAt: number } | null = null;
  getExtension() { return { TIME_ELAPSED_EXT: 10, GPU_DISJOINT_EXT: 11 }; }
  createQuery() { this.created++; return { endedAt: Infinity }; }
  beginQuery(_t: number, q: { endedAt: number }) { this.open = q; }
  endQuery() { this.open!.endedAt = this.frame; this.open = null; }
  getParameter() { return false; }
  getQueryParameter(q: { endedAt: number }, what: number) {
    return what === this.QUERY_RESULT_AVAILABLE ? this.frame - q.endedAt >= this.latency : (q.endedAt + 1) * 1e6;
  }
  deleteQuery() {}
}

describe('GpuTimer', () => {
  it('goes on measuring after results were late for a while', () => {
    const gl = new FakeGl();
    const timer = new GpuTimer(gl as unknown as WebGL2RenderingContext);
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) { gl.frame++; timer.begin(); timer.end(); }
    };
    run(20);
    expect(timer.lastMs).toBeGreaterThan(10);
    gl.latency = 12; // a slow spell: more than five results outstanding
    run(30);
    gl.latency = 2;
    const before = gl.created;
    run(100);
    expect(gl.created - before).toBeGreaterThan(90);
    expect(timer.lastMs).toBeGreaterThan(140); // a result from the last frames, not from the slow spell
  });
});
