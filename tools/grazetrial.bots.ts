// Starts the trial of the hits in Pass the Bomb (tools/grazetrial.ts, marks in temp/two-modes-marks.md, section 2). No server, no browser, and only when asked for:
//
//   TRIAL=grazesmoke npm run bots -- tools/grazetrial.bots.ts                              a few runs: does it work at all, and how long does a drive take
//   TRIAL=graze PART=0 PARTS=4 npm run bots -- tools/grazetrial.bots.ts > graze0.txt       a quarter of it (a line for each run: into a file)
//   TRIAL=grazesum FILE=graze0.txt,graze1.txt,graze2.txt,graze3.txt npm run bots -- tools/grazetrial.bots.ts      all parts together, with the marks
//
// SEEDS=10, FROM=1 (first seed), CASES=rear,side1@200 (beginnings of names: rear1.2 rear2 rear3 rear5 rear8 rear15 side0.5 side1 side1.5 side3 cut corner
// lean pass stop, each with @100 or @200), LINKS=50/1,150/3 (one way ms / % lost; all twelve if left out), CLOCK=10 (page B's clock is so many ms ahead),
// PLACES=5,1 (how often a second a page's places go to the room; `1+hit`: and the newest one ahead of every report), TRACE=1 (every step around the hit, and what the room heard).
// It fails only if it breaks: missed marks are a result, not an error.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { LINKS, type LinkSpec } from './bumptrial';
import { GRAZES, lineOf, runGraze, runOf, summary, type GrazeRun, type Often } from './grazetrial';

const TRIAL = process.env.TRIAL ?? '';
const write = (line: string): void => { process.stdout.write(`${line}\n`); };

function links(text: string): readonly LinkSpec[] {
  if (!text) return LINKS;
  return text.split(',').map((s) => {
    const [ms, percent] = s.split('/').map(Number);
    if (!(ms >= 0) || !(percent >= 0 && percent < 100)) throw new Error(`LINKS: ${s}? Like 100/1`);
    return { delayMs: ms, loss: percent / 100 };
  });
}

function often(text: string): Often[] {
  return text.split(',').map((name) => {
    const [n, more] = name.split('+'), perSecond = Number(n);
    if (!(perSecond > 0 && perSecond <= 20) || (more !== undefined && more !== 'hit')) throw new Error(`PLACES: ${name}? Like 5 or 1+hit`);
    return { name, perSecond, hit: more === 'hit' };
  });
}

/** A whole number from the environment. */
function whole(name: string, or: number): number {
  const n = Number(process.env[name] ?? or);
  if (!Number.isInteger(n)) throw new Error(`${name}: ${process.env[name]}?`);
  return n;
}

describe('hits in Pass the Bomb', () => {
  beforeAll(async () => { await initPhysics(); });

  it.runIf(TRIAL === 'graze')('room and truth', () => {
    const began = performance.now(), wanted = (process.env.CASES ?? '').split(',').filter(Boolean), cases = GRAZES.filter((c) => wanted.length === 0 || wanted.some((w) => c.name.startsWith(w)));
    const part = whole('PART', 0), parts = whole('PARTS', 1);
    expect(cases.length).toBeGreaterThan(0);
    expect(part >= 0 && part < parts).toBe(true);
    const runs = runGraze({
      cases, links: links(process.env.LINKS ?? ''), seeds: whole('SEEDS', 10), from: whole('FROM', 1), clockMs: whole('CLOCK', 10), places: often(process.env.PLACES ?? '5,1'),
      part, parts, trace: process.env.TRACE === '1', log: write,
    });
    summary(runs, write);
    write(`\nPart ${part} of ${parts}: ${runs.length} runs in ${((performance.now() - began) / 1000).toFixed(0)} s`);
  });

  it.runIf(TRIAL === 'grazesmoke')('a few runs', () => {
    const names = ['rear1.2@100', 'rear5@200', 'side1@100', 'side3@200', 'cut@100', 'corner@100', 'lean@100', 'pass@200', 'stop@100', 'stop@200'];
    const runs = runGraze({
      cases: GRAZES.filter((c) => names.includes(c.name)), links: [{ delayMs: 50, loss: 0.01 }], seeds: 1, from: 1, clockMs: 10, places: often('5,1,1+hit'), part: 0, parts: 1, trace: false, log: write,
    });
    summary(runs, write);
    expect(runs).toHaveLength(names.length * 3 * 2);
    for (const r of runs) {
      expect(runOf(lineOf(r))).toEqual(r);
      expect(Number.isFinite(r.room)).toBe(true);
      // (It brakes just in time: where it starts is worked out for that.)
      if (r.case.startsWith('stop')) expect(r).toMatchObject({ push: Number.NaN });
      if (r.case.startsWith('stop')) expect(r.room).toBeLessThan(0.7);
    }
    // A hit with 5 m/s is one everywhere.
    for (const r of runs) if (r.case.startsWith('rear5')) expect(r.push).toBeGreaterThan(1);
  });

  it.runIf(TRIAL === 'grazesum')('all parts together', () => {
    const files = (process.env.FILE ?? '').split(',').filter(Boolean), runs: GrazeRun[] = [];
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const before = runs.length, text = readFileSync(file, 'utf8');
      for (const line of text.split('\n')) { const r = runOf(line); if (r) runs.push(r); }
      write(`${file}: ${runs.length - before} runs`);
      // (The part says at its end how many it did: none may be missing.)
      expect(runs.length - before).toBe(Number(/Part \d+ of \d+: (\d+) runs/.exec(text)?.[1]));
    }
    summary(runs, write);
  });
});
