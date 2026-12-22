import { describe, expect, it } from 'vitest';
import { FramePacer } from '../src/core/framePacer';

function rendered(refreshHz: number, seconds: number): number {
  const pacer = new FramePacer(60);
  const vsync = 1000 / refreshHz;
  let n = 0;
  for (let t = 0; t < seconds * 1000; t += vsync) if (pacer.shouldRender(t)) n++;
  return n;
}

describe('FramePacer', () => {
  it('renders every frame on a 60 Hz display', () => {
    expect(rendered(60, 10)).toBeGreaterThanOrEqual(598);
  });

  it('averages about 60 fps on a 144 Hz display (not 48)', () => {
    const fps = rendered(144, 10) / 10;
    expect(fps).toBeGreaterThan(57);
    expect(fps).toBeLessThan(62);
  });

  it('averages about 60 fps on a 120 Hz display', () => {
    const fps = rendered(120, 10) / 10;
    expect(fps).toBeGreaterThan(58);
    expect(fps).toBeLessThan(61);
  });

  it('paces the Low tier at a steady 30 fps on a 60 Hz display', () => {
    const pacer = new FramePacer(60);
    pacer.setMaxFps(30);
    let n = 0;
    for (let t = 0; t < 10000; t += 1000 / 60) if (pacer.shouldRender(t)) n++;
    expect(n / 10).toBeGreaterThan(29);
    expect(n / 10).toBeLessThan(31);
  });

  it('does not try to catch up after a long stall', () => {
    const pacer = new FramePacer(60);
    expect(pacer.shouldRender(0)).toBe(true);
    expect(pacer.shouldRender(2000)).toBe(true); // stall
    expect(pacer.shouldRender(2006.9)).toBe(false); // no burst of make-up frames
  });
});

describe('FramePacer on a display just above the target rate', () => {
  /** Intervals between rendered frames once settled. */
  function intervals(refreshHz: number, cap = 0): number[] {
    const pacer = new FramePacer(60);
    pacer.setCap(cap);
    const out: number[] = [];
    let last = -1;
    for (let i = 0; i < refreshHz * 4; i++) {
      const t = (i * 1000) / refreshHz + (i % 3) * 0.2; // timestamps are a little uneven
      if (!pacer.shouldRender(t)) continue;
      if (last >= 0 && t > 1000) out.push(t - last);
      last = t;
    }
    return out;
  }

  for (const hz of [60, 70, 75, 85]) {
    it(`draws every refresh at ${hz} Hz: leaving out every fourth looks worse than drawing it`, () => {
      const d = intervals(hz);
      expect(Math.max(...d) - Math.min(...d)).toBeLessThan(1.5);
    });
  }

  it('still paces from 90 Hz up, and a 30 fps cap on a 75 Hz display', () => {
    const rate = (d: number[]) => (1000 * d.length) / d.reduce((a, b) => a + b, 0);
    expect(rate(intervals(90))).toBeLessThan(62);
    expect(rate(intervals(144))).toBeLessThan(62);
    expect(rate(intervals(75, 30))).toBeLessThan(31);
    expect(rate(intervals(75, 60))).toBeLessThan(62); // the player asked for 60
  });

  it('a slow spell on a fast display is not taken for a slow display', () => {
    for (const [hz, costMs] of [[144, 10], [165, 9], [240, 9]]) {
      const pacer = new FramePacer(60);
      const vsync = 1000 / hz;
      let drawn = 0;
      let t = 0;
      const run = (ms: number, cost: number) => {
        for (const end = t + ms; t < end;) {
          const draws = pacer.shouldRender(t);
          if (draws) drawn++;
          t += vsync * Math.max(1, Math.ceil((draws ? cost : 0) / vsync)); // the next refresh the work leaves room for
        }
      };
      run(2000, 3);
      run(2000, 40);
      drawn = 0;
      run(4000, costMs);
      expect(drawn / 4, `${hz} Hz`).toBeLessThan(63);
    }
  });
});
