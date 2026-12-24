import { describe, expect, it } from 'vitest';
import { cycleTarget, driverIds, SpectatorTarget, TARGET_HOLD_MS } from '../../src/game/spectate';
import type { PlayerInfo } from '../../src/net/protocol';

const player = (id: number, status: PlayerInfo['status']): PlayerInfo => ({
  id, nickname: `P${id}`, connected: true, ready: false, restart: false, status, leader: false, away: false,
  role: 'driver', seat: null, hazards: false, car: 'fortuner' as const,
});

describe('driverIds', () => {
  it('lists players with a car (driving or paused) in slot order, into a reused array', () => {
    const out: number[] = [];
    const n = driverIds([player(5, 'driving'), player(1, 'paused'), player(3, 'out'), player(2, 'riding'), player(0, 'driving')], out);
    expect(n).toBe(3);
    expect(out.slice(0, n)).toEqual([0, 1, 5]);
    const again = driverIds([player(4, 'driving')], out);
    expect(again).toBe(1);
    expect(out[0]).toBe(4);
  });
});

describe('cycleTarget', () => {
  const ids = [1, 3, 6];

  it('steps forward and back through the drivers, wrapping round', () => {
    expect(cycleTarget(ids, 3, 1, 1)).toBe(3);
    expect(cycleTarget(ids, 3, 6, 1)).toBe(1);
    expect(cycleTarget(ids, 3, 1, -1)).toBe(6);
    expect(cycleTarget(ids, 3, 3, -1)).toBe(1);
  });

  it('from a target that is no longer listed, goes to the neighbour in that direction', () => {
    expect(cycleTarget(ids, 3, 4, 1)).toBe(6);
    expect(cycleTarget(ids, 3, 4, -1)).toBe(3);
    expect(cycleTarget(ids, 3, 7, 1)).toBe(1);
    expect(cycleTarget(ids, 3, -1, 1)).toBe(1);
  });

  it('gives -1 without drivers and the only driver when there is one', () => {
    expect(cycleTarget([], 0, 2, 1)).toBe(-1);
    expect(cycleTarget([4], 1, 4, 1)).toBe(4);
    expect(cycleTarget([4], 1, 4, -1)).toBe(4);
  });
});

describe('SpectatorTarget', () => {
  it('picks the first driver when it has none', () => {
    const t = new SpectatorTarget();
    expect(t.update([2, 5], 2, 0)).toBe(2);
    expect(t.holding).toBe(false);
  });

  it('keeps the camera on a target that went out for TARGET_HOLD_MS, then moves to the next driver', () => {
    const t = new SpectatorTarget();
    t.set(3);
    expect(t.update([1, 3, 6], 3, 0)).toBe(3);
    // Driver 3 goes out.
    expect(t.update([1, 6], 2, 100)).toBe(3);
    expect(t.holding).toBe(true);
    expect(t.update([1, 6], 2, 100 + TARGET_HOLD_MS - 1)).toBe(3);
    expect(t.update([1, 6], 2, 100 + TARGET_HOLD_MS)).toBe(6);
    expect(t.holding).toBe(false);
  });

  it('cancels the hold if the target comes back (paused driver resumes)', () => {
    const t = new SpectatorTarget();
    t.set(3);
    t.update([3], 1, 0);
    t.update([], 0, 10);
    expect(t.holding).toBe(true);
    expect(t.update([3], 1, 20)).toBe(3);
    expect(t.holding).toBe(false);
    expect(t.update([], 0, 30)).toBe(3); // gone again: a new hold starts at 30
    expect(t.update([], 0, 30 + TARGET_HOLD_MS - 1)).toBe(3);
  });

  it('ends with no target when the last driver is gone', () => {
    const t = new SpectatorTarget();
    t.set(2);
    t.update([], 0, 0);
    expect(t.update([], 0, TARGET_HOLD_MS)).toBe(-1);
  });

  it('cycles and sets on request, ending any hold', () => {
    const t = new SpectatorTarget();
    t.update([0, 4, 7], 3, 0);
    t.cycle([0, 4, 7], 3, 1);
    expect(t.target).toBe(4);
    t.cycle([0, 4, 7], 3, -1);
    t.cycle([0, 4, 7], 3, -1);
    expect(t.target).toBe(7);
    t.set(0);
    expect(t.target).toBe(0);
    t.reset();
    expect(t.target).toBe(-1);
  });
});
