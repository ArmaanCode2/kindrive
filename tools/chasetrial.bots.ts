// The trial of the police chase (chasetrial.ts): how often runners get away with and without the extras. Only when asked for, a share of it per process:
// TRIAL=chase PART=0 PARTS=4 npm run bots -- tools/chasetrial.bots.ts   (no room server needed). RIDES: chases for each.
import { beforeAll, describe, it } from 'vitest';
import { BOOST } from '../src/game/boost';
import { SPIKES } from '../src/game/spikes';
import { initPhysics } from '../src/physics/physics';
import { chase, type Extras, type Game } from './chasetrial';

beforeAll(async () => { await initPhysics(); });
const PART = Number(process.env.PART ?? 0), PARTS = Number(process.env.PARTS ?? 1), RIDES = Number(process.env.RIDES ?? 24);
const BOTH: Extras = { boost: true, spikes: true };
/** Name, what is switched on, and other numbers for the boost and the spikes than those of the game. */
const BOOSTS: Extras = { boost: true, spikes: false }, STRIPS: Extras = { boost: false, spikes: true }, STRONG = { pass: 0.34, power: 1.8, top: 1.2, seconds: 4 }, MILD = { first: 45_000, flat: 4000, grip: 0.75, top: 42 };
const WITH: [string, Extras, object, object][] = [
  ['nothing', { boost: false, spikes: false }, {}, {}], ['as in the game', BOTH, {}, {}],
  ['boost alone', BOOSTS, {}, {}], ['strong boost alone', BOOSTS, { ...STRONG, pass: 0.5, seconds: 5 }, {}],
  ['strips that do nothing', STRIPS, {}, { grip: 1, top: 200 }], ['first strip after a minute, alone', STRIPS, {}, { first: 60_000 }],
  ['E', BOTH, STRONG, MILD], ['F', BOTH, STRONG, { ...MILD, every: 90_000, lies: 20_000 }],
];

describe('police chase', () => {
  it.runIf(process.env.TRIAL === 'chase')('how often runners get away', () => {
    for (const drivers of [2, 3, 5]) for (const [name, extras, boost, spikes] of WITH) {
      const kept = [{ ...BOOST }, { ...SPIKES }]; Object.assign(BOOST, boost); Object.assign(SPIKES, spikes);
      const games: Game[] = [], sum = (of: keyof Game): number => games.reduce((s, g) => s + g[of], 0);
      for (let i = 0; i < RIDES; i++) if (i % PARTS === PART) games.push(chase(1000 + 13 * i, drivers, extras));
      Object.assign(BOOST, kept[0]); Object.assign(SPIKES, kept[1]);
      process.stdout.write(`TRIAL ${drivers} drivers | ${name} | chases ${games.length} | runners ${sum('runners')} | away ${sum('away')} | caught ${sum('caught')} | crashed ${sum('crashed')} | seconds ${sum('seconds').toFixed(0)} | boosts ${sum('boosts')} | strips ${sum('laid')} | flat ${sum('flat')}\n`);
    }
  });
});
