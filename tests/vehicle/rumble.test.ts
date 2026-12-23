import { describe, expect, it } from 'vitest';
import { gamepadShake, GROOVES, onGrooves } from '../../src/vehicle/rumble';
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

describe('the gamepad', () => {
  const none = { grooves: 0, speed: 40, slide: 0, scrape: 0, gas: 1, airborne: false }, shake = (f: Partial<typeof none>) => gamepadShake({ ...none, ...f }, { strong: 0, weak: 0 });
  it('is still on a smooth road, shakes on the grooves, along a rail and in a slide, and never more than it can', () => {
    expect(shake({})).toEqual({ strong: 0, weak: 0 });
    expect(shake({ grooves: 1 }).strong).toBeGreaterThan(0.3); expect(shake({ grooves: 1, speed: 1 }).strong).toBeLessThan(0.05);
    expect(shake({ grooves: 1, airborne: true })).toEqual({ strong: 0, weak: 0 });
    expect(shake({ slide: 0.1 }).weak).toBe(0); expect(shake({ slide: 1 }).weak).toBeGreaterThan(0.2);
    const all = shake({ grooves: 1, slide: 1, scrape: 1 }); expect(all.strong).toBeLessThanOrEqual(1); expect(all.weak).toBeLessThanOrEqual(1);
  });
});
