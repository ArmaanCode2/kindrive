// Multi-bot room scenario against a running room server (Phase 2, 3 and 4 exit checks). Not part of `npm test`.
//
//   npm run server:dev            (in another terminal: wrangler dev on 127.0.0.1:8787)
//   npm run bots                  (or: npx vitest run --config vitest.bots.config.ts tools/room.bots.ts)
//
// Environment: KINDRIVE_URL (default http://127.0.0.1:8787), BOTS (default 7; the Phase 3 script needs
// exactly 7, plus a mid-run joiner), SECONDS (default 60; raised to what the scripted events need),
// PHASE3 (default 1; 0 runs the Phase 2 script only, with 3 or more bots), PHASE4 (default 1: the
// crash, claim and results steps after the Phase 3 checks; 0 leaves them out), KINDRIVE_BUILD (the
// hello build; unset and a non-local URL: the deployment's /build-id.txt, else 'dev'). See tools/scenario.ts.
// Output goes to stdout directly: vitest hides console.log of passing tests.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { createRealEnv, resolveBuild, runScenario } from './scenario';

const BASE_URL = (process.env.KINDRIVE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const BOTS = Number(process.env.BOTS ?? 7);
const SECONDS = Number(process.env.SECONDS ?? 60);
const PHASE3 = (process.env.PHASE3 ?? '1') !== '0';
const PHASE4 = (process.env.PHASE4 ?? '1') !== '0';

const write = (line: string) => process.stdout.write(`${line}\n`);

beforeAll(async () => {
  await initPhysics();
});

describe('room bots', () => {
  it(`${BOTS} bots in one room against ${BASE_URL}${PHASE3 ? PHASE4 ? '' : ' (no Phase 4 steps)' : ' (Phase 2 script)'}`, async () => {
    if (!Number.isFinite(SECONDS) || SECONDS <= 0) throw new Error(`SECONDS must be a positive number, got ${process.env.SECONDS}`);
    const build = await resolveBuild(BASE_URL, process.env.KINDRIVE_BUILD, fetch, write);
    const env = createRealEnv(BASE_URL, write);
    const result = await runScenario(env, { bots: BOTS, seconds: SECONDS, build, phase3: PHASE3, phase4: PHASE4 });
    write('');
    write(result.report);
    write('');
    expect(result.failures).toEqual([]);
  });
});
