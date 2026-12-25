import { describe, expect, it } from 'vitest';
import { lightOf, newLight, sunHeight, type Light } from '../../src/render/atmosphere';
import { conditionsAt, DAY_TIMES, newConditions, WEATHERS, type DayTime, type Weather } from '../../src/world/conditions';

const light = (weather: Weather, time: DayTime): Light => structuredClone(lightOf(conditionsAt(1, { weather, time }, 0, newConditions()), newLight()));
const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const flat = (l: Light) => Object.values(l).flat() as number[];

describe('sunHeight', () => {
  it('rises at 6, is highest around noon and sets at 19.3', () => {
    expect(sunHeight(6)).toBeCloseTo(0); expect(sunHeight(19.3)).toBeCloseTo(0);
    expect(sunHeight(12.6)).toBeGreaterThan(50); expect(sunHeight(0)).toBeLessThan(-12); expect(sunHeight(5.9)).toBeLessThan(0);
  });
});

describe('lightOf', () => {
  it('gives finite numbers that are not negative for every weather at every hour', () => {
    const c = newConditions();
    for (const weather of WEATHERS) for (let hour = 0; hour < 24; hour += 0.1) {
      conditionsAt(1, { weather, time: 'day' }, 0, c); c.hour = hour;
      const { dirX, dirZ, fireX, fireZ, cloudX, cloudZ, elevation, ...rest } = lightOf(c, newLight());
      for (const v of flat(rest as Light)) { if (!(v >= 0 && v < 12)) throw new Error(`${weather} ${hour}: ${v}`); }
      expect(Math.hypot(dirX, rest.dirY, dirZ)).toBeCloseTo(1); expect(Math.hypot(fireX, rest.fireY, fireZ)).toBeCloseTo(1); expect(Math.hypot(cloudX, cloudZ)).toBeLessThanOrEqual(1); expect(elevation).toBeLessThan(60);
    }
  });

  it('neither sun nor moon is in the sky while the light changes from one to the other', () => {
    const c = newConditions(); conditionsAt(1, { weather: 'clear', time: 'day' }, 0, c);
    let before = structuredClone(lightOf(c, newLight())), changes = 0;
    for (c.hour = 13; c.hour < 24; c.hour += 1 / 180) {
      const l = structuredClone(lightOf(c, newLight()));
      if (Math.hypot(l.dirX - before.dirX, l.dirY - before.dirY, l.dirZ - before.dirZ) > 0.05) { changes++; expect(Math.max(l.disc, before.disc)).toBeLessThan(0.02); }
      expect(Math.abs(l.disc - before.disc)).toBeLessThan(0.05);
      before = l;
    }
    expect(changes).toBe(1); expect(before.disc).toBeGreaterThan(0.9); // the moon is up by then
  });

  it('changes without jumps through a whole day in every weather, except the direction while neither sun nor moon shines', () => {
    for (const weather of WEATHERS) {
      const c = newConditions(); conditionsAt(1, { weather, time: 'day' }, 0, c); c.flash = 0;
      let before: Light | null = null;
      for (let hour = 0; hour < 24 + 1 / 90; hour += 1 / 180) { // a second of a run, and over midnight
        c.hour = hour % 24; const l = structuredClone(lightOf(c, newLight()));
        if (before) {
          const p = before; const jump = (a: number, b: number) => Math.abs(a - b);
          for (const k of ['skyTop', 'skyMid', 'skyLow', 'fire', 'fog', 'haze', 'above', 'below'] as const) for (let i = 0; i < 3; i++) if (jump(l[k][i], p[k][i]) > 0.02) throw new Error(`${weather}: ${k} at ${hour}`);
          for (const k of ['ambient', 'exposure', 'lamps', 'carLights', 'beam', 'sunPower', 'bloom', 'vignette', 'colour', 'clouds', 'fogNear', 'fogFar', 'stars', 'shade', 'airLit'] as const) if (jump(l[k], p[k]) > 0.05) throw new Error(`${weather}: ${k} at ${hour}`);
          if (jump(l.mist, p.mist) > 0.0001) throw new Error(`${weather}: mist at ${hour}`);
          // What burns along the horizon and what the clouds are lit from do not leap with the light: the glow stays where the sun went down, and there is none any more when it goes to where the sun will rise.
          const burning = (a: Light) => a.fire.flatMap((f) => [f * a.fireX, f * a.fireY, f * a.fireZ]), was = burning(p);
          if (burning(l).some((v, i) => jump(v, was[i]) > 0.02)) throw new Error(`${weather}: the fire leaps at ${hour}`);
          if (Math.hypot(l.cloudX - p.cloudX, l.cloudZ - p.cloudZ) > 0.02) throw new Error(`${weather}: the light on the clouds leaps at ${hour}`);
          if (Math.hypot(l.dirX - p.dirX, l.dirY - p.dirY, l.dirZ - p.dirZ) > 0.05 && Math.min(l.sunPower, p.sunPower) > 0.03) throw new Error(`${weather}: direction at ${hour}`);
        }
        before = l;
      }
    }
  });

  it('is darker at night than by day, and has the lamps on', () => {
    const day = light('clear', 'day'), night = light('clear', 'night');
    expect(lum(night.skyLow)).toBeLessThan(lum(day.skyLow) / 10);
    expect(night.ambient * lum(night.above)).toBeLessThan(day.ambient * lum(day.above) / 5);
    expect([day.lamps, day.carLights, night.lamps, night.carLights]).toEqual([0, 0, 1, 1]);
    expect(night.stars).toBeGreaterThan(0.8); expect(day.stars).toBe(0);
  });

  it('cars have their lights on in rain and fog by day, the street lamps stay off', () => {
    for (const w of ['rain', 'storm', 'fog'] as const) { const l = light(w, 'day'); expect(l.carLights).toBeGreaterThan(0.8); expect(l.lamps).toBe(0); }
  });

  it('fog closes in, and the road ahead never disappears closer than a stopping distance on the shortest view', () => {
    for (const time of DAY_TIMES) { const l = light('fog', time); expect(l.fogFar).toBeLessThan(0.5); expect(l.fogFar * 250).toBeGreaterThan(75); }
    expect(light('clear', 'day').fogFar).toBe(1);
  });
});

describe('the colour far land fades to', () => {
  it('is darker than the sky behind it on a clear day, and the sky itself in thick fog', () => {
    const day = light('clear', 'day'), fog = light('fog', 'day');
    expect(lum(day.haze)).toBeLessThan(lum(day.fog) * 0.85); expect(lum(day.haze)).toBeGreaterThan(lum(day.fog) * 0.4);
    for (let k = 0; k < 3; k++) expect(fog.haze[k]).toBeCloseTo(fog.fog[k], 5);
  });
});
