import { describe, expect, it } from 'vitest';
import { conditionsAt, DAY_TIMES, newConditions, pickSky, RANDOM_SKY, WEATHERS, wetGrip, type Conditions } from '../../src/world/conditions';

const at = (seed: number, t: number, sky = RANDOM_SKY): Conditions => ({ ...conditionsAt(seed, sky, t, newConditions()) });
const numbers = (c: Conditions) => [c.cloud, c.rain, c.fog, c.wet, c.storm];

describe('conditionsAt', () => {
  it('is a pure function of seed, choice and run time: the order of the questions does not matter', () => {
    const reused = newConditions();
    const forward = [0, 50, 200, 900, 3000].map((t) => ({ ...conditionsAt(7, RANDOM_SKY, t, reused) }));
    const backward = [3000, 900, 200, 50, 0].map((t) => at(7, t)).reverse();
    expect(forward).toEqual(backward);
  });

  it('keeps every value in range, and moves without jumps', () => {
    let lo = 1, hi = 0, step = 0, hourLo = 24, hourHi = 0;
    for (let seed = 0; seed < 40; seed++) {
      let before = numbers(at(seed, 0));
      for (let t = 0.5; t < 1500; t += 0.5) {
        const c = at(seed, t), now = numbers(c);
        for (let i = 0; i < now.length; i++) { lo = Math.min(lo, now[i]); hi = Math.max(hi, now[i]); step = Math.max(step, Math.abs(now[i] - before[i])); }
        hourLo = Math.min(hourLo, c.hour); hourHi = Math.max(hourHi, c.hour);
        before = now;
      }
    }
    expect(lo).toBeGreaterThanOrEqual(0); expect(hi).toBeLessThanOrEqual(1);
    expect(step).toBeLessThan(0.05); // in half a second
    expect(hourLo).toBeGreaterThanOrEqual(0); expect(hourHi).toBeLessThan(24);
  });

  it('shows every kind of weather and light over many runs, mostly dry', () => {
    let dry = 0, dark = 0; const seen = new Set<string>(); const n = 400;
    for (let seed = 1; seed <= n; seed++) {
      const c = at(seed * 7919, 1);
      if (c.rain < 0.05) dry++;
      if (c.hour < 6 || c.hour > 19.5) dark++;
      seen.add(c.storm > 0.9 ? 'storm' : c.rain > 0.3 ? 'rain' : c.fog > 0.8 ? 'fog' : c.cloud > 0.6 ? 'cloudy' : 'clear');
    }
    expect([...seen].sort()).toEqual(['clear', 'cloudy', 'fog', 'rain', 'storm']);
    expect(dry / n).toBeGreaterThan(0.55); expect(dry / n).toBeLessThan(0.85);
    expect(dark / n).toBeGreaterThan(0.2); expect(dark / n).toBeLessThan(0.45);
  });

  it('changes the weather during a long random run', () => {
    let changed = 0;
    for (let seed = 0; seed < 50; seed++) {
      const kinds = new Set<number>(); for (let t = 0; t < 900; t += 30) kinds.add(Math.round(at(seed, t).cloud * 4));
      if (kinds.size > 1) changed++;
    }
    expect(changed).toBeGreaterThan(40);
  });

  it('keeps a picked weather and time for the whole run, whatever the seed', () => {
    for (const weather of WEATHERS) for (const time of DAY_TIMES) {
      const a = at(1, 0, { weather, time });
      expect(at(99, 1234, { weather, time })).toEqual({ ...a, flash: expect.any(Number), strike: expect.any(Number) });
    }
    expect(at(1, 0, { weather: 'rain', time: 'random' }).rain).toBeGreaterThan(0.3);
  });

  it('shows one and the same bolt for the whole flash, and different ones in a storm', () => {
    const seen = new Set<number>(); let before = { flash: 0, strike: -1 };
    for (let t = 0; t < 300; t += 1 / 60) {
      const c = at(5, t, { weather: 'storm', time: 'night' });
      if (c.flash > 0) { seen.add(c.strike); if (before.flash > 0 && before.strike !== c.strike) throw new Error(`the bolt jumped at ${t}`); }
      before = c;
    }
    expect(seen.size).toBeGreaterThan(10); for (const s of seen) { expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThan(1); }
  });

  it('leaves the road wet for a while after the rain', () => {
    for (let seed = 0; seed < 200; seed++) for (let t = 0; t < 1200; t += 5) {
      if (at(seed, t).rain > 0.4 && at(seed, t + 45).rain < 0.02) { expect(at(seed, t + 45).wet).toBeGreaterThan(0.3); return; }
    }
    throw new Error('no run where the rain stops');
  });

  it('has lightning only in a storm, for moments', () => {
    let lit = 0, n = 0;
    for (let t = 0; t < 600; t += 1 / 30) { n++; if (at(5, t, { weather: 'storm', time: 'night' }).flash > 0.2) lit++; expect(at(5, t, { weather: 'rain', time: 'night' }).flash).toBe(0); }
    expect(lit).toBeGreaterThan(5); expect(lit / n).toBeLessThan(0.05);
  });

  it('survives a run time that is not a number or negative (the countdown)', () => {
    expect(at(3, Number.NaN)).toEqual(at(3, 0)); expect(at(3, -3)).toEqual(at(3, 0));
  });
});

describe('wetGrip', () => {
  it('takes grip away as the road gets wet, never below 70%', () => {
    expect(wetGrip(at(1, 0, { weather: 'clear', time: 'day' }))).toBe(1);
    const rain = wetGrip(at(1, 0, { weather: 'rain', time: 'day' })), storm = wetGrip(at(1, 0, { weather: 'storm', time: 'day' }));
    expect(rain).toBeLessThan(0.9); expect(storm).toBeLessThan(rain); expect(storm).toBeGreaterThanOrEqual(0.7);
    const wet = at(1, 0, { weather: 'storm', time: 'day' }), by = [10, 28, 42, 56, 75].map((v) => wetGrip(wet, v));
    for (let i = 1; i < by.length; i++) expect(by[i]).toBeLessThanOrEqual(by[i - 1]); // in town nearly as on a dry road, at 200 km/h much less
    expect(by[0]).toBeGreaterThan(0.83); expect(by[3]).toBeLessThan(0.7); expect(by[4]).toBeGreaterThan(0.6);
  });
});

describe('pickSky', () => {
  it('takes known names and nothing else', () => {
    expect(pickSky({ weather: 'storm', time: 'night', extra: 1 })).toEqual({ weather: 'storm', time: 'night' });
    expect(pickSky(RANDOM_SKY)).toEqual(RANDOM_SKY);
    for (const bad of [null, 3, 'rain', {}, { weather: 'rain' }, { weather: 'snow', time: 'day' }, { weather: 'rain', time: '__proto__' }, []]) expect(pickSky(bad)).toBeNull();
  });
});
