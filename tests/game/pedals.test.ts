import { describe, expect, it } from 'vitest';
import { DID_MS, DidLog, PEDALS_HOLD_MS, PEDALS_HOLD_ROOM_MS, PEDALS_LOST_BRAKE, PedalsIn } from '../../src/game/pedals';

const read = (p: PedalsIn, now: number, speed = 30) => { const out = { throttle: 9, brake: 9, handbrake: true }; p.read(now, speed, out); return out; };

describe('the pedals of the other one', () => {
  it('are held for a moment, then let go with a gentle brake', () => {
    const p = new PedalsIn();
    p.hear(1, 1, 0, false, 1000);
    expect(read(p, 1000 + PEDALS_HOLD_MS)).toEqual({ throttle: 1, brake: 0, handbrake: false });
    expect(read(p, 1001 + PEDALS_HOLD_MS)).toEqual({ throttle: 0, brake: PEDALS_LOST_BRAKE, handbrake: false });
  });

  it('nobody has pressed anything: they are let go, too', () => {
    expect(read(new PedalsIn(), 0)).toEqual({ throttle: 0, brake: PEDALS_LOST_BRAKE, handbrake: false });
  });

  it('a car that stands is held, not driven backwards', () => {
    expect(read(new PedalsIn(), 0, 0.5)).toEqual({ throttle: 0, brake: 0, handbrake: true });
    const p = new PedalsIn();
    p.hear(1, 0, 1, false, 0);
    expect(read(p, 10, 0)).toEqual({ throttle: 0, brake: 1, handbrake: false }); // (somebody wants to go backwards)
  });

  it('the newest one counts, also when the numbers begin again', () => {
    const p = new PedalsIn();
    p.hear(65_535, 0.2, 0, false, 0);
    expect(p.hear(0, 0.4, 0, false, 10)).toBe(true);
    expect(p.hear(65_535, 1, 0, false, 20)).toBe(false);
    expect(read(p, 20).throttle).toBe(0.4);
  });

  it('a page that was loaded again counts from nought: after a silence it is believed', () => {
    const p = new PedalsIn();
    p.hear(9000, 1, 0, false, 0);
    expect(p.hear(1, 0, 1, true, 100)).toBe(false);
    expect(p.hear(2, 0, 1, true, 300)).toBe(false); // (an old one, late: it must not press the gas again)
    expect(p.hear(3, 0, 1, true, 1000)).toBe(true);
    expect(read(p, 1000)).toEqual({ throttle: 0, brake: 1, handbrake: true });
  });

  it('through the room they are held longer, and the next one over the link is held as always', () => {
    const p = new PedalsIn();
    p.hear(1, 1, 0, false, 0, PEDALS_HOLD_ROOM_MS);
    expect([p.live(PEDALS_HOLD_ROOM_MS), p.live(PEDALS_HOLD_ROOM_MS + 1)]).toEqual([true, false]);
    p.hear(2, 1, 0, false, 100);
    expect([p.live(100 + PEDALS_HOLD_MS), p.live(101 + PEDALS_HOLD_MS)]).toEqual([true, false]);
  });

  it('a foot is on them while something is pressed and still counts', () => {
    const p = new PedalsIn();
    expect(p.pressed(0)).toBe(false);
    p.hear(1, 0, 0, true, 0);
    expect([p.pressed(10), p.pressed(PEDALS_HOLD_MS + 1)]).toEqual([true, false]);
    p.hear(2, 0, 0, false, 20);
    expect(p.pressed(30)).toBe(false);
  });

  it('nonsense is no pedal', () => {
    const p = new PedalsIn();
    p.hear(1, Number.NaN, 7, false, 0);
    expect(read(p, 0)).toEqual({ throttle: 0, brake: 1, handbrake: false });
  });
});

describe('what was done before a crash', () => {
  /** Full gas and straight on until `turn`, then the brake and the wheel to the left. */
  const drive = (log: DidLog, from: number, to: number, turn: number, every = 1000 / 60): void => { for (let t = from; t < to; t += every) log.note(t, t < turn ? 1 : 0, t < turn ? 0 : 0.6, t < turn ? 0 : 0.5); };

  it('is what they did a quarter of a second before it, not the fright in the last moment', () => {
    const log = new DidLog();
    drive(log, 0, 5000, 4900);
    expect(log.before(5000)).toEqual({ gas: 100, brake: 0, wheel: 0 });
    expect(log.before(4900 + DID_MS + 20)).toEqual({ gas: 0, brake: 60, wheel: 50 });
  });

  it('is the same at 240 pictures a second, and at four of them', () => {
    const fast = new DidLog(), slow = new DidLog();
    drive(fast, 0, 5000, 4900, 1000 / 240);
    drive(slow, 0, 4700, 9000, 300);
    expect(fast.before(5000)).toEqual({ gas: 100, brake: 0, wheel: 0 });
    expect(slow.before(4999)).toEqual({ gas: 100, brake: 0, wheel: 0 });
  });

  it('nobody told the car anything lately: nothing', () => {
    const log = new DidLog();
    expect(log.before(100)).toBeNull();
    drive(log, 0, 1000, 5000);
    expect(log.before(5000)).toBeNull();
    log.clear();
    expect(log.before(1000)).toBeNull();
  });

  it('whole per cent, right is negative', () => {
    const log = new DidLog();
    log.note(0, 0.333, 7, -0.876);
    expect(log.before(100)).toEqual({ gas: 33, brake: 100, wheel: -88 });
  });
});
