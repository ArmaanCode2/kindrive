// Loudness, pitch and side of the sounds (P8), and who gets a voice.
import { describe, expect, it } from 'vitest';
import { bandGains, doppler, engineGain, FarEngine, farGain, sliderGain, strikeDistance, thunderDelay, WHEEL_RADIUS } from '../../src/sound/mix';
import { BANDS, bandRpm } from '../../src/sound/tape';
import { assignVoices, NEAR_TRAFFIC, SoundFrame } from '../../src/sound/soundSystem';
import { CAR_IDS, DRIVING, specOf } from '../../src/vehicle/cars';
import { CAR_DIMENSIONS } from '../../src/vehicle/playerCar';

describe('mix', () => {
  it('uses the wheels of the cars', () => { expect(WHEEL_RADIUS).toBe(CAR_DIMENSIONS.wheelRadius); });

  it('fades with distance, and nothing is heard from nowhere', () => {
    expect(farGain(0)).toBe(1); expect(farGain(8)).toBe(1); expect(farGain(38)).toBeCloseTo(0.5, 9);
    expect(farGain(200)).toBeLessThan(farGain(100)); expect(farGain(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('blends two neighbouring bands that run in step: no hole and no bump between them, each played near the revs it was made for', () => {
    const g = new Float32Array(BANDS);
    for (const id of CAR_IDS) for (let rpm = specOf(id).engine.idle; rpm <= specOf(id).engine.redline; rpm += 37) {
      bandGains(id, rpm, g);
      // What the two have in common adds up (`sum`), their noise does not (`power`): the one a little over 1, the other a little under it.
      let power = 0, sum = 0, used = 0;
      for (let i = 0; i < BANDS; i++) if (g[i] > 0.02) { used++; power += g[i] ** 2; sum += g[i]; const r = rpm / bandRpm(id, i); expect(r).toBeGreaterThan(0.7); expect(r).toBeLessThan(1.42); }
      expect(used).toBeLessThanOrEqual(2); expect(power).toBeGreaterThan(0.8); expect(power).toBeLessThan(1.01); expect(sum).toBeGreaterThan(0.97); expect(sum).toBeLessThan(1.35);
    }
    expect(bandGains('brz', 1, g)[0]).toBeCloseTo(1, 6); expect(bandGains('brz', 99999, g)[BANDS - 1]).toBeCloseTo(1, 6);
  });

  it('an engine is louder with revs and gas', () => {
    expect(engineGain('fortuner', 6000, 1)).toBeGreaterThan(engineGain('fortuner', 2000, 1)); expect(engineGain('fortuner', 3000, 1)).toBeGreaterThan(engineGain('fortuner', 3000, 0));
    expect(engineGain('fortuner', 99999, 5)).toBeLessThanOrEqual(1);
  });

  it('what comes closer sounds higher, what leaves lower; a slider at 0 is silent', () => { expect(doppler(-40)).toBeGreaterThan(1.1); expect(doppler(40)).toBeLessThan(0.91); expect(doppler(0)).toBe(1); expect(sliderGain(0)).toBe(0); expect(sliderGain(1)).toBe(1); });

  it('thunder follows its lightning after the time sound needs, near and far', () => {
    let near = 0;
    for (let i = 0; i < 200; i++) { const d = strikeDistance(i / 200); expect(d).toBeGreaterThanOrEqual(260); expect(d).toBeLessThanOrEqual(3260); expect(thunderDelay(d)).toBeCloseTo(d / 343, 9); if (d < 900) near++; }
    expect(near).toBeGreaterThan(40); expect(near).toBeLessThan(160);
  });

  it("a friend's engine climbs through its gears and falls back to idle", () => {
    const e = new FarEngine(); let shifts = 0, last = 0;
    for (let t = 0; t < 12; t += 1 / 60) { e.step('brz', t * 5, 1 / 60); if (e.rpm < last - 60) shifts++; last = e.rpm; expect(e.rpm).toBeLessThanOrEqual(DRIVING.sports.engine.redline); }
    expect(shifts).toBeGreaterThan(2); expect(e.gas).toBeGreaterThan(0.6);
    for (let t = 0; t < 8; t += 1 / 60) e.step('brz', Math.max(0, 60 - t * 9), 1 / 60);
    expect(e.rpm).toBeLessThan(1100); expect(e.gas).toBeLessThan(0.2);
  });
  it('a friend\'s engine uses the gears their car has, in a police chase those of the chase', () => {
    for (const tune of ['own', 'runner'] as const) for (const id of CAR_IDS) {
      const e = new FarEngine(), spec = specOf(id, tune).engine; let most = 0;
      for (let t = 0; t < 20; t += 1 / 60) { e.step(id, Math.min(specOf(id, tune).topSpeed, t * 5), 1 / 60, tune); most = Math.max(most, e.gear); expect(e.rpm).toBeLessThanOrEqual(spec.redline); }
      expect(most, id).toBe(spec.gears.length); expect(e.redline, id).toBe(spec.redline);
    }
  });
});

describe('who is heard', () => {
  it('the nearest cars, whatever the order they come in', () => {
    const f = new SoundFrame(); f.begin();
    for (const far of [30, 5, 22, 11, 28, 9]) { const c = f.take('traffic', far, far); if (c) c.x = far; }
    expect(f.traffic.map((c) => c.id).sort((a, b) => a - b)).toEqual([5, 9, 11, 22]);
    f.begin(); expect(f.traffic.some((c) => c.on)).toBe(false);
  });

  it('a voice stays with its car when the list is in another order', () => {
    const f = new SoundFrame(), ids = new Int32Array(NEAR_TRAFFIC).fill(-1), order = new Int8Array(NEAR_TRAFFIC);
    const hear = (...cars: number[]): number[] => { f.begin(); for (const id of cars) f.take('traffic', id, 10); assignVoices(f.traffic, ids, order); for (let v = 0; v < ids.length; v++) ids[v] = order[v] < 0 ? -1 : f.traffic[order[v]].id; return [...ids]; };
    expect(hear(7, 8, 9)).toEqual([7, 8, 9, -1]); expect(hear(9, 7, 8)).toEqual([7, 8, 9, -1]);
    expect(hear(9, 4, 7)).toEqual([7, 4, 9, -1]); expect(hear()).toEqual([-1, -1, -1, -1]);
  });
});
