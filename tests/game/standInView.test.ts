// Where a friend's car is drawn while one can bump into it: at the smoothed place, at the stand-in, and in between without a jump.
import { describe, expect, it } from 'vitest';
import type { StandIn } from '../../src/game/bumpCars';
import { STAND_IN_FADE_MS, StandInView, type Placed } from '../../src/game/standInView';

const FRAME = 1000 / 60, SPEED = 30, ORIGIN = 4000;
const turn = (angle: number) => ({ qx: 0, qy: Math.sin(angle / 2), qz: 0, qw: Math.cos(angle / 2) });
const angleOf = (p: Placed) => 2 * Math.atan2(p.qy, p.qw);

/** The friend at time t: smoothed; and its stand-in, `ahead` of that, `left` of it and turned by `angle`. */
const smooth = (t: number): Placed => ({ px: 1, py: 0.6, pz: ORIGIN + (SPEED * t) / 1000, ...turn(0.1) });
function standIn(t: number, solid: boolean, shows = 1, ahead = 0.6, left = 0.3, angle = 0.05): StandIn {
  const at = (u: number) => ({ x: 1 + left, y: 0.62, z: (SPEED * u) / 1000 + ahead, ...turn(0.1 + angle) });
  return { solid, shows, prev: at(t - FRAME / 2), curr: at(t + FRAME / 2) } as unknown as StandIn;
}

describe('the drawn friend', () => {
  it('without bumping, or without a stand-in, is exactly the smoothed one', () => {
    const v = new StandInView();
    for (let t = 0; t < 500; t += FRAME) {
      const p = smooth(t);
      v.place(p, t < 200 ? null : standIn(t, false), 0.5, ORIGIN, t);
      expect(p).toEqual(smooth(t));
    }
  });

  it('is at the stand-in while there is one, with the floating origin added', () => {
    const v = new StandInView(), p = smooth(100);
    v.place(p, standIn(100, true), 0.5, ORIGIN, 100); // the first picture of it: nothing to fade from
    expect(p.px).toBeCloseTo(1.3, 6);
    expect(p.py).toBeCloseTo(0.62, 6);
    expect(p.pz).toBeCloseTo(ORIGIN + 3 + 0.6, 6);
    expect(angleOf(p)).toBeCloseTo(0.15, 6);
  });

  it('goes there and back over the fade, without a jump, and is right afterwards', () => {
    const v = new StandInView(), steps: number[] = [];
    let last = Number.NaN;
    for (let t = 0; t < 1500; t += FRAME) {
      const p = smooth(t), on = t > 300 && t < 900;
      v.place(p, standIn(t, on), 0.5, ORIGIN, t);
      const off = p.pz - smooth(t).pz;
      if (last === last) steps.push(Math.abs(off - last));
      last = off;
      if (t > 300 + STAND_IN_FADE_MS + 2 * FRAME && on) { expect(off).toBeCloseTo(0.6, 6); expect(angleOf(p)).toBeCloseTo(0.15, 6); }
      if (t > 900 + STAND_IN_FADE_MS + 2 * FRAME) expect(p).toEqual(smooth(t));
    }
    expect(Math.max(...steps)).toBeLessThan(0.09); // (all at once it would be 0.6)
    expect(steps.filter((s) => s > 0.001).length).toBeGreaterThan(15);
  });

  it('comes and goes in the middle of a fade, and the stand-in is put somewhere else: still no jump', () => {
    const v = new StandInView();
    let last = Number.NaN, most = 0;
    for (let t = 0; t < 2000; t += FRAME) {
      const p = smooth(t), on = t > 200 && Math.floor(t / 90) % 3 !== 0;
      v.place(p, t < 1200 ? standIn(t, on) : standIn(t, true, 2, -0.5, -0.4, -0.1), 0.5, ORIGIN, t); // (from 1200 on: put there anew)
      const off = p.pz - smooth(t).pz;
      if (last === last) most = Math.max(most, Math.abs(off - last));
      last = off;
    }
    expect(most).toBeLessThan(0.16);
    expect(last).toBeCloseTo(-0.5, 6);
  });

  it('starts anew after it was not drawn for a while', () => {
    const v = new StandInView();
    v.place(smooth(0), standIn(0, true), 0.5, ORIGIN, 0);
    v.forget();
    const p = smooth(50);
    v.place(p, standIn(50, false), 0.5, ORIGIN, 50);
    expect(p).toEqual(smooth(50));
  });
});
