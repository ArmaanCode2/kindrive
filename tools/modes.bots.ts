// The modes with rules of their own, played by bots against a running room server (npm run bots runs this file beside
// room.bots.ts). MODE=last plays only that one. LINKS as in room.bots.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { runLastBots } from './lastbots';
import { botLinkFaults, weriftPeers } from './rtc';
import { createRealEnv, resolveBuild, type ScenarioEnv } from './scenario';

const BASE_URL = (process.env.KINDRIVE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const LINKS = (process.env.LINKS ?? '1') !== '0', ONLY = process.env.MODE ?? '';
const write = (line: string) => process.stdout.write(`${line}\n`);

beforeAll(async () => { await initPhysics(); });

const MODES: Record<string, (env: ScenarioEnv, build?: string) => Promise<string[]>> = { last: runLastBots };

describe('bots play the modes', () => {
  for (const [name, play] of Object.entries(MODES)) it.runIf(ONLY === '' || ONLY === name)(name, async () => {
    const build = await resolveBuild(BASE_URL, process.env.KINDRIVE_BUILD, fetch, write);
    console.info = write;
    expect(await play(createRealEnv(BASE_URL, write, LINKS ? (i) => weriftPeers(botLinkFaults(i)) : null), build)).toEqual([]);
  });
});
