import { describe, expect, it } from 'vitest';
import { PEDALS_HOLD_MS, PEDALS_LOST_BRAKE, PedalsIn } from '../../src/game/pedals';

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

  it('nonsense is no pedal', () => {
    const p = new PedalsIn();
    p.hear(1, Number.NaN, 7, false, 0);
    expect(read(p, 0)).toEqual({ throttle: 0, brake: 1, handbrake: false });
  });
});
