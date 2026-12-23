// Points for close passes: when one counts, what it is worth, and rows of them.
import { describe, expect, it } from 'vitest';
import { ClosePasses, PASS, passPoints } from '../src/game/closePass';

const OWN = { length: 4.6, width: 1.8 }, CAR = { length: 4.6, width: 1.8 };

/** Drive past one car at `gap` metres between the sides; returns how many frames said "passed". */
function pass(p: ClosePasses, id: number, gap: number, o: { speed?: number; car?: number; from?: number; fps?: number; stopAt?: number; hitAt?: number } = {}): number {
  const { speed = 40, car = 25, from = 0, fps = 60, stopAt = Infinity, hitAt = Infinity } = o;
  let told = 0;
  const offset = -5, other = offset + OWN.width / 2 + CAR.width / 2 + gap;
  for (let t = from, z = 0, c = 20; z - c < 10 && t < from + 60; t += 1 / fps, z += speed / fps, c += car / fps) {
    if (z - c > stopAt) break;
    p.begin(t, z, offset, OWN.length / 2, OWN.width / 2, speed);
    if (z - c > hitAt) continue; // it left the schedule: we touched it
    if (p.car(id, c, other, car, CAR.length, CAR.width)) told++;
  }
  return told;
}

describe('a close pass', () => {
  it('counts once, at any frame rate', () => {
    for (const fps of [15, 60, 144]) {
      const p = new ClosePasses();
      expect(pass(p, 7, 0.4, { fps })).toBe(1);
      expect(p.count).toBe(1);
      expect(p.points).toBe(passPoints(0.4, 40));
    }
  });

  it('needs less than a metre: two cars in the middle of their lanes are not close', () => {
    const p = new ClosePasses();
    expect(pass(p, 1, PASS.gap + 0.05)).toBe(0);
    expect(pass(p, 2, 3.35 - 1.85)).toBe(0);
    expect(p.points).toBe(0);
  });

  it('needs speed, and more of it than the other car has', () => {
    const p = new ClosePasses();
    expect(pass(p, 1, 0.3, { speed: 14, car: 8 })).toBe(0);
    expect(pass(p, 2, 0.3, { speed: 27, car: 25 })).toBe(0);
    expect(pass(p, 3, 0.3, { speed: 25, car: 27 })).toBe(0); // it is the one that passes
  });

  it('does not count for a car we hit, drove through as a ghost, or only drew level with', () => {
    const p = new ClosePasses();
    expect(pass(p, 1, 0.2, { hitAt: -1 })).toBe(0);
    expect(pass(p, 2, -0.6)).toBe(0);
    expect(pass(p, 3, 0.2, { stopAt: 1 })).toBe(0);
  });

  it('does not count for a car beside or behind us from the start', () => {
    const p = new ClosePasses();
    let told = 0;
    for (let i = 0; i < 120; i++) {
      p.begin(i / 60, 100 + (i * 40) / 60, -5, 2.3, 0.9, 40);
      if (p.car(5, 99.5 + (i * 25) / 60, -2.8, 25, 4.6, 1.8)) told++;
    }
    expect(told).toBe(0);
  });

  it('forgets how close a car was once it is out of sight', () => {
    const p = new ClosePasses();
    let told = 0;
    // Level with it, closely, but not past; then it drives away and is caught up with a lane between.
    for (let i = 0; i < 20; i++) { p.begin(i / 60, 0, -5, 2.3, 0.9, 40); if (p.car(4, 3 - i * 0.1, -2.8, 25, 4.6, 1.8)) told++; }
    for (let i = 20; i < 30; i++) { p.begin(i / 60, 0, -5, 2.3, 0.9, 40); if (p.car(4, 60, -2.8, 25, 4.6, 1.8)) told++; }
    for (let i = 30; i < 130; i++) { p.begin(i / 60, (i - 30) * 0.4, -5, 2.3, 0.9, 40); if (p.car(4, 20, 0.5, 25, 4.6, 1.8)) told++; }
    expect(told).toBe(0);
  });

  it('is worth more the closer and the faster it is', () => {
    expect(passPoints(0.1, 40)).toBeGreaterThan(passPoints(0.8, 40));
    expect(passPoints(0.4, 60)).toBeGreaterThan(passPoints(0.4, 30));
    expect(passPoints(0.4, 40) % 10).toBe(0);
  });
});

describe('a row of close passes', () => {
  it('multiplies up to the most, and starts again after a pause, a hard hit or a new run', () => {
    const p = new ClosePasses(), one = passPoints(0.4, 40);
    const times: number[] = [];
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      pass(p, 10 + i, 0.4, { from: i * 3 });
      times.push(p.times);
      sum += one * p.times;
    }
    expect(times).toEqual([1, 2, 3, 4, 5, 5, 5]);
    expect(p.points).toBe(sum);
    expect(p.longest).toBe(7);
    pass(p, 30, 0.4, { from: 60 });
    expect(p.times).toBe(1);
    pass(p, 31, 0.4, { from: 62 });
    expect(p.times).toBe(2);
    p.hit();
    pass(p, 32, 0.4, { from: 64 });
    expect(p.times).toBe(1);
    p.reset();
    expect([p.points, p.count, p.longest]).toEqual([0, 0, 0]);
    pass(p, 33, 0.4);
    expect(p.times).toBe(1);
  });

  it('keeps working when more cars come by than it can remember', () => {
    const p = new ClosePasses();
    for (let i = 0; i < 200; i++) { // seen once ahead, then gone
      p.begin(i, 0, -5, 2.3, 0.9, 40);
      p.car(i, 10, -2.8, 25, 4.6, 1.8);
    }
    expect(pass(p, 900, 0.4, { from: 300 })).toBe(1);
  });
});
