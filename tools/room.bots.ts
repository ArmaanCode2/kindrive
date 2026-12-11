// Multi-bot room scenario against a running room server (Phase 2 exit checks). Not part of `npm test`.
//
//   npm run server:dev            (in another terminal: wrangler dev on 127.0.0.1:8787)
//   npm run bots                  (or: npx vitest run --config vitest.bots.config.ts tools/room.bots.ts)
//
// Environment: KINDRIVE_URL (default http://127.0.0.1:8787), BOTS (default 7, at least 3),
// SECONDS (default 60; raised to what the scripted events need), KINDRIVE_BUILD (the hello build;
// unset and a non-local URL: the deployment's /build-id.txt, else 'dev'). See tools/scenario.ts.
// Output goes to stdout directly: vitest hides console.log of passing tests.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { createRealEnv, resolveBuild, runScenario } from './scenario';

const BASE_URL = (process.env.KINDRIVE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const BOTS = Number(process.env.BOTS ?? 7);
const SECONDS = Number(process.env.SECONDS ?? 60);

const write = (line: string) => process.stdout.write(`${line}\n`);

beforeAll(async () => {
  await initPhysics();
});

describe('room bots', () => {
  it(`${BOTS} bots in one room against ${BASE_URL}`, async () => {
    if (!Number.isFinite(SECONDS) || SECONDS <= 0) throw new Error(`SECONDS must be a positive number, got ${process.env.SECONDS}`);
    const build = await resolveBuild(BASE_URL, process.env.KINDRIVE_BUILD, fetch, write);
    const env = createRealEnv(BASE_URL, write);
    const result = await runScenario(env, { bots: BOTS, seconds: SECONDS, build });
    write('');
    write(result.report);
    write('');
    expect(result.failures).toEqual([]);
  });
});
