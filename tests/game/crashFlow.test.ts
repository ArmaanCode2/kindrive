// The own-crash flow (P4): ragdoll camera, then the crash menu (multiplayer) or the solo result, and the
// own ragdoll found by seat among the ids the crash spawned.
import { describe, expect, it } from 'vitest';
import { CrashFlow } from '../../src/game/crashFlow';
import { CRASH_MENU_DELAY_MS, RESULTS_DELAY_MS } from '../../src/net/protocol';

const ragdolls = (list: { id: number; seat: number }[]) => ({
  ragdollCount: () => list.length,
  ragdoll: (i: number) => ({ ...list[i], parts: [] }),
});

describe('CrashFlow', () => {
  it('is idle until a crash starts', () => {
    const f = new CrashFlow();
    expect(f.phase).toBe('none');
    expect(f.crashed).toBe(false);
    expect(f.cameraOnRagdoll).toBe(false);
    expect(f.update(1000, true)).toBe('none');
  });

  it('multiplayer driver: ragdoll camera, then the crash menu once, after CRASH_MENU_DELAY_MS', () => {
    const f = new CrashFlow();
    f.start('drive', 10_000, 0, [7], 12_345);
    expect(f.phase).toBe('ragdoll');
    expect(f.cameraOnRagdoll).toBe(true);
    expect(f.runMs).toBe(12_345);
    expect(f.update(10_000 + CRASH_MENU_DELAY_MS - 1, true)).toBe('none');
    expect(f.update(10_000 + CRASH_MENU_DELAY_MS, true)).toBe('openMenu');
    expect(f.phase).toBe('menu');
    expect(f.cameraOnRagdoll).toBe(true); // the ragdoll stays on screen behind the menu
    expect(f.update(10_000 + CRASH_MENU_DELAY_MS + 500, true)).toBe('none');
  });

  it('leaving the camera (menu closed or a role picked) hands the view back', () => {
    const f = new CrashFlow();
    f.start('drive', 0, 0, [3], 5000);
    f.update(CRASH_MENU_DELAY_MS, true);
    f.leaveCamera();
    expect(f.phase).toBe('watching');
    expect(f.cameraOnRagdoll).toBe(false);
    expect(f.crashed).toBe(true); // still out for the run
    expect(f.update(CRASH_MENU_DELAY_MS * 3, true)).toBe('none');
  });

  it('opening the menu early (Esc) skips the timed open, and closing it leaves the camera', () => {
    const f = new CrashFlow();
    f.start('ride', 0, 2, [4, 5], 5000);
    f.menuOpened();
    expect(f.phase).toBe('menu');
    expect(f.update(CRASH_MENU_DELAY_MS, true)).toBe('none');
    f.leaveCamera();
    expect(f.cameraOnRagdoll).toBe(false);
  });

  it('leaving the camera before the menu is due still skips the menu', () => {
    const f = new CrashFlow();
    f.start('drive', 0, 0, [3], 5000);
    f.leaveCamera();
    expect(f.update(CRASH_MENU_DELAY_MS, true)).toBe('none');
  });

  it('when the run is already over at the menu time, no menu (the results come instead)', () => {
    const f = new CrashFlow();
    f.start('drive', 0, 0, [3], 5000);
    expect(f.update(CRASH_MENU_DELAY_MS, false)).toBe('none');
    expect(f.cameraOnRagdoll).toBe(true);
    expect(f.update(CRASH_MENU_DELAY_MS + 100, false)).toBe('none');
  });

  it('solo: the result after RESULTS_DELAY_MS, once; the camera stays on the ragdoll', () => {
    const f = new CrashFlow();
    f.start('solo', 1000, 0, [1], 30_000);
    expect(f.update(1000 + RESULTS_DELAY_MS - 1, false)).toBe('none');
    expect(f.update(1000 + RESULTS_DELAY_MS, false)).toBe('showResults');
    expect(f.phase).toBe('results');
    expect(f.cameraOnRagdoll).toBe(true);
    expect(f.update(1000 + RESULTS_DELAY_MS + 50, false)).toBe('none');
  });

  it('a second crash start while the camera is still on the first ragdoll is ignored', () => {
    const f = new CrashFlow();
    f.start('drive', 0, 0, [3], 5000);
    f.start('ride', 100, 2, [9], 6000);
    expect(f.source).toBe('drive');
    expect(f.runMs).toBe(5000);
  });

  it('crashed driver rides, then the host crashes: the camera and the menu again, still crashed', () => {
    const f = new CrashFlow();
    f.start('drive', 0, 0, [3], 5000, 1);
    f.update(CRASH_MENU_DELAY_MS, true);
    f.leaveCamera(); // took a seat in car 4
    f.start('ride', 20_000, 2, [7, 8], 21_000, 4);
    expect(f.phase).toBe('ragdoll');
    expect(f.source).toBe('ride');
    expect([f.seat, f.car, f.runMs, f.ragdollId]).toEqual([2, 4, 21_000, -1]);
    expect(f.cameraOnRagdoll).toBe(true);
    expect(f.crashed).toBe(true);
    expect(f.update(20_000 + CRASH_MENU_DELAY_MS - 1, true)).toBe('none');
    expect(f.update(20_000 + CRASH_MENU_DELAY_MS, true)).toBe('openMenu');
  });

  it('a rider ejected a second time (third car) gets the flow again too; a drive start never restarts it', () => {
    const f = new CrashFlow();
    f.start('ride', 0, 1, [3], 5000, 2);
    f.leaveCamera();
    f.start('drive', 100, 0, [4], 6000, 1);
    expect(f.phase).toBe('watching');
    f.start('ride', 200, 3, [5], 7000, 6);
    expect([f.phase, f.car]).toEqual(['ragdoll', 6]);
  });

  it('reset clears everything (restart or a new run)', () => {
    const f = new CrashFlow();
    f.start('solo', 0, 0, [1], 1);
    f.reset();
    expect(f.phase).toBe('none');
    expect(f.ragdollId).toBe(-1);
    expect(f.source).toBeNull();
  });

  describe('own ragdoll by seat', () => {
    it('is found among this crash ids by seat, not by array position', () => {
      const f = new CrashFlow();
      // Riding in seat 2; the crash spawned ids 11 (seat 0) and 12 (seat 2), seat 1 got none.
      f.start('ride', 0, 2, [11, 12], 1000);
      const sim = ragdolls([{ id: 5, seat: 2 }, { id: 11, seat: 0 }, { id: 12, seat: 2 }]);
      expect(f.resolveRagdoll(sim)).toBe(12);
      expect(f.ragdollId).toBe(12);
    });

    it('waits while the snapshot does not list it yet, and stays -1 if it never spawned', () => {
      const f = new CrashFlow();
      f.start('drive', 0, 0, [21], 1000);
      expect(f.resolveRagdoll(ragdolls([]))).toBe(-1);
      expect(f.resolveRagdoll(ragdolls([{ id: 21, seat: 0 }]))).toBe(21);
      const g = new CrashFlow();
      g.start('drive', 0, 0, [], 1000); // no road collision: nothing spawned
      expect(g.resolveRagdoll(ragdolls([{ id: 3, seat: 0 }]))).toBe(-1);
    });

    it('forgets a ragdoll that has gone (recycled)', () => {
      const f = new CrashFlow();
      f.start('drive', 0, 0, [21], 1000);
      f.resolveRagdoll(ragdolls([{ id: 21, seat: 0 }]));
      expect(f.resolveRagdoll(ragdolls([{ id: 4, seat: 0 }]))).toBe(-1);
    });
  });
});

describe('CrashFlow in a paused solo run', () => {
  it('a pause does not count toward the result: the ragdoll gets its full time', () => {
    const f = new CrashFlow();
    f.start('solo', 1000, 0, [1], 0);
    f.postpone(20_000);
    expect(f.update(21_000 + RESULTS_DELAY_MS - 1, false)).toBe('none');
    expect(f.update(21_000 + RESULTS_DELAY_MS, false)).toBe('showResults');
  });
});
