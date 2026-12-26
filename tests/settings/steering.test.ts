// Controls settings -> steering: the gamepad dead zone, the stick response curve and the keyboard
// wheel speed. At the defaults (sensitivity 1, dead zone 0.12) the game must steer exactly as before.
import { afterEach, describe, expect, it } from 'vitest';
import {
  answerAt, applyDeadzone, AS_BUILT, carAnswer, keyboardSteerRate, setKeyboardSteerRate, setSteering, smoothSteer, stickResponse,
} from '../../src/input/steering';

/** The dead zone input.ts used before settings existed (STICK_DEADZONE = 0.12). */
const oldDeadzone = (v: number) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / (1 - 0.12));

/** Seconds of held key until the wheel reaches full lock. */
function secondsToFullLock(speed: number): number {
  let s = 0;
  let t = 0;
  while (s < 1 && t < 5) {
    s = smoothSteer(s, 1, 1 / 60, speed);
    t += 1 / 60;
  }
  return t;
}

afterEach(() => setKeyboardSteerRate(1));

describe('gamepad dead zone', () => {
  it('matches the old fixed dead zone at the default 0.12', () => {
    for (const v of [-1, -0.7, -0.3, -0.12, -0.05, 0, 0.05, 0.11, 0.12, 0.2, 0.5, 0.99, 1]) {
      expect(applyDeadzone(v, 0.12)).toBe(oldDeadzone(v));
    }
  });

  it('ignores movement inside the zone and starts from 0 at its edge (no jump)', () => {
    expect(applyDeadzone(0.29, 0.3)).toBe(0);
    expect(applyDeadzone(-0.29, 0.3)).toBe(0);
    expect(applyDeadzone(0.3, 0.3)).toBe(0);
    expect(applyDeadzone(0.31, 0.3)).toBeCloseTo(0.01 / 0.7, 9);
    expect(applyDeadzone(1, 0.3)).toBe(1);
    expect(applyDeadzone(-1, 0.3)).toBe(-1);
  });

  it('passes everything through at 0', () => {
    for (const v of [-1, -0.01, 0, 0.004, 0.5, 1]) expect(applyDeadzone(v, 0)).toBe(v);
  });
});

describe('stick steering response', () => {
  it('is the identity at sensitivity 1 (the stick steers as before)', () => {
    for (let v = -1; v <= 1; v += 0.0625) expect(stickResponse(v, 1)).toBe(v);
  });

  it('reaches full lock at full deflection at every sensitivity', () => {
    for (const s of [0.5, 0.75, 1, 1.25, 1.5, 2]) {
      expect(stickResponse(1, s)).toBe(1);
      expect(stickResponse(-1, s)).toBe(-1);
      expect(stickResponse(0, s)).toBe(0);
    }
  });

  it('steers more from a small deflection above 1 and less below 1, symmetric left and right', () => {
    expect(stickResponse(0.5, 1.5)).toBeGreaterThan(0.6);
    expect(stickResponse(0.5, 0.5)).toBeCloseTo(0.25, 9);
    expect(stickResponse(-0.5, 1.5)).toBe(-stickResponse(0.5, 1.5));
  });

  it('gets no steeper past 1.5: the car corners harder there, and the stick must not become a switch', () => {
    for (const v of [0.1, 0.3, 0.5, 0.9]) expect(stickResponse(v, 2)).toBe(stickResponse(v, 1.5));
  });

  it('is monotonic, so more stick always means more steering', () => {
    for (const s of [0.5, 1, 1.5]) {
      let prev = -Infinity;
      for (let v = -1; v <= 1 + 1e-9; v += 0.01) {
        const out = stickResponse(Math.min(1, v), s);
        expect(out).toBeGreaterThanOrEqual(prev);
        prev = out;
      }
    }
  });
});

describe('keyboard steering sensitivity (wheel speed)', () => {
  // P6: 0.26 s at speed, not 0.4: the tyres answer less abruptly than before, and the steering help in the car, not
  // the slowness of the wheel, keeps a full key press from being too much.
  it('defaults to 1: 0.15 s to full lock parked, 0.26 s at speed', () => {
    expect(keyboardSteerRate()).toBe(1);
    expect(secondsToFullLock(0)).toBeCloseTo(0.15, 1);
    expect(secondsToFullLock(40)).toBeCloseTo(0.26, 1);
  });

  it('1.5 turns the wheel in faster and 0.5 slower; full lock is still reachable', () => {
    setKeyboardSteerRate(1.5);
    expect(secondsToFullLock(0)).toBeCloseTo(0.1, 1);
    expect(secondsToFullLock(40)).toBeLessThan(0.2);
    setKeyboardSteerRate(0.5);
    expect(secondsToFullLock(0)).toBeCloseTo(0.3, 1);
    expect(secondsToFullLock(40)).toBeCloseTo(0.52, 1);
  });

  it('does not change the return to centre', () => {
    setKeyboardSteerRate(0.5);
    expect(smoothSteer(1, 0, 0.05)).toBeCloseTo(0.5, 9); // 0.1 s from full lock to centre, as before
    setKeyboardSteerRate(1.5);
    expect(smoothSteer(1, 0, 0.05)).toBeCloseTo(0.5, 9);
  });

  it('at 1 the setting changes nothing, to the bit', () => {
    const reference = (current: number, target: number, dt: number, speed: number) => {
      const returning = target === 0 || (current !== 0 && Math.sign(target) !== Math.sign(current));
      const rise = 1 / (0.15 + 0.11 * Math.min(1, Math.abs(speed) / 40));
      const rate = (returning ? 1 / 0.1 : rise) * dt;
      const delta = target - current;
      return Math.abs(delta) <= rate ? target : current + Math.sign(delta) * rate;
    };
    let a = 0, b = 0;
    for (let i = 0; i < 600; i++) {
      const target = Math.sin(i * 0.05) > 0.3 ? 1 : Math.sin(i * 0.05) < -0.3 ? -1 : 0;
      const speed = (i % 200) * 0.25;
      a = smoothSteer(a, target, 1 / 60, speed);
      b = reference(b, target, 1 / 60, speed);
      expect(a).toBe(b);
    }
  });

  it('ignores nonsense values', () => {
    setKeyboardSteerRate(Number.NaN);
    expect(keyboardSteerRate()).toBe(1);
    setKeyboardSteerRate(9);
    expect(keyboardSteerRate()).toBe(2);
  });
});

describe('how the car answers', () => {
  // (First: nothing in this file has set it yet, as for bots, the server and every other test.)
  it('is as it is built until there are settings', () => {
    expect(carAnswer()).toBe(AS_BUILT);
  });

  it('comes sooner and harder with every step of the slider, and is a little quicker than built at 100 %', () => {
    let before = answerAt(0.5);
    expect(before).toEqual({ turnIn: 1, bite: 1 });
    for (let percent = 55; percent <= 200; percent += 5) {
      const now = answerAt(percent / 100);
      expect(now.turnIn, `${percent} %`).toBeLessThan(before.turnIn);
      expect(now.bite, `${percent} %`).toBeGreaterThan(before.bite);
      before = now;
    }
    expect(answerAt(1).bite).toBeCloseTo(1.2, 9);
    expect(before.bite).toBeCloseTo(1.8, 9);
  });

  it('keeps within its ends', () => {
    expect(answerAt(9)).toEqual(answerAt(2));
    expect(answerAt(-3)).toEqual(answerAt(0.5));
    expect(answerAt(Number.NaN)).toEqual(answerAt(1));
  });

  it('is set together with the wheel', () => {
    setSteering(2);
    expect(keyboardSteerRate()).toBe(2);
    expect(carAnswer()).toEqual(answerAt(2));
  });
});
