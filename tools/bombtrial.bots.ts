// Starts the trial of Pass the Bomb (bombtrial.ts), only when asked for. It needs no room server and no browser.
//
//   TRIAL=bombsmoke npm run bots -- tools/bombtrial.bots.ts                  one round of three players as a list of events, and how fast this machine is. SEED, DRIVERS, LEVELS, ONLY, WHO (the first of each) pick another round.
//   TRIAL=bomb PART=0 PARTS=4 npm run bots -- tools/bombtrial.bots.ts        a share of the trial, one process each; one BOMB line per cell as soon as it is done. With PARTS=1 (left out) the tables come at the end.
//   TRIAL=bombsum FILE=all.txt npm run bots -- tools/bombtrial.bots.ts       the tables and the marks, from a file with the BOMB lines of all parts (each part once: a line that is there twice counts twice).
//
// RIDES: rounds for each cell, all parts together (60, as the marks say). DRIVERS=2,3,4,8. LEVELS=normal,packed. WHO: alike, good bomb cars, good runners (with an arm: always alike).
// ONLY: parts of the arms' names (or =whole ones), with ; between them: plain, behind, crash (player 0 alone), all behind, all crash (everybody). ALL=1: only the last two.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import type { TrafficLevel } from '../src/traffic/conveyor';
import { addUp, lineOf, newCell, report, round, type Arm, type Skills } from './bombtrial';

const TRIAL = process.env.TRIAL ?? '', wanted = (process.env.ONLY ?? '').split(';');
const PART = Number(process.env.PART ?? 0), PARTS = Number(process.env.PARTS ?? 1), RIDES = Number(process.env.RIDES ?? 60);
const DRIVERS = (process.env.DRIVERS ?? (TRIAL === 'bombsmoke' ? '3' : '2,3,4,8')).split(',').map(Number), LEVELS = (process.env.LEVELS ?? 'normal,packed').split(',') as TrafficLevel[];
/** No test may take longer, ms: the biggest cell on a slow machine. */
const LONG = 6 * 3_600_000;

const ARMS = ([
  { name: 'plain', does: null, all: false },
  { name: 'behind', does: 'behind', all: false },
  { name: 'crash', does: 'crash', all: false },
  { name: 'all behind', does: 'behind', all: true },
  { name: 'all crash', does: 'crash', all: true },
] as Arm[]).filter(({ name, all }) => (process.env.ALL !== '1' || all) && wanted.some((w) => (w.startsWith('=') ? name === w.slice(1) : name.includes(w))));
const SKILLS = ([['alike', { bomb: 0.6, others: 0.6 }], ['good bomb cars', { bomb: 0.95, others: 0.4 }], ['good runners', { bomb: 0.4, others: 0.95 }]] as [string, Skills][]).filter(([who]) => (process.env.WHO ?? who).includes(who));
const write = (text: string): void => { process.stdout.write(`${text}\n`); };
/** Lets vitest hear from us between two rounds: a process that says nothing for a minute counts as broken. */
const breathe = (): Promise<void> => new Promise((done) => { setImmediate(done); });

describe('Pass the Bomb', () => {
  beforeAll(async () => { if (TRIAL === 'bomb' || TRIAL === 'bombsmoke') await initPhysics(); });

  it.runIf(TRIAL === 'bombsmoke')('one round, blow by blow', () => {
    const arm = ARMS[0], [who, skills] = SKILLS[0], cell = newCell(arm.name, LEVELS[0], DRIVERS[0], who), began = performance.now();
    round(Number(process.env.SEED ?? 1000), cell, arm, skills, LEVELS[0], (line) => write(`EVENT ${line}`));
    const took = (performance.now() - began) / 1000, road = cell.seconds[0];
    write(`EVENT ${road.toFixed(0)} s on the road took ${took.toFixed(1)} s: ${((took * 60) / road).toFixed(2)} s for a minute of the round`);
    write(lineOf(cell).replace('BOMB', 'SMOKE'));
  }, LONG);

  const lines: string[] = [];
  for (const arm of ARMS) for (const [who, skills] of arm.does === null ? SKILLS : SKILLS.filter(([name]) => name === 'alike')) for (const level of LEVELS) for (const drivers of DRIVERS) {
    it.runIf(TRIAL === 'bomb')(`${arm.name}, ${who}, ${level}, ${drivers} players`, async () => {
      const cell = newCell(arm.name, level, drivers, who);
      for (let i = 0; i < RIDES; i++) if (i % PARTS === PART) { round(1000 + 13 * i, cell, arm, skills, level); await breathe(); }
      lines.push(lineOf(cell)); write(lines[lines.length - 1]);
    }, LONG);
  }
  it.runIf(TRIAL === 'bomb' && PARTS === 1)('the tables', () => { write(report(addUp(lines))); });

  it.runIf(TRIAL === 'bombsum')('the tables of all parts', () => { write(report(addUp(readFileSync(process.env.FILE ?? '', 'utf8').split(/\r?\n/)))); });
});
