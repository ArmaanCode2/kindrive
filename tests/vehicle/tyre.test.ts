import { describe, expect, it } from 'vitest';
import { frictionAt, gripCurve, SLIDE_GRIP, Wheel } from '../../src/vehicle/tyre';

const DT = 1 / 60, R = 0.34;
function wheel(over: Partial<Wheel> = {}): Wheel {
  return Object.assign(new Wheel(R), { load: 3000, friction: 1, mass: 300 }, over);
}

describe('grip curve', () => {
  it('rises to its peak at the best slip and falls to what a sliding tyre keeps', () => {
    expect(gripCurve(0)).toBe(0);
    expect(gripCurve(1)).toBeCloseTo(1, 9);
    for (let s = 0; s < 1; s += 0.05) expect(gripCurve(s + 0.05)).toBeGreaterThan(gripCurve(s));
    for (let s = 1; s < 20; s += 0.5) expect(gripCurve(s + 0.5)).toBeLessThan(gripCurve(s));
    expect(gripCurve(1000)).toBeCloseTo(SLIDE_GRIP, 2);
    expect(gripCurve(1 + 1e-7) - gripCurve(1 - 1e-7)).toBeCloseTo(0, 6); // no step at the peak
  });
  it('a loaded tyre carries more in all, but less per newton', () => {
    expect(frictionAt(6000, 3000, 1, 0.1)).toBeLessThan(frictionAt(3000, 3000, 1, 0.1));
    expect(6000 * frictionAt(6000, 3000, 1, 0.1)).toBeGreaterThan(3000 * frictionAt(3000, 3000, 1, 0.1));
  });
});

describe('a wheel on the road', () => {
  it('rolling freely gives no force and keeps its speed', () => {
    const w = wheel({ vx: 30 });
    w.roll(30);
    for (let i = 0; i < 60; i++) w.solve(DT);
    expect(Math.abs(w.fx)).toBeLessThan(1);
    expect(w.omega * R).toBeCloseTo(30, 3);
  });

  it('sliding to the left pushes to the right, most at the best slip angle', () => {
    const at = (tan: number) => { const w = wheel({ vx: 30, vy: 30 * tan }); w.roll(30); w.solve(DT); return w.fy; };
    expect(at(0.02)).toBeLessThan(0);
    expect(at(-0.02)).toBeCloseTo(-at(0.02), 6);
    expect(Math.abs(at(0.12))).toBeCloseTo(3000, -1);
    expect(Math.abs(at(0.6))).toBeLessThan(0.9 * Math.abs(at(0.12)));
  });

  it('braking and cornering share one grip: together never more than friction x load', () => {
    for (const vy of [0, 2, 5]) for (const brake of [0, 500, 5000]) {
      const w = wheel({ vx: 30, vy, brake });
      w.roll(30);
      for (let i = 0; i < 30; i++) { w.solve(DT); expect(Math.hypot(w.fx, w.fy)).toBeLessThanOrEqual(3000.001); }
    }
    const free = wheel({ vx: 30, vy: 2 }), braked = wheel({ vx: 30, vy: 2, brake: 5000 });
    for (const w of [free, braked]) { w.roll(30); for (let i = 0; i < 30; i++) w.solve(DT); }
    expect(Math.abs(braked.fy)).toBeLessThan(0.6 * Math.abs(free.fy));
  });

  it('a steady brake reaches a steady wheel speed at once, without ringing (stiff tyre, light wheel, 60 steps a second)', () => {
    for (const vx of [4, 15, 60]) for (const torque of [300, 900]) {
      const w = wheel({ vx, brake: torque });
      w.roll(vx);
      const seen: number[] = [];
      for (let i = 0; i < 40; i++) { w.solve(DT); seen.push(w.omega); }
      for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1] + 1e-3);
      expect(Math.abs(seen[39] - seen[20])).toBeLessThan(0.02);
      expect(w.fx).toBeCloseTo(-torque / R, -1);
    }
  });

  it('too much brake locks the wheel: it stops turning and grips less; with ABS it keeps turning and grips fully', () => {
    const plain = wheel({ vx: 30, brake: 3000 }), abs = wheel({ vx: 30, brake: 3000, abs: true });
    for (const w of [plain, abs]) { w.roll(30); for (let i = 0; i < 60; i++) w.solve(DT); }
    expect(plain.omega).toBe(0);
    expect(plain.fx).toBeCloseTo(-3000 * gripCurve(10), -1);
    expect(abs.omega * R).toBeGreaterThan(25);
    expect(abs.fx).toBeCloseTo(-3000, -1);
  });

  it('too much engine spins the wheel; traction control holds it at the best slip', () => {
    const plain = wheel({ vx: 10, drive: 2500 }), tc = wheel({ vx: 10, drive: 2500, traction: true });
    for (const w of [plain, tc]) { w.roll(10); for (let i = 0; i < 30; i++) w.solve(DT); }
    expect(plain.omega * R).toBeGreaterThan(30);
    expect(tc.omega * R).toBeLessThan(11.5);
    expect(tc.fx).toBeGreaterThan(plain.fx);
  });

  it('at a standstill it holds against gravity, along and across, up to its friction', () => {
    const w = wheel({ brake: 5000, gx: -0.8, gy: 0.5 });
    w.solve(DT);
    expect(w.fx).toBeCloseTo(300 * 0.8, 6);
    expect(w.fy).toBeCloseTo(-300 * 0.5, 6);
    Object.assign(w, { gx: -20 });
    w.solve(DT);
    expect(Math.hypot(w.fx, w.fy)).toBeCloseTo(3000, 3);
  });

  it('never pushes a slow slide past a stop within one step', () => {
    for (const vy of [0.01, 0.1, 0.5, 1, 2, 3]) {
      const w = wheel({ vy });
      w.solve(DT);
      expect(w.fy).toBeLessThanOrEqual(0);
      expect(vy + (w.fy / 300) * DT).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('in the air: no force, and the engine and the brake still turn or stop it', () => {
    const w = wheel({ load: 0, drive: 100 });
    for (let i = 0; i < 10; i++) w.solve(DT);
    expect([w.fx, w.fy].every((f) => Math.abs(f) === 0)).toBe(true);
    expect(w.omega).toBeGreaterThan(5);
    Object.assign(w, { drive: 0, brake: 2000 });
    w.solve(DT);
    expect(w.omega).toBe(0);
  });

  it('stays finite for any input it can meet', () => {
    for (let i = 0; i < 4000; i++) {
      const r = (k: number) => Math.sin(i * 12.9898 + k * 78.233) * 1.3;
      const w = wheel({ vx: 90 * r(1), vy: 60 * r(2), load: Math.max(0, 9000 * r(3)), drive: 6000 * r(4), brake: Math.max(0, 20_000 * r(5)), mass: Math.max(0, 400 * r(6)), abs: i % 2 === 0, traction: i % 3 === 0 });
      w.omega = 400 * r(7);
      w.solve(DT);
      expect([w.omega, w.fx, w.fy, w.spin].every(Number.isFinite)).toBe(true);
    }
  });

  it('a rolling tyre grips by its slip alone, however easily a push there turns the car', () => {
    for (const vx of [5, 8, 12, 30]) for (const angle of [0.02, 0.05, 0.1]) {
      const force = (give: number) => {
        const w = new Wheel(0.34);
        w.load = 3000; w.mass = 300; w.vx = vx; w.vy = vx * Math.tan(angle); w.giveX = w.giveY = give;
        w.roll(vx);
        w.solve(1 / 60);
        return w.fy;
      };
      expect(force(0.4)).toBeCloseTo(force(1), 6);
    }
  });
});
