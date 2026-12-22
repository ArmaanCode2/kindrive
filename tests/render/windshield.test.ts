import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Windshield, WIPER, WiperClock } from '../../src/render/windshield';

const run = (c: WiperClock, rain: number, seconds: number, each: () => void = () => {}) => { for (let t = 0; t < seconds; t += 1 / 60) { c.update(1 / 60, rain); each(); } };
const sweeps = (c: WiperClock, rain: number, seconds: number) => { let n = 0, before = c.phase; run(c, rain, seconds, () => { if (c.phase < before) n++; before = c.phase; }); return n; };

describe('WiperClock', () => {
  it('rests on a dry day', () => { const c = new WiperClock(); expect(sweeps(c, 0, 30)).toBe(0); expect([c.angle, c.water]).toEqual([0, 0]); });
  it('wipes faster in heavier rain', () => {
    const light = sweeps(new WiperClock(), 0.15, 30), heavy = sweeps(new WiperClock(), 1, 30);
    expect(light).toBeGreaterThan(3); expect(heavy).toBeGreaterThan(light * 1.8);
  });
  it('finishes its sweep, dries the glass and parks after the rain', () => {
    const c = new WiperClock(); run(c, 1, 10.3); run(c, 0, 60);
    expect(c.phase).toBe(1); expect(c.angle).toBeCloseTo(0); expect(c.water).toBe(0);
  });
  it('moves without jumps and stays within its sweep', () => {
    const c = new WiperClock(); let before = c.angle, worst = 0;
    run(c, 0.5, 40, () => { worst = Math.max(worst, Math.abs(c.angle - before)); before = c.angle; if (c.angle < 0 || c.angle > WIPER.sweep + 1e-9) throw new Error(`angle ${c.angle}`); });
    expect(worst).toBeLessThan(0.12);
  });
  it('knows how long ago the blade passed a place', () => {
    const c = new WiperClock(), at = 1.0; let passed = 0, t = 0, before = c.angle, checks = 0, worst = 0;
    run(c, 0.4, 30, () => {
      t += 1 / 60;
      if ((before - at) * (c.angle - at) <= 0) { passed = t; checks++; }
      before = c.angle;
      if (checks > 1) worst = Math.max(worst, Math.abs(c.since(at) - (t - passed)));
    });
    expect(checks).toBeGreaterThan(10); expect(worst).toBeLessThan(0.05);
  });
});

describe('Windshield', () => {
  it('draws no drops in dry weather, and some while it rains', () => {
    const root = new THREE.Group(), w = new Windshield(root), drops = root.children[0], light = new THREE.Color(1, 1, 1);
    w.update(1 / 60, 0, 20, light); expect(drops.visible).toBe(false);
    for (let i = 0; i < 120; i++) w.update(1 / 60, 1, 20, light);
    expect(drops.visible).toBe(true);
  });
  it('the blades stay over the glass', () => {
    const tips = WIPER.pivots.flatMap((x) => [0, 0.5, 1].map((s) => WIPER.parked + s * WIPER.sweep).map((a) => [x - Math.cos(a) * WIPER.outer, WIPER.base + Math.sin(a) * WIPER.outer]));
    for (const [x, y] of tips) { expect(Math.abs(x)).toBeLessThan(0.8); expect(y).toBeGreaterThan(-0.01); expect(y).toBeLessThan(0.754); }
  });
});
