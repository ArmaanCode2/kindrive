// The room leader can remove a player from the lobby, so a friend who sits there idle (on screen, never
// ready) cannot block the start for ever.
import { describe, expect, it } from 'vitest';
import { STATE_CHANGE_BURST } from '../../server/room';
import { AWAY_AFTER_MS, CLOSE_CODES } from '../../src/net/protocol';
import { Harness } from './harness';

describe('removing a player from the lobby', () => {
  it('the leader removes an idle player: they are told and closed, the seat is free, the others start', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    const idle = h.join('idle');
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.phase).toBe('lobby');
    h.send(a, { t: 'remove', id: 2 });
    expect(idle.last('error')?.code).toBe('REMOVED');
    expect(idle.closed?.code).toBe(CLOSE_CODES.REMOVED);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(h.room.snapshot()?.players.map((p) => p.id)).toEqual([0, 1]);
    expect(h.stored?.players[2]).toBeNull(); // saved at once: a restarted room does not bring them back
  });

  it('frees an offline player\'s held seat, and the passengers of a removed driver', () => {
    const h = new Harness();
    const a = h.join('a');
    const gone = h.join('gone');
    h.send(a, { t: 'role', role: 'passenger', seat: { car: 1, seat: 1 } });
    h.drop(gone);
    h.send(a, { t: 'remove', id: 1 });
    expect(h.room.snapshot()?.players).toHaveLength(1);
    expect(h.player(0)).toMatchObject({ role: 'spectator', seat: null });
  });

  it('is refused for anyone but the leader, for yourself, for an empty seat, and during a run', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(b, { t: 'remove', id: 0 });
    h.send(a, { t: 'remove', id: 0 });
    h.send(a, { t: 'remove', id: 5 });
    expect(h.room.snapshot()?.players).toHaveLength(2);
    h.send(a, { t: 'ready', ready: true });
    h.send(b, { t: 'ready', ready: true });
    h.toT0();
    h.send(a, { t: 'remove', id: 1 });
    expect(h.room.snapshot()?.players).toHaveLength(2);
    expect(b.closed).toBeNull();
  });

  it('rejects a malformed id', () => {
    const h = new Harness();
    const a = h.join('a');
    h.join('b');
    for (const id of [-1, 8, 1.5, '1', null, undefined]) {
      h.advance(1000);
      a.clear();
      h.send(a, { t: 'remove', id });
      expect(a.last('error')?.code).toBe('BAD_MESSAGE');
    }
    expect(h.room.snapshot()?.players).toHaveLength(2);
  });

  it('counts as a state change, so nobody can hammer it', () => {
    const h = new Harness();
    const a = h.join('a');
    for (let i = 1; i < 8; i++) h.join(`p${i}`);
    for (let i = 1; i < 8; i++) h.send(a, { t: 'remove', id: i });
    expect(h.room.snapshot()?.players).toHaveLength(8 - STATE_CHANGE_BURST);
  });

  it('a removed player may come back with the link, as a newcomer', () => {
    const h = new Harness();
    const a = h.join('a');
    h.join('b');
    h.send(a, { t: 'remove', id: 1 });
    const again = h.join('b');
    expect(again.closed).toBeNull();
    expect(again.last('welcome')?.you).toBe(1);
  });

  it('an away leader hands the role on until they are back; with everyone away the first one keeps it', () => {
    const h = new Harness();
    const a = h.join('a');
    const b = h.join('b');
    h.send(a, { t: 'pause', paused: true });
    h.idle(h.t + AWAY_AFTER_MS);
    expect(h.room.snapshot()?.players.map((p) => p.leader)).toEqual([false, true]);
    h.send(b, { t: 'pause', paused: true });
    h.idle(h.t + AWAY_AFTER_MS);
    expect(h.room.snapshot()?.players.map((p) => p.leader)).toEqual([true, false]);
    h.send(a, { t: 'pause', paused: false });
    h.send(b, { t: 'pause', paused: false });
    expect(h.room.snapshot()?.players.map((p) => p.leader)).toEqual([true, false]);
  });
});

describe('storage writes (each is billed)', () => {
  const perMinute = (step: (h: Harness, i: number) => void, h: Harness): number => {
    const w = h.writes;
    for (let i = 0; i < 120; i++) {
      step(h, i);
      h.advance(500);
      h.sync();
    }
    return h.writes - w;
  };

  it('a leader removing a client that keeps coming back costs no save each time', () => {
    const h = new Harness();
    const a = h.join('a');
    expect(perMinute(() => { h.join('b'); h.send(a, { t: 'remove', id: 1 }); }, h)).toBeLessThan(15);
  });

  it('nor does a lone client that comes back with another build each time', () => {
    const h = new Harness();
    let s = h.join('a', { build: 'x' });
    expect(perMinute((_h, i) => { h.drop(s); s = h.join('a', { build: `b${i}` }); }, h)).toBeLessThan(125); // the last socket leaving saves, as it always did
  });
});
