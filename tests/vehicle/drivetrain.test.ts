import { describe, expect, it } from 'vitest';
import { CAR_IDS, CARS } from '../../src/vehicle/cars';
import { Drivetrain, torqueCurve } from '../../src/vehicle/drivetrain';

const DT = 1 / 60, R = 0.34, E = CARS.sedan.engine;
/** Runs at a road speed that `v(t)` gives, wheels rolling along. */
function drive(d: Drivetrain, seconds: number, throttle: number | ((t: number) => number), v: (t: number) => number, each?: (t: number) => void): void {
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60;
    d.step(typeof throttle === 'number' ? throttle : throttle(t), false, v(t), v(t) / R, DT);
    each?.(t);
  }
}

describe('engine', () => {
  it('pulls hardest in the middle of its revs, for every car', () => {
    for (const id of CAR_IDS) {
      const e = CARS[id].engine;
      expect(torqueCurve(0.6 * e.redline, e)).toBeCloseTo(1, 2);
      expect(torqueCurve(e.idle, e)).toBeLessThan(0.8);
      expect(torqueCurve(e.redline, e)).toBeLessThan(0.9);
    }
  });

  it('cuts the fuel past the redline and holds the car back when the throttle is let go', () => {
    const d = new Drivetrain(E, R);
    d.manual = true;
    const over = ((E.redline * 1.05) / d.ratio(1)) * ((2 * Math.PI) / 60);
    d.step(1, false, over * R, over, DT);
    expect(d.torque).toBeLessThan(0);
    d.step(0, false, 15, 15 / R, DT);
    expect(d.torque).toBeLessThan(0);
  });

  it('starting off: the clutch slips, so there is pull at a standstill and no revs below idle', () => {
    const d = new Drivetrain(E, R);
    d.step(1, false, 0, 0, DT);
    expect(d.torque).toBeGreaterThan(0.7 * E.torque * E.gears[0]);
    drive(d, 1, 0, () => 0);
    expect(d.rpm).toBeCloseTo(E.idle, 0);
    expect(Math.abs(d.torque)).toBe(0);
  });
});

describe('automatic', () => {
  it('goes up through all gears under full throttle, one at a time, and never past the redline', () => {
    const d = new Drivetrain(E, R);
    const gears: number[] = [];
    drive(d, 40, 1, (t) => Math.min(59, 1.7 * t), () => { if (gears.at(-1) !== d.gear) gears.push(d.gear); expect(d.rpm).toBeLessThanOrEqual(E.redline * 1.03); });
    expect(gears).toEqual([1, 2, 3, 4, 5]); // the sixth is for cruising:
    drive(d, 6, 0.2, () => 40);
    expect(d.gear).toBe(6);
  });

  it('comes down again when the car slows, and does not hunt at any steady speed or throttle', () => {
    const d = new Drivetrain(E, R);
    d.settle(55);
    drive(d, 25, 0, (t) => Math.max(0, 55 - 3 * t));
    expect(d.gear).toBe(1);
    for (const throttle of [0, 0.3, 0.6, 1]) for (let v = 3; v < 58; v += 5) {
      d.settle(v);
      drive(d, 4, throttle, () => v);
      const g = d.gear;
      drive(d, 6, throttle, () => v, () => expect(d.gear).toBe(g));
    }
  });

  it('kicks down for full throttle, and keeps its gear when the throttle is let go for a moment', () => {
    const d = new Drivetrain(E, R);
    d.settle(28);
    drive(d, 6, 0.1, () => 28);
    const cruising = d.gear;
    drive(d, 1.5, 1, () => 28);
    expect(d.gear).toBeLessThan(cruising);
    const pulling = d.gear;
    drive(d, 0.5, 0, () => 28, () => expect(d.gear).toBe(pulling));
  });
});

describe('the right gear at once', () => {
  it('kicks down straight to it, in one change', () => {
    const d = new Drivetrain(E, R);
    d.settle(28); drive(d, 6, 0, () => 28);
    const cruising = d.gear, seen = [cruising];
    drive(d, 1.5, 1, () => 28, () => { if (seen.at(-1) !== d.gear) seen.push(d.gear); });
    expect(cruising - d.gear).toBeGreaterThan(1); expect(seen).toHaveLength(2);
  });
  it('comes down through the gears under hard braking, never past the redline', () => {
    const d = new Drivetrain(E, R); d.settle(55);
    const coasting = new Drivetrain(E, R); coasting.settle(55);
    for (let v = 55; v > 28; v -= 9 / 60) { d.step(0, false, v, v / R, 1 / 60, v, 1); coasting.step(0, false, v, v / R, 1 / 60); expect(d.rpm).toBeLessThan(E.redline); }
    expect(d.gear).toBeLessThan(coasting.gear - 1);
  });
});

describe('by hand', () => {
  it('one press is one gear, taken once; past the ends or into too many revs is refused', () => {
    const d = new Drivetrain(E, R);
    d.manual = true;
    d.settle(12);
    const g = d.gear;
    d.shift(1);
    drive(d, 1, 0.5, () => 12);
    expect(d.gear).toBe(g + 1);
    d.settle(55);
    for (let i = 0; i < 9; i++) { d.shift(1); d.step(0.5, false, 55, 55 / R, DT); }
    expect(d.gear).toBe(E.gears.length);
    for (let i = 0; i < 9; i++) { d.shift(-1); d.step(0.5, false, 55, 55 / R, DT); }
    expect(d.revsAt(d.gear, 55)).toBeLessThanOrEqual(E.redline * 1.02);
    expect(d.gear).toBeGreaterThan(3);
  });

  it('never shifts by itself while driving, sits on the limiter, and is back in first after a stop', () => {
    const d = new Drivetrain(E, R);
    d.manual = true;
    drive(d, 10, 1, (t) => Math.min(17, 4 * t));
    expect(d.gear).toBe(1);
    d.settle(30);
    drive(d, 1, 0, () => 0);
    expect(d.gear).toBe(1);
  });

  it('a shift takes its time without drive', () => {
    const d = new Drivetrain(E, R);
    d.manual = true;
    d.settle(12);
    d.shift(1);
    let without = 0;
    drive(d, 1, 1, () => 12, () => { if (d.torque === 0) without += DT; });
    expect(without).toBeCloseTo(E.shiftTime, 1);
  });

  it('in too low a gear for the speed, up always works', () => {
    const d = new Drivetrain(E, R);
    d.manual = true;
    expect(d.revsAt(2, 36)).toBeGreaterThan(E.redline * 1.02); // first gear at 130 km/h: second is too low as well
    d.shift(1);
    drive(d, 1, 1, () => 36);
    expect(d.gear).toBe(2);
    d.shift(1);
    drive(d, 1, 1, () => 36);
    expect(d.gear).toBe(3);
  });

  it('back in first only when the car is really slow, not when it slides sideways', () => {
    const d = new Drivetrain(E, R);
    d.manual = true;
    d.settle(38);
    const g = d.gear;
    d.step(0, false, 0.3, 0, DT, 38);
    expect(d.gear).toBe(g);
    d.step(0, false, 0.3, 0, DT, 0.5);
    expect(d.gear).toBe(1);
  });
});

describe('after a spin', () => {
  it('the automatic goes straight to the gear that fits when the car is suddenly fast again', () => {
    const d = new Drivetrain(E, R);
    drive(d, 1, 0.5, () => 0);
    expect(d.gear).toBe(1);
    drive(d, 0.1, 0.5, () => 38);
    expect(d.revsAt(d.gear, 38)).toBeLessThan(E.redline);
  });
});
