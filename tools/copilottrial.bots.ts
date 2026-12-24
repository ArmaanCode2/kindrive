// The trial of Co-pilot (copilottrial.ts), over speeds, traffic and how late the orders come. Only when asked for, a share of it per process:
// TRIAL=copilot PART=0 PARTS=4 npm run bots -- tools/copilottrial.bots.ts   (no room server needed). RIDES: rounds for each.
import { beforeAll, describe, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { ride, type Ride, wordAt, WORDS } from './copilottrial';

beforeAll(async () => { await initPhysics(); });
const PART = Number(process.env.PART ?? 0), PARTS = Number(process.env.PARTS ?? 1), RIDES = Number(process.env.RIDES ?? 8);
const TRAFFIC: [string, number | null][] = [['very light', 0.88], ['light', 0.78], ['as in a race', null]];

describe('Co-pilot', () => {
  it.runIf(process.env.TRIAL === 'copilot' && PART === 0)('what the words do', () => {
    const rows = [100, 130, 160].flatMap((kmh) => (['swift', 'fortuner', 'brz'] as const).map((car) => `words at ${kmh} km/h, ${car}: ${WORDS.map((w) => `${w} gives ${wordAt(w, kmh / 3.6, car).toFixed(2)}`).join(', ')}`));
    process.stdout.write(`${rows.join('\n')}\n`);
  });
  it.runIf(process.env.TRIAL === 'copilot')('how far a blind driver gets', () => {
    let n = 0; const rows: string[] = [];
    for (const kmh of [100, 130, 160]) for (const [name, skip] of TRAFFIC) for (const late of [0.5, 1, 1.5]) for (const ahead of [0, 0.6, 1]) {
      if (n++ % PARTS !== PART) continue;
      const rides: Ride[] = Array.from({ length: RIDES }, (_, i) => ride(101 + i * 7, { late, top: kmh / 3.6, ahead }, skip)), done = rides.filter((r) => r.finished);
      rows.push(`${kmh} km/h | ${name} | ${late} s late | thinks ahead ${ahead} | at the gate ${done.length} of ${RIDES} | hits ${(rides.reduce((s, r) => s + r.hits, 0) / RIDES).toFixed(1)} | ${done.length ? `${(done.reduce((s, r) => s + r.seconds, 0) / done.length).toFixed(0)} s` : '-'} | km ${(rides.reduce((s, r) => s + r.km, 0) / RIDES).toFixed(1)}`);
    }
    process.stdout.write(`${rows.join('\n')}\n`);
  });
});
