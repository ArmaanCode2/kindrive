// The trial of the police chase (chasetrial.ts), over police cars, clocks, traffic and how well both sides drive. Only when asked for, a
// share of it per process:
// TRIAL=chase PART=0 PARTS=4 npm run bots -- tools/chasetrial.bots.ts   (no room server needed). RIDES: chases for each. ONLY: parts of the names, with ; between them.
import { beforeAll, describe, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import type { TrafficLevel } from '../src/traffic/conveyor';
import { chase, closing, type Game, type Rules, type Skills } from './chasetrial';

beforeAll(async () => { await initPhysics(); });
const wanted = (process.env.ONLY ?? '').split(';');
const PART = Number(process.env.PART ?? 0), PARTS = Number(process.env.PARTS ?? 1), RIDES = Number(process.env.RIDES ?? 12);
const DRIVERS = (process.env.DRIVERS ?? '2,3,5,8').split(',').map(Number), LEVELS = (process.env.LEVELS ?? 'normal,packed').split(',') as TrafficLevel[];

const NEW: Rules = { top: 1.1, power: 1.2, catchMs: 8000, crash: 'back', backS: 3.5 };
/** Before 2026-12-25, and what could come after it. */
const RULES: [string, Rules][] = ([
  ['before', { top: 1.05, power: 1.05, catchMs: 8000, crash: 'joins', backS: 4.5 }],
  ['same car, crash back', { ...NEW, top: 1.05, power: 1.05 }],
  ['10 % top 20 % power', NEW],
  ['12 % top 30 % power', { ...NEW, top: 1.12, power: 1.3 }],
  ['15 % top 40 % power', { ...NEW, top: 1.15, power: 1.4 }],
  ['12 % top 30 % power, 6 s', { ...NEW, top: 1.12, power: 1.3, catchMs: 6000 }],
  ['12 % top 30 % power, slip', { ...NEW, top: 1.12, power: 1.3, slip: true }],
] as [string, Rules][]).filter(([name]) => wanted.some((w) => name.includes(w)));
const SKILLS: [string, Skills][] = [['alike', { runners: 0.6, police: 0.6 }], ['good runners', { runners: 0.95, police: 0.4 }], ['good police', { runners: 0.4, police: 0.95 }]];

const middle = (list: number[]): string => { const l = list.filter((x) => x === x).sort((a, b) => a - b); return l.length ? `${l[l.length >> 1].toFixed(0)} (${l.length} of ${list.length})` : `- (0 of ${list.length})`; };

describe('police chase', () => {
  it.runIf(process.env.TRIAL === 'chase')('how long a gap of 300 m lasts', () => {
    for (const [name, rules] of RULES) for (const level of ['calm', ...LEVELS] as TrafficLevel[]) {
      const all: number[] = [];
      for (let i = 0; i < RIDES; i++) if (i % PARTS === PART) all.push(closing(500 + 17 * i, rules, 0.7, level));
      process.stdout.write(`CLOSING ${name} | ${level} | seconds ${middle(all)} | ${all.map((x) => x.toFixed(0)).join(' ')}\n`);
    }
  });
  it.runIf(process.env.TRIAL === 'chase')('how chases end', () => {
    for (const [name, rules] of RULES) for (const level of LEVELS) for (const drivers of DRIVERS) for (const [who, skills] of SKILLS) {
      const games: Game[] = [], sum = (of: keyof Game): number => games.reduce((s, g) => s + g[of], 0);
      for (let i = 0; i < RIDES; i++) if (i % PARTS === PART) games.push(chase(1000 + 13 * i, drivers, rules, skills, level));
      process.stdout.write(`TRIAL ${name} | ${level} | ${drivers} drivers | ${who} | chases ${games.length} | won by runners ${sum('won')} | runners ${sum('runners')} | away ${sum('away')} | caught ${sum('caught')} | crashed ${sum('crashed')} | police crashed ${sum('policeCrashed')} | seconds ${sum('seconds').toFixed(0)} | clocks ${sum('clocks')} | slipped ${sum('slipped')} | first ${games.map((g) => g.first.toFixed(0)).join(' ')}\n`);
    }
  });
});
