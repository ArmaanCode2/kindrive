import { describe, expect, it } from 'vitest';
import { gamepadShake, GROOVES, onGrooves, truckAir } from '../../src/vehicle/rumble';
import { ROAD } from '../../src/world/road';

const HALF = 0.8, at = (lane: number) => ROAD.laneOffset(lane, -1);

describe('the grooves beside the lines', () => {
  it('are felt with a tyre over the outer or the inner line, not in the lanes and not in the middle of the shoulder', () => {
    for (const lane of [0, 0.5, 1, 2]) expect(onGrooves(at(lane), HALF), `lane ${lane}`).toBe(0);
    const out = ROAD.innerEdge + ROAD.lanes * ROAD.laneWidth;
    expect(onGrooves(-(out + 0.35 - HALF), HALF)).toBe(1); // right tyres on the outer ones
    expect(onGrooves(-(ROAD.innerEdge - 0.35 + HALF), HALF)).toBe(1); // left tyres on the inner ones
    expect(onGrooves(-(out + 1.3), 0.6)).toBe(0); // stopped on the shoulder
    expect(onGrooves(-(out + GROOVES.from - HALF), HALF)).toBeCloseTo(0.5, 6);
  });
});

describe('the air of a truck', () => {
  const by = (dz: number, dx = 3.35, faster = 20, speed = 55) => truckAir(dz, dx, 6.3, 2.1, faster, speed);
  it('pushes away as you come up to it on its right, pulls in alongside, and is nothing far off, slow, or behind it', () => {
    expect(by(5.7)).toBeLessThan(-0.3); // it is to the left: we go to the right
    expect(by(5.7, -3.35)).toBeGreaterThan(0.3);
    expect(by(0)).toBeGreaterThan(0.2);
    for (const none of [by(14), by(-10), by(5.7, 6.7), by(5.7, 3.35, 0), by(5.7, 3.35, 20, 15), by(5.7, 0)]) expect(none).toBeCloseTo(0, 9);
    let last = by(10.1), step = 0; for (let z = 10; z > -7.5; z -= 0.33) { const f = by(z); step = Math.max(step, Math.abs(f - last)); last = f; } expect(step).toBeLessThan(0.12); // no jerk in it at 20 m/s and 60 pictures a second
  });
});

describe('the gamepad', () => {
  const none = { grooves: 0, speed: 40, slide: 0, scrub: 0, scrape: 0, shove: 0, airborne: false }, shake = (f: Partial<typeof none>) => gamepadShake({ ...none, ...f }, { strong: 0, weak: 0 });
  it('is still on a smooth road, shakes on the grooves, along a rail and in a slide, and never more than it can', () => {
    expect(shake({})).toEqual({ strong: 0, weak: 0 });
    expect(shake({ grooves: 1 }).strong).toBeGreaterThan(0.3); expect(shake({ grooves: 1, speed: 1 }).strong).toBeLessThan(0.05);
    expect(shake({ grooves: 1, airborne: true })).toEqual({ strong: 0, weak: 0 });
    expect(shake({ slide: 0.1 }).weak).toBe(0); expect(shake({ slide: 1 }).weak).toBeGreaterThan(0.2);
    const all = shake({ grooves: 1, slide: 1, scrape: 1 }); expect(all.strong).toBeLessThanOrEqual(1); expect(all.weak).toBeLessThanOrEqual(1);
  });
});
