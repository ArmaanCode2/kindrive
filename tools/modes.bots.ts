// The modes with rules of their own, played by bots against a running room server (npm run bots runs this file beside
// room.bots.ts). PLAY=last8 plays only that one (last2, last3, last8, chase2, chase3, chase8, copilot2, copilot5). LINKS as in room.bots.ts. Not eight unless asked: it takes long.
// LAG=300: in a chase everybody's way to the room takes so many ms (with LINKS=0 the way to each other twice that).
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { runChaseBots } from './chasebots';
import { runCopilotBots } from './copilotbots';
import { runLastBots } from './lastbots';
import { botLinkFaults, weriftPeers } from './rtc';
import { createRealEnv, resolveBuild, type ScenarioEnv } from './scenario';

const BASE_URL = (process.env.KINDRIVE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const LINKS = (process.env.LINKS ?? '1') !== '0', ONLY = process.env.PLAY ?? '', LAG = Number(process.env.LAG ?? 0);
const write = (line: string) => process.stdout.write(`${line}\n`);

beforeAll(async () => { await initPhysics(); });

const MODES: Record<string, (env: ScenarioEnv, build?: string) => Promise<string[]>> = {
  last2: (env, build) => runLastBots(env, build, 2),
  last3: (env, build) => runLastBots(env, build, 3),
  last8: (env, build) => runLastBots(env, build, 8),
  chase2: (env, build) => runChaseBots(env, build, 2, LAG),
  chase3: (env, build) => runChaseBots(env, build, 3, LAG),
  chase8: (env, build) => runChaseBots(env, build, 8, LAG),
  copilot2: (env, build) => runCopilotBots(env, build, 2),
  copilot5: (env, build) => runCopilotBots(env, build, 5),
};
/** Played only when asked for. */
const LONG = new Set(['last8', 'chase8']);

describe('bots play the modes', () => {
  for (const [name, play] of Object.entries(MODES)) it.runIf(ONLY === '' ? !LONG.has(name) : ONLY === name)(name, async () => {
    const build = await resolveBuild(BASE_URL, process.env.KINDRIVE_BUILD, fetch, write);
    console.info = write;
    expect(await play(createRealEnv(BASE_URL, write, LINKS ? (i) => weriftPeers(botLinkFaults(i)) : null), build)).toEqual([]);
  });
});
