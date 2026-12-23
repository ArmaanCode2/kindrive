// Starts the trial of Phase 4 (tools/bumptrial.ts, marks in temp/bump-trial.md). It needs no server and no browser, and runs
// only when BUMP is set, so `npm run bots` passes it by.
//
//   BUMP=smoke npx vitest run --config vitest.bots.config.ts tools/bumptrial.bots.ts     a few runs: does it work at all
//
// The whole trial in four parts, one processor each, best at the same time:
//   BUMP=rear | BUMP=side | BUMP=cut,corner,brake | BUMP=lean,cost
//
// BUMP: beginnings of case names, comma between (rear3 rear8 rear15 side0.5 side1.5 side3 cut corner lean leanbend brake,
// each with @100 or @200), `cost` for the time of a physics step, `all`.
// LINKS=50/1,100/1,150/3 (one way ms / % lost; all twelve if left out), SEEDS=10, FROM=1 (first seed), ALL=1 (a row for every
// link), TRACE=1 (every step around the hit), CLOCK=10 (page B's clock is so many ms ahead),
// TUNE=accel=0,marginMs=50 (other values than in BUMP, src/game/bumpCars.ts), QUICK=1 (a page tells of its brake pedal at once,
// one more small message each time: the game does not do that yet).
// It fails only if it breaks: missed marks are a result, not an error.
import { beforeAll, describe, expect, it } from 'vitest';
import { BUMP, type BumpTuning } from '../src/game/bumpCars';
import { initPhysics } from '../src/physics/physics';
import { CASES, LINKS, runTrial, stepTimes, type LinkSpec } from './bumptrial';

const WHAT = (process.env.BUMP ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const SMOKE = WHAT.includes('smoke');
const write = (line: string) => process.stdout.write(`${line}\n`);

function tuning(text: string): BumpTuning {
  const t: BumpTuning = { ...BUMP };
  for (const part of text.split(',').filter(Boolean)) {
    const [name, value] = part.split('='), n = Number(value);
    if (!(name in t) || !Number.isFinite(n)) throw new Error(`TUNE: ${part}? There is ${Object.keys(t).join(', ')}`);
    t[name as keyof BumpTuning] = n;
  }
  return t;
}

function links(text: string): readonly LinkSpec[] {
  if (!text) return SMOKE ? LINKS.filter((l) => l.delayMs === 100 && l.loss === 0.01) : LINKS;
  return text.split(',').map((s) => {
    const [ms, percent] = s.split('/').map(Number);
    if (!(ms >= 0) || !(percent >= 0 && percent < 100)) throw new Error(`LINKS: ${s}? Like 100/1`);
    return { delayMs: ms, loss: percent / 100 };
  });
}

describe.skipIf(WHAT.length === 0)('trial of bumping cars', () => {
  beforeAll(async () => {
    await initPhysics();
  });

  it('runs and prints its tables', () => {
    const all = WHAT.includes('all') || SMOKE, cases = CASES.filter((c) => all || WHAT.some((w) => c.name.startsWith(w)));
    const tune = process.env.TUNE ?? '', began = performance.now();
    if (tune) write(`TUNE ${tune}`);
    if (cases.length > 0) {
      const { runs } = runTrial({
        cases, links: links(process.env.LINKS ?? ''), seeds: Number(process.env.SEEDS ?? (SMOKE ? 1 : 10)), from: Number(process.env.FROM ?? 1),
        tuning: tuning(tune), clockMs: Number(process.env.CLOCK ?? 0), quick: process.env.QUICK === '1', all: process.env.ALL === '1', trace: process.env.TRACE === '1', log: write,
      });
      expect(runs.length).toBeGreaterThan(0);
      for (const { r } of runs) for (const v of [...r.off, r.apart, r.jump, r.deepest]) expect(Number.isFinite(v)).toBe(true);
    }
    if (all || WHAT.includes('cost')) stepTimes(write);
    expect(cases.length > 0 || WHAT.includes('cost')).toBe(true);
    write(`\nDone in ${((performance.now() - began) / 1000).toFixed(0)} s`);
  });
});
