// Protocol 6 in the room: the leader's weather and everyone's car, and what a run keeps of them.
import { describe, expect, it } from 'vitest';
import { SAVE_COALESCE_MS } from '../../server/room';
import { Harness } from './harness';

const STORM = { weather: 'storm', time: 'night' } as const;
const DAY = { weather: 'clear', time: 'day' } as const;
const RANDOM = { weather: 'random', time: 'random' } as const;

describe('weather and time of day', () => {
  it('is random until the leader picks, and everyone is told', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    expect(h.room.snapshot()?.sky).toEqual(RANDOM);
    h.send(a, { t: 'sky', sky: STORM });
    expect(h.room.snapshot()?.sky).toEqual(STORM);
    expect(b.messages.filter((m) => m.t === 'room').at(-1)?.room.sky).toEqual(STORM);
  });

  it('is nobody else\'s to pick, and only from the list', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(b, { t: 'sky', sky: STORM });
    expect(h.room.snapshot()?.sky).toEqual(RANDOM);
    h.send(a, { t: 'sky', sky: { weather: 'snow', time: 'day' } });
    expect(h.room.snapshot()?.sky).toEqual(RANDOM);
  });

  it('is written into a run when it starts: a pick during the run is for the next one', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(a, { t: 'sky', sky: STORM });
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.run?.sky).toEqual(STORM);
    h.toRestartable();
    h.send(a, { t: 'sky', sky: DAY });
    expect(h.room.snapshot()?.run?.sky).toEqual(STORM);
    expect(h.room.snapshot()?.sky).toEqual(DAY);
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run).toMatchObject({ runId: 2, sky: DAY });
  });
});

describe('cars', () => {
  it('everyone starts with the sedan, and picks their own', () => {
    const h = new Harness(); h.join(); const b = h.join();
    h.send(b, { t: 'car', car: 'sports' });
    expect(h.room.snapshot()?.players.map((p) => p.car)).toEqual(['sedan', 'sports']);
    h.send(b, { t: 'car', car: 'tank' });
    expect(h.player(1)?.car).toBe('sports');
  });

  it('a run keeps the cars it started with', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(b, { t: 'car', car: 'hatchback' });
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    h.send(b, { t: 'car', car: 'sports' });
    expect(h.room.snapshot()?.run?.cars.slice(0, 3)).toEqual(['sedan', 'hatchback', null]);
    expect(h.player(1)?.car).toBe('sports');
  });
});

describe('storage', () => {
  it('choices survive a room that slept before they were saved', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.advance(SAVE_COALESCE_MS); h.send(a, { t: 'ping', t1: 0 }); // the two are saved
    const saves = h.writes;
    h.send(a, { t: 'sky', sky: STORM }); h.send(b, { t: 'car', car: 'sports' });
    expect(h.writes).toBe(saves);
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.sky).toEqual(STORM);
    expect(h.player(1)?.car).toBe('sports');
  });

  it('a room saved before protocol 6 loads, with a random sky and sedans, in the lobby and in a run', () => {
    for (const running of [false, true]) {
      const h = new Harness(); const a = h.join(), b = h.join();
      if (running) for (const s of [a, b]) h.send(s, { t: 'ready', ready: true }); // a start is saved at once
      else { h.advance(SAVE_COALESCE_MS); h.send(a, { t: 'ping', t1: 0 }); }
      const old = h.stored as unknown as { phase: string; sky?: unknown; run: { sky?: unknown; cars?: unknown } | null; players: ({ car?: unknown } | null)[] };
      expect(old.phase).toBe(running ? 'running' : 'lobby');
      delete old.sky; if (old.run) { delete old.run.sky; delete old.run.cars; } for (const p of old.players) if (p) delete p.car;
      h.hibernate([]);
      const room = h.room.snapshot();
      expect(room?.sky).toEqual(RANDOM); expect(room?.players.map((p) => p.car)).toEqual(['sedan', 'sedan']);
      if (running) { expect(room?.run?.sky).toEqual(RANDOM); expect(room?.run?.cars.slice(0, 3)).toEqual(['sedan', 'sedan', null]); }
      else expect(room?.run).toBeNull();
    }
  });
});
