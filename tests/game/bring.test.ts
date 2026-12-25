import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bring } from '../../src/game/bring';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('a part that comes in a file of its own', () => {
  it('is asked for once when it comes', async () => {
    const load = vi.fn(async () => 'here');
    expect(await bring(load, 1000)).toBe('here');
    await vi.advanceTimersByTimeAsync(5000); expect(load).toHaveBeenCalledTimes(1);
  });
  it('is asked for again, not at once, until it is here', async () => {
    let tries = 0; const load = vi.fn(async () => { if (++tries < 3) throw new Error('no connection'); return 'here'; }), came = vi.fn();
    void bring(load, 1000).then(came);
    await vi.advanceTimersByTimeAsync(900); expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200); expect(load).toHaveBeenCalledTimes(2); expect(came).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000); expect(came).toHaveBeenCalledWith('here');
    await vi.advanceTimersByTimeAsync(9000); expect(load).toHaveBeenCalledTimes(3);
  });
});
