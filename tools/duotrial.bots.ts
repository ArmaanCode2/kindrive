// The trial of Two Drivers (duotrial.ts), over traffic, top speeds and pedals. Only when asked for, a share of the rounds per process:
// TRIAL=duo PART=0 PARTS=4 npm run bots -- tools/duotrial.bots.ts   (no room server needed). RIDES: rounds for each (the marks are for 60).
// LEVELS, KMH, PEDALS, LATE (s; more than one with commas between them), KM, HEARTS: other ones than those of the marks.
// TRIAL=duosmoke: one round of careful and one of full gas with everything that happens in it. RIDE: which road.
// TRIAL=duosum FILE=<file, or more with commas>: the lines of all parts together, against the marks (temp/two-modes-marks.md, section 3).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, it } from 'vitest';
import { HEARTS } from '../src/game/copilot';
import { initPhysics } from '../src/physics/physics';
import type { TrafficLevel } from '../src/traffic/conveyor';
import { addUp, lineOf, ride, seedOf, type Feet, type Round, type Setting } from './duotrial';

beforeAll(async () => { await initPhysics(); });
const env = (name: string, usual: string): string => process.env[name] ?? usual;
const PART = Number(env('PART', '0')), PARTS = Number(env('PARTS', '1')), RIDES = Number(env('RIDES', '60')), KM = Number(env('KM', '5')), LIVES = Number(env('HEARTS', String(HEARTS)));
const LEVELS = env('LEVELS', 'light,normal,busy,packed').split(',') as TrafficLevel[], KMH = env('KMH', '130,160,200,239').split(',').map(Number), PEDALS = env('PEDALS', 'careful,hasty,full').split(',') as Feet[], LATE = env('LATE', '0.2').split(',').map(Number);
/** What was written leaves this process only when it has a moment. */
const breathe = (): Promise<void> => new Promise((go) => { setTimeout(go, 0); });

describe('Two Drivers', () => {
  for (const level of LEVELS) it.runIf(process.env.TRIAL === 'duo')(`how far a team gets, ${level}`, async () => {
    const began = performance.now(); let n = 0;
    for (const late of LATE) for (const kmh of KMH) for (const feet of PEDALS) {
      const set: Setting = { level, kmh, feet, late, km: KM, hearts: LIVES }, rounds = new Map<number, Round>();
      for (let i = PART; i < RIDES; i += PARTS) { rounds.set(i, ride(seedOf(i), set)); n++; }
      if (rounds.size > 0) process.stdout.write(`${lineOf(set, rounds)}\n`);
      await breathe();
    }
    process.stdout.write(`TOOK ${level}, part ${PART} of ${PARTS}: ${n} rounds in ${((performance.now() - began) / 1000).toFixed(0)} s\n`);
  });
  it.runIf(process.env.TRIAL === 'duosmoke')('two people in one car', async () => {
    const index = Number(env('RIDE', '0'));
    for (const feet of ['careful', 'full'] as const) {
      const set: Setting = { level: 'normal', kmh: 200, feet, late: LATE[0], km: KM, hearts: LIVES }, began = performance.now();
      const round = ride(seedOf(index), set, (line) => { process.stdout.write(`SMOKE ${feet} | ${line}\n`); });
      process.stdout.write(`${lineOf(set, new Map([[index, round]]))}\nTOOK ${((performance.now() - began) / 1000).toFixed(1)} s\n`);
      await breathe();
    }
  });
  it.runIf(process.env.TRIAL === 'duosum')('all parts together', () => {
    process.stdout.write(`${addUp(env('FILE', '').split(',').filter(Boolean).flatMap((file) => readFileSync(file, 'utf8').split('\n')))}\n`);
  });
});
