import { describe, expect, it } from 'vitest';
import { HeadMotion } from '../../tools/head';

const FRAME = 1 / 60;

function trace(seed: number, seconds: number, still = false) {
  const h = new HeadMotion(seed, still);
  const out = { yaw: 0, pitch: 0 };
  const yaw: number[] = [], pitch: number[] = [];
  for (let t = 0; t < seconds; t += FRAME) {
    h.update(t, out);
    yaw.push(out.yaw);
    pitch.push(out.pitch);
  }
  return { h, yaw, pitch };
}

describe('HeadMotion (where a bot looks)', () => {
  it('glances to the mirrors every few seconds and drifts slowly otherwise, smoothly', () => {
    const { h, yaw, pitch } = trace(7, 60);
    expect(h.glances).toBeGreaterThanOrEqual(8);
    expect(h.glances).toBeLessThanOrEqual(25);
    let maxStep = 0;
    for (let i = 1; i < yaw.length; i++) maxStep = Math.max(maxStep, Math.abs(yaw[i] - yaw[i - 1]), Math.abs(pitch[i] - pitch[i - 1]));
    expect(maxStep).toBeLessThan(0.25); // no jumps between 60 fps frames
    expect(Math.max(...yaw.map(Math.abs))).toBeLessThan(1.85);
    expect(Math.max(...pitch.map(Math.abs))).toBeLessThan(0.3);
    expect(yaw.filter((y) => Math.abs(y) > 0.5).length).toBeGreaterThan(60 * 5); // seconds spent on a mirror
    expect(new Set(yaw.map((y) => Math.round(y * 20))).size).toBeGreaterThan(20); // it really moves around
  });

  it('is repeatable for a seed and differs between seeds', () => {
    expect(trace(3, 20).yaw).toEqual(trace(3, 20).yaw);
    expect(trace(3, 20).yaw).not.toEqual(trace(4, 20).yaw);
  });

  it('a still head looks straight ahead all the time', () => {
    const { h, yaw, pitch } = trace(5, 20, true);
    expect(yaw.every((y) => y === 0) && pitch.every((p) => p === 0)).toBe(true);
    expect(h.glances).toBe(0);
  });
});
