import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { carsInRange, LANES, type TrafficCar } from '../../src/traffic/conveyor';
import { ROAD } from '../../src/world/road';
it('probe', () => {
  const rows = LANES.slice(0, 3).map(() => ({ all: 0, moving: 0, away: 0, blink: 0, heavy: 0 })), out: TrafficCar[] = []; let changes = 0, secs = 0; const last = new Map<number, number>();
  for (const seed of [29, 5, 77, 8, 1234, 99, 4242, 17]) { last.clear(); for (let t = 60; t < 240; t += 0.5) { secs += 0.5; const n = carsInRange(seed, t, 40 * t - 50, 40 * t + 250, out);
    for (let i = 0; i < n; i++) { const c = out[i], r = rows[c.laneIndex]; if (!r) continue; const o = Math.abs(c.offset - LANES[c.laneIndex].offset) / ROAD.laneWidth; r.all++; if (c.model > 3) r.heavy++; if (o > 0.8) r.away++; else if (o > 0.2) r.moving++; if (c.blink) r.blink++;
      const now = o > 0.5 ? 1 : 0; if (last.has(c.id) && last.get(c.id) !== now) changes++; last.set(c.id, now); } } }
  writeFileSync('temp/tools/out/lanes.txt', rows.map((r, i) => `lane ${i}: cars in view ${(r.all / (secs * 2)).toFixed(1)}, moving ${(100 * r.moving / r.all).toFixed(1)}%, away ${(100 * r.away / r.all).toFixed(1)}%, blinking ${(100 * r.blink / r.all).toFixed(1)}%`).join('\n') + `\nchanges a minute within 300 m: ${(changes / secs * 60).toFixed(1)}\n`);
});
