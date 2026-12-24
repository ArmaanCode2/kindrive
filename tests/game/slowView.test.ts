import { describe, expect, it } from 'vitest';
import { SHOWN_SECONDS } from '../../src/game/finishShow';
import { SlowView, type FriendView, type OwnView } from '../../src/game/slowView';
import { MAX_PLAYERS } from '../../src/net/protocol';

const yaw = (a: number) => ({ qx: 0, qy: Math.sin(a / 2), qz: 0, qw: Math.cos(a / 2) });
/** A car at 50 m/s that turns slowly, at time t. */
const own = (t: number): OwnView => ({ px: 0.5 * t, py: 0.57, pz: 5000 + 50 * t, ...yaw(0.2 * t), vx: 0.5, vy: 0, vz: 50, speed: 50, steer: 0.1 * t, gear: t < 100.5 ? 4 : 5, rpm: 6000 + 100 * t });
const wheels = (t: number) => [0, 1, 2, 3].map((k) => ({ x: k, y: 0, z: 1, spin: 140 * t + k, steer: 0, slide: 0 }));
const friends = (t: number, seen: (slot: number) => boolean): FriendView[] => Array.from({ length: MAX_PLAYERS }, (_, s) => ({ visible: seen(s), faded: s === 2, pose: { px: s, py: 0.57, pz: 5010 + s + 40 * t, ...yaw(-0.1 * t), vx: 0, vy: 0, vz: 40, steer: 3, flags: s, stale: false } }));

describe('what the picture keeps', () => {
  it('gives the world back at any moment between the pictures, at any frame rate', () => {
    for (const fps of [30, 60, 144, 240]) {
      const v = new SlowView(); expect(v.show(100)).toBe(false);
      for (let t = 100; t < 100 + SHOWN_SECONDS + 0.25; t += 1 / fps) v.keep(t, own(t), wheels(t), friends(t, (s) => s < 3));
      expect(v.from).toBe(100); expect(v.to).toBeGreaterThan(100 + SHOWN_SECONDS); // nothing of what is needed has gone
      for (let t = 100; t < 100 + SHOWN_SECONDS; t += 0.0013) {
        expect(v.show(t)).toBe(true);
        expect(Math.abs(v.own.pz - own(t).pz)).toBeLessThan(1e-6); expect(Math.abs(v.own.qy - own(t).qy)).toBeLessThan(1e-5); expect(Math.abs(v.own.rpm - own(t).rpm)).toBeLessThan(1e-6);
        expect(Math.abs(v.wheels[2].spin - (140 * t + 2))).toBeLessThan(1e-6);
        expect(v.friends.map((f) => f.visible)).toEqual([true, true, true, false, false, false, false, false].slice(0, MAX_PLAYERS));
        expect(Math.abs(v.friends[1].pose.pz - (5011 + 40 * t))).toBeLessThan(1e-6); expect(v.friends[1].pose.flags).toBe(1); expect(v.friends[2].faded).toBe(true); expect(v.friends[1].faded).toBe(false);
      }
    }
  });
  it('shows the newest picture itself while the world still goes at its own pace, whatever the screen: no picture stands still or leaps', () => {
    for (const fps of [60, 72, 75, 100, 144, 165, 240, 360]) {
      const v = new SlowView(); let last = Number.NaN;
      for (let k = 0; k < fps * 0.3; k++) { const t = 100 + k / fps; v.keep(t, own(t), wheels(t), friends(t, () => true)); v.show(t); expect(Math.abs(v.own.pz - own(t).pz), `${fps} a second, picture ${k}`).toBeLessThan(1e-6); if (k > 0) expect(v.own.pz - last).toBeCloseTo(50 / fps, 6); last = v.own.pz; }
      expect(v.from).toBe(100);
    }
  });
  it('keeps the traffic cars we hit, too, wherever they stand in the list, in world coordinates', () => {
    const v = new SlowView(), pose = (z: number, a: number) => ({ x: 1, y: 0.8, z, ...yaw(a) }), hit = (id: number, z: number, a: number) => ({ id, model: 2, colorIndex: id % 5, prev: pose(z - 0.5, a), curr: pose(z, a) });
    v.keep(1, own(1), null, friends(1, () => false), { wrecks: [hit(7, 10, 0), hit(9, 30, 0.4)], count: 2, alpha: 1, originZ: 5000 });
    v.keep(1.1, own(1.1), null, friends(1.1, () => false), { wrecks: [hit(9, 32, 0.6), hit(7, 99, 0)], count: 1, alpha: 0.5, originZ: 5000 });
    v.show(1.05); expect(v.hitCount).toBe(2); expect(v.hits[0].id).toBe(7); expect(v.hits[0].pz).toBeCloseTo(5010); // gone in the next row: it stays
    expect(v.hits[1].id).toBe(9); expect(v.hits[1].pz).toBeCloseTo(5030 + 0.5 * 1.75); expect(v.hits[1].model).toBe(2); expect(2 * Math.asin(v.hits[1].qy)).toBeCloseTo(0.5, 3);
    v.keep(1.2, own(1.2), null, friends(1.2, () => false)); v.show(1.2); expect(v.hitCount).toBe(0); v.clear(); expect(v.hitCount).toBe(0);
  });
  it('holds at its ends, and keeps the newest when it is full', () => {
    const v = new SlowView(); for (let t = 10; t < 20; t += 1 / 60) v.keep(t, own(t), wheels(t), friends(t, () => true));
    v.show(5); expect(v.own.pz).toBeCloseTo(own(v.from).pz); v.show(99); expect(v.own.pz).toBeCloseTo(own(v.to).pz);
    expect(v.to - v.from).toBeGreaterThan(1.2); expect(v.to).toBeGreaterThan(19.9);
    v.clear(); expect(v.show(15)).toBe(false); expect(v.from).toBeNaN();
  });
  it('a friend who is gone in the next row stays where it was, and a clock that was set back begins anew', () => {
    const v = new SlowView(); v.keep(1, own(1), wheels(1), friends(1, () => true)); v.keep(1.1, own(1.1), wheels(1.1), friends(1.1, (s) => s !== 4));
    v.show(1.05); expect(v.friends[4].visible).toBe(true); expect(v.friends[4].pose.pz).toBeCloseTo(5014 + 40); expect(v.friends[3].pose.pz).toBeCloseTo(5013 + 42);
    v.keep(0.5, own(0.5), wheels(0.5), friends(0.5, () => true)); expect(v.from).toBe(0.5);
    v.keep(Number.NaN, own(1), null, friends(1, () => true)); expect(v.to).toBe(0.5);
  });
  it('without wheels (riding along) all else is there', () => {
    const v = new SlowView(); v.keep(1, own(1), null, friends(1, () => true)); expect(v.show(1)).toBe(true); expect(v.own.pz).toBeCloseTo(5050);
  });
});
