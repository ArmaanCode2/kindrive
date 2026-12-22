// Spectator targets (P3): which driver a spectator watches. Targets are any player with a car in the
// run (driving or paused), in slot order; `[` and `]` (or a click on a name) step through them. When the
// watched driver goes out, the camera stays on their car for TARGET_HOLD_MS, then moves on to the next
// driver. Pure and allocation-free (the driver list is written into a reused array).
import type { PlayerInfo } from '../net/protocol';

/** How long the camera stays on a car whose driver went out before moving to the next driver. */
export const TARGET_HOLD_MS = 3000;

/** Ids of players with a car in the run, ascending, written into `out`. Returns how many. */
export function driverIds(players: readonly PlayerInfo[], out: number[]): number {
  let n = 0;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.status !== 'driving' && p.status !== 'paused') continue;
    // Insertion sort: at most MAX_PLAYERS entries.
    let j = n++;
    while (j > 0 && out[j - 1] > p.id) {
      out[j] = out[j - 1];
      j--;
    }
    out[j] = p.id;
  }
  return n;
}

/**
 * The next (dir 1) or previous (dir -1) driver after `current` in the sorted list `ids[0..n)`, wrapping
 * round. Works for a `current` that is not listed (a driver who went out). -1 when there are none.
 */
export function cycleTarget(ids: readonly number[], n: number, current: number, dir: 1 | -1): number {
  if (n === 0) return -1;
  if (dir === 1) {
    for (let i = 0; i < n; i++) if (ids[i] > current) return ids[i];
    return ids[0];
  }
  for (let i = n - 1; i >= 0; i--) if (ids[i] < current) return ids[i];
  return ids[n - 1];
}

function includes(ids: readonly number[], n: number, id: number): boolean {
  for (let i = 0; i < n; i++) if (ids[i] === id) return true;
  return false;
}

export class SpectatorTarget {
  /** Player id of the watched driver, -1 for none. */
  target = -1;
  /** Local time the target was first seen gone, -1 while it is on the road. */
  private goneSince = -1;

  /** True while the camera holds on a car whose driver went out. */
  get holding(): boolean {
    return this.goneSince >= 0;
  }

  /**
   * Once a frame with the current drivers; returns the target to watch. `lagMs`: how far the view is behind the
   * room (the driver goes out that much later on screen).
   */
  update(ids: readonly number[], n: number, nowMs: number, lagMs = 0): number {
    if (this.target < 0) {
      this.target = n > 0 ? ids[0] : -1;
      this.goneSince = -1;
    } else if (includes(ids, n, this.target)) {
      this.goneSince = -1;
    } else if (this.goneSince < 0) {
      this.goneSince = nowMs;
    } else if (nowMs - this.goneSince >= TARGET_HOLD_MS + lagMs) {
      this.target = cycleTarget(ids, n, this.target, 1);
      this.goneSince = -1;
    }
    return this.target;
  }

  /** Watch a given driver (a click on their name, or the car a passenger was riding in). */
  set(id: number): void {
    this.target = id;
    this.goneSince = -1;
  }

  /** `]` (1) or `[` (-1). */
  cycle(ids: readonly number[], n: number, dir: 1 | -1): void {
    this.set(cycleTarget(ids, n, this.target, dir));
  }

  reset(): void {
    this.set(-1);
  }
}
